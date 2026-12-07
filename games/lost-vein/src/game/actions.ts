// Work actions and the economy. Minigames produce a "technique" score; these functions
// turn it into results using the seeded deposits, and record depletion in the state.

import { clamp } from '../core/events';
import { Rng, subRng } from '../../../../shared/rng';
import { ITEMS } from '../content/items';
import { LOCATION_BY_ID } from '../content/locations';
import { addItem, count, has, note, removeItem, type GameState, type Reading } from './state';
import { passTime, type TickResult } from './sim';
import type { Grade, Outcrop, PlacerBar, Seam } from './world';
import { remaining } from './world';

// ---------- Prices ----------

/** Modest, deterministic price drift: weekly for gold, daily for goods. */
export function priceFactor(s: GameState, kind: 'buy' | 'gold' | 'goods'): number {
  const week = Math.floor((s.day - 1) / 7);
  if (kind === 'gold') return 0.92 + subRng(s.seed, `gold:${week}`).next() * 0.16;
  const r = subRng(s.seed, `${kind}:${s.day}`).next();
  return kind === 'buy' ? 0.95 + r * 0.12 : 0.9 + r * 0.15;
}

export function buyPrice(s: GameState, id: string): number {
  return Math.round(ITEMS[id].price * priceFactor(s, 'buy') * 100) / 100;
}

export function sellPrice(s: GameState, id: string): number {
  const def = ITEMS[id];
  const f = def.soldTo === 'assay' ? priceFactor(s, 'gold') : priceFactor(s, 'goods');
  return Math.round(def.sellValue * f * 100) / 100;
}

export function buy(s: GameState, id: string, qty: number): string | null {
  const def = ITEMS[id];
  if (def.unique && has(s, id)) return `You already own a ${def.name.toLowerCase()}.`;
  if (def.unique) qty = 1;
  const cost = Math.round(buyPrice(s, id) * qty * 100) / 100;
  if (cost > s.money + 1e-9) return 'You cannot afford that.';
  s.money = Math.round((s.money - cost) * 100) / 100;
  addItem(s, id, qty);
  return null;
}

export function sell(s: GameState, id: string, qty: number): { earned: number } | string {
  if (count(s, id) < qty - 1e-9) return 'You do not have that many.';
  const earned = Math.round(sellPrice(s, id) * qty * 100) / 100;
  removeItem(s, id, qty);
  s.money = Math.round((s.money + earned) * 100) / 100;
  if (ITEMS[id].soldTo === 'assay') s.stats.goldValueSold += earned;
  return { earned };
}

/** Sell every mineral the assay office buys. */
export function sellAllGold(s: GameState): { earned: number; lines: string[] } {
  let earned = 0;
  const lines: string[] = [];
  for (const id of ['dust', 'nugget', 'ore', 'richore', 'specimen', 'silver']) {
    const n = count(s, id);
    if (n <= 0) continue;
    const r = sell(s, id, n);
    if (typeof r !== 'string') {
      earned += r.earned;
      lines.push(`${fmtQty(id, n)} ${ITEMS[id].name}: $${r.earned.toFixed(2)}`);
    }
  }
  return { earned: Math.round(earned * 100) / 100, lines };
}

export function fmtQty(id: string, n: number): string {
  return id === 'dust' ? n.toFixed(1) : String(Math.round(n * 10) / 10);
}

// ---------- Panning ----------

export interface PanResult extends TickResult {
  dwt: number;
  nuggets: number;
  exhausted: boolean;
  text: string;
}

/**
 * Wash gravel from a bar. technique 0..1 from the minigame (auto = 0.7).
 * mode 'rocker' processes three pans of gravel at once with good recovery.
 */
export function panGravel(s: GameState, bar: PlacerBar, technique: number, mode: 'pan' | 'auto' | 'rocker', rng: Rng): PanResult {
  const left = remaining(s, bar.id, bar.capacity);
  const units = mode === 'rocker' ? Math.min(3, left) : Math.min(1, left);
  const hours = mode === 'pan' ? 0.33 : mode === 'auto' ? 0.5 : 1;
  const tick = passTime(s, hours, 'work');
  if (left <= 0) {
    return { ...tick, dwt: 0, nuggets: 0, exhausted: true, text: 'This bar is worked out. Only barren sand remains.' };
  }
  let tech = mode === 'rocker' ? 0.9 : clamp(technique, 0, 1.15);
  if (bar.dry) {
    // Dry washing: winnowing in the wind. Worse recovery unless you carry water to it.
    if (count(s, 'water') >= 0.25 && mode !== 'rocker') {
      removeItem(s, 'water', 0.25);
    } else tech *= 0.6;
  }
  let dwt = 0;
  let nuggets = 0;
  for (let i = 0; i < units; i++) {
    const luck = rng.range(0.4, 1.6);
    dwt += bar.richness * tech * luck;
    if (rng.chance(bar.nuggetChance * (0.5 + tech))) nuggets++;
  }
  dwt = Math.round(dwt * 10) / 10;
  s.depleted[bar.id] = left - units;
  // Prospecting knowledge improves as you work a bar.
  s.readings[bar.id] = barReading(bar);
  if (dwt > 0) addItem(s, 'dust', dwt);
  if (nuggets) addItem(s, 'nugget', nuggets);
  s.stats.dwtFound += dwt;
  s.stats.nuggetsFound += nuggets;
  s.stats.biggestPan = Math.max(s.stats.biggestPan, dwt);
  const exhausted = left - units <= 0;
  let text: string;
  if (dwt <= 0.05 && !nuggets) text = 'Nothing but black sand.';
  else if (dwt < 0.5) text = `A few specks of colour: ${dwt.toFixed(1)} dwt.`;
  else if (dwt < 2) text = `Good colour in the pan: ${dwt.toFixed(1)} dwt.`;
  else text = `A rich pan! ${dwt.toFixed(1)} dwt of gold.`;
  if (nuggets) text += nuggets === 1 ? ' And a nugget the size of a pea!' : ` And ${nuggets} nuggets!`;
  if (exhausted) text += ' That was the last of the pay gravel in this bar.';
  return { ...tick, dwt, nuggets, exhausted, text };
}

