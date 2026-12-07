// Time, needs, travel, camping and rescue. Pure logic on GameState.

import { clamp } from '../core/events';
import { Rng, subRng } from '../../../../shared/rng';
import { LOCATION_BY_ID, LOCATIONS, neighbours, ROUTE_SPEED, routeLength, type RouteDef } from '../content/locations';
import {
  addItem, count, discover, has, isDaylight, note, packCapacity, packWeight, removeItem, waterCapacity,
  type GameState,
} from './state';

export type Activity = 'travel' | 'work' | 'explore' | 'rest' | 'sleep' | 'town';

const HUNGER: Record<Activity, number> = { travel: 2.8, work: 3, explore: 2.4, rest: 1.6, sleep: 1.1, town: 1.8 };
const THIRST: Record<Activity, number> = { travel: 4.2, work: 4.4, explore: 3.4, rest: 2, sleep: 1, town: 1.5 };
const ENERGY: Record<Activity, number> = { travel: -5, work: -5.5, explore: -3.2, rest: 4, sleep: 12, town: -1.5 };

export interface TickResult {
  messages: string[];
  defeated: boolean;
}

/** Heat multiplier for thirst: hot afternoons in exposed places are the killer. */
function heat(hour: number, exposure: number): number {
  if (!isDaylight(hour)) return 0.45;
  const midday = 1 - Math.abs(hour - 14) / 8; // peaks at 2 pm
  return 0.6 + exposure * (0.5 + 0.6 * Math.max(0, midday));
}

/** Advance time, applying needs. Exposure 0..1 is the site's (or route's) heat. */
export function passTime(s: GameState, hours: number, activity: Activity, exposure?: number): TickResult {
  const res: TickResult = { messages: [], defeated: false };
  const loc = LOCATION_BY_ID[s.locationId];
  const exp = exposure ?? loc?.exposure ?? 0.5;
  let left = hours;
  while (left > 1e-6 && !res.defeated) {
    const dt = Math.min(0.25, left);
    left -= dt;
    stepNeeds(s, dt, activity, exp, res);
    s.hour += dt;
    if (s.hour >= 24) {
      s.hour -= 24;
      s.day += 1;
    }
  }
  return res;
}

function warnOnce(s: GameState, key: string, active: boolean, msg: string, res: TickResult) {
  if (active && !s.flags[key]) {
    s.flags[key] = true;
    res.messages.push(msg);
  } else if (!active && s.flags[key]) {
    s.flags[key] = false;
  }
}

function stepNeeds(s: GameState, dt: number, activity: Activity, exposure: number, res: TickResult) {
  const h = heat(s.hour, exposure);
  s.hunger = clamp(s.hunger - HUNGER[activity] * dt, 0, 100);
  s.thirst = clamp(s.thirst - THIRST[activity] * h * dt, 0, 100);
  const sleepBonus = activity === 'sleep' && has(s, 'bedroll') ? 1.35 : 1;
  s.energy = clamp(s.energy + ENERGY[activity] * sleepBonus * dt, 0, 100);

  if (s.autoConsume) autoConsume(s, res);

  // Health
  let dh = 0;
  if (s.thirst <= 0) dh -= 9;
  if (s.hunger <= 0) dh -= 3;
  if (s.energy <= 0) dh -= 2;
  if (s.flags.poisoned) {
    dh -= 4;
    s.flags.poisonHours = (Number(s.flags.poisonHours) || 0) - dt;
    if (Number(s.flags.poisonHours) <= 0) { s.flags.poisoned = false; res.messages.push('The snakebite swelling is going down.'); }
  }
  const wellFed = s.hunger > 35 && s.thirst > 35;
  if (dh === 0 && wellFed) dh += activity === 'sleep' ? 4 : activity === 'rest' || activity === 'town' ? 2 : 0.4;
  s.health = clamp(s.health + dh * dt, 0, 100);

  // Mule
  if (s.mule.present) {
    const m = s.mule;
    m.fed = clamp(m.fed - (activity === 'travel' ? 3 : 1.4) * dt, 0, 100);
    m.watered = clamp(m.watered - (activity === 'travel' ? 4 : 1.8) * h * dt, 0, 100);
    if (LOCATION_BY_ID[s.locationId]?.water && activity !== 'travel') m.watered = 100;
    if (m.fed < 40 && has(s, 'feed', 1)) { removeItem(s, 'feed', 1); m.fed = clamp(m.fed + 60, 0, 100); }
    if (m.watered < 35 && count(s, 'water') >= 1 && s.thirst > 40) { removeItem(s, 'water', 1); m.watered = clamp(m.watered + 55, 0, 100); }
    if (m.fed < 15 || m.watered < 15) m.condition = clamp(m.condition - 2.5 * dt, 0, 100);
    else if (m.fed > 45 && m.watered > 45) m.condition = clamp(m.condition + (activity === 'sleep' || activity === 'rest' ? 2 : 0.4) * dt, 0, 100);
    warnOnce(s, 'w_mule', m.condition < 35, `${m.name} is weak. Feed and water the mule, or let it rest at a spring or the stable.`, res);
    if (m.condition <= 0) {
      m.present = false;
      m.condition = 20;
      res.messages.push(`${m.name} has had enough and bolted for home. You will find the mule at the Copper Hollow stable, but now you carry everything yourself.`);
      note(s, `${m.name} bolted back to town.`, 'event');
    }
  }

  warnOnce(s, 'w_thirst', s.thirst < 25, s.thirst <= 0 ? 'You are dying of thirst.' : 'Your mouth is dust. You need water soon.', res);
  warnOnce(s, 'w_hunger', s.hunger < 20, 'Your stomach is growling. You need food.', res);
  warnOnce(s, 'w_energy', s.energy < 15, 'You are exhausted. Make camp and sleep.', res);
  warnOnce(s, 'w_health', s.health < 30, 'You are in bad shape. Get to safety.', res);
  if (s.health <= 0) res.defeated = true;
}

