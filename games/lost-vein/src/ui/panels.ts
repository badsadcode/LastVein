// Menus and panels: map, pack, notebook, town services, dialogue, encounters, settings, summary.

import { sound } from '../audio/sound';
import { subRng } from '../../../../shared/rng';
import { ITEMS, STORE_STOCK } from '../content/items';
import { CANDIDATE_IDS, LOCATION_BY_ID, LOCATIONS } from '../content/locations';
import { NPCS, notices, type NpcDef } from '../content/npcs';
import { buy, buyPrice, fmtQty, lanternHoursLeft, sell, sellAllGold, sellPrice } from '../game/actions';
import { buyAssayNotes, candidateLabel } from '../game/clues';
import type { EncounterDef } from '../game/encounters';
import { applySurveyMap, eat, drink, planRoute, useMedkit, passTime } from '../game/sim';
import { count, dateLabel, has, note, packCapacity, packWeight, timeLabel, waterCapacity } from '../game/state';
import { consistentCandidates, geometricFacts, PLANT_TEXT, ROCK_TEXT } from '../game/mystery';
import { clear, h, icon, messageBox, money, openModal, portrait, toast } from './dom';
import { drawMap, hitTest, MAP_H, MAP_W, SCALE } from './mapview';
import { diceGame } from './minigames';
import type { GameApi } from './gameapi';

// ---------- Travel map ----------

export function openMap(api: GameApi) {
  const { s, m } = api;
  const cv = h('canvas', { class: 'mapcanvas', width: MAP_W * SCALE, height: MAP_H * SCALE, 'aria-label': 'Travel map' });
  const side = h('div', { class: 'mapside' });
  let selected: string | null = null;
  let hover: string | null = null;
  const redraw = () => {
    const plan = selected ? planRoute(s, selected) : null;
    drawMap(cv, s, m, { selected, hover, path: plan?.path ?? null });
  };
  const rel = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * cv.width, ((e.clientY - r.top) / r.height) * cv.height] as const;
  };
  cv.addEventListener('pointermove', (e) => {
    const id = hitTest(s, ...rel(e));
    if (id !== hover) { hover = id; redraw(); }
  });
  cv.addEventListener('click', (e) => {
    const id = hitTest(s, ...rel(e));
    if (id) { selected = id; sound.play('click', 0.4); renderSide(); redraw(); }
  });
  const renderSide = () => {
    clear(side);
    const here = LOCATION_BY_ID[s.locationId];
    side.appendChild(h('p', { class: 'small-text' }, h('b', null, 'You are at '), here.name, '. ', timeLabel(s), '.'));
    side.appendChild(h('p', { class: 'small-text muted' }, notices({ s, m })[3]));
    if (!selected) {
      side.appendChild(h('p', null, 'Click a place on the map to plan a trip.'));
      side.appendChild(legend());
      return;
    }
    const l = LOCATION_BY_ID[selected];
    const box = h('div', { class: 'dest' });
    box.appendChild(h('h3', { style: { marginTop: 0 } }, l.kind === 'candidate' ? candidateLabel(l.id) : l.name));
    box.appendChild(h('p', { class: 'small-text' }, l.desc));
    if (l.kind === 'candidate') box.appendChild(candidateBox(api, l.id, () => { redraw(); }));
    if (selected === s.locationId) {
      box.appendChild(h('p', { class: 'good' }, 'You are here.'));
    } else {
      const plan = planRoute(s, selected);
      if (!plan) box.appendChild(h('p', { class: 'warn' }, 'You know no route there yet.'));
      else {
        const hrs = plan.hours;
        box.appendChild(h('table', { class: 'ledger' },
          h('tr', null, h('td', null, 'Distance'), h('td', { class: 'num' }, `${plan.miles.toFixed(1)} mi`)),
          h('tr', null, h('td', null, 'Time'), h('td', { class: 'num' }, `${Math.floor(hrs)} h ${Math.round((hrs % 1) * 60)} m`)),
          h('tr', null, h('td', null, 'Arrive'), h('td', { class: 'num' }, timeLabel({ day: plan.arriveDay, hour: plan.arriveHour }))),
          h('tr', null, h('td', null, 'Water (est.)'), h('td', { class: 'num' }, `${plan.waterNeeded} of ${count(s, 'water').toFixed(1)} gal`)),
          h('tr', null, h('td', null, 'Food (est.)'), h('td', { class: 'num' }, `${plan.foodNeeded} of ${count(s, 'ration')} rations`)),
          h('tr', null, h('td', null, 'Via'), h('td', { class: 'num small-text' }, plan.path.slice(1, -1).map((p) => LOCATION_BY_ID[p].kind === 'candidate' ? candidateLabel(p) : LOCATION_BY_ID[p].name).join(', ') || 'direct')),
        ));
        for (const w of plan.warnings) box.appendChild(h('p', { class: 'warn small-text' }, '⚠ ', w));
        box.appendChild(h('div', { class: 'row end', style: { marginTop: '0.5em' } },
          h('button', { onclick: () => { modal.close(); api.travel(selected!); } }, 'Set out')));
      }
    }
    side.appendChild(box);
  };
  const modal = openModal(h('div', null, h('h2', null, 'Travel map'), h('div', { class: 'mapwrap' }, cv, side)), { wide: true, title: 'Travel map' });
  renderSide();
  redraw();
}

