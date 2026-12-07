// Rafts: logs lashed side by side in the bay, then floated home as one body.
//
// Building: two floating logs can be lashed where they lie parallel, touching, and overlapping
// along a good length. Each lashing has a strength from the wrap-and-pull minigame. The biggest
// group of lashed logs is the raft.
//
// Floating: the raft is a rigid body pushed by the current at points spread over its logs (each
// log drags little along its length and a lot across it), steered with a long oar at the stern
// (a rudder that bites only when the raft moves through the water, plus sculling), and poled off
// sandbars. Hard knocks loosen the lashings; a lashing that gives way lets a log go.

import type { WaterEnv } from './canoe';
import type { LogBody } from './logs';
import { SPECIES, angleDiff, logVolume } from './timber';

export interface Lashing {
  a: LogBody;
  b: LogBody;
  /** Where the lashing sits (world). */
  x: number;
  z: number;
  /** 0..1 from the minigame: how tight and neat it is. */
  quality: number;
  /** Remaining strength (starts at 1; at 0 it gives way). */
  strength: number;
}

export interface LashSpot { a: LogBody; b: LogBody; x: number; z: number }

const PARALLEL = 0.22; // rad
const MIN_OVERLAP = 1.5; // m

/** Pairs of floating logs that lie close and parallel enough to lash together. */
export function lashSpots(logs: LogBody[], existing: Lashing[]): LashSpot[] {
  const out: LashSpot[] = [];
  const floating = logs.filter((l) => l.state === 'float');
  for (let i = 0; i < floating.length; i++)
    for (let j = i + 1; j < floating.length; j++) {
      const A = floating[i], B = floating[j];
      if (existing.some((L) => (L.a === A && L.b === B) || (L.a === B && L.b === A))) continue;
      const spot = lashSpot(A, B);
      if (spot) out.push(spot);
    }
  return out;
}

export function lashSpot(A: LogBody, B: LogBody): LashSpot | null {
  // Parallel either way round.
  const d = Math.abs(angleDiff(A.yaw, B.yaw));
  if (Math.min(d, Math.PI - d) > PARALLEL) return null;
  const a = A.axis, p = A.perp;
  const dx = B.x - A.x, dz = B.z - A.z;
  const lateral = Math.abs(dx * p.x + dz * p.z);
  const gap = lateral - (A.r + B.r);
  if (gap < -0.25 || gap > 0.45) return null;
  const t = dx * a.x + dz * a.z; // B's centre along A
  const lo = Math.max(-A.len / 2, t - B.len / 2), hi = Math.min(A.len / 2, t + B.len / 2);
  if (hi - lo < MIN_OVERLAP) return null;
  const mid = (lo + hi) / 2;
  const s = Math.sign(dx * p.x + dz * p.z) || 1;
  return { a: A, b: B, x: A.x + a.x * mid + p.x * s * (A.r + gap / 2), z: A.z + a.z * mid + p.z * s * (A.r + gap / 2) };
}

/** Connected groups of lashed logs, largest first. */
export function raftGroups(logs: LogBody[], lashings: Lashing[]): LogBody[][] {
  const parent = new Map<LogBody, LogBody>();
  const find = (x: LogBody): LogBody => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  for (const l of logs) parent.set(l, l);
  for (const L of lashings) if (L.strength > 0 && parent.has(L.a) && parent.has(L.b)) parent.set(find(L.a), find(L.b));
  const groups = new Map<LogBody, LogBody[]>();
  for (const l of logs) {
    const r = find(l);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(l);
  }
  return [...groups.values()].filter((g) => g.length > 1).sort((x, y) => y.length - x.length);
}

export interface RaftStats {
  logs: number;
  length: number;
  width: number;
  mass: number;
  value: number;
  /** Logs that count as beams for the commission (hardwood, long enough). */
  beams: number;
  /** Fraction of buoyancy used (1 = awash). */
  load: number;
}

export function raftStats(logs: LogBody[], beamLength = 5): RaftStats {
  let mass = 0, value = 0, buoy = 0, beams = 0, length = 0, width = 0;
  for (const l of logs) {
    const v = logVolume(l.len, l.r), sp = SPECIES[l.species];
    mass += l.mass;
    buoy += v * 1000;
    value += Math.round(v * sp.value * 10);
    if (sp.hardwood && sp.density < 1000 && l.len >= beamLength - 1e-6) beams++;
    length = Math.max(length, l.len);
    width += l.r * 2;
  }
  const crew = 70 + 220; // the hero, the canoe on top and gear (kg)
  return { logs: logs.length, length, width, mass, value, beams, load: (mass + crew) / Math.max(1, buoy) };
}

// ---------------------------------------------------------------- floating home

export interface RaftPart { log: LogBody; lx: number; lz: number; lyaw: number }
export type RaftEvent = 'bump' | 'ground' | 'loosen' | 'lost' | 'pole' | 'tooDeep';

export const OAR = { maxAngle: 0.9, rate: 1.4, scull: 320, rudder: 650 };