function autoConsume(s: GameState, res: TickResult) {
  if (s.thirst < 55 && count(s, 'water') >= 0.5) {
    removeItem(s, 'water', 0.5);
    s.thirst = clamp(s.thirst + 30, 0, 100);
    if (count(s, 'water') < 1 && !s.flags.w_lastwater) { s.flags.w_lastwater = true; res.messages.push('That was nearly the last of your water.'); }
  }
  if (count(s, 'water') >= 1) s.flags.w_lastwater = false;
  if (s.hunger < 45) {
    for (const [id, gain] of [['meat', 45], ['fish', 30], ['ration', 55]] as const) {
      if (has(s, id, 1)) { removeItem(s, id, 1); s.hunger = clamp(s.hunger + gain, 0, 100); break; }
    }
  }
}

/** Manually drink/eat now (used by quick-use buttons). */
export function drink(s: GameState): string {
  if (count(s, 'water') < 0.5) return 'Your canteens are empty.';
  removeItem(s, 'water', 0.5);
  s.thirst = clamp(s.thirst + 30, 0, 100);
  return 'You drink deeply.';
}

export function eat(s: GameState): string {
  for (const [id, gain] of [['meat', 45], ['fish', 30], ['ration', 55]] as const) {
    if (has(s, id, 1)) { removeItem(s, id, 1); s.hunger = clamp(s.hunger + gain, 0, 100); return id === 'ration' ? 'You eat a day\'s rations.' : `You cook and eat the ${id}.`; }
  }
  return 'You have nothing to eat.';
}

export function useMedkit(s: GameState): string {
  if (!removeItem(s, 'bandage', 1)) return 'You have no medical kit.';
  s.health = clamp(s.health + 35, 0, 100);
  if (s.flags.poisoned) { s.flags.poisoned = false; return 'You cut, clean and dress the bite. The poison is drawn.'; }
  return 'You clean and bind your hurts.';
}

// ---------- Travel ----------

export interface Leg {
  from: string;
  to: string;
  route: RouteDef;
  miles: number;
  hours: number;
}

export interface TravelPlan {
  path: string[];
  legs: Leg[];
  miles: number;
  hours: number;
  waterNeeded: number; // gallons, rough estimate (incl. mule)
  foodNeeded: number; // rations
  arriveDay: number;
  arriveHour: number;
  warnings: string[];
}

export function speedFactor(s: GameState): number {
  let f = 1;
  const w = packWeight(s), cap = packCapacity(s);
  if (w > cap) f *= Math.max(0.35, 1 - (w - cap) / cap);
  if (s.energy < 20) f *= 0.8;
  if (s.health < 30) f *= 0.8;
  if (s.mule.present && s.mule.condition < 35) f *= 0.85;
  return f;
}