export function barReading(bar: PlacerBar): Reading {
  return bar.richness < 0.7 ? 'trace' : bar.richness < 1.8 ? 'fair' : 'rich';
}

// ---------- Prospecting ----------

export interface ProspectResult extends TickResult {
  reading: Reading;
  text: string;
}

const READ_TEXT: Record<Reading, string> = {
  unknown: 'You cannot tell.',
  barren: 'Barren country rock. Nothing worth your time.',
  trace: 'Traces of iron staining and a speck or two. Poor.',
  fair: 'Rusty quartz with visible specks. Worth working.',
  rich: 'Honeycombed quartz with gold you can see without a lens. Rich!',
};

/** Read an outcrop. Without a hammer, fair and rich look alike ("promising"). */
export function prospectOutcrop(s: GameState, o: Outcrop): ProspectResult {
  const tick = passTime(s, has(s, 'hammer') ? 0.25 : 0.4, 'work');
  const left = remaining(s, o.id, o.capacity);
  let reading: Reading = left <= 0 ? 'barren' : o.grade;
  if (!has(s, 'hammer') && (reading === 'rich')) reading = 'fair';
  s.readings[o.id] = reading;
  let text = READ_TEXT[reading];
  if (!has(s, 'hammer') && o.grade !== 'barren' && left > 0) text += ' (A prospector\'s hammer would tell you more.)';
  if (left <= 0) text = 'You have already broken out everything worth taking here.';
  return { ...tick, reading, text };
}

/** Read a gravel bar's richness before panning. */
export function prospectBar(s: GameState, bar: PlacerBar): ProspectResult {
  const tick = passTime(s, 0.25, 'work');
  const left = remaining(s, bar.id, bar.capacity);
  const reading: Reading = left <= 0 ? 'barren' : barReading(bar);
  s.readings[bar.id] = reading;
  let text = reading === 'barren' ? 'This bar has been worked out.'
    : reading === 'trace' ? 'Thin gravel over bedrock. A little colour, no more.'
      : reading === 'fair' ? 'Black sand and garnets in the gravel. Decent colour likely.'
        : 'Heavy black sand right down on bedrock, the kind gold settles in. This looks rich.';
  if (has(s, 'loupe') && left > 0) text += ` With the loupe you estimate ${bar.richness.toFixed(1)} dwt a pan, enough gravel for about ${left} more pans.`;
  return { ...tick, reading, text };
}

/** Break ore from a surface outcrop with the pick. Each call is one swing (~6 minutes). */
export function breakOutcrop(s: GameState, o: Outcrop, rng: Rng): { text: string; got: string | null; left: number } & TickResult {
  if (!has(s, 'pick') && !has(s, 'steelpick')) return { text: 'You need a pick.', got: null, left: 0, messages: [], defeated: false };
  const tick = passTime(s, has(s, 'steelpick') ? 0.06 : 0.1, 'work');
  const left = remaining(s, o.id, o.capacity);
  if (left <= 0 || o.grade === 'barren' || o.grade === 'trace') {
    if (left > 0 && o.grade === 'trace') s.depleted[o.id] = left - 1;
    return { ...tick, text: o.grade === 'barren' || o.grade === 'trace' ? 'Just country rock. Not worth packing out.' : 'Worked out.', got: null, left: Math.max(0, left - 1) };
  }
  s.depleted[o.id] = left - 1;
  return { ...tick, ...oreFor(s, o.grade === 'rich' ? 'high' : 'mid', rng), left: left - 1 };
}