function legend() {
  return h('div', { class: 'small-text muted' },
    h('p', null, '— road  · · · wash  - - trail/rough country'),
    h('p', null, '⌂ town  ≈ river  ∴ wash  ◉ spring  ⋀ canyon  ▲ landmark  ▬ mesa  ⌧ ruins  △ camp  ⚒ mine  ◗ cave  ✱ flats'),
    h('p', null, 'Water can be refilled at rivers, springs and town.'),
  );
}

function candidateBox(api: GameApi, id: string, onChange: () => void): HTMLElement {
  const { s, m } = api;
  const c = m.candidates.find((cc) => cc.id === id)!;
  const g = geometricFacts(id);
  const facts = h('ul', { class: 'small-text' },
    h('li', null, `Nearest great landmark: ${LOCATION_BY_ID[g.landmark].name}, lying ${g.bearing} of it`),
    h('li', null, g.water ? 'Within earshot of running water' : 'Dry: far from river and creek'),
    s.collected['page:1'] ? h('li', null, `Thorne's sketch: ${ROCK_TEXT[c.rock]} walls, ${PLANT_TEXT[c.plant]}`) : h('li', { class: 'muted' }, 'Rock and plants unknown'),
  );
  const mk = s.marks[id] ?? 'none';
  const btn = (v: 'none' | 'suspect' | 'ruled_out', label: string) =>
    h('button', { class: `small ${mk === v ? '' : 'ghost'}`, onclick: () => { s.marks[id] = v; onChange(); el.replaceWith(candidateBox(api, id, onChange)); } }, label);
  const el = h('div', null, facts, h('div', { class: 'row' }, btn('suspect', 'Suspect'), btn('ruled_out', 'Rule out'), btn('none', 'Clear')));
  return el;
}

// ---------- Inventory ----------

export function openInventory(api: GameApi) {
  const { s } = api;
  const body = h('div');
  const render = () => {
    clear(body);
    const w = packWeight(s), cap = packCapacity(s);
    body.appendChild(h('div', { class: 'row small-text' },
      h('span', null, h('b', null, 'Load: '), `${w} / ${cap} lb`, w > cap ? h('span', { class: 'warn' }, ' (overloaded: slow travel)') : ''),
      h('span', null, h('b', null, 'Water: '), `${count(s, 'water').toFixed(1)} / ${waterCapacity(s)} gal`),
      has(s, 'lantern') ? h('span', null, h('b', null, 'Lantern: '), `${lanternHoursLeft(s).toFixed(1)} h of oil`) : '',
      h('span', null, h('b', null, 'Mule: '), s.mule.present ? `${s.mule.name}, condition ${Math.round(s.mule.condition)}%` : 'at the stable'),
    ));
    const cats: [string, (c: string) => boolean][] = [['Finds', (c) => c === 'find' || c === 'trade'], ['Provisions & supplies', (c) => c === 'provision' || c === 'consumable'], ['Tools', (c) => c === 'tool']];
    for (const [title, pred] of cats) {
      const items = Object.entries(s.inventory).filter(([id, n]) => n > 0.001 && pred(ITEMS[id]?.category));
      if (!items.length) continue;
      body.appendChild(h('h3', null, title));
      body.appendChild(h('div', { class: 'inv-grid' }, items.map(([id, n]) => {
        const d = ITEMS[id];
        const use = id === 'water' ? () => toast(drink(s)) : id === 'ration' || id === 'fish' || id === 'meat' ? () => toast(eat(s)) : id === 'bandage' ? () => toast(useMedkit(s)) : null;
        const canDrop = d.category !== 'tool' || !['pan', 'pick'].includes(id);
        return h('div', { class: 'inv-item', title: d.desc },
          icon(d.icon),
          h('div', { style: { flex: 1 } },
            h('div', { class: 'name' }, d.unique ? d.name : `${fmtQty(id, n)} × ${d.name}`),
            h('div', { class: 'meta' }, `${(d.weight * n).toFixed(1)} lb · ${d.desc}`)),
          use ? h('button', { class: 'small', onclick: () => { use(); api.refresh(); render(); } }, 'Use') : null,
          canDrop && id !== 'heartstone' ? h('button', { class: 'small ghost', title: 'Drop one', onclick: () => { s.inventory[id] = Math.max(0, n - (id === 'dust' ? n : 1)); api.refresh(); render(); } }, 'Drop') : null,
        );
      })));
    }
    body.appendChild(h('label', { class: 'row small-text', style: { marginTop: '0.8em' } },
      h('input', { type: 'checkbox', checked: s.autoConsume, onchange: (e: Event) => { s.autoConsume = (e.target as HTMLInputElement).checked; } }),
      'Eat and drink automatically when needed (recommended)'));
  };
  openModal(h('div', null, h('h2', null, 'Pack & saddlebags'), body), { wide: true, title: 'Inventory' });
  render();
}

// ---------- Notebook ----------

