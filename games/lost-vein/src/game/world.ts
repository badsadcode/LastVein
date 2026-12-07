// Seeded, static-per-seed world generation: deposits, mine layouts, scene points of interest.
// Nothing here is saved: it is regenerated from the seed. Only *changes* (depletion,
// readings, collected items) live in GameState, keyed by the stable ids produced here.

import { subRng, Rng } from '../../../../shared/rng';
import { LOCATION_BY_ID, LOCATIONS, type LocationDef } from '../content/locations';
import type { GameState, Reading } from './state';

export interface PlacerBar {
  id: string;
  locId: string;
  /** Expected pennyweights per pan with good technique. */
  richness: number;
  nuggetChance: number;
  capacity: number; // pans of pay gravel
  dry: boolean;
  /** 0..1 placement parameter interpreted by the scene builder. */
  t: number;
}

export type Grade = 'barren' | 'trace' | 'fair' | 'rich';

export interface Outcrop {
  id: string;
  locId: string;
  grade: Grade;
  capacity: number; // lbs of breakable ore
  t: number;
}

export type SeamGrade = 'low' | 'mid' | 'high' | 'silver' | 'legend';

export interface Seam {
  id: string;
  mineId: string;
  grade: SeamGrade;
  capacity: number; // lbs
  cell: number; // index into MineLayout.cells
  side: 0 | 1 | 2 | 3; // which wall (N,E,S,W)
}

export interface MineCell {
  x: number;
  z: number;
  /** 0 = sound, 1 = loose rock (rockfall risk), 2 = flooded (slow). */
  hazard: 0 | 1 | 2;
}

export interface MineLayout {
  mineId: string;
  cells: MineCell[];
  seams: Seam[];
  /** Cell indices where wildlife may lurk. */
  critters: number[];
  /** Cell index of a one-off collectible (relic or journal page), or -1. */
  cache: number;
}

export interface LocationContent {
  loc: LocationDef;
  bars: PlacerBar[];
  outcrops: Outcrop[];
  snakes: number; // rattlesnakes in the scene
  game: number; // huntable animals
  relic: boolean; // a relic lies somewhere in the scene
  relicT: number;
}

const BASE_PLACER: Record<string, { rich: number; nug: number; dry: boolean; n: [number, number] }> = {
  cinder_ford: { rich: 0.9, nug: 0.02, dry: false, n: [3, 4] },
  willow_bend: { rich: 1.4, nug: 0.03, dry: false, n: [3, 5] },
  crooked_creek: { rich: 2.4, nug: 0.06, dry: false, n: [3, 4] },
  rattlesnake_wash: { rich: 1.3, nug: 0.1, dry: true, n: [3, 5] },
  chuckwalla_canyon: { rich: 2.0, nug: 0.08, dry: true, n: [2, 4] },
};

const OUTCROP_KINDS = new Set(['canyon', 'mesa', 'landmark', 'flats', 'candidate', 'camp', 'spring', 'ruin', 'wash', 'mine', 'cave']);