export class RaftSim {
  x: number;
  z: number;
  psi: number;
  vx = 0;
  vz = 0;
  omega = 0;
  /** Stern oar angle (rad). */
  oar = 0;
  /** -1 (turn the bow left), 0, +1 (turn the bow right), from the A/D keys. */
  oarInput = 0;
  grounded = false;
  readonly parts: RaftPart[];
  readonly lashings: Lashing[];
  readonly lost: LogBody[] = [];
  readonly events: RaftEvent[] = [];
  length: number;
  width: number;
  private poleCooldown = 0;

  constructor(logs: LogBody[], lashings: Lashing[]) {
    // The raft's frame: centred on the logs' centre of mass, heading along the first log.
    let m = 0, cx = 0, cz = 0;
    for (const l of logs) { m += l.mass; cx += l.x * l.mass; cz += l.z * l.mass; }
    this.x = cx / m;
    this.z = cz / m;
    this.psi = logs[0].yaw;
    const fx = Math.sin(this.psi), fz = Math.cos(this.psi), rx = Math.cos(this.psi), rz = -Math.sin(this.psi);
    this.parts = logs.map((log) => {
      const dx = log.x - this.x, dz = log.z - this.z;
      let lyaw = angleDiff(log.yaw, this.psi);
      if (Math.abs(lyaw) > Math.PI / 2) lyaw = angleDiff(lyaw, Math.PI); // a log is the same either way round
      log.state = 'raft';
      return { log, lx: dx * rx + dz * rz, lz: dx * fx + dz * fz, lyaw };
    });
    this.lashings = lashings.filter((L) => logs.includes(L.a) && logs.includes(L.b));
    this.length = Math.max(...logs.map((l) => l.len));
    this.width = Math.max(...this.parts.map((p) => p.lx + p.log.r)) - Math.min(...this.parts.map((p) => p.lx - p.log.r));
  }

  get mass(): number {
    return this.parts.reduce((a, p) => a + p.log.mass, 0) + 290;
  }