export function openNotebook(api: GameApi, startTab: 'journal' | 'clues' | 'canyons' | 'places' = 'journal') {
  const { s, m } = api;
  const body = h('div');
  const tabs = h('div', { class: 'tabs' });
  let tab = startTab;
  let assist = false;
  const tabBtn = (id: typeof tab, label: string) => h('button', { class: tab === id ? 'active' : '', onclick: () => { tab = id; render(); } }, label);
  const render = () => {
    clear(tabs);
    tabs.append(tabBtn('journal', 'Journal'), tabBtn('clues', `Thorne's trail (${s.clues.length}/5)`), tabBtn('canyons', 'Canyons'), tabBtn('places', 'Places'));
    clear(body);
    if (tab === 'journal') {
      if (!s.notebook.length) body.appendChild(h('p', { class: 'muted' }, 'Nothing written yet. Talk to people in town; the saloon is a good start.'));
      for (const e of [...s.notebook].reverse()) {
        body.appendChild(h('div', { class: `journal-entry ${e.kind === 'clue' || e.kind === 'journal' ? 'clue' : ''}` },
          h('div', { class: 'when' }, `${dateLabel(e.day)} · ${timeLabel({ day: e.day, hour: e.hour }).split(', ')[1]} · ${e.kind}`), e.text));
      }
    } else if (tab === 'clues') {
      body.appendChild(portrait('thorne', null, 'portrait side-portrait'));
      body.appendChild(h('p', null, 'Elias Thorne found a rose-quartz gold vein in 1871 and died before filing a claim. His journal was split into pieces and hidden. Each clue narrows down which of the six unnamed side canyons is his.'));
      if (!s.flags.heardLegend) body.appendChild(h('p', { class: 'muted' }, 'You have not heard the legend yet. Old-timers at the saloon know it.'));
      const found = m.clues.filter((c) => s.clues.includes(c.id));
      body.appendChild(h('ol', null, found.map((c) => h('li', null, h('b', null, c.summary), h('div', { class: 'small-text muted' }, `"${c.text}"`)))));
      const left = 5 - found.length;
      if (left > 0) body.appendChild(h('p', { class: 'muted' }, `${left} more piece${left > 1 ? 's' : ''} of the story ${left > 1 ? 'are' : 'is'} out there: pages of Thorne's journal, the assay office's old ledger, and what people remember.`));
      const pagesFound = m.pages.filter((p) => s.collected[`page:${p.page}`]).length;
      body.appendChild(h('p', { class: 'small-text' }, `Journal pages found: ${pagesFound} of 3. ${s.flags.assayNotes ? 'Assay ledger copied.' : ''}`));
    } else if (tab === 'canyons') {
      if (!s.collected['page:1']) { body.appendChild(h('p', { class: 'muted' }, 'You do not know which canyons Thorne searched. Find his last camp.')); return; }
      body.appendChild(h('p', { class: 'small-text' }, 'Compare each canyon with your clues. Mark the ones you suspect, rule out the ones that cannot be right, then go and look.'));
      const ok = new Set(consistentCandidates(m, s.clues));
      const table = h('table', { class: 'ledger' }, h('tr', null, h('th', null, 'Canyon'), h('th', null, 'Landmark'), h('th', null, 'Bearing'), h('th', null, 'Water'), h('th', null, 'Walls'), h('th', null, 'Plants'), h('th', null, 'Your mark')));
      for (const id of CANDIDATE_IDS) {
        const c = m.candidates.find((cc) => cc.id === id)!;
        const dim = assist && !ok.has(id);
        const mk = s.marks[id] ?? 'none';
        table.appendChild(h('tr', { style: { opacity: dim ? 0.4 : 1, textDecoration: dim ? 'line-through' : '' } },
          h('td', null, h('b', null, candidateLabel(id))),
          h('td', null, LOCATION_BY_ID[c.landmark].name), h('td', null, c.bearing), h('td', null, c.water ? 'running water near' : 'dry'),
          h('td', null, ROCK_TEXT[c.rock]), h('td', null, PLANT_TEXT[c.plant]),
          h('td', null, h('select', { onchange: (e: Event) => { s.marks[id] = (e.target as HTMLSelectElement).value as any; } },
            ...(['none', 'suspect', 'ruled_out'] as const).map((v) => h('option', { value: v, selected: mk === v }, v === 'none' ? '—' : v === 'suspect' ? 'Suspect' : 'Ruled out')))),
        ));
      }
      body.appendChild(table);
      body.appendChild(h('label', { class: 'row small-text', style: { marginTop: '0.6em' } },
        h('input', { type: 'checkbox', checked: assist, onchange: (e: Event) => { assist = (e.target as HTMLInputElement).checked; render(); } }),
        'Cross out canyons that contradict my clues (deduction helper)'));
    } else {
      const known = LOCATIONS.filter((l) => s.known[l.id] && l.kind !== 'candidate');
      body.appendChild(h('table', { class: 'ledger' },
        h('tr', null, h('th', null, 'Place'), h('th', null, 'Visits'), h('th', null, 'Notes')),
        known.map((l) => h('tr', null, h('td', null, h('b', null, l.name)), h('td', { class: 'num' }, String(s.visits[l.id] ?? 0)),
          h('td', { class: 'small-text' }, l.desc, ' ', placeNotes(api, l.id))))));
    }
  };
  openModal(h('div', null, h('h2', null, 'Notebook'), tabs, body), { wide: true, title: 'Notebook' });
  render();
}

