import { describe, expect, it } from 'vitest';
import { Rng } from '../../../shared/rng';
import { CANDIDATE_IDS, LOCATIONS, LOCATION_BY_ID } from '../src/content/locations';
import { ITEMS, STORE_STOCK } from '../src/content/items';
import { NPCS } from '../src/content/npcs';
import { newGame, count, has, type GameState } from '../src/game/state';
import { planRoute, travelLeg, camp, passTime, rescue, applySurveyMap } from '../src/game/sim';
import { buy, panGravel, sellAllGold, mineSeam, prospectBar, prospectOutcrop } from '../src/game/actions';
import { generateMystery, consistentCandidates } from '../src/game/mystery';
import { collectPage, buyAssayNotes, deduced, pageAt } from '../src/game/clues';
import { locationContent, mineLayout, mineIdFor } from '../src/game/world';
import { parseSave } from '../src/game/save';

/** Keep the player alive in logic tests that are about reachability, not survival. */
function topUp(s: GameState) {
  s.health = 100; s.thirst = 100; s.hunger = 100; s.energy = 100;
  s.mule.condition = 100; s.mule.fed = 100; s.mule.watered = 100;
}

function travelTo(s: GameState, to: string) {
  const plan = planRoute(s, to);
  if (!plan) throw new Error(`No route from ${s.locationId} to ${to}`);
  for (const leg of plan.legs) {
    topUp(s);
    const r = travelLeg(s, leg);
    expect(r.defeated).toBe(false);
  }
  expect(s.locationId).toBe(to);
}

describe('content integrity', () => {
  it('has 12-18 explorable locations plus town and candidates', () => {
    const explorable = LOCATIONS.filter((l) => l.kind !== 'town' && l.kind !== 'candidate');
    expect(explorable.length).toBeGreaterThanOrEqual(12);
    expect(explorable.length).toBeLessThanOrEqual(18);
    expect(LOCATIONS.filter((l) => l.mine).length).toBeGreaterThanOrEqual(3);
    expect(LOCATIONS.filter((l) => l.kind === 'river').length).toBeGreaterThanOrEqual(3);
  });
  it('store stock refers to real items', () => {
    for (const id of STORE_STOCK) expect(ITEMS[id]).toBeDefined();
  });
  it('every location is reachable from town when everything is known', () => {
    const s = newGame(1);
    for (const l of LOCATIONS) s.known[l.id] = true;
    for (const l of LOCATIONS) if (l.id !== 'copper_hollow') expect(planRoute(s, l.id), l.id).not.toBeNull();
  });
});

describe('economy round trip', () => {
  it('buy supplies, travel, pan gold, return and sell for profit', () => {
    const s = newGame(12345);
    const startMoney = s.money;
    expect(buy(s, 'ration', 3)).toBeNull();
    expect(buy(s, 'feed', 2)).toBeNull();
    expect(count(s, 'ration')).toBe(6);
    // Go to the richest known river and pan it out a bit.
    travelTo(s, 'willow_bend');
    expect(count(s, 'water')).toBeGreaterThan(2); // refilled at the river
    const content = locationContent(s.seed, 'willow_bend');
    const bar = [...content.bars].sort((a, b) => b.richness - a.richness)[0];
    expect(prospectBar(s, bar).reading).not.toBe('unknown');
    const rng = new Rng(7);
    for (let i = 0; i < 10; i++) { topUp(s); panGravel(s, bar, 0.8, 'pan', rng); }
    expect(count(s, 'dust')).toBeGreaterThan(0);
    topUp(s);
    camp(s, rng);
    travelTo(s, 'copper_hollow');
    const spent = startMoney - s.money;
    const { earned } = sellAllGold(s);
    expect(earned).toBeGreaterThan(0);
    expect(count(s, 'dust')).toBe(0);
    expect(s.money).toBeGreaterThan(startMoney - spent);
  });

  it('depletion persists through save/load', () => {
    const s = newGame(99);
    travelTo(s, 'cinder_ford');
    const bar = locationContent(s.seed, 'cinder_ford').bars[0];
    panGravel(s, bar, 0.7, 'auto', new Rng(1));
    const loaded = parseSave(JSON.stringify(s));
    expect(loaded.depleted[bar.id]).toBe(bar.capacity - 1);
  });

  it('rescue moves the player to town with a loss', () => {
    const s = newGame(5);
    s.inventory.dust = 10;
    s.money = 100;
    travelTo(s, 'rattlesnake_wash');
    s.health = 0;
    rescue(s);
    expect(s.locationId).toBe('copper_hollow');
    expect(s.money).toBe(75);
    expect(count(s, 'dust')).toBe(0);
    expect(s.health).toBeGreaterThan(0);
  });

  it('a careless trip without water ends in defeat', () => {
    const s = newGame(3);
    s.inventory.water = 0;
    s.autoConsume = true;
    const r = passTime(s, 60, 'work', 1);
    expect(r.defeated).toBe(true);
  });
});

