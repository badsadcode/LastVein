// The land around the river: ground height everywhere (with the forest landing shaped for work),
// and the landing's layout: the stand of trees, the mud chute down to the water, the raft bay
// behind its vine boom, and where the canoe is drawn up.

import { Rng, fbm, makeNoise2D } from '../../../../shared/rng';
import type { RiverCourse } from '../river/course';
import { smoothstep } from '../river/course';
import { type SpeciesId, type StandTree } from './timber';

export interface Landing {
  /** The bank point at the chute and the directions inland and downstream. */
  bank: { x: number; z: number };
  inland: { x: number; z: number };
  along: { x: number; z: number };
  side: 1 | -1;
  s: number;
  chute: { length: number; halfWidth: number };
  bay: { x: number; z: number; r: number };
  canoe: { x: number; z: number; yaw: number };
  /** Where the hero steps ashore. */
  spawn: { x: number; z: number };
  /** A pile of skids (rollers) to lay under logs. */
  skidPile: { x: number; z: number };
  trees: StandTree[];
  /** How far inland and along the bank the forest is open enough to work. */
  clearing: { reach: number; halfLen: number };
}

export const MUD = 0.12;
export const CHUTE_MUD = 0.015;

export class Valley {
  readonly landing: Landing;
  private hills: (x: number, z: number) => number;

  constructor(readonly course: RiverCourse) {
    const noise = makeNoise2D(course.seed ^ 0x7a11);
    this.hills = (x, z) => 2.5 + 9 * fbm(noise, x * 0.006, z * 0.006, 3);
    this.landing = this.layout();
  }

  /** Landing-local coordinates: u metres inland from the bank, v metres downstream. */
  local(x: number, z: number): { u: number; v: number } {
    const L = this.landing;
    const dx = x - L.bank.x, dz = z - L.bank.z;
    return { u: dx * L.inland.x + dz * L.inland.z, v: dx * L.along.x + dz * L.along.z };
  }

  world(u: number, v: number): { x: number; z: number } {
    const L = this.landing;
    return { x: L.bank.x + L.inland.x * u + L.along.x * v, z: L.bank.z + L.inland.z * u + L.along.z * v };
  }

  /** Ground height: the natural valley, with the chute carved as a straight muddy ramp into the water. */
  groundAt(x: number, z: number): number {
    const natural = this.course.groundAt(x, z, this.hills);
    if (!this.landing) return natural;
    const { u, v } = this.local(x, z);
    const C = this.landing.chute;
    if (u < -6 || u > C.length + 4 || Math.abs(v) > C.halfWidth + 3) return natural;
    const top = this.natural(C.length);
    const ramp = -0.9 + (top + 0.9) * Math.max(0, Math.min(1, (u + 4) / (C.length + 4)));
    const k = smoothstep(C.halfWidth + 2.5, C.halfWidth, Math.abs(v)) * smoothstep(C.length + 4, C.length, u);
    return natural + (Math.min(ramp, natural + 0.2) - natural) * k;
  }

  /** Rolling resistance of the ground for a log: slick in the chute, sticky mud elsewhere. */
  frictionAt(x: number, z: number): number {
    const { u, v } = this.local(x, z);
    const C = this.landing.chute;
    return u > -6 && u < C.length + 1 && Math.abs(v) < C.halfWidth ? CHUTE_MUD : MUD;
  }

  /** Inside the worked-open forest at the landing (no jungle, no canopy roof). */
  inClearing(x: number, z: number, margin = 0): boolean {
    const { u, v } = this.local(x, z);
    const c = this.landing.clearing;
    return u > -40 && u < c.reach + margin && Math.abs(v) < c.halfLen + margin;
  }

  private natural(u: number): number {
    const L = this.landing;
    return this.course.groundAt(L.bank.x + L.inland.x * u, L.bank.z + L.inland.z * u, this.hills);
  }

  private layout(): Landing {
    const course = this.course;
    const l = course.landmarks.find((m) => m.id === 'forest')!;
    const c = course.at(l.s);
    const side = l.side;
    const bank = course.pointAt(l.s, side * (c.width / 2));
    const inland = { x: -Math.cos(c.theta) * side, z: Math.sin(c.theta) * side };
    const along = { x: Math.sin(c.theta), z: Math.cos(c.theta) };
    const at = (u: number, v: number) => ({ x: bank.x + inland.x * u + along.x * v, z: bank.z + inland.z * u + along.z * v });
    const rng = new Rng(course.seed ^ 0x7ee);
    const kinds: SpeciesId[] = rng.shuffle(['mahogany', 'mahogany', 'iroko', 'iroko', 'obeche', 'obeche', 'ebony']);
    const trees: StandTree[] = [];
    const spots: { u: number; v: number }[] = [];
    for (let tries = 0; trees.length < kinds.length && tries < 2000; tries++) {
      const u = rng.range(9, 40), v = rng.range(-30, 30);
      if (Math.abs(v) < 7 && u < 26) continue; // keep the chute and its top clear
      if (u < 14 && v < -10 && v > -24) continue; // and the canoe's landing path
      if (spots.some((p) => Math.hypot(p.u - u, p.v - v) < 8)) continue;
      spots.push({ u, v });
      const sp = kinds[trees.length];
      const p = at(u, v);
      const height = sp === 'ebony' ? rng.range(14, 18) : sp === 'obeche' ? rng.range(20, 26) : rng.range(22, 29);
      const r = sp === 'ebony' ? rng.range(0.28, 0.34) : rng.range(0.36, 0.5);
      trees.push({ id: trees.length, species: sp, x: p.x, z: p.z, height, r, bole: Math.round(height * 0.6) });
    }
    return {
      bank, inland, along, side, s: l.s,
      chute: { length: 22, halfWidth: 2.2 },
      bay: { ...at(-7, 0), r: 12 },
      canoe: { ...at(-1.2, -17), yaw: Math.atan2(along.x, along.z) },
      spawn: at(3, -14),
      skidPile: at(20, 5.5),
      trees,
      clearing: { reach: 46, halfLen: 38 },
    };
  }
}
