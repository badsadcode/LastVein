// The legend of Elias Thorne's lost vein: a seeded, always-solvable clue chain.
//
// Six unnamed side canyons are candidates. Each has facts: geometric facts derived from
// the map (nearest landmark, bearing from it, near running water) and seeded facts
// (cliff rock, distinctive plants). The seed picks the true canyon, assigns seeded facts
// so that the full clue set identifies it uniquely (and no two clues alone do), then
// distributes the clues across a chain of sources the player can actually reach.

import { subRng } from '../../../../shared/rng';
import { CANDIDATE_IDS, CLUE_LANDMARKS, LOCATION_BY_ID, RIVERS } from '../content/locations';

export type Rock = 'red' | 'black' | 'white';
export type Plant = 'ironwood' | 'saguaro' | 'paloverde' | 'ocotillo';
export type Bearing = 'north' | 'east' | 'south' | 'west';

export interface CandidateFacts {
  id: string;
  landmark: string;
  bearing: Bearing;
  water: boolean;
  rock: Rock;
  plant: Plant;
}

export type ClueKind = 'landmark' | 'bearing' | 'water' | 'rock' | 'plant';

export interface Clue {
  id: string; // stable: `clue:<kind>`
  kind: ClueKind;
  /** The predicate on candidate facts. */
  value: string | boolean;
  /** In-world text as found. */
  text: string;
  /** Short deduction summary for the notebook. */
  summary: string;
}

/** Where a clue is found. */
export type ClueSource =
  | { type: 'npc'; npc: 'ned' }
  | { type: 'assay' }
  | { type: 'page'; page: number; locId: string };

export interface Mystery {
  trueSite: string;
  candidates: CandidateFacts[];
  clues: Clue[];
  /** clue id -> source */
  sources: Record<string, ClueSource>;
  /** Journal pages in chain order (page 1 is always at Thorne's camp). */
  pages: { page: number; locId: string; clueId: string; nextLocId: string | null }[];
}

export const ROCK_TEXT: Record<Rock, string> = { red: 'red sandstone', black: 'black basalt', white: 'pale tuff' };
export const PLANT_TEXT: Record<Plant, string> = { ironwood: 'ironwood trees', saguaro: 'twin saguaros', paloverde: 'palo verde', ocotillo: 'ocotillo' };