/** Dijkstra over known locations only. */
export function planRoute(s: GameState, to: string): TravelPlan | null {
  const from = s.locationId;
  if (from === to || !s.known[to]) return null;
  const dist: Record<string, number> = { [from]: 0 };
  const prev: Record<string, { id: string; route: RouteDef } | undefined> = {};
  const open = new Set<string>([from]);
  const sf = speedFactor(s);
  while (open.size) {
    let cur = '';
    let best = Infinity;
    for (const id of open) if (dist[id] < best) { best = dist[id]; cur = id; }
    open.delete(cur);
    if (cur === to) break;
    for (const { to: n, route } of neighbours(cur)) {
      if (!s.known[n]) continue;
      const hrs = routeLength(route) / (ROUTE_SPEED[route.kind] * sf);
      const d = dist[cur] + hrs;
      if (d < (dist[n] ?? Infinity)) {
        dist[n] = d;
        prev[n] = { id: cur, route };
        open.add(n);
      }
    }
  }
  if (dist[to] === undefined) return null;
  const path = [to];
  const legs: Leg[] = [];
  let c = to;
  while (c !== from) {
    const p = prev[c]!;
    const miles = routeLength(p.route);
    legs.unshift({ from: p.id, to: c, route: p.route, miles, hours: miles / (ROUTE_SPEED[p.route.kind] * sf) });
    c = p.id;
    path.unshift(c);
  }
  const hours = legs.reduce((a, l) => a + l.hours, 0);
  const miles = legs.reduce((a, l) => a + l.miles, 0);
  // Estimate consumption by simulating on a copy without auto-consume.
  const sim = structuredClone(s);
  sim.autoConsume = false;
  const t0 = { thirst: sim.thirst, hunger: sim.hunger };
  for (const l of legs) passTime(sim, l.hours, 'travel', routeExposure(l));
  const waterNeeded = Math.max(0, ((t0.thirst - sim.thirst) - Math.max(0, t0.thirst - 55)) / 60) + (s.mule.present ? hours / 8 : 0);
  const foodNeeded = Math.max(0, ((t0.hunger - sim.hunger) - Math.max(0, t0.hunger - 45)) / 55);
  const warnings: string[] = [];
  if (waterNeeded > count(s, 'water') + 0.01) warnings.push('You may not carry enough water for this trip.');
  if (foodNeeded > count(s, 'ration') + count(s, 'meat') + count(s, 'fish') * 0.5) warnings.push('You are short on food for this trip.');
  if (packWeight(s) > packCapacity(s)) warnings.push('You are overloaded: travel is slow.');
  const endHour = s.hour + hours;
  if (endHour > 19.5 || (s.hour < 5 && s.hour + hours > 0)) warnings.push('You will be travelling after dark.');
  if (s.energy - hours * 5 < 10) warnings.push('You will be exhausted before you arrive.');
  return {
    path, legs, miles, hours,
    waterNeeded: Math.round(waterNeeded * 10) / 10,
    foodNeeded: Math.round(foodNeeded * 10) / 10,
    arriveDay: s.day + Math.floor(endHour / 24),
    arriveHour: endHour % 24,
    warnings,
  };
}

export function routeExposure(l: Leg): number {
  const a = LOCATION_BY_ID[l.from].exposure, b = LOCATION_BY_ID[l.to].exposure;
  return (a + b) / 2 + (l.route.kind === 'wash' || l.route.kind === 'rough' ? 0.1 : 0);
}

/** Walk one leg: time passes, the player arrives at the leg's destination. */
export function travelLeg(s: GameState, leg: Leg): TickResult & { discovered: string[] } {
  const night = !isDaylight(s.hour);
  const res = passTime(s, leg.hours * (night ? 1.25 : 1), 'travel', routeExposure(leg));
  s.stats.milesTravelled += leg.miles;
  if (res.defeated) return { ...res, discovered: [] };
  const discovered = arrive(s, leg.to);
  return { ...res, discovered };
}

