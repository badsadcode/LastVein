// Trees and timber: the species you can fell, and how felling works.
//
// Felling follows the real technique: cut a notch on the side you want the tree to fall, then cut
// from the back. Each axe stroke is timed (strike at the top of the swing for a clean, deep cut).
// The tree falls toward the notch; a back cut made off to one side skews the fall that way.

export type SpeciesId = 'mahogany' | 'iroko' | 'obeche' | 'ebony';

export interface Species {
  id: SpeciesId;
  name: string;
  /** Wood density (kg/m³). Above 1000 it sinks. */
  density: number;
  /** Value per cubic metre (cowries). */
  value: number;
  /** Counts as a hardwood beam for building. */
  hardwood: boolean;
  bark: [number, number, number];
  wood: [number, number, number];
  leaf: [number, number, number];
  note: string;
}

export const SPECIES: Record<SpeciesId, Species> = {
  mahogany: {
    id: 'mahogany', name: 'African mahogany', density: 560, value: 10, hardwood: true,
    bark: [0.42, 0.3, 0.24], wood: [0.66, 0.36, 0.24], leaf: [0.2, 0.36, 0.12],
    note: 'Red, strong and straight-grained. Prized for beams and canoes. Floats.',
  },
  iroko: {
    id: 'iroko', name: 'Iroko', density: 650, value: 9, hardwood: true,
    bark: [0.5, 0.47, 0.42], wood: [0.72, 0.56, 0.3], leaf: [0.24, 0.4, 0.14],
    note: 'Golden, heavy and rot-proof: the elders\' favourite for house posts. Floats, but sits low.',
  },
  obeche: {
    id: 'obeche', name: 'Obeche', density: 380, value: 4, hardwood: false,
    bark: [0.62, 0.6, 0.52], wood: [0.88, 0.82, 0.64], leaf: [0.28, 0.44, 0.16],
    note: 'Pale and light as cork. Too soft for beams, but it floats high and carries a raft.',
  },
  ebony: {
    id: 'ebony', name: 'Ebony', density: 1100, value: 25, hardwood: true,
    bark: [0.2, 0.18, 0.16], wood: [0.12, 0.09, 0.08], leaf: [0.14, 0.28, 0.1],
    note: 'Black heartwood, worth a fortune. Heavier than water: it sinks, so it cannot be floated home.',
  },
};

export interface StandTree {
  id: number;
  species: SpeciesId;
  x: number;
  z: number;
  /** Total height (m). */
  height: number;
  /** Trunk radius at chest height (m). */
  r: number;
  /** Length of clear, branch-free trunk: the usable timber (m). */
  bole: number;
}

/** Volume of a log (m³). */
export function logVolume(len: number, r: number): number {
  return Math.PI * r * r * len;
}

// ---------------------------------------------------------------- the swing

/** Seconds for one full swing cycle of the axe meter. */
export const SWING_PERIOD = 1.1;

/**
 * How clean a stroke is, from the swing phase at the moment of the click (0..1, top of the swing at
 * 0.5). With assist on, every stroke counts as at least "good".
 */
export function swingQuality(phase: number, assist = false): number {
  const d = Math.abs((((phase % 1) + 1) % 1) - 0.5);
  const q = d < 0.07 ? 1 : d < 0.18 ? 0.65 : 0.35;
  return assist ? Math.max(q, 0.65) : q;
}

// ---------------------------------------------------------------- felling

export type ChopResult = 'notch' | 'notchDone' | 'back' | 'fall' | 'finishNotch' | 'wrongSide';

const NOTCH_PER_STROKE = 0.36;
const BACK_PER_STROKE = 0.22;
const NOTCH_SIDE = 0.8; // rad: how far round the trunk still counts as the notch side
const BACK_SIDE = 1.3; // rad: how far from directly opposite still counts as the back

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Felling {
  /** Direction (yaw from the trunk) of the notch, i.e. where the tree will fall. */
  notchAngle: number | null = null;
  notchDepth = 0;
  backDepth = 0;
  /** Depth-weighted mean direction the back cut was made from. */
  private backSum = 0;
  /** Set when the tree goes over: its fall direction. */
  fallAngle: number | null = null;

  constructor(readonly tree: StandTree) {}

  get notchDone(): boolean {
    return this.notchDepth >= 1;
  }

  get backAngle(): number | null {
    return this.backDepth > 0 ? this.backSum / this.backDepth : null;
  }

  /**
   * One axe stroke from a player standing in direction `from` (yaw from the trunk to the player),
   * with a stroke quality from swingQuality.
   */
  chop(from: number, quality: number): ChopResult {
    if (this.fallAngle !== null) return 'wrongSide';
    if (this.notchAngle === null) this.notchAngle = from; // the first cut decides the notch side
    const toNotch = Math.abs(angleDiff(from, this.notchAngle));
    if (!this.notchDone) {
      if (toNotch > NOTCH_SIDE) return 'finishNotch';
      this.notchDepth = Math.min(1, this.notchDepth + quality * NOTCH_PER_STROKE);
      return this.notchDone ? 'notchDone' : 'notch';
    }
    const opposite = this.notchAngle + Math.PI;
    const off = angleDiff(from, opposite);
    if (Math.abs(off) > BACK_SIDE) return 'wrongSide';
    const add = quality * BACK_PER_STROKE;
    // Accumulate the side relative to the opposite point, so the mean never wraps around.
    this.backSum += (opposite + off) * add;
    this.backDepth += add;
    if (this.backDepth >= 1) {
      // A back cut made off to one side swings the fall the other way round the hinge.
      const skew = Math.max(-0.8, Math.min(0.8, angleDiff(this.backAngle!, opposite) * 0.5));
      this.fallAngle = this.notchAngle - skew;
      return 'fall';
    }
    return 'back';
  }
}

/**
 * A falling tree pivoting on its hinge, like a rod tipping over: θ'' = (3g / 2H)·sin θ.
 * Slow at first, then fast, ending with a thump.
 */
export class FallAnim {
  theta = 0.03;
  private w = 0;
  done = false;
  constructor(private height: number) {}
  step(dt: number): boolean {
    if (this.done) return true;
    this.w += ((3 * 9.81) / (2 * this.height)) * Math.sin(this.theta) * dt;
    this.theta += this.w * dt;
    if (this.theta >= Math.PI / 2 - 0.02) {
      this.theta = Math.PI / 2 - 0.02;
      this.done = true;
    }
    return this.done;
  }
}