/** Generate the per-seed content for one location (deterministic). */
export function locationContent(seed: number, locId: string): LocationContent {
  const loc = LOCATION_BY_ID[locId];
  const r = subRng(seed, `loc:${locId}`);
  const bars: PlacerBar[] = [];
  const base = BASE_PLACER[locId];
  if (base) {
    // One district-wide "hot" placer site, chosen by seed.
    const hot = hotPlacer(seed) === locId;
    const n = r.int(base.n[0], base.n[1]);
    for (let i = 0; i < n; i++) {
      let rich = base.rich * r.range(0.35, 1.6);
      if (hot && i === 0) rich *= r.range(2.5, 3.5);
      bars.push({
        id: `${locId}:bar:${i}`,
        locId,
        richness: Math.round(rich * 100) / 100,
        nuggetChance: base.nug * (hot && i === 0 ? 2 : 1),
        capacity: r.int(10, 22),
        dry: base.dry,
        t: (i + r.range(0.15, 0.85)) / n,
      });
    }
  }
  const outcrops: Outcrop[] = [];
  if (OUTCROP_KINDS.has(loc.kind)) {
    const n = loc.kind === 'mesa' || loc.kind === 'landmark' || loc.kind === 'candidate' ? r.int(3, 4) : r.int(1, 3);
    for (let i = 0; i < n; i++) {
      const roll = r.next();
      const bias = loc.kind === 'mesa' || loc.kind === 'candidate' ? 0.12 : 0;
      const grade: Grade = roll < 0.38 - bias ? 'barren' : roll < 0.68 - bias ? 'trace' : roll < 0.9 - bias / 2 ? 'fair' : 'rich';
      outcrops.push({ id: `${locId}:out:${i}`, locId, grade, capacity: r.int(6, 20), t: (i + r.range(0.2, 0.8)) / n });
    }
  }
  const snakeBase = loc.kind === 'wash' || loc.kind === 'canyon' || loc.kind === 'flats' ? 2 : loc.kind === 'town' ? 0 : 1;
  return {
    loc,
    bars,
    outcrops,
    snakes: r.int(0, snakeBase),
    game: loc.game ? r.int(2, 4) : 0,
    relic: loc.kind !== 'town' && r.chance(0.35),
    relicT: r.next(),
  };
}

export function hotPlacer(seed: number): string {
  return subRng(seed, 'hotplacer').pick(Object.keys(BASE_PLACER));
}

// ---------- Mines ----------

const MINE_PROFILE: Record<string, { grades: [SeamGrade, number][]; seams: [number, number]; length: [number, number]; branches: [number, number]; loose: number }> = {
  widow_maker: { grades: [['low', 5], ['mid', 3], ['high', 0.6]], seams: [4, 6], length: [9, 13], branches: [2, 3], loose: 0.12 },
  lucky_seven: { grades: [['mid', 4], ['high', 2.5], ['low', 1]], seams: [4, 5], length: [10, 14], branches: [2, 3], loose: 0.18 },
  coldwater_cave: { grades: [['silver', 4], ['mid', 2], ['high', 1]], seams: [3, 5], length: [8, 12], branches: [2, 4], loose: 0.08 },
  lost_vein: { grades: [['high', 4], ['mid', 1]], seams: [3, 4], length: [9, 12], branches: [1, 2], loose: 0.15 },
};

export function isMine(locId: string): boolean {
  return !!LOCATION_BY_ID[locId]?.mine;
}