function placeNotes(api: GameApi, locId: string): string {
  const { s } = api;
  const readings = Object.entries(s.readings).filter(([id]) => id.startsWith(locId + ':'));
  if (!readings.length) return '';
  const best = readings.map(([, r]) => r).sort((a, b) => ['barren', 'trace', 'fair', 'rich'].indexOf(b) - ['barren', 'trace', 'fair', 'rich'].indexOf(a))[0];
  return `Best sign found: ${best}.`;
}

// ---------- Dialogue ----------

export function openDialogue(api: GameApi, npcId: string) {
  const { s, m } = api;
  const npc = NPCS[npcId];
  const speech = h('div', { class: 'speech' });
  const topics = h('div', { class: 'topics' });
  const say = (lines: string[]) => { clear(speech); for (const l of lines) speech.appendChild(h('p', null, l)); };
  const render = () => {
    clear(topics);
    for (const t of npc.topics) {
      if (t.when && !t.when({ s, m })) continue;
      topics.appendChild(h('button', { onclick: () => { sound.play('page', 0.3); say(t.say({ s, m })); api.refresh(); render(); } }, t.label));
    }
    for (const sv of npc.services) topics.appendChild(serviceButton(api, sv, () => { render(); }));
    topics.appendChild(h('button', { class: 'service', onclick: () => modal.close() }, 'Goodbye'));
  };
  const pic = portrait(npc.id, portraitCanvas(npc));
  const modal = openModal(h('div', null,
    h('h2', null, npc.name, h('span', { class: 'muted small-text' }, ` · ${npc.role}`)),
    h('div', { class: 'dialogue' }, pic, h('div', null, speech, topics))), { title: npc.name, onClose: () => api.refresh() });
  say([npc.greet({ s, m })]);
  render();
}