function distToRiver(x: number, y: number): number {
  let best = Infinity;
  for (const r of RIVERS) {
    for (let i = 0; i < r.points.length - 1; i++) {
      const [ax, ay] = r.points[i];
      const [bx, by] = r.points[i + 1];
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
  }
  return best;
}

export function geometricFacts(id: string): Pick<CandidateFacts, 'landmark' | 'bearing' | 'water'> {
  const c = LOCATION_BY_ID[id];
  let landmark: string = CLUE_LANDMARKS[0];
  let best = Infinity;
  for (const lm of CLUE_LANDMARKS) {
    const l = LOCATION_BY_ID[lm];
    const d = Math.hypot(l.x - c.x, l.y - c.y);
    if (d < best) { best = d; landmark = lm; }
  }
  const l = LOCATION_BY_ID[landmark];
  const dx = c.x - l.x, dy = c.y - l.y; // y grows south
  const bearing: Bearing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : (dy > 0 ? 'south' : 'north');
  return { landmark, bearing, water: distToRiver(c.x, c.y) < 3.2 };
}

function matches(c: CandidateFacts, clue: Pick<Clue, 'kind' | 'value'>): boolean {
  return (c as any)[clue.kind] === clue.value;
}

function survivors(cands: CandidateFacts[], clues: Pick<Clue, 'kind' | 'value'>[]): CandidateFacts[] {
  return cands.filter((c) => clues.every((cl) => matches(c, cl)));
}

/** Candidates consistent with a set of found clue ids. */
export function consistentCandidates(m: Mystery, clueIds: string[]): string[] {
  const found = m.clues.filter((c) => clueIds.includes(c.id));
  return survivors(m.candidates, found).map((c) => c.id);
}

const KINDS: ClueKind[] = ['landmark', 'bearing', 'water', 'rock', 'plant'];

export function generateMystery(seed: number): Mystery {
  const base = CANDIDATE_IDS.map((id) => ({ id, ...geometricFacts(id) }));
  const rocks: Rock[] = ['red', 'black', 'white'];
  const plants: Plant[] = ['ironwood', 'saguaro', 'paloverde', 'ocotillo'];
  // The true canyon is chosen uniformly; then seeded facts are searched so that all five
  // clues single it out, no single clue does, and ideally no pair of clues does either.
  const trueId = subRng(seed, 'mystery:truth').pick(CANDIDATE_IDS);
  let fallback: CandidateFacts[] | null = null;
  for (let attempt = 0; attempt < 600; attempt++) {
    const r = subRng(seed, `mystery:${attempt}`);
    const candidates: CandidateFacts[] = base.map((b) => ({ ...b, rock: r.pick(rocks), plant: r.pick(plants) }));
    const truth = candidates.find((c) => c.id === trueId)!;
    const n = minCluesNeeded(candidates, truth);
    if (n >= 3 && n <= 5) return assemble(seed, candidates, truth);
    if (n === 2 && !fallback) fallback = candidates;
  }
  if (!fallback) throw new Error(`Mystery generation failed for seed ${seed}`);
  return assemble(seed, fallback, fallback.find((c) => c.id === trueId)!);
}

/** Smallest number of the truth's clues that identifies it uniquely (99 if impossible). */
function minCluesNeeded(cands: CandidateFacts[], truth: CandidateFacts): number {
  const all = KINDS.map((kind) => ({ kind, value: (truth as any)[kind] }));
  let best = 99;
  for (let mask = 1; mask < 1 << all.length; mask++) {
    const subset = all.filter((_, i) => mask & (1 << i));
    if (subset.length < best && survivors(cands, subset).length === 1) best = subset.length;
  }
  return best;
}

function clueText(kind: ClueKind, t: CandidateFacts): { text: string; summary: string } {
  const lmName = LOCATION_BY_ID[t.landmark].name;
  switch (kind) {
    case 'landmark':
      return { text: `From the mouth of my canyon ${lmName} is the nearest thing a man could steer by. I took my bearings off it every morning.`, summary: `The canyon's nearest landmark is ${lmName}.` };
    case 'bearing':
      return { text: `Walk ${t.bearing} from the landmark, not the other way. Every fool in town searches the wrong side.`, summary: `The canyon lies ${t.bearing} of its landmark.` };
    case 'water':
      return t.water
        ? { text: 'At night I could hear running water below the camp. I never went thirsty there.', summary: 'The canyon is within earshot of running water (near the river or creek).' }
        : { text: 'Not a drop of water within a long morning\'s walk. I packed every gallon in on the mule.', summary: 'The canyon is dry: far from the river and the creek.' };
    case 'rock':
      return { text: `The walls are ${ROCK_TEXT[t.rock]}, and the quartz runs through them like veins in a hand.`, summary: `The canyon walls are ${ROCK_TEXT[t.rock]}.` };
    case 'plant':
      return { text: `I marked the place by the ${PLANT_TEXT[t.plant]} at the turn of the wash.`, summary: `Look for ${PLANT_TEXT[t.plant]} in the canyon.` };
  }
}

/** Places a journal page can be hidden (besides Thorne's camp, which always holds page 1). */
const PAGE_SITES = ['adobe_ruins', 'hermit_canyon', 'coldwater_cave', 'black_mesa', 'twin_buttes'];

function assemble(seed: number, candidates: CandidateFacts[], truth: CandidateFacts): Mystery {
  const r = subRng(seed, 'mystery:assemble');
  const clues: Clue[] = KINDS.map((kind) => ({ id: `clue:${kind}`, kind, value: (truth as any)[kind], ...clueText(kind, truth) }));
  // Distribute: Ned (saloon) gives one, the assay office's old survey notes give one,
  // and three journal pages give the rest. Rock goes to the assay office (Thorne's ore samples).
  const order = r.shuffle(KINDS.filter((k) => k !== 'rock'));
  const sources: Record<string, ClueSource> = {};
  sources['clue:rock'] = { type: 'assay' };
  sources[`clue:${order[0]}`] = { type: 'npc', npc: 'ned' };
  const pageSites = ['thorne_camp', ...r.shuffle([...PAGE_SITES]).slice(0, 2)];
  const pages = [1, 2, 3].map((page, i) => ({
    page,
    locId: pageSites[i],
    clueId: `clue:${order[i + 1]}`,
    nextLocId: i < 2 ? pageSites[i + 1] : null,
  }));
  for (const p of pages) sources[p.clueId] = { type: 'page', page: p.page, locId: p.locId };
  return { trueSite: truth.id, candidates, clues, sources, pages };
}

/** Text of a journal page, including the pointer to the next page. */
export function pageText(m: Mystery, page: number): string {
  const p = m.pages.find((pp) => pp.page === page)!;
  const clue = m.clues.find((c) => c.id === p.clueId)!;
  const intro = page === 1
    ? 'April the 2nd, 1871. Struck it at last. Rose quartz, wire gold you can pick out with a knife. I will not write the place plainly: this book has been through too many hands. I have drawn the side canyons I looked at. One of them is mine.'
    : page === 2
      ? 'Second book. They followed me from town again, so I write in pieces and leave the pieces where only a patient man looks.'
      : 'Last of it. My hands are bad and the cough is worse. If you have all my pieces, you have my canyon. Look for my mark cut in the rock beside the adit: a T with a bar under it.';
  const next = p.nextLocId
    ? ` I have left the next part of this account at ${LOCATION_BY_ID[p.nextLocId].name}, where no one will think to look.`
    : '';
  return `${intro}\n\n"${clue.text}"${next}`;
}

/** Text of the old 1871 assay report. */
export function assayNoteText(m: Mystery): string {
  const truth = m.candidates.find((c) => c.id === m.trueSite)!;
  return `Assay ledger, 14 May 1871. Sample brought by E. Thorne: rose quartz, free gold, 2,900 oz per ton (!). Wall rock attached to the specimen: ${ROCK_TEXT[truth.rock]}.`;
}
