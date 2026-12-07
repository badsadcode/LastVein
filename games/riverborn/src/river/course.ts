// The river: a meandering centreline with a width profile, a cross-section depth model and a flow field.
// Pure maths (no rendering), so it is unit-tested and shared by physics, terrain, water and audio.
//
// Conventions (read a map with x = east, z = north):
// - World XZ plane, water surface at y = 0, depth positive downward.
// - `s` is the distance along the centreline, increasing DOWNSTREAM.
// - The heading theta gives the downstream direction (sin(theta), cos(theta)), the same convention
//   as Babylon's rotation.y.
// - `n` is the signed lateral offset along L = (-cos(theta), sin(theta)): + is the LEFT bank looking downstream.
// - Curvature `kappa` > 0 means the river turns toward +n (left), so the +n bank is the inner bank.
//
// The meander model (Kinoshita curve) and its proportions follow Tom's Godot river prototype
// (github.com/badsadcode/river, Game/Core/PrototypeCourse.cs).

import { Rng, makeNoise2D, fbm } from '../../../../shared/rng';

/** One centreline sample, every SAMPLE_STEP metres. */
export interface CourseSample {
  s: number;
  x: number;
  z: number;
  /** Downstream heading: the direction is (sin(theta), cos(theta)), as Babylon's rotation.y. */
  theta: number;
  /** Signed curvature (1/m); positive turns left (toward +n). */
  kappa: number;
  /** Channel width (m), bank to bank at the waterline. */
  width: number;
  /** Surface current speed on the centreline before cross-section shaping (m/s). */
  speed: number;
}

/** A point projected onto the river. */
export interface RiverPoint {
  s: number;
  /** Signed lateral offset (m), + = left of downstream. */
  n: number;
  /** Lateral position normalised to the banks: -1 right bank, +1 left bank. */
  eta: number;
  sample: CourseSample;
}

/** A rock or snag in the water: a solid obstacle with a slack-water eddy behind it. */
export interface Obstacle {
  kind: 'rock' | 'snag';
  x: number;
  z: number;
  r: number;
  /** Downstream unit vector at the obstacle (the eddy trails this way). */
  dx: number;
  dz: number;
}

export interface Landmark {
  id: 'village' | 'forest';
  s: number;
  /** Which bank: +1 left, -1 right (relative to downstream). */
  side: 1 | -1;
}

export const SAMPLE_STEP = 2;
/** River distance (m) from the village up to the forest landing. */
export const JOURNEY = 600;
/** Curvature radius (m) at which a bend counts as "full strength" for the cross-section. */
const FULL_BEND_RADIUS = 110;

export class RiverCourse {
  readonly samples: CourseSample[] = [];
  readonly length: number;
  readonly obstacles: Obstacle[] = [];
  readonly landmarks: Landmark[];
  private grid = new Map<string, number[]>();
  private static CELL = 24;
  private bankNoise = makeNoise2D(5);

  constructor(readonly seed: number, length = 1500) {
    this.length = length;
    const rng = new Rng(seed);
    const noise = makeNoise2D(seed ^ 0x51ed);
    // Kinoshita meanders: theta = theta0 sin(phi) + theta0^3 (Js cos 3phi - Jf sin 3phi), where phi advances
    // 2 pi per wavelength (~14 channel widths). Amplitude, wavelength and skew drift along the river so
    // no two bends are alike. The river trends south (-z): paddling upstream faces the northern mountains.
    const trend = Math.PI;
    let phase = rng.range(0, Math.PI * 2);
    let x = 0, z = 0;
    const raw: { theta: number; width: number }[] = [];
    for (let s = 0; s <= length + 1e-6; s += SAMPLE_STEP) {
      const width = 38 + 7 * (fbm(noise, s * 0.004, 0.5, 2) - 0.5) * 2;
      const wavelength = 14 * width * (1 + 0.3 * (fbm(noise, s / 450, 3.7, 2) - 0.5) * 2);
      const amp = 1.0 + 0.2 * (fbm(noise, s / 600, 7.1, 2) - 0.5) * 2;
      const skew = 0.06 * (fbm(noise, s / 800, 9.3, 2) - 0.5) * 2;
      const theta = trend + amp * Math.sin(phase) + amp ** 3 * (0.02 * Math.cos(3 * phase) - skew * Math.sin(3 * phase));
      raw.push({ theta, width });
      phase += (Math.PI * 2 * SAMPLE_STEP) / wavelength;
    }
    for (let i = 0; i < raw.length; i++) {
      const { theta, width } = raw[i];
      // Curvature from the heading's rate of change: a heading that grows turns clockwise on the map
      // (toward the right bank), so kappa (positive = toward the left, +n) is its negative.
      const i0 = Math.max(0, i - 1), i1 = Math.min(raw.length - 1, i + 1);
      const kappa = -(raw[i1].theta - raw[i0].theta) / ((i1 - i0) * SAMPLE_STEP);
      // Narrower stretches run a little faster: the same discharge through a smaller section.
      const speed = 1.15 * Math.sqrt(38 / width);
      this.samples.push({ s: i * SAMPLE_STEP, x, z, theta, kappa, width, speed });
      x += Math.sin(theta) * SAMPLE_STEP;
      z += Math.cos(theta) * SAMPLE_STEP;
    }
    for (let i = 0; i < this.samples.length; i++) {
      const c = this.samples[i];
      const key = this.key(c.x, c.z);
      let list = this.grid.get(key);
      if (!list) this.grid.set(key, (list = []));
      list.push(i);
    }
    // Village near the downstream end, the forest landing near the upstream end.
    // The M0 journey: about 600 m of river between them, with more river beyond each for the view.
    this.landmarks = [
      { id: 'forest', s: length - 80 - JOURNEY, side: rng.chance(0.5) ? 1 : -1 },
      { id: 'village', s: length - 80, side: rng.chance(0.5) ? 1 : -1 },
    ];
    this.placeObstacles(rng);
  }

