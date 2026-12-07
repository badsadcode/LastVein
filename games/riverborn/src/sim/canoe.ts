// Dugout canoe physics: a 2D rigid body on the water surface (position, heading, velocity, yaw rate),
// driven by paddle strokes and by drag against the LOCAL current at the bow and at the stern.
// Because the two ends feel different water, a bend's current grabs the bow and swings the canoe,
// and an eddy line turns it, the way a real river does. Pure logic: no rendering, unit-tested.
//
// Conventions as in river/course.ts: heading psi gives the forward direction (sin(psi), cos(psi));
// a positive yaw rate turns clockwise on the map (to the right). "Left" and "right" are the
// paddler's own sides.

export interface WaterEnv {
  /** Surface current (m/s) at a world point. */
  flowAt(x: number, z: number): { x: number; z: number };
  /** Water depth (m) at a world point; negative on dry land. */
  depthAt(x: number, z: number): number;
  /** Solid obstacles (rocks, snags) to bump off. */
  obstacles: { x: number; z: number; r: number }[];
}

export type Side = 'left' | 'right';

export interface Stroke {
  side: Side;
  kind: 'forward' | 'back' | 'pole';
  t: number;
  dur: number;
  /** Power multiplier (rushed strokes are weaker). */
  power: number;
  /** Became a sweep (turning) stroke because the key was held. */
  sweep: boolean;
  /** Whether the key that started it is still held. */
  held: boolean;
}

/** Something worth telling the player or the audio. */
export type CanoeEvent = 'catch' | 'rushed' | 'tooDeep' | 'tired' | 'ground' | 'bump' | 'grab' | 'release' | 'noGrip';

export const CANOE = {
  length: 5.2,
  mass: 220, // canoe, paddler and a little gear (kg)
  draft: 0.22,
  /** Peak paddle force (N); a good stroke averages about 45 % of this. */
  strokeForce: 185,
  strokeDur: 0.8,
  /** Share of the stroke spent pulling (the rest is recovery). */
  pullShare: 0.7,
  /** From this share of a stroke, the next one counts as well timed. */
  timingWindow: 0.6,
  /** Holding the key this long turns a stroke into a sweep. */
  sweepAfter: 0.25,
  poleDepth: 1.6,
  drag: { forwardQuad: 11, forwardLin: 8, sideQuad: 260, sideLin: 120, yaw: 60 },
};

export class CanoeSim {
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  /** Heading (rad). */
  psi = 0;
  /** Yaw rate (rad/s), + = turning right. */
  omega = 0;
  stamina = 1;
  /** Consecutive well-timed alternating strokes (0..4): a small bonus for a steady rhythm. */
  streak = 0;
  stroke: Stroke | null = null;
  lastSide: Side = 'right';
  /** Seconds since the last stroke ended (for the rhythm and for resting). */
  idle = 10;
  /** Holding on to the bank or a snag: the canoe stays put while you rest. */
  holding = false;
  grounded = false;
  readonly events: CanoeEvent[] = [];
  private readonly inertia = (CANOE.mass * CANOE.length ** 2) / 12;