describe('the mystery', () => {
  const seeds = Array.from({ length: 120 }, (_, i) => i * 7919 + 1);

  it('every seed has a unique, deducible true site', () => {
    for (const seed of seeds) {
      const m = generateMystery(seed);
      expect(CANDIDATE_IDS).toContain(m.trueSite);
      expect(consistentCandidates(m, m.clues.map((c) => c.id))).toEqual([m.trueSite]);
      // No single clue gives it away.
      for (const c of m.clues) expect(consistentCandidates(m, [c.id]).length).toBeGreaterThan(1);
      expect(m.pages[0].locId).toBe('thorne_camp');
      expect(new Set(m.pages.map((p) => p.locId)).size).toBe(3);
    }
  });

  it('is deterministic per seed', () => {
    expect(JSON.stringify(generateMystery(42))).toBe(JSON.stringify(generateMystery(42)));
  });

  it('a full clue chain leads to the ending (played through the systems)', () => {
    for (const seed of seeds.slice(0, 40)) {
      const s = newGame(seed);
      const m = generateMystery(seed);
      // Town: hear the legend from Ned, buy the assay notes, buy a lantern and oil.
      const ctx = { s, m };
      NPCS.ned.topics.find((t) => t.id === 'legend')!.say(ctx);
      expect(s.known.thorne_camp).toBe(true);
      s.money = 200;
      buyAssayNotes(s, m);
      expect(buy(s, 'lantern', 1)).toBeNull();
      expect(buy(s, 'oil', 3)).toBeNull();
      // Follow the pages: each page reveals the next location.
      for (const p of m.pages) {
        expect(s.known[p.locId], `page ${p.page} location known`).toBe(true);
        travelTo(s, p.locId);
        expect(pageAt(s, m, p.locId)).toBe(p.page);
        collectPage(s, m, p.page);
      }
      // All clues found -> unique deduction.
      expect(s.clues.length).toBe(5);
      const site = deduced(s, m);
      expect(site).toBe(m.trueSite);
      expect(s.known[site!]).toBe(true);
      travelTo(s, site!);
      // The true site has a mine with the legendary seam.
      const mineId = mineIdFor(site!, m.trueSite)!;
      expect(mineId).toBe('lost_vein');
      const layout = mineLayout(seed, mineId);
      const legend = layout.seams.find((x) => x.grade === 'legend')!;
      expect(legend).toBeDefined();
      const r = mineSeam(s, legend, new Rng(seed));
      expect(r.legendFound).toBe(true);
      expect(has(s, 'heartstone')).toBe(true);
      travelTo(s, 'copper_hollow');
      NPCS.ambrose.topics.find((t) => t.id === 'verify')!.say(ctx);
      expect(s.won).toBe(true);
    }
  });

  it('Silas always points to the next missing page', () => {
    const s = newGame(77);
    const m = generateMystery(77);
    s.inventory.fish = 1;
    NPCS.silas.topics.find((t) => t.id === 'feed')!.say({ s, m });
    expect(s.known[m.pages[0].locId]).toBe(true);
  });
});

describe('world generation', () => {
  it('mines are connected grids with seams on open walls', () => {
    for (const seed of [1, 2, 3, 4, 5, 999]) {
      for (const id of ['widow_maker', 'lucky_seven', 'coldwater_cave', 'lost_vein']) {
        const L = mineLayout(seed, id);
        expect(L.cells.length).toBeGreaterThan(8);
        expect(L.seams.length).toBeGreaterThanOrEqual(2);
        const keys = new Set(L.cells.map((c) => `${c.x},${c.z}`));
        // Connectivity via BFS from the portal.
        const seen = new Set(['0,0']);
        const q = ['0,0'];
        while (q.length) {
          const [x, z] = q.shift()!.split(',').map(Number);
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const k = `${x + dx},${z + dz}`;
            if (keys.has(k) && !seen.has(k)) { seen.add(k); q.push(k); }
          }
        }
        expect(seen.size).toBe(keys.size);
        for (const seam of L.seams) {
          const c = L.cells[seam.cell];
          const d = [[0, 1], [1, 0], [0, -1], [-1, 0]][seam.side];
          expect(keys.has(`${c.x + d[0]},${c.z + d[1]}`)).toBe(false);
        }
      }
    }
  });

  it('prospecting reads outcrops', () => {
    const s = newGame(8);
    const c = locationContent(8, 'black_mesa');
    expect(c.outcrops.length).toBeGreaterThan(0);
    const r = prospectOutcrop(s, c.outcrops[0]);
    expect(r.reading).not.toBe('unknown');
  });

  it('the survey map reveals map locations', () => {
    const s = newGame(8);
    const found = applySurveyMap(s);
    expect(found).toContain('black_mesa');
    expect(LOCATION_BY_ID[found[0]].visibility).toBe('map');
  });
});