  private key(x: number, z: number): string {
    return `${Math.floor(x / RiverCourse.CELL)},${Math.floor(z / RiverCourse.CELL)}`;
  }

  /** Interpolated centreline sample at distance s (clamped to the course). */
  at(s: number): CourseSample {
    const t = Math.max(0, Math.min(this.length, s)) / SAMPLE_STEP;
    const i = Math.min(this.samples.length - 2, Math.floor(t));
    const f = t - i;
    const a = this.samples[i], b = this.samples[i + 1];
    return {
      s: a.s + (b.s - a.s) * f,
      x: a.x + (b.x - a.x) * f,
      z: a.z + (b.z - a.z) * f,
      theta: a.theta + (b.theta - a.theta) * f,
      kappa: a.kappa + (b.kappa - a.kappa) * f,
      width: a.width + (b.width - a.width) * f,
      speed: a.speed + (b.speed - a.speed) * f,
    };
  }

  /** World position of (s, n). */
  pointAt(s: number, n: number): { x: number; z: number } {
    const c = this.at(s);
    return { x: c.x - Math.cos(c.theta) * n, z: c.z + Math.sin(c.theta) * n };
  }

  /**
   * Project a world point onto the river: the nearest centreline position and the lateral offset.
   * Searches nearby grid cells, widening as needed, so it is fast near the river and still correct far away.
   */
  project(x: number, z: number): RiverPoint {
    const cx = Math.floor(x / RiverCourse.CELL), cz = Math.floor(z / RiverCourse.CELL);
    let best = -1, bestD = Infinity;
    // Grow square rings of cells until something is found, then search one ring further:
    // the true nearest sample can lie just across a cell edge.
    let stopAt = 12;
    for (let ring = 0; ring <= stopAt; ring++) {
      for (let i = -ring; i <= ring; i++)
        for (let j = -ring; j <= ring; j++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
          const list = this.grid.get(`${cx + i},${cz + j}`);
          if (!list) continue;
          for (const k of list) {
            const c = this.samples[k];
            const d = (c.x - x) ** 2 + (c.z - z) ** 2;
            if (d < bestD) { bestD = d; best = k; }
          }
        }
      if (best >= 0 && stopAt === 12) stopAt = Math.min(12, ring + 1);
    }
    if (best < 0) {
      // Very far from the river: brute force over every 10th sample.
      for (let k = 0; k < this.samples.length; k += 10) {
        const c = this.samples[k];
        const d = (c.x - x) ** 2 + (c.z - z) ** 2;
        if (d < bestD) { bestD = d; best = k; }
      }
    }
    // Refine on the neighbouring segments.
    let s = this.samples[best].s;
    for (const k of [best - 1, best]) {
      if (k < 0 || k + 1 >= this.samples.length) continue;
      const a = this.samples[k], b = this.samples[k + 1];
      const ex = b.x - a.x, ez = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
      const px = a.x + ex * t, pz = a.z + ez * t;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d <= bestD + 1e-9) { bestD = d; s = a.s + (b.s - a.s) * t; }
    }
    const c = this.at(s);
    const n = -(x - c.x) * Math.cos(c.theta) + (z - c.z) * Math.sin(c.theta);
    return { s, n, eta: n / (c.width / 2), sample: c };
  }

  /** Bend strength in [-1, 1]: + = turning toward the +n (left) bank, which is then the inner bank. */
  bendAt(c: CourseSample): number {
    return Math.max(-1, Math.min(1, c.kappa * FULL_BEND_RADIUS));
  }

  /**
   * Water depth (m) at a lateral position, from the cross-section model: a thalweg (deepest line)
   * pushed toward the outer bank, a steep cut bank outside, and a gently sloping point bar inside
   * that breaks the surface as a sandbar in tight bends. Negative = dry ground.
   */
  depthAtEta(c: CourseSample, eta: number): number {
    const b = this.bendAt(c);
    const thal = -0.55 * b; // thalweg shifts to the outside of the bend
    const dmax = 3.0 + 1.8 * Math.abs(b);
    const toLeft = eta >= thal;
    // Normalised distance from the thalweg to the bank on this side (0 at the thalweg, 1 at the bank).
    const t = toLeft ? (eta - thal) / (1 - thal) : (thal - eta) / (1 + thal);
    const inner = (b > 0 && toLeft) || (b < 0 && !toLeft);
    const p = inner ? 1.25 : 3.5; // gentle point bar inside, steep cut bank outside
    let d = dmax * (1 - Math.pow(Math.min(Math.max(t, 0), 1.6), p));
    if (inner) d -= 1.6 * Math.abs(b) * smoothstep(0.45, 1.0, t); // the sandbar
    if (t > 1) d -= (t - 1) * 8; // beyond the bank: dry land
    return d;
  }

  /** Water depth (m) at a world point (negative on dry land). Includes obstacles. */
  depthAt(x: number, z: number, p = this.project(x, z)): number {
    let d = this.depthAtEta(p.sample, p.eta);
    // Small bed variation so long straights are not glassy-uniform.
    d += 0.35 * (fbm(this.bankNoise, x * 0.03, z * 0.03, 2) - 0.5);
    for (const o of this.obstacles) {
      const r = Math.hypot(x - o.x, z - o.z);
      if (r < o.r * 1.4) d = Math.min(d, -0.3 + (r / o.r) * 0.5);
    }
    return d;
  }

  /**
   * Surface current (m/s, world XZ) at a point. It follows the channel direction, scaled by the
   * square root of relative depth: fast over the deep outer channel, slack over the inner bar and
   * near the banks. Eddies behind obstacles run gently backwards.
   */
  flowAt(x: number, z: number, p = this.project(x, z)): { x: number; z: number } {
    const c = p.sample;
    const d = this.depthAt(x, z, p);
    if (d <= 0) return { x: 0, z: 0 };
    const dmax = 3.0 + 1.8 * Math.abs(this.bendAt(c));
    let u = c.speed * 1.2 * Math.sqrt(Math.min(1, d / dmax));
    // Bank friction: slower in the outer metre or two.
    u *= smoothstep(1.0, 0.82, Math.abs(p.eta));
    let fx = Math.sin(c.theta) * u, fz = Math.cos(c.theta) * u;
    // A little secondary flow toward the outer bank in bends (makes the current "carry" you outward).
    const b = this.bendAt(c);
    const out = -Math.sign(b) * 0.12 * Math.abs(b) * u;
    fx += -Math.cos(c.theta) * out;
    fz += Math.sin(c.theta) * out;
    for (const o of this.obstacles) {
      // Eddy: a teardrop of slack, back-flowing water trailing downstream of the obstacle.
      const rx = x - o.x, rz = z - o.z;
      const along = rx * o.dx + rz * o.dz;
      const across = -rx * o.dz + rz * o.dx;
      const len = o.r * 6, half = o.r * 1.6;
      if (along > 0 && along < len && Math.abs(across) < half) {
        const k = (1 - along / len) * (1 - (Math.abs(across) / half) ** 2);
        const back = Math.hypot(fx, fz) * 0.45;
        fx = fx * (1 - k) - o.dx * back * k;
        fz = fz * (1 - k) - o.dz * back * k;
      }
    }
    return { x: fx, z: fz };
  }

  /** Scatter rocks and fallen-tree snags near the banks, each with an eddy behind it. */
  private placeObstacles(rng: Rng) {
    for (let s = 60; s < this.length - 40; s += rng.range(55, 110)) {
      const c = this.at(s);
      const side = rng.chance(0.5) ? 1 : -1;
      const eta = side * rng.range(0.62, 0.82);
      const n = (eta * c.width) / 2;
      const p = this.pointAt(s, n);
      const kind: Obstacle['kind'] = rng.chance(0.55) ? 'snag' : 'rock';
      this.obstacles.push({ kind, x: p.x, z: p.z, r: kind === 'rock' ? rng.range(1.2, 2.2) : rng.range(1.0, 1.6), dx: Math.sin(c.theta), dz: Math.cos(c.theta) });
    }
  }

  /** Ground height for the terrain at a world point (river bed below 0, banks and forest floor above). */
  groundAt(x: number, z: number, hills: (x: number, z: number) => number): number {
    const p = this.project(x, z);
    const half = p.sample.width / 2;
    const off = Math.abs(p.n) - half; // metres beyond the waterline (negative = in the channel)
    if (off < 0) return -this.depthAt(x, z, p);
    // The bank: steeper on the outside of bends (cut bank), lower and sandy on the inside.
    const b = this.bendAt(p.sample);
    const inner = (b > 0 && p.n > 0) || (b < 0 && p.n < 0);
    const rise = inner ? 1.4 : 2.8;
    const reach = inner ? 9 : 4;
    // From just below the waterline (so the shore meets the water cleanly) up to the forest floor.
    const shore = -0.15 + rise * smoothstep(0, reach, off);
    return shore + smoothstep(reach, reach + 60, off) * hills(x, z);
  }
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