  constructor(x = 0, z = 0, psi = 0) {
    this.x = x;
    this.z = z;
    this.psi = psi;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Speed along the heading (m/s, negative when drifting backwards). */
  get forwardSpeed(): number {
    return this.vx * Math.sin(this.psi) + this.vz * Math.cos(this.psi);
  }

  /** The rhythm bonus currently applied to forward strokes. */
  get rhythm(): number {
    return 1 + 0.06 * this.streak;
  }

  /** Stamina below a quarter weakens every stroke. */
  get fatigue(): number {
    return 0.45 + 0.55 * smooth01(this.stamina / 0.25);
  }

  /** Start a forward stroke on one side (key pressed). */
  paddle(side: Side) {
    this.startStroke(side, 'forward');
  }

  /** A back stroke (slows down or reverses), on the side opposite the last stroke. */
  backPaddle() {
    this.startStroke(this.lastSide === 'left' ? 'right' : 'left', 'back');
  }

  /** Push off the bottom with the pole: strong, but only in shallow water. */
  pole(env: WaterEnv) {
    if (env.depthAt(this.x, this.z) > CANOE.poleDepth) { this.events.push('tooDeep'); return; }
    this.startStroke(this.lastSide, 'pole');
  }

  /** The key for a side was released (ends a sweep). */
  release(side: Side) {
    if (this.stroke && this.stroke.side === side) this.stroke.held = false;
  }

  /** Grab the bank, a branch or a snag to rest, or let go. Needs something within reach. */
  toggleHold(env: WaterEnv) {
    if (this.holding) { this.holding = false; this.events.push('release'); return; }
    if (this.canGrab(env)) { this.holding = true; this.stroke = null; this.events.push('grab'); }
    else this.events.push('noGrip');
  }

  /** Is there shallow water, a bank or an obstacle within arm's reach of the hull? */
  canGrab(env: WaterEnv): boolean {
    const fx = Math.sin(this.psi), fz = Math.cos(this.psi);
    const rx = Math.cos(this.psi), rz = -Math.sin(this.psi);
    for (const a of [-2, 0, 2])
      for (const b of [-1.4, 1.4]) {
        const px = this.x + fx * a + rx * b, pz = this.z + fz * a + rz * b;
        if (env.depthAt(px, pz) < 0.35) return true;
        for (const o of env.obstacles) if (Math.hypot(px - o.x, pz - o.z) < o.r + 0.3) return true;
      }
    return false;
  }

  private startStroke(side: Side, kind: Stroke['kind']) {
    this.holding = false;
    let power = 1;
    const cur = this.stroke;
    if (cur && cur.t < cur.dur * CANOE.timingWindow) {
      // Rushed: the blade was yanked out early. Weaker, tiring, and it breaks the rhythm.
      power = 0.55;
      this.streak = 0;
      this.events.push('rushed');
    } else if (kind === 'forward') {
      const inRhythm = cur ? true : this.idle < 0.6;
      if (inRhythm && side !== this.lastSide) this.streak = Math.min(4, this.streak + 1);
      else if (!inRhythm) this.streak = 0;
    }
    const cost = kind === 'pole' ? 0.04 : power < 1 ? 0.04 : 0.022;
    this.stamina = Math.max(0, this.stamina - cost);
    if (this.stamina < 0.2) this.events.push('tired');
    this.stroke = { side, kind, t: 0, dur: kind === 'pole' ? 1.1 : CANOE.strokeDur, power, sweep: false, held: true };
    this.lastSide = side;
    this.idle = 0;
    this.events.push('catch');
  }

  step(dt: number, env: WaterEnv) {
    const fx = Math.sin(this.psi), fz = Math.cos(this.psi); // forward
    const rx = Math.cos(this.psi), rz = -Math.sin(this.psi); // right
    let Fx = 0, Fz = 0, tau = 0;
    const D = CANOE.drag;
    const half = CANOE.length / 2;
    // Drag acts all along the hull. Lumping it at two points, these sit at the hull's radius of
    // gyration (L / 2√3) so the canoe resists turning like the real, evenly loaded hull.
    const arm = half / Math.sqrt(3);

    // Drag against the local current toward the bow (+) and the stern (-).
    let shallowest = Infinity;
    for (const sign of [1, -1]) {
      const px = this.x + fx * arm * sign, pz = this.z + fz * arm * sign;
      // Velocity of this end: the body's velocity plus its turning (a + yaw moves the bow right).
      const vpx = this.vx + this.omega * arm * sign * rx;
      const vpz = this.vz + this.omega * arm * sign * rz;
      const u = env.flowAt(px, pz);
      const relx = vpx - u.x, relz = vpz - u.z;
      const relF = relx * fx + relz * fz;
      const relS = relx * rx + relz * rz;
      const dF = -(D.forwardQuad / 2) * relF * Math.abs(relF) - (D.forwardLin / 2) * relF;
      const dS = -(D.sideQuad / 2) * relS * Math.abs(relS) - (D.sideLin / 2) * relS;
      Fx += fx * dF + rx * dS;
      Fz += fz * dF + rz * dS;
      tau += sign * arm * dS;
      // The bottom (checked at the real bow and stern): scrape and get nudged toward deeper water.
      const depth = env.depthAt(this.x + fx * half * sign, this.z + fz * half * sign);
      shallowest = Math.min(shallowest, depth);
      if (depth < CANOE.draft) {
        const k = Math.min(1, (CANOE.draft - depth) / 0.3);
        Fx -= vpx * 900 * k;
        Fz -= vpz * 900 * k;
        const g = depthGradient(env, px, pz);
        Fx += g.x * 500 * k;
        Fz += g.z * 500 * k;
        tau -= this.omega * 250 * k;
      }
    }
    const wasGrounded = this.grounded;
    this.grounded = shallowest < CANOE.draft;
    if (this.grounded && !wasGrounded) this.events.push('ground');
    tau -= D.yaw * this.omega;

    // The paddle.
    const s = this.stroke;
    if (s) {
      s.t += dt;
      if (s.held && s.kind === 'forward' && s.t > CANOE.sweepAfter) s.sweep = true;
      const pull = CANOE.pullShare * s.dur;
      if (s.t < pull) {
        const profile = Math.sin((Math.PI * s.t) / pull);
        const P = CANOE.strokeForce * s.power * this.fatigue * profile;
        // A stroke on the left pushes the bow to the right (and vice versa).
        const turn = s.side === 'left' ? 1 : -1;
        if (s.kind === 'forward') {
          const fwd = s.sweep ? 0.3 : this.rhythm;
          Fx += fx * P * fwd;
          Fz += fz * P * fwd;
          tau += turn * P * (s.sweep ? 1.3 : 0.4);
        } else if (s.kind === 'back') {
          Fx -= fx * P * 0.7;
          Fz -= fz * P * 0.7;
          tau -= turn * P * 0.3;
        } else {
          Fx += fx * P * 1.7;
          Fz += fz * P * 1.7;
        }
      }
      if (s.t >= s.dur) this.stroke = null;
    } else {
      this.idle += dt;
      if (this.idle > 1.2) this.streak = 0;
    }

    // Stamina: recovers when resting, faster when holding on, a trickle while paddling steadily.
    const regen = this.holding ? 0.12 : this.idle > 0.8 ? 0.07 : 0.005 * this.streak;
    this.stamina = Math.min(1, this.stamina + regen * dt);

    // Integrate.
    this.vx += (Fx / CANOE.mass) * dt;
    this.vz += (Fz / CANOE.mass) * dt;
    this.omega += (tau / this.inertia) * dt;
    if (this.holding) {
      // Hands on a branch: the canoe settles to a stop against the current.
      const k = Math.min(1, dt * 4);
      this.vx -= this.vx * k;
      this.vz -= this.vz * k;
      this.omega -= this.omega * k;
    }
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.psi += this.omega * dt;
    this.bumpObstacles(env);
  }

  /** Keep the hull out of rocks and snags: slide off them and lose the speed going into them. */
  private bumpObstacles(env: WaterEnv) {
    const fx = Math.sin(this.psi), fz = Math.cos(this.psi);
    for (const o of env.obstacles)
      for (const a of [-2.2, 0, 2.2]) {
        const px = this.x + fx * a, pz = this.z + fz * a;
        const dx = px - o.x, dz = pz - o.z;
        const d = Math.hypot(dx, dz), min = o.r + 0.45;
        if (d < min && d > 1e-4) {
          const nx = dx / d, nz = dz / d;
          this.x += nx * (min - d);
          this.z += nz * (min - d);
          const into = this.vx * nx + this.vz * nz;
          if (into < 0) {
            this.vx -= nx * into * 1.3;
            this.vz -= nz * into * 1.3;
            if (into < -0.4) this.events.push('bump');
          }
          // The hull pivots around the contact.
          this.omega += (a > 0 ? 1 : a < 0 ? -1 : 0) * (dx * fz - dz * fx) * 0.02;
        }
      }
  }

  /** Take the queued events (for sounds and hints). */
  drainEvents(): CanoeEvent[] {
    return this.events.splice(0);
  }
}

function depthGradient(env: WaterEnv, x: number, z: number): { x: number; z: number } {
  const e = 0.6;
  const gx = env.depthAt(x + e, z) - env.depthAt(x - e, z);
  const gz = env.depthAt(x, z + e) - env.depthAt(x, z - e);
  const l = Math.hypot(gx, gz) || 1;
  return { x: gx / l, z: gz / l };
}

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}