/** Arrive at a location: refill water if available, reveal neighbours. */
export function arrive(s: GameState, id: string): string[] {
  s.locationId = id;
  s.visits[id] = (s.visits[id] ?? 0) + 1;
  if (s.visits[id] === 1) s.stats.locationsVisited++;
  const loc = LOCATION_BY_ID[id];
  if (loc.water) refillWater(s);
  const found: string[] = [];
  for (const { to } of neighbours(id)) {
    const v = LOCATION_BY_ID[to].visibility;
    if ((v === 'nearby' || v === 'map') && discover(s, to)) found.push(to);
  }
  if (found.length) note(s, `From ${loc.name} you spotted: ${found.map((f) => LOCATION_BY_ID[f].name).join(', ')}.`, 'event');
  return found;
}

export function refillWater(s: GameState): number {
  const cap = waterCapacity(s);
  const before = count(s, 'water');
  if (before < cap) addItem(s, 'water', cap - before);
  if (s.mule.present) s.mule.watered = 100;
  return cap - before;
}

/** Reveal locations the survey map shows. */
export function applySurveyMap(s: GameState): string[] {
  const out: string[] = [];
  for (const l of LOCATIONS) if (l.visibility === 'map' && discover(s, l.id)) out.push(l.id);
  return out;
}

// ---------- Camping ----------

export interface CampResult extends TickResult {
  hours: number;
  event?: string;
}

/** Sleep until dawn (or for at least 6 hours). */
export function camp(s: GameState, rng: Rng): CampResult {
  const loc = LOCATION_BY_ID[s.locationId];
  let hours = s.hour >= 18 ? 24 - s.hour + 6 : s.hour < 6 ? 6 - s.hour : 8;
  hours = clamp(hours, 6, 12);
  const res = passTime(s, hours, 'sleep', loc.exposure * 0.5) as CampResult;
  res.hours = hours;
  s.stats.nightsCamped++;
  if (!res.defeated && loc.kind !== 'town') {
    const r = rng.next();
    if (r < 0.08 && count(s, 'ration') >= 1) {
      removeItem(s, 'ration', 1);
      res.event = 'Coyotes got into the food sack in the night. One day of rations gone.';
    } else if (r < 0.12 && s.mule.present) {
      passTime(s, 1, 'explore');
      res.event = `${s.mule.name} pulled the picket loose. You lost an hour finding the mule at dawn.`;
    } else if (r < 0.2) {
      res.event = rng.pick([
        'A great horned owl kept watch from a snag all night.',
        'The stars were so thick the sky looked dusted with flour.',
        'Coyotes sang somewhere off in the dark. Nothing came near.',
        'A cold wind came down from the mountains before dawn.',
      ]);
    }
  }
  return res;
}

/** Short rest in shade: 2 hours. */
export function rest(s: GameState): TickResult {
  return passTime(s, 2, 'rest', (LOCATION_BY_ID[s.locationId]?.exposure ?? 0.5) * 0.6);
}

// ---------- Defeat & rescue ----------

export function rescue(s: GameState): string {
  const lostMoney = Math.round(s.money * 0.25 * 100) / 100;
  s.money = Math.round((s.money - lostMoney) * 100) / 100;
  const lostFinds: string[] = [];
  for (const id of ['dust', 'nugget', 'ore', 'richore', 'specimen', 'silver', 'fish', 'meat', 'hide', 'relic']) {
    if (count(s, id) > 0) { lostFinds.push(id); s.inventory[id] = 0; }
  }
  s.locationId = 'copper_hollow';
  s.health = 40;
  s.thirst = 70;
  s.hunger = 60;
  s.energy = 60;
  s.flags.poisoned = false;
  s.mule.present = true;
  s.mule.condition = Math.max(s.mule.condition, 40);
  s.day += 2;
  s.hour = 9;
  s.stats.timesRescued++;
  const msg = `A freight wagon found you half dead and hauled you back to Copper Hollow. Two days in a cot at the saloon cost you $${lostMoney.toFixed(2)}${lostFinds.length ? ', and whatever you were carrying in your pockets went missing along the way' : ''}.`;
  note(s, msg, 'event');
  return msg;
}

/** Deterministic per-day RNG for things like encounter rolls (stable across reloads). */
export function dayRng(s: GameState, label: string): Rng {
  return subRng(s.seed, `${label}:${s.day}:${Math.floor(s.hour * 4)}:${s.locationId}:${s.stats.milesTravelled.toFixed(1)}`);
}