function oreFor(s: GameState, grade: 'low' | 'mid' | 'high' | 'silver' | 'legend', rng: Rng): { text: string; got: string | null } {
  let got: string | null = null;
  let text = '';
  switch (grade) {
    case 'low':
      if (rng.chance(0.6)) { got = 'ore'; text = 'A chunk of low-grade quartz.'; } else text = 'Barren gangue. You toss it aside.';
      break;
    case 'mid':
      got = rng.chance(0.15) ? 'richore' : 'ore';
      text = got === 'ore' ? 'A pound of gold-bearing quartz.' : 'A streak of rich ore!';
      break;
    case 'high':
      got = rng.chance(0.55) ? 'richore' : 'ore';
      text = got === 'richore' ? 'High-grade! Wire gold glints in the quartz.' : 'Good ore.';
      if (rng.chance(0.04)) { got = 'specimen'; text = 'A crystalline gold specimen! A collector would pay handsomely.'; }
      break;
    case 'silver':
      got = rng.chance(0.85) ? 'silver' : 'richore';
      text = got === 'silver' ? 'Heavy grey galena: silver ore.' : 'A pocket of gold in the silver vein!';
      break;
    case 'legend':
      got = rng.chance(0.75) ? 'richore' : 'specimen';
      text = got === 'specimen' ? 'Rose quartz bristling with wire gold. Unbelievable.' : 'Rose quartz, heavy with gold.';
      break;
  }
  if (got) {
    addItem(s, got, 1);
    if (got !== 'silver') s.stats.oreLbs += 1;
  }
  return { text, got };
}

/** One pick swing at a mine seam. */
export function mineSeam(s: GameState, seam: Seam, rng: Rng): { text: string; got: string | null; left: number; legendFound: boolean } & TickResult {
  const tick = passTime(s, has(s, 'steelpick') ? 0.05 : 0.09, 'work', 0.15);
  const left = remaining(s, seam.id, seam.capacity);
  if (left <= 0) return { ...tick, text: 'The seam pinches out into barren rock.', got: null, left: 0, legendFound: false };
  s.depleted[seam.id] = left - 1;
  let legendFound = false;
  if (seam.grade === 'legend' && !has(s, 'heartstone') && !s.flags.heartstoneTaken) {
    addItem(s, 'heartstone', 1);
    s.flags.heartstoneTaken = true;
    legendFound = true;
    note(s, 'I broke a sample from the Lost Vein: rose quartz threaded with wire gold, just as the old assay ledger described. It must go to the assay office to verify the claim.', 'find');
    return { ...tick, text: 'The rock falls away and the lantern light catches it: rose quartz shot through with wire gold. Thorne\'s vein. You wrap the best piece in your bandana.', got: 'heartstone', left: left - 1, legendFound };
  }
  const r = oreFor(s, seam.grade, rng);
  return { ...tick, ...r, left: left - 1, legendFound };
}

export function seamReading(grade: Grade | Seam['grade']): string {
  switch (grade) {
    case 'low': return 'A thin, rusty quartz stringer.';
    case 'mid': return 'A solid quartz seam with specks of gold.';
    case 'high': return 'A fat quartz vein. You can see gold in it from here.';
    case 'silver': return 'A dark band of galena: silver ore.';
    case 'legend': return 'Rose quartz, glittering in the lamplight.';
    default: return '';
  }
}

// ---------- Fishing & hunting ----------

export function catchFish(s: GameState, quality: number, rng: Rng): string {
  passTime(s, 0.5, 'rest');
  if (quality <= 0) return 'It got away.';
  const n = quality > 0.85 && rng.chance(0.3) ? 2 : 1;
  addItem(s, 'fish', n);
  s.stats.fishCaught += n;
  const kind = rng.pick(['channel catfish', 'roundtail chub', 'desert sucker', 'Gila trout']);
  return n === 2 ? `Two fish! A fine ${kind} and a smaller one.` : `You land a ${kind}.`;
}

export function huntResult(s: GameState, animal: 'hare' | 'pronghorn' | 'bighorn' | 'coyote'): string {
  s.stats.gameHunted++;
  switch (animal) {
    case 'hare': addItem(s, 'meat', 1); return 'A jackrabbit. Supper.';
    case 'pronghorn': addItem(s, 'meat', 3); addItem(s, 'hide', 1); return 'A pronghorn. Meat for days and a hide to sell.';
    case 'bighorn': addItem(s, 'meat', 4); addItem(s, 'hide', 1); return 'A bighorn ram. Heavy meat and a fine hide.';
    case 'coyote': addItem(s, 'hide', 1); return 'A coyote. The store buys pelts.';
  }
}

export function shoot(s: GameState): boolean {
  if (!has(s, 'rifle') || !removeItem(s, 'cartridges', 1)) return false;
  return true;
}

// ---------- Lantern ----------

/** Burn lantern oil for real minutes underground. Returns false when the light goes out. */
export function burnLantern(s: GameState, gameMinutes: number): boolean {
  if (!has(s, 'lantern')) return false;
  s.lanternMinutes -= gameMinutes;
  while (s.lanternMinutes <= 0) {
    if (!removeItem(s, 'oil', 1)) { s.lanternMinutes = 0; return false; }
    s.lanternMinutes += 240;
  }
  return true;
}

export function lanternHoursLeft(s: GameState): number {
  if (!has(s, 'lantern')) return 0;
  return (s.lanternMinutes + count(s, 'oil') * 240) / 60;
}

export function locationName(id: string): string {
  return LOCATION_BY_ID[id]?.name ?? id;
}