  get inertia(): number {
    return this.parts.reduce((a, p) => a + p.log.mass * (p.log.len ** 2 / 12 + p.lx ** 2 + p.lz ** 2), 0);
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  get draft(): number {
    const st = raftStats(this.parts.map((p) => p.log));
    return 0.18 + 0.5 * Math.min(1, st.load);
  }

  /** World position of a raft-local point (lx right, lz forward). */
  toWorld(lx: number, lz: number): { x: number; z: number } {
    const fx = Math.sin(this.psi), fz = Math.cos(this.psi), rx = Math.cos(this.psi), rz = -Math.sin(this.psi);
    return { x: this.x + rx * lx + fx * lz, z: this.z + rz * lx + fz * lz };
  }

  /** Push off the bottom toward a direction (a yaw), if the water is shallow enough to reach it. */
  pole(towardYaw: number, env: WaterEnv) {
    if (this.poleCooldown > 0) return;
    if (env.depthAt(this.x, this.z) > 2.4) { this.events.push('tooDeep'); return; }
    const dv = 0.32;
    this.vx += Math.sin(towardYaw) * dv;
    this.vz += Math.cos(towardYaw) * dv;
    this.poleCooldown = 1.1;
    this.events.push('pole');
  }

  step(dt: number, env: WaterEnv) {
    this.poleCooldown = Math.max(0, this.poleCooldown - dt);
    this.oar += Math.max(-OAR.rate * dt, Math.min(OAR.rate * dt, this.oarInput * OAR.maxAngle - this.oar));
    const fx = Math.sin(this.psi), fz = Math.cos(this.psi), rx = Math.cos(this.psi), rz = -Math.sin(this.psi);
    let Fx = 0, Fz = 0, tau = 0;
    const draft = this.draft;
    const wasGrounded = this.grounded;
    let grounded = false;
    // Drag against the current at two points along each log.
    for (const p of this.parts) {
      const ax = Math.sin(this.psi + p.lyaw), az = Math.cos(this.psi + p.lyaw);
      const px_ = Math.cos(this.psi + p.lyaw), pz_ = -Math.sin(this.psi + p.lyaw);
      const L = p.log.len, r = p.log.r;
      for (const k of [-0.3, 0.3]) {
        const lx = p.lx + Math.sin(p.lyaw) * k * L, lz = p.lz + Math.cos(p.lyaw) * k * L;
        const wx = this.x + rx * lx + fx * lz, wz = this.z + rz * lx + fz * lz;
        // Velocity of this point: the body's plus its turning (omega + turns the bow right).
        const vpx = this.vx + this.omega * (lz * rx - lx * fx);
        const vpz = this.vz + this.omega * (lz * rz - lx * fz);
        const u = env.flowAt(wx, wz);
        const relx = vpx - u.x, relz = vpz - u.z;
        const ra = relx * ax + relz * az, rp = relx * px_ + relz * pz_;
        const area = L * r; // half the log's length, its full diameter
        const dA = -(8 * area) * ra * Math.abs(ra) - 15 * area * ra;
        const dP = -(260 * area) * rp * Math.abs(rp) - 140 * area * rp;
        const f = { x: ax * dA + px_ * dP, z: az * dA + pz_ * dP };
        Fx += f.x;
        Fz += f.z;
        tau += torque(lx, lz, f, rx, rz, fx, fz);
        // The bottom.
        const depth = env.depthAt(wx, wz);
        if (depth < draft) {
          grounded = true;
          const kk = Math.min(1, (draft - depth) / 0.3);
          const m = this.mass;
          const fr = { x: -vpx * m * 0.5 * kk, z: -vpz * m * 0.5 * kk };
          const e = 0.8;
          const gx = env.depthAt(wx + e, wz) - env.depthAt(wx - e, wz), gz = env.depthAt(wx, wz + e) - env.depthAt(wx, wz - e);
          const gl = Math.hypot(gx, gz) || 1;
          fr.x += (gx / gl) * m * 0.25 * kk;
          fr.z += (gz / gl) * m * 0.25 * kk;
          Fx += fr.x;
          Fz += fr.z;
          tau += torque(lx, lz, fr, rx, rz, fx, fz) * 0.5;
        }
      }
    }
    // The stern oar: a rudder (needs the raft to move through the water) plus a sculling push.
    const sternZ = -this.length / 2 - 1.2;
    const sw = this.toWorld(0, sternZ);
    const us = env.flowAt(sw.x, sw.z);
    const throughWater = (this.vx - us.x) * fx + (this.vz - us.z) * fz;
    // A raft's oar is really a sweep: it pushes the stern across. When the raft runs faster than the
    // water (after poling) the blade also bites like a rudder. (It never bites backwards: that would
    // reverse the controls whenever the current overtakes the raft.)
    const tw = Math.max(0, throughWater);
    const rudder = -OAR.rudder * tw * tw * Math.sin(this.oar);
    const scull = -this.oarInput * OAR.scull;
    const side = rudder + scull; // + pushes the stern to the right
    Fx += rx * side;
    Fz += rz * side;
    tau += sternZ * side; // the stern pushed right (side > 0, behind the middle) turns the bow left
    tau -= this.omega * this.inertia * 0.25; // the water resists turning

    const m = this.mass;
    this.vx += (Fx / m) * dt;
    this.vz += (Fz / m) * dt;
    this.omega += (tau / this.inertia) * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.psi += this.omega * dt;
    if (grounded && !wasGrounded) this.events.push('ground');
    this.grounded = grounded;
    this.knocks(env);
  }

  /** Rocks and snags: the raft slides off them; hard knocks loosen the weakest lashings. */
  private knocks(env: WaterEnv) {
    for (const o of env.obstacles)
      for (const p of this.parts) {
        for (const k of [-0.45, 0, 0.45]) {
          const lx = p.lx + Math.sin(p.lyaw) * k * p.log.len, lz = p.lz + Math.cos(p.lyaw) * k * p.log.len;
          const w = this.toWorld(lx, lz);
          const dx = w.x - o.x, dz = w.z - o.z;
          const d = Math.hypot(dx, dz), min = o.r + p.log.r;
          if (d >= min || d < 1e-4) continue;
          const nx = dx / d, nz = dz / d;
          this.x += nx * (min - d);
          this.z += nz * (min - d);
          const into = this.vx * nx + this.vz * nz;
          if (into < 0) {
            this.vx -= nx * into * 1.2;
            this.vz -= nz * into * 1.2;
            if (into < -0.35) { this.events.push('bump'); this.strain(-into); }
          }
        }
      }
  }

  /** A knock of this speed (m/s) works the lashings loose; neat, tight ones hold far better. */
  strain(speed: number) {
    const live = this.lashings.filter((L) => L.strength > 0);
    if (!live.length) return;
    const weakest = live.reduce((w, L) => (L.strength < w.strength ? L : w));
    weakest.strength -= (0.35 * speed) / (0.4 + weakest.quality);
    if (weakest.strength <= 0) this.release();
    else if (weakest.strength < 0.4) this.events.push('loosen');
  }

  /** Let go of any log no longer lashed to the main body of the raft. */
  private release() {
    const logs = this.parts.map((p) => p.log);
    const main = raftGroups(logs, this.lashings)[0] ?? [logs[0]];
    for (const p of [...this.parts]) {
      if (main.includes(p.log)) continue;
      const w = this.toWorld(p.lx, p.lz);
      p.log.x = w.x;
      p.log.z = w.z;
      p.log.yaw = this.psi + p.lyaw;
      p.log.vx = this.vx;
      p.log.vz = this.vz;
      p.log.state = 'float';
      this.parts.splice(this.parts.indexOf(p), 1);
      this.lost.push(p.log);
      this.events.push('lost');
    }
  }

  drainEvents(): RaftEvent[] {
    return this.events.splice(0);
  }
}

/** Vertical torque of a force applied at a raft-local point (+ turns the bow to the right). */
function torque(lx: number, lz: number, f: { x: number; z: number }, rx: number, rz: number, fx: number, fz: number): number {
  const fr = f.x * rx + f.z * rz; // sideways part (to the right)
  const ff = f.x * fx + f.z * fz; // forward part
  return lz * fr - lx * ff;
}
