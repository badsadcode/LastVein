// Logs as simple rigid bodies: rolling on the ground, floating in the water.
//
// On land a log rolls only sideways (across its axis) and resists sliding along it. It rolls by
// itself only where the slope across it is steeper than the ground's rolling resistance: sticky mud
// needs a steep bank, skids (rollers laid as rails) or the slick mud chute need hardly any. A lever
// push in the middle rolls it; a push near one end swings it round. In the water it floats in the
// raft bay, held by the vine boom, or sinks if the wood is heavier than water.

import { SPECIES, type SpeciesId, logVolume } from './timber';

export const G = 9.81;
export const SKID_MUD = 0.025;
/** Lever impulse at full strain (N·s). */
export const LEVER_IMPULSE = 1500;

export interface LogEnv {
  groundAt(x: number, z: number): number;
  /** Water depth (negative on land). */
  depthAt(x: number, z: number): number;
  flowAt(x: number, z: number): { x: number; z: number };
  frictionAt(x: number, z: number): number;
  /** Slack water behind the boom where floating logs are kept. */
  bay: { x: number; z: number; r: number };
  /** Standing trees: logs stop against them. */
  posts: { x: number; z: number; r: number }[];
}

/** A skid: a thin roller laid on the ground as a rail, from (x1,z1) to (x2,z2). */
export interface Skid { x1: number; z1: number; x2: number; z2: number }

export type LogState = 'land' | 'float' | 'sunk' | 'raft';
export type LogEvent = { kind: 'splash' | 'sink' | 'thud' | 'roll'; log: LogBody; strength: number };

let nextId = 1;

export class LogBody {
  readonly id = nextId++;
  vx = 0;
  vz = 0;
  omega = 0;
  /** Accumulated roll angle about its own axis (for drawing the bark turning). */
  roll = 0;
  state: LogState = 'land';
  /** Still carries its crown of branches (just felled, before limbing): it won't budge. */
  crown = false;
  /** Lashed into a raft under construction: held still (moved only by dragging). */
  pinned = false;

  constructor(
    readonly species: SpeciesId,
    public x: number,
    public z: number,
    /** Axis direction as a yaw (axis = (sin yaw, cos yaw)). */
    public yaw: number,
    public len: number,
    readonly r: number,
  ) {}

  get density(): number { return SPECIES[this.species].density; }
  get mass(): number { return this.density * logVolume(this.len, this.r); }
  get inertia(): number { return (this.mass * this.len * this.len) / 12; }
  get axis(): { x: number; z: number } { return { x: Math.sin(this.yaw), z: Math.cos(this.yaw) }; }
  /** Sideways (rolling) direction. */
  get perp(): { x: number; z: number } { return { x: Math.cos(this.yaw), z: -Math.sin(this.yaw) }; }
  get speed(): number { return Math.hypot(this.vx, this.vz); }
  get floats(): boolean { return this.density < 1000; }

  /** The two ends. */
  ends(): [{ x: number; z: number }, { x: number; z: number }] {
    const a = this.axis, h = this.len / 2;
    return [{ x: this.x - a.x * h, z: this.z - a.z * h }, { x: this.x + a.x * h, z: this.z + a.z * h }];
  }

  /** Signed distance along the axis of the point on the log nearest (px, pz), clamped to the log. */
  along(px: number, pz: number): number {
    const a = this.axis;
    return Math.max(-this.len / 2, Math.min(this.len / 2, (px - this.x) * a.x + (pz - this.z) * a.z));
  }

  /** Distance from a point to the log's surface (negative inside). */
  distance(px: number, pz: number): number {
    const t = this.along(px, pz), a = this.axis;
    return Math.hypot(px - (this.x + a.x * t), pz - (this.z + a.z * t)) - this.r;
  }

  /**
   * A push (impulse, N·s) applied at a point. On land the sideways part rolls the log and, applied
   * off-centre, swings it round; the ground's grip makes swinging harder than rolling.
   */
  push(px: number, pz: number, jx: number, jz: number) {
    if (this.crown || this.state === 'sunk' || this.state === 'raft') return;
    const p = this.perp, a = this.axis;
    const jp = jx * p.x + jz * p.z;
    const s = this.along(px, pz);
    const m = this.mass;
    const grip = this.state === 'land' ? 0.45 : 1;
    this.vx += (p.x * jp) / m;
    this.vz += (p.z * jp) / m;
    if (this.state === 'float') {
      const ja = jx * a.x + jz * a.z;
      this.vx += (a.x * ja) / m;
      this.vz += (a.z * ja) / m;
    }
    this.omega += ((s * jp) / this.inertia) * grip;
  }