function portraitCanvas(npc: NpcDef): HTMLCanvasElement {
  const c = h('canvas', { width: 120, height: 150 });
  const g = c.getContext('2d')!;
  const r = subRng(7, npc.id);
  const bg = g.createLinearGradient(0, 0, 0, 150);
  bg.addColorStop(0, '#c7743a'); bg.addColorStop(1, '#3a2416');
  g.fillStyle = bg; g.fillRect(0, 0, 120, 150);
  const skin = r.pick(['#d9a582', '#b98563', '#8d5b3e', '#e8c09a']);
  const coat = r.pick(['#4a2e1a', '#2f3a48', '#5a4a3a', '#6b2f22', '#3d4a2f']);
  g.fillStyle = coat; g.beginPath(); g.moveTo(10, 150); g.quadraticCurveTo(60, 85, 110, 150); g.fill();
  g.fillStyle = skin; g.beginPath(); g.ellipse(60, 72, 22, 27, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2b1d10'; g.fillRect(48, 68, 6, 4); g.fillRect(66, 68, 6, 4);
  if (npc.id === 'ned' || npc.id === 'silas') { g.fillStyle = '#cfcac0'; g.beginPath(); g.ellipse(60, 92, 20, 14, 0, 0, Math.PI); g.fill(); }
  const hat = r.pick(['#3a2a1a', '#5a4632', '#1f1a16', '#7a6a50']);
  g.fillStyle = hat; g.beginPath(); g.ellipse(60, 50, 40, 8, 0, 0, Math.PI * 2); g.fill();
  g.fillRect(40, 24, 40, 26);
  g.fillStyle = '#efe0bd'; g.font = 'bold 13px Georgia'; g.textAlign = 'center'; g.fillText(npc.name.split(' ').slice(-1)[0], 60, 143);
  return c;
}

function serviceButton(api: GameApi, sv: NpcDef['services'][number], onDone: () => void): HTMLElement {
  const labels: Record<string, string> = { store: 'Browse the store', assay: 'Assay & sell', stable: 'Stable services', saloon: 'Meals & rooms', dice: 'Play chuck-a-luck', notices: 'Read notices' };
  return h('button', {
    class: 'service', onclick: () => {
      if (sv === 'store') openStore(api, onDone);
      else if (sv === 'assay') openAssay(api, onDone);
      else if (sv === 'stable') openStable(api, onDone);
      else if (sv === 'saloon') openSaloon(api, onDone);
      else if (sv === 'dice') diceGame(() => api.s.money, (d) => { api.s.money = Math.round((api.s.money + d) * 100) / 100; api.refresh(); });
    },
  }, labels[sv]);
}

// ---------- Store ----------

export function openStore(api: GameApi, onDone?: () => void) {
  const { s } = api;
  const body = h('div');
  const render = () => {
    clear(body);
    body.appendChild(h('p', null, h('b', null, 'Your purse: '), money(s.money), '  ·  ', h('b', null, 'Load: '), `${packWeight(s)} / ${packCapacity(s)} lb`, '  ·  ', h('b', null, 'Water: '), `${count(s, 'water').toFixed(1)} / ${waterCapacity(s)} gal (free at the trough)`));
    const buyT = h('table', { class: 'ledger' }, h('tr', null, h('th', null, ''), h('th', null, 'Goods'), h('th', null, 'Price'), h('th', null, 'Have'), h('th', null, '')));
    for (const id of STORE_STOCK) {
      const d = ITEMS[id];
      const p = buyPrice(s, id);
      const owned = d.unique && has(s, id);
      const b = (q: number) => h('button', { class: 'small', disabled: owned || p * q > s.money + 1e-9, onclick: () => {
        const err = buy(s, id, q);
        if (err) toast(err, 'warn'); else { sound.play('coin', 0.4); if (id === 'map') { const f = applySurveyMap(s); if (f.length) toast(`The survey map adds ${f.length} places to your map.`, 'good'); } }
        api.refresh(); render();
      } }, d.unique ? 'Buy' : `+${q}`);
      buyT.appendChild(h('tr', { title: d.desc }, h('td', null, icon(d.icon, 24)), h('td', null, h('b', null, d.name), h('div', { class: 'small-text muted' }, d.desc)),
        h('td', { class: 'num' }, money(p)), h('td', { class: 'num' }, owned ? '✓' : d.unique ? '' : fmtQty(id, count(s, id))),
        h('td', null, owned ? '' : d.unique ? b(1) : h('span', { class: 'row' }, b(1), b(5)))));
    }
    const sellT = h('table', { class: 'ledger' }, h('tr', null, h('th', null, 'Sell'), h('th', null, 'Each'), h('th', null, 'Have'), h('th', null, '')));
    const sellable = Object.entries(s.inventory).filter(([id, n]) => n > 0 && ITEMS[id]?.soldTo === 'store' && ITEMS[id].sellValue > 0);
    for (const [id, n] of sellable) {
      sellT.appendChild(h('tr', null, h('td', null, ITEMS[id].name), h('td', { class: 'num' }, money(sellPrice(s, id))), h('td', { class: 'num' }, fmtQty(id, n)),
        h('td', null, h('button', { class: 'small', onclick: () => { const r = sell(s, id, ITEMS[id].unique ? 1 : 1); if (typeof r !== 'string') sound.play('coin', 0.4); api.refresh(); render(); } }, 'Sell 1'),
          !ITEMS[id].unique && n > 1 ? h('button', { class: 'small', onclick: () => { sell(s, id, n); sound.play('coin', 0.4); api.refresh(); render(); } }, 'All') : '')));
    }
    if (!sellable.length) sellT.appendChild(h('tr', null, h('td', { class: 'muted' }, 'Nothing Hattie buys. Gold goes to the assay office.')));
    body.appendChild(h('div', { class: 'cols' }, h('div', null, h('h3', null, 'Buy'), buyT), h('div', null, h('h3', null, 'Sell to the store'), sellT)));
  };
  openModal(h('div', null, h('h2', null, 'Bloom\'s General Store'), body), { wide: true, title: 'Store', onClose: onDone });
  render();
}

// ---------- Assay office ----------

export function openAssay(api: GameApi, onDone?: () => void) {
  const { s, m } = api;
  const body = h('div');
  const render = () => {
    clear(body);
    body.appendChild(h('p', null, h('b', null, 'Purse: '), money(s.money)));
    const t = h('table', { class: 'ledger' }, h('tr', null, h('th', null, 'Material'), h('th', null, 'Posted rate'), h('th', null, 'You have'), h('th', null, 'Value')));
    let total = 0;
    for (const id of ['dust', 'nugget', 'ore', 'richore', 'specimen', 'silver']) {
      const n = count(s, id), p = sellPrice(s, id);
      total += n * p;
      t.appendChild(h('tr', null, h('td', null, icon(ITEMS[id].icon, 22), ' ', ITEMS[id].name), h('td', { class: 'num' }, money(p)), h('td', { class: 'num' }, fmtQty(id, n)), h('td', { class: 'num' }, money(n * p))));
    }
    body.appendChild(t);
    body.appendChild(h('div', { class: 'row end', style: { marginTop: '0.6em' } },
      h('button', { disabled: total < 0.01, onclick: () => {
        const r = sellAllGold(s);
        sound.play('coin', 0.8);
        note(s, `Sold at the assay office for ${money(r.earned)}: ${r.lines.join('; ')}.`, 'find');
        toast(`Kettle counts out ${money(r.earned)}.`, 'good');
        api.refresh(); api.save(true); render();
      } }, `Sell everything (${money(total)})`)));
    if (s.flags.heardLegend && !s.flags.assayNotes) {
      body.appendChild(h('h3', null, 'The 1871 ledger'));
      body.appendChild(h('p', null, 'Ambrose will let you copy the entry for Thorne\'s ore sample.'));
      body.appendChild(h('button', { disabled: s.money < 10, onclick: () => {
        s.money -= 10;
        const txt = buyAssayNotes(s, m);
        sound.play('page', 0.6);
        messageBox('From the assay ledger', txt);
        api.refresh(); render();
      } }, 'Copy the ledger entry ($10.00)'));
    }
    body.appendChild(h('p', { class: 'small-text muted' }, 'Gold prices are set weekly by the Phoenix exchange. Ore is paid by the pound at the grade shown.'));
  };
  openModal(h('div', null, h('h2', null, 'Kettle Assay Office'), body), { title: 'Assay office', onClose: onDone });
  render();
}

// ---------- Stable ----------

export function openStable(api: GameApi, onDone?: () => void) {
  const { s } = api;
  const body = h('div');
  const render = () => {
    clear(body);
    const mu = s.mule;
    body.appendChild(h('p', null, mu.present ? `${mu.name} is ${mu.condition > 70 ? 'in fine fettle' : mu.condition > 35 ? 'tired' : 'worn out'} (condition ${Math.round(mu.condition)}%).` : `${mu.name} is in the back stall, eating Mateo's hay.`));
    if (!mu.present) body.appendChild(h('button', { disabled: s.money < 3, onclick: () => { s.money -= 3; mu.present = true; mu.condition = Math.max(mu.condition, 70); mu.fed = 100; mu.watered = 100; sound.play('bray', 0.6); api.refresh(); render(); } }, `Collect ${mu.name} ($3.00)`));
    else body.appendChild(h('button', { disabled: s.money < 1.5 || mu.condition > 98, onclick: () => { s.money -= 1.5; mu.condition = 100; mu.fed = 100; mu.watered = 100; sound.play('bray', 0.6); toast(`${mu.name} gets a rub-down, oats and a long drink.`, 'good'); api.refresh(); render(); } }, 'Groom, feed and rest the mule ($1.50)'));
    body.appendChild(h('p', { class: 'small-text muted' }, 'Mule feed is sold at Bloom\'s store. Out on the trail, the mule eats a day\'s feed and drinks at every spring and river.'));
  };
  openModal(h('div', null, h('h2', null, 'Reyes Livery & Feed'), portrait('biscuit', null, 'portrait side-portrait'), body), { title: 'Stable', onClose: onDone });
  render();
}

// ---------- Saloon ----------

export function openSaloon(api: GameApi, onDone?: () => void) {
  const { s } = api;
  const body = h('div');
  const render = () => {
    clear(body);
    body.appendChild(h('p', null, h('b', null, 'Purse: '), money(s.money)));
    body.appendChild(h('div', { class: 'choices' },
      h('button', { disabled: s.money < 0.75, onclick: () => { s.money -= 0.75; passTime(s, 0.75, 'town'); s.hunger = 100; s.thirst = 100; sound.play('coin', 0.3); toast('Steak, beans, biscuits and a gallon of coffee.', 'good'); api.refresh(); render(); } },
        'Hot meal and coffee ($0.75)', h('span', { class: 'hint' }, 'food and water to full')),
      h('button', { disabled: s.money < 1.5, onclick: () => { modal.close(); api.sleepInTown(); } },
        'A room for the night ($1.50)', h('span', { class: 'hint' }, 'sleep until morning, heal, saves the game')),
    ));
  };
  const modal = openModal(h('div', null, h('h2', null, 'The Thirsty Lizard'), body), { title: 'Saloon', onClose: onDone });
  render();
}

export function openNotices(api: GameApi) {
  openModal(h('div', null, h('h2', null, 'Noticeboard'), notices({ s: api.s, m: api.m }).map((n) => h('p', { class: 'journal-entry' }, n))), { title: 'Noticeboard' });
}

// ---------- Encounters ----------

/** Encounters with a character of their own: encounter id -> portrait id. */
const ENCOUNTER_PORTRAIT: Record<string, string> = { bandits: 'bandit_leader', traveler: 'stranded_traveller', prospector: 'old_prospector' };

export function runEncounter(api: GameApi, e: EncounterDef): Promise<void> {
  return new Promise((resolve) => {
    const { s } = api;
    const art = h('canvas', { class: 'encounter-art', width: 640, height: 150 });
    paintEncounter(art, e.art, s.hour);
    const text = h('p', null, e.text(s));
    const choices = h('div', { class: 'choices' });
    let done = false;
    for (const c of e.choices) {
      const avail = !c.available || c.available(s);
      choices.appendChild(h('button', { disabled: !avail, onclick: () => {
        if (done) return;
        done = true;
        const rng = subRng(s.seed, `enc:${e.id}:${s.day}:${s.hour.toFixed(2)}:${s.stats.encounters}`);
        const out = c.resolve(s, rng);
        if (e.id === 'bandits' || out.includes('shot') || out.includes('Shots')) sound.play('shot', 0.6);
        if (out.includes('bitten') || out.includes('Bitten') || out.includes('winged') || out.includes('kicks')) sound.play('hurt', 0.7);
        clear(choices);
        text.textContent = out;
        note(s, `${e.title}: ${out}`, 'event');
        api.refresh();
        choices.appendChild(h('button', { onclick: () => modal.close() }, 'Continue'));
      } }, c.label, c.hint ? h('span', { class: 'hint' }, `(${c.hint})`) : ''));
    }
    const who = ENCOUNTER_PORTRAIT[e.id];
    const body = who ? h('div', { class: 'encounter-body' }, portrait(who, null, 'portrait encounter-portrait'), h('div', null, text, choices)) : h('div', null, text, choices);
    const modal = openModal(h('div', { style: { maxWidth: '640px' } }, art, h('h2', null, e.title), body), { locked: true, title: e.title, onClose: () => resolve() });
    if (e.art === 'storm') sound.play('thunder', 0.8);
    if (e.art === 'snake') sound.play('rattle', 0.8);
    // Unlock closing once a choice is made (the Continue button closes it).
  });
}

function paintEncounter(c: HTMLCanvasElement, art: EncounterDef['art'], hour: number) {
  const g = c.getContext('2d')!;
  const night = hour < 6 || hour > 19.5;
  const sky = g.createLinearGradient(0, 0, 0, 150);
  if (art === 'storm') { sky.addColorStop(0, '#2a2630'); sky.addColorStop(1, '#5a4a4a'); }
  else if (art === 'dust') { sky.addColorStop(0, '#8a6a40'); sky.addColorStop(1, '#c8a070'); }
  else if (night) { sky.addColorStop(0, '#0b0d1c'); sky.addColorStop(1, '#2a2440'); }
  else { sky.addColorStop(0, '#5a8ac0'); sky.addColorStop(1, '#f0c890'); }
  g.fillStyle = sky; g.fillRect(0, 0, 640, 150);
  g.fillStyle = night ? '#1a1418' : '#8a5a3a';
  g.beginPath(); g.moveTo(0, 110); g.lineTo(80, 70); g.lineTo(140, 72); g.lineTo(170, 95); g.lineTo(300, 100); g.lineTo(360, 60); g.lineTo(460, 62); g.lineTo(500, 100); g.lineTo(640, 105); g.lineTo(640, 150); g.lineTo(0, 150); g.fill();
  g.fillStyle = night ? '#2a2018' : '#c9a070'; g.fillRect(0, 118, 640, 32);
  g.fillStyle = '#2b1d10';
  const fig = (x: number, hat = true) => { g.fillRect(x - 5, 92, 10, 26); g.beginPath(); g.arc(x, 87, 6, 0, Math.PI * 2); g.fill(); if (hat) g.fillRect(x - 10, 80, 20, 3); };
  switch (art) {
    case 'snake': g.strokeStyle = '#3a2a1a'; g.lineWidth = 7; g.beginPath(); for (let i = 0; i < 40; i++) { const a = i * 0.45; g.lineTo(320 + Math.cos(a) * (30 - i * 0.6), 126 + Math.sin(a) * (8 - i * 0.15)); } g.stroke(); break;
    case 'bandits': for (const x of [240, 320, 400]) { g.fillRect(x - 22, 90, 44, 18); g.fillRect(x + 14, 80, 10, 14); for (const lx of [-18, -8, 8, 18]) g.fillRect(x + lx, 106, 4, 14); fig(x, true); } break;
    case 'storm': g.strokeStyle = '#fff6c0'; g.lineWidth = 3; g.beginPath(); g.moveTo(420, 0); g.lineTo(400, 40); g.lineTo(415, 42); g.lineTo(390, 95); g.stroke(); break;
    case 'traveler': fig(300, true); g.fillRect(340, 112, 50, 10); break;
    case 'wagon': g.fillRect(260, 96, 120, 18); g.strokeStyle = '#2b1d10'; g.lineWidth = 4; g.beginPath(); g.arc(280, 118, 12, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#e8dcc0'; g.beginPath(); g.ellipse(320, 92, 55, 22, 0.2, Math.PI, 0); g.fill(); break;
    case 'mule': g.fillRect(290, 92, 60, 18); g.fillRect(345, 78, 12, 18); g.fillRect(350, 70, 4, 10); g.fillRect(356, 70, 4, 10); for (const lx of [292, 302, 336, 344]) g.fillRect(lx, 108, 4, 12); break;
    case 'prospector': fig(300, true); g.fillStyle = '#ff9a30'; g.beginPath(); g.moveTo(350, 120); g.lineTo(358, 100); g.lineTo(366, 120); g.fill(); break;
    case 'heat': g.fillStyle = 'rgba(255,240,180,0.6)'; g.beginPath(); g.arc(520, 35, 28, 0, Math.PI * 2); g.fill(); break;
    case 'cougar': g.fillRect(380, 60, 46, 12); g.fillRect(420, 52, 12, 12); g.fillRect(372, 56, 12, 4); break;
    case 'dust': g.fillStyle = 'rgba(160,120,70,0.6)'; g.fillRect(0, 0, 640, 150); break;
  }
}

// ---------- Settings ----------

export function openSettings(api: GameApi) {
  const st = api.settings;
  const row = (label: string, input: HTMLElement) => h('label', { class: 'row', style: { justifyContent: 'space-between', margin: '0.4em 0' } }, h('span', null, label), input);
  const sel = <T extends string>(val: T, opts: [T, string][], set: (v: T) => void) =>
    h('select', { onchange: (e: Event) => { set((e.target as HTMLSelectElement).value as T); api.applySettings(); } }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === val }, l)));
  const range = (val: number, min: number, max: number, stp: number, set: (v: number) => void) =>
    h('input', { type: 'range', min, max, step: stp, value: val, oninput: (e: Event) => { set(parseFloat((e.target as HTMLInputElement).value)); api.applySettings(); } });
  openModal(h('div', { style: { minWidth: 'min(86vw, 460px)' } },
    h('h2', null, 'Settings'),
    row('Graphics quality', sel(st.quality, [['low', 'Low (integrated graphics)'], ['high', 'High (shadows, post-processing)']], (v) => (st.quality = v))),
    row('Renderer', sel(st.renderer, [['auto', 'WebGPU if available'], ['webgl', 'WebGL2 only']], (v) => { st.renderer = v; toast('Renderer change applies after reloading the page.'); })),
    row('Sound volume', range(st.volume, 0, 1, 0.05, (v) => (st.volume = v))),
    row('Music volume', range(st.music, 0, 1, 0.05, (v) => (st.music = v))),
    row('Mouse sensitivity', range(st.mouseSensitivity, 0.4, 2, 0.1, (v) => (st.mouseSensitivity = v))),
    row('Invert vertical look', h('input', { type: 'checkbox', checked: st.invertY, onchange: (e: Event) => { st.invertY = (e.target as HTMLInputElement).checked; api.applySettings(); } })),
    row('Text size', range(st.textScale, 0.85, 1.35, 0.05, (v) => (st.textScale = v))),
    h('p', { class: 'small-text muted' }, `Renderer in use: ${api.backend}.`),
  ), { title: 'Settings' });
}