/** Build a mine as a set of grid cells (4 m squares), carved by a branching walk. */
export function mineLayout(seed: number, mineId: string): MineLayout {
  const prof = MINE_PROFILE[mineId];
  if (!prof) throw new Error(`No mine profile for ${mineId}`);
  const r = subRng(seed, `mine:${mineId}`);
  const key = (x: number, z: number) => `${x},${z}`;
  const cells: MineCell[] = [];
  const index = new Map<string, number>();
  const add = (x: number, z: number) => {
    const k = key(x, z);
    if (index.has(k)) return index.get(k)!;
    index.set(k, cells.length);
    cells.push({ x, z, hazard: 0 });
    return cells.length - 1;
  };
  // Entrance at (0,0) heading +z.
  add(0, 0);
  const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
  const walk = (sx: number, sz: number, dir: number, len: number): number[] => {
    const path: number[] = [];
    let x = sx, z = sz, d = dir;
    for (let i = 0; i < len; i++) {
      if (i > 1 && r.chance(0.25)) d = (d + (r.chance(0.5) ? 1 : 3)) % 4;
      if (d === 2 && z <= 2) d = r.chance(0.5) ? 1 : 3; // don't come back out of the portal
      const nx = x + dirs[d][0], nz = z + dirs[d][1];
      if (nz < 1 && !(nx === 0 && nz === 0)) { d = 0; continue; }
      x = nx; z = nz;
      path.push(add(x, z));
    }
    return path;
  };
  const main = walk(0, 0, 0, r.int(prof.length[0], prof.length[1]));
  const deadEnds: number[] = [main[main.length - 1]];
  const branches = r.int(prof.branches[0], prof.branches[1]);
  for (let b = 0; b < branches; b++) {
    const from = cells[main[r.int(2, main.length - 2)]];
    const br = walk(from.x, from.z, r.chance(0.5) ? 1 : 3, r.int(3, 7));
    if (br.length) deadEnds.push(br[br.length - 1]);
  }
  // Hazards (never in the first three cells: the portal stays safe).
  cells.forEach((c, i) => {
    if (i > 3 && r.chance(prof.loose)) c.hazard = 1;
    else if (i > 3 && mineId === 'coldwater_cave' && r.chance(0.12)) c.hazard = 2;
  });
  // Seams: dead ends first, then random walls deeper in.
  const seams: Seam[] = [];
  const nSeams = r.int(prof.seams[0], prof.seams[1]);
  const candidates = [...deadEnds, ...r.shuffle(cells.map((_, i) => i).filter((i) => i > 3 && !deadEnds.includes(i)))];
  const used = new Set<number>();
  for (const cell of candidates) {
    if (seams.length >= nSeams) break;
    if (used.has(cell)) continue;
    used.add(cell);
    const side = openWall(cells, index, cell, r);
    if (side < 0) continue;
    const grade = r.weighted(prof.grades);
    seams.push({ id: `${mineId}:seam:${seams.length}`, mineId, grade, capacity: r.int(14, 34), cell, side: side as 0 | 1 | 2 | 3 });
  }
  if (mineId === 'lost_vein') {
    // The legendary seam sits at the end of the main drift.
    const end = main[main.length - 1];
    const side = Math.max(0, openWall(cells, index, end, r)) as 0 | 1 | 2 | 3;
    const existing = seams.find((s) => s.cell === end);
    if (existing) { existing.grade = 'legend'; existing.capacity = 60; existing.side = side; }
    else seams.push({ id: `${mineId}:seam:legend`, mineId, grade: 'legend', capacity: 60, cell: end, side });
  }
  const critters = cells.map((_, i) => i).filter((i) => i > 4 && r.chance(0.08));
  const cacheCandidates = cells.map((_, i) => i).filter((i) => i > 3 && !used.has(i));
  const cache = cacheCandidates.length && r.chance(0.6) ? r.pick(cacheCandidates) : -1;
  return { mineId, cells, seams, critters, cache };
}

function openWall(cells: MineCell[], index: Map<string, number>, cell: number, r: Rng): number {
  const c = cells[cell];
  const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  const open = dirs.map((d, i) => (index.has(`${c.x + d[0]},${c.z + d[1]}`) ? -1 : i)).filter((i) => i >= 0);
  return open.length ? r.pick(open) : -1;
}

/** Which mine a location leads into. Candidate canyons lead to the lost vein if they are the true site. */
export function mineIdFor(locId: string, trueSite: string): string | null {
  if (locId === trueSite) return 'lost_vein';
  return isMine(locId) ? locId : null;
}

// ---------- Remaining-capacity helpers ----------

export function remaining(s: GameState, id: string, capacity: number): number {
  return s.depleted[id] ?? capacity;
}

export function readingFor(s: GameState, id: string): Reading {
  return s.readings[id] ?? 'unknown';
}

/** Total expected value of everything in the district, for balancing tests. */
export function districtValueEstimate(seed: number): number {
  let v = 0;
  for (const l of LOCATIONS) {
    const c = locationContent(seed, l.id);
    for (const b of c.bars) v += b.richness * b.capacity * 0.95;
    for (const o of c.outcrops) v += o.grade === 'rich' ? o.capacity * 2.5 : o.grade === 'fair' ? o.capacity * 0.6 : 0;
  }
  return Math.round(v);
}