  /** Cut the log in two at distance `at` from its start end (the end at -axis). */
  split(at: number): [LogBody, LogBody] {
    const a = this.axis, start = this.ends()[0];
    const l1 = at, l2 = this.len - at;
    const c1 = { x: start.x + a.x * (l1 / 2), z: start.z + a.z * (l1 / 2) };
    const c2 = { x: start.x + a.x * (l1 + l2 / 2), z: start.z + a.z * (l1 + l2 / 2) };
    const A = new LogBody(this.species, c1.x, c1.z, this.yaw, l1, this.r);
    const B = new LogBody(this.species, c2.x, c2.z, this.yaw, l2, this.r * 0.93); // tapering
    A.state = B.state = this.state;
    return [A, B];
  }

  /** Lying on one of the skids (and across it, so it can roll along it). */
  onSkid(skids: Skid[]): boolean {
    const a = this.axis;
    for (const k of skids) {
      const sx = k.x2 - k.x1, sz = k.z2 - k.z1;
      const L = Math.hypot(sx, sz);
      const ux = sx / L, uz = sz / L;
      const across = Math.abs(ux * a.x + uz * a.z) < 0.6; // the rail runs across the log
      if (!across) continue;
      // Where does the log's axis cross the rail's line?
      const t = (this.x - k.x1) * ux + (this.z - k.z1) * uz;
      const off = Math.abs(-(this.x - k.x1) * uz + (this.z - k.z1) * ux);
      if (t > -0.4 && t < L + 0.4 && off < this.len / 2) return true;
    }
    return false;
  }
}

/** Height of the log's axis when lying on the ground (averaged under its length). */
export function restHeight(log: LogBody, env: LogEnv): number {
  const [a, b] = log.ends();
  return (env.groundAt(a.x, a.z) + env.groundAt(b.x, b.z) + 2 * env.groundAt(log.x, log.z)) / 4 + log.r;
}

/** Advance all logs one step; returns what happened (for sounds and hints). */
export function stepLogs(logs: LogBody[], dt: number, env: LogEnv, skids: Skid[]): LogEvent[] {
  const events: LogEvent[] = [];
  for (const log of logs) {
    if (log.state === 'land') stepLand(log, dt, env, skids, events);
    else if (log.state === 'float') {
      if (log.pinned) { log.vx = log.vz = log.omega = 0; } else stepFloat(log, dt, env);
    }
  }
  collide(logs, env, events);
  for (const log of logs) {
    if (log.state === 'raft' || log.state === 'sunk') continue;
    log.x += log.vx * dt;
    log.z += log.vz * dt;
    log.yaw += log.omega * dt;
    const p = log.perp;
    log.roll += ((log.vx * p.x + log.vz * p.z) * dt) / log.r;
    // Into the water: it floats, or sinks if it is heavier than water.
    if (log.state === 'land' && !log.crown && env.depthAt(log.x, log.z) > log.r * 0.8) {
      log.state = log.floats ? 'float' : 'sunk';
      events.push({ kind: log.floats ? 'splash' : 'sink', log, strength: Math.min(1, 0.4 + log.speed) });
      if (!log.floats) { log.vx = log.vz = log.omega = 0; }
    }
  }
  return events;
}

function stepLand(log: LogBody, dt: number, env: LogEnv, skids: Skid[], events: LogEvent[]) {
  if (log.crown) { log.vx = log.vz = log.omega = 0; return; }
  const e = 0.5;
  const gx = (env.groundAt(log.x + e, log.z) - env.groundAt(log.x - e, log.z)) / (2 * e);
  const gz = (env.groundAt(log.x, log.z + e) - env.groundAt(log.x, log.z - e)) / (2 * e);
  const p = log.perp, a = log.axis;
  const slope = -(gx * p.x + gz * p.z); // downhill slope across the log (+ = toward +perp)
  const mu = log.onSkid(skids) ? SKID_MUD : env.frictionAt(log.x, log.z);
  let vp = log.vx * p.x + log.vz * p.z;
  let va = log.vx * a.x + log.vz * a.z;
  // A rolling solid cylinder accelerates at 2/3 g·slope; the ground resists with μ (same factor).
  const drive = (2 / 3) * G * slope, resist = (2 / 3) * G * mu;
  const was = vp;
  if (Math.abs(vp) < 0.03 && Math.abs(drive) <= resist) vp = 0; // stuck until pushed or the slope steepens
  else {
    vp += (drive - Math.sign(vp || drive) * resist) * dt;
    if (was !== 0 && Math.sign(vp) !== Math.sign(was) && Math.abs(drive) <= resist) vp = 0;
  }
  if (Math.abs(was) < 0.05 && Math.abs(vp) >= 0.05) events.push({ kind: 'roll', log, strength: 0.5 });
  va *= Math.exp(-dt * 10); // it won't slide endways
  log.vx = p.x * vp + a.x * va;
  log.vz = p.z * vp + a.z * va;
  log.omega *= Math.exp(-dt * 6);
}