export function controlsHelp(): HTMLElement {
  const k = (keys: string, what: string) => [h('span', null, ...keys.split(' ').map((x) => h('kbd', null, x))), h('span', null, what)];
  return h('div', { class: 'keys' },
    k('W A S D', 'Walk (arrow keys also work)'), k('Shift', 'Run'), k('Drag', 'Mouse drag to look around; wheel to zoom'), k('Both buttons', 'Hold both mouse buttons to walk forward'),
    k('E', 'Interact with what is in front of you'), k('M', 'Travel map'), k('I', 'Pack / inventory'), k('N', 'Notebook'),
    k('1 2 3', 'Drink, eat, use medical kit'), k('C', 'Make camp (sleep until morning)'), k('Right-mouse', 'Aim the rifle (if you own one); left click to fire'),
    k('Esc', 'Pause menu / close panel'),
  );
}

export function openPause(api: GameApi) {
  const modal = openModal(h('div', { style: { minWidth: 'min(86vw, 420px)' } },
    h('h2', null, 'Paused'),
    h('p', { class: 'small-text muted' }, `${LOCATION_BY_ID[api.s.locationId].name} · ${timeLabel(api.s)} · seed ${api.s.seed}`),
    h('div', { class: 'choices' },
      h('button', { onclick: () => modal.close() }, 'Resume'),
      h('button', { onclick: () => { api.save(false); } }, 'Save game'),
      h('button', { onclick: () => api.exportSave() }, 'Export save to file'),
      h('button', { onclick: () => { modal.close(); api.importSave(); } }, 'Import save from file'),
      h('button', { onclick: () => openSettings(api) }, 'Settings'),
      h('button', { onclick: () => openModal(h('div', null, h('h2', null, 'Controls'), controlsHelp()), { title: 'Controls' }) }, 'Controls'),
      h('button', { class: 'danger', onclick: () => { modal.close(); api.quitToMenu(); } }, 'Save and quit to main menu'),
    )), { title: 'Paused' });
}

