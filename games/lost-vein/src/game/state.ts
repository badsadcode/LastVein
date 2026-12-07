// The mutable game state. This is exactly what gets saved: plain JSON, stable IDs only.

import { ITEMS } from '../content/items';
import { LOCATIONS } from '../content/locations';

export const SAVE_VERSION = 1;

export type Reading = 'unknown' | 'barren' | 'trace' | 'fair' | 'rich';

export interface NoteEntry {
  day: number;
  hour: number;
  text: string;
  kind: 'journal' | 'rumor' | 'clue' | 'find' | 'event';
}

export interface Stats {
  goldValueSold: number;
  dwtFound: number;
  nuggetsFound: number;
  oreLbs: number;
  milesTravelled: number;
  encounters: number;
  fishCaught: number;
  gameHunted: number;
  nightsCamped: number;
  timesRescued: number;
  locationsVisited: number;
  biggestPan: number;
}

export interface GameState {
  version: number;
  seed: number;
  createdAt: number;
  day: number; // 1-based
  hour: number; // 0..24
  locationId: string;
  money: number;
  health: number; // 0..100
  hunger: number; // satiety 0..100
  thirst: number; // hydration 0..100
  energy: number; // 0..100
  mule: { name: string; condition: number; fed: number; watered: number; present: boolean };
  inventory: Record<string, number>;
  /** Minutes of light left in the pint currently burning in the lantern. */
  lanternMinutes: number;
  /** Map knowledge. */
  known: Record<string, boolean>;
  visits: Record<string, number>;
  /** Units remaining per deposit (keyed by stable deposit id). Absent = untouched (use generated capacity). */
  depleted: Record<string, number>;
  readings: Record<string, Reading>;
  /** One-off things collected in scenes (relics, journal pages), by stable id. */
  collected: Record<string, boolean>;
  notebook: NoteEntry[];
  clues: string[]; // clue ids found, in order
  marks: Record<string, 'none' | 'suspect' | 'ruled_out'>;
  flags: Record<string, boolean | number | string>;
  stats: Stats;
  won: boolean;
  wonDay?: number;
  autoConsume: boolean;
}

export const START_LOCATION = 'copper_hollow';

export function newGame(seed: number): GameState {
  const known: Record<string, boolean> = {};
  for (const l of LOCATIONS) if (l.visibility === 'known') known[l.id] = true;
  return {
    version: SAVE_VERSION,
    seed: seed >>> 0,
    createdAt: Date.now(),
    day: 1,
    hour: 8,
    locationId: START_LOCATION,
    money: 40,
    health: 100,
    hunger: 85,
    thirst: 90,
    energy: 95,
    mule: { name: 'Biscuit', condition: 90, fed: 80, watered: 80, present: true },
    inventory: { ration: 3, feed: 2, water: 2, pan: 1, pick: 1, oil: 1, bait: 0 },
    lanternMinutes: 0,
    known,
    visits: { [START_LOCATION]: 1 },
    depleted: {},
    readings: {},
    collected: {},
    notebook: [],
    clues: [],
    marks: {},
    flags: {},
    stats: {
      goldValueSold: 0, dwtFound: 0, nuggetsFound: 0, oreLbs: 0, milesTravelled: 0, encounters: 0,
      fishCaught: 0, gameHunted: 0, nightsCamped: 0, timesRescued: 0, locationsVisited: 1, biggestPan: 0,
    },
    won: false,
    autoConsume: true,
  };
}

// ---------- Inventory helpers ----------

export const has = (s: GameState, id: string, n = 1) => (s.inventory[id] ?? 0) >= n;
export const count = (s: GameState, id: string) => s.inventory[id] ?? 0;

export function addItem(s: GameState, id: string, n: number): void {
  if (!ITEMS[id]) throw new Error(`Unknown item ${id}`);
  const v = (s.inventory[id] ?? 0) + n;
  s.inventory[id] = Math.max(0, Math.round(v * 1000) / 1000);
  if (ITEMS[id].unique) s.inventory[id] = Math.min(1, s.inventory[id]);
}

export function removeItem(s: GameState, id: string, n: number): boolean {
  if ((s.inventory[id] ?? 0) < n - 1e-9) return false;
  addItem(s, id, -n);
  return true;
}

/** Water capacity in gallons. */
export function waterCapacity(s: GameState): number {
  let cap = 3; // two canteens and a water bag
  if (has(s, 'canteen')) cap += 2;
  if (has(s, 'barrels') && s.mule.present) cap += 6;
  return cap;
}

/** Total pack weight in pounds. */
export function packWeight(s: GameState): number {
  let w = 0;
  for (const [id, n] of Object.entries(s.inventory)) w += (ITEMS[id]?.weight ?? 0) * n;
  return Math.round(w * 10) / 10;
}

/** Carrying capacity: what you can carry plus what the mule can. */
export function packCapacity(s: GameState): number {
  let cap = 45;
  if (s.mule.present) cap += s.mule.condition > 30 ? 160 : 90;
  return cap;
}

export function isDaylight(hour: number): boolean {
  return hour >= 6 && hour < 19;
}

export function timeLabel(s: { day: number; hour: number }): string {
  const h = Math.floor(s.hour);
  const m = Math.floor((s.hour - h) * 60);
  const ampm = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `Day ${s.day}, ${h12}:${m.toString().padStart(2, '0')} ${ampm}`;
}

/** Calendar date for flavour: the adventure begins on 14 April 1896. */
export function dateLabel(day: number): string {
  const d = new Date(Date.UTC(1896, 3, 13 + day));
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function note(s: GameState, text: string, kind: NoteEntry['kind'] = 'event'): void {
  s.notebook.push({ day: s.day, hour: s.hour, text, kind });
}

export function discover(s: GameState, id: string): boolean {
  if (s.known[id]) return false;
  s.known[id] = true;
  return true;
}