function stepFloat(log: LogBody, dt: number, env: LogEnv) {
  const f = env.flowAt(log.x, log.z);
  const b = env.bay;
  const dBay = Math.hypot(log.x - b.x, log.z - b.z);
  // Behind the boom the water is slack: the current barely reaches, and the boom holds the logs in.
  const inBay = dBay < b.r + 8;
  const k = inBay ? 0.05 : 0.8;
  const relax = 1 - Math.exp(-dt * (inBay ? 1.2 : 0.5));
  log.vx += (f.x * k - log.vx) * relax;
  log.vz += (f.z * k - log.vz) * relax;
  if (inBay && dBay > b.r) {
    // Gently back toward the middle of the bay.
    log.vx += ((b.x - log.x) / dBay) * 0.4 * dt;
    log.vz += ((b.z - log.z) / dBay) * 0.4 * dt;
  }
  // Nosing into the shallows: it grounds and stops.
  if (env.depthAt(log.x, log.z) < log.r * 0.5) {
    log.vx *= Math.exp(-dt * 4);
    log.vz *= Math.exp(-dt * 4);
  }
  log.omega *= Math.exp(-dt * 1.5);
}

/** Logs push each other apart (closest points of their axes) and stop against standing trees. */
function collide(logs: LogBody[], env: LogEnv, events: LogEvent[]) {
  const live = logs.filter((l) => l.state === 'land' || l.state === 'float');
  for (let i = 0; i < live.length; i++) {
    const A = live[i];
    for (let j = i + 1; j < live.length; j++) {
      const B = live[j];
      if (A.state !== B.state) continue;
      if (Math.hypot(A.x - B.x, A.z - B.z) > (A.len + B.len) / 2 + A.r + B.r) continue;
      const [pa, pb] = closestPoints(A, B);
      const dx = pb.x - pa.x, dz = pb.z - pa.z;
      const d = Math.hypot(dx, dz), min = A.r + B.r;
      if (d >= min || d < 1e-6) continue;
      if (A.pinned && B.pinned) continue;
      const nx = dx / d, nz = dz / d, over = min - d;
      // A pinned log (part of a raft being built) doesn't move: the other one takes the whole push.
      const sa = A.pinned ? 0 : B.pinned ? 1 : 0.5, sb = 1 - sa;
      A.x -= nx * over * sa; A.z -= nz * over * sa;
      B.x += nx * over * sb; B.z += nz * over * sb;
      const rel = (B.vx - A.vx) * nx + (B.vz - A.vz) * nz;
      if (rel < 0) {
        const ma = A.pinned ? 1e9 : A.mass, mb = B.pinned ? 1e9 : B.mass, J = (-rel * ma * mb) / (ma + mb) * 1.2;
        A.vx -= (nx * J) / ma; A.vz -= (nz * J) / ma;
        B.vx += (nx * J) / mb; B.vz += (nz * J) / mb;
        if (-rel > 0.5) events.push({ kind: 'thud', log: A, strength: Math.min(1, -rel) });
      }
    }
    if (A.state === 'land')
      for (const post of env.posts) {
        const dist = A.distance(post.x, post.z) - post.r;
        if (dist >= 0) continue;
        const t = A.along(post.x, post.z), ax = A.axis;
        const cx = A.x + ax.x * t, cz = A.z + ax.z * t;
        let nx = cx - post.x, nz = cz - post.z;
        const d = Math.hypot(nx, nz) || 1;
        nx /= d; nz /= d;
        A.x -= nx * dist; A.z -= nz * dist;
        const into = A.vx * nx + A.vz * nz;
        if (into < 0) {
          A.vx -= nx * into; A.vz -= nz * into;
          if (-into > 0.5) events.push({ kind: 'thud', log: A, strength: Math.min(1, -into) });
        }
      }
  }
}

function closestPoints(A: LogBody, B: LogBody): [{ x: number; z: number }, { x: number; z: number }] {
  // Closest points between two segments (clamped), by a few alternating projections.
  let pb = { x: B.x, z: B.z };
  let pa = { x: A.x, z: A.z };
  for (let k = 0; k < 4; k++) {
    const ta = A.along(pb.x, pb.z);
    pa = { x: A.x + A.axis.x * ta, z: A.z + A.axis.z * ta };
    const tb = B.along(pa.x, pa.z);
    pb = { x: B.x + B.axis.x * tb, z: B.z + B.axis.z * tb };
  }
  return [pa, pb];
}