// ---------- Summary ----------

export function openSummary(api: GameApi) {
  const { s } = api;
  const st = s.stats;
  const rows: [string, string][] = [
    ['Days in the field', String(s.wonDay ?? s.day)],
    ['Miles travelled', st.milesTravelled.toFixed(0)],
    ['Gold sold at the assay office', money(st.goldValueSold)],
    ['Gold dust recovered', `${st.dwtFound.toFixed(1)} dwt`],
    ['Nuggets found', String(st.nuggetsFound)],
    ['Ore broken', `${st.oreLbs} lb`],
    ['Best single pan', `${st.biggestPan.toFixed(1)} dwt`],
    ['Places visited', `${st.locationsVisited} of ${LOCATIONS.length}`],
    ['Nights under the stars', String(st.nightsCamped)],
    ['Fish caught / game hunted', `${st.fishCaught} / ${st.gameHunted}`],
    ['Adventures on the trail', String(st.encounters)],
    ['Times rescued', String(st.timesRescued)],
    ['Money in your purse', money(s.money)],
  ];
  sound.setMusic('triumph');
  sound.play('success', 0.8);
  const modal = openModal(h('div', { style: { maxWidth: '640px' } },
    h('h2', null, 'The Thorne Lode'),
    h('p', null, `On ${dateLabel(s.wonDay ?? s.day)}, the assay office of Copper Hollow verified a claim that had waited twenty-five years. Rose quartz, wire gold, and a T with a bar beneath it cut into the canyon wall. Elias Thorne's lost vein is found, and the claim is in your name.`),
    h('div', { class: 'summary-grid' }, rows.map(([a, b]) => [h('span', null, a), h('span', { class: 'num' }, b)])),
    h('p', { class: 'small-text muted' }, `Adventure seed ${s.seed}.`),
    h('div', { class: 'row end' },
      h('button', { onclick: () => modal.close() }, 'Keep prospecting'),
      h('button', { onclick: () => { modal.close(); api.newGame(); } }, 'New adventure')),
  ), { title: 'Victory' });
}

export function openDefeat(api: GameApi): Promise<'recover' | 'load'> {
  return new Promise((resolve) => {
    let choice: 'recover' | 'load' = 'recover';
    const modal = openModal(h('div', { style: { maxWidth: '520px' } },
      h('h2', null, 'The desert wins this round'),
      h('p', null, 'Your vision narrows to a bright point and the world goes quiet.'),
      h('div', { class: 'choices' },
        h('button', { onclick: () => { choice = 'recover'; modal.close(); } }, 'Wake up in Copper Hollow', h('span', { class: 'hint' }, '(lose your finds and a quarter of your money)')),
        api.hasSave() ? h('button', { onclick: () => { choice = 'load'; modal.close(); } }, 'Load the last save') : '',
      )), { locked: true, title: 'Defeated', onClose: () => resolve(choice) });
  });
}
