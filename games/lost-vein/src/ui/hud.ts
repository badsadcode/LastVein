// Exploration HUD: compact status bars, clock and date, compass, contextual prompt, quick-use bar.

import { count, dateLabel, packCapacity, packWeight, timeLabel, waterCapacity, type GameState } from '../game/state';
import { lanternHoursLeft } from '../game/actions';
import { h, icon, uiRoot } from './dom';

export interface HudActions {
  map: () => void;
  inventory: () => void;
  notebook: () => void;
  menu: () => void;
  drink: () => void;
  eat: () => void;
  heal: () => void;
  camp: () => void;
}

export class Hud {
  el: HTMLElement;
  private bars: Record<string, HTMLElement> = {};
  private time: HTMLElement;
  private date: HTMLElement;
  private money: HTMLElement;
  private load: HTMLElement;
  private mule: HTMLElement;
  private extra: HTMLElement;
  private strip: HTMLElement;
  prompt: HTMLElement;
  crosshair: HTMLElement;
  private campBtn: HTMLButtonElement;

  constructor(a: HudActions) {
    const bar = (key: string, label: string) => {
      const i = h('i');
      const b = h('div', { class: 'bar', title: label }, i);
      this.bars[key] = b;
      return [h('span', null, label), b, h('span', { class: 'small-text', 'data-k': key })];
    };
    this.time = h('div', null);
    this.date = h('div', { class: 'date' });
    this.money = h('div', { style: { color: '#f0d27a', fontWeight: 'bold' } });
    this.load = h('div', { class: 'small-text' });
    this.mule = h('div', { class: 'small-text' });
    this.extra = h('div', { class: 'small-text' });
    this.strip = h('div', { class: 'strip' });
    this.prompt = h('div', { class: 'prompt', 'aria-live': 'polite' });
    this.crosshair = h('div', { class: 'crosshair', style: { display: 'none' } });
    this.campBtn = h('button', { onclick: a.camp, title: 'Make camp and sleep (C)' }, icon('camp', 22), 'Camp');
    this.el = h('div', { class: 'passthrough' },
      h('div', { class: 'hud-top' },
        h('div', { class: 'hud-card hud-stats' }, bar('health', 'Health'), bar('thirst', 'Water'), bar('hunger', 'Food'), bar('energy', 'Rest')),
        h('div', { class: 'hud-card hud-time' }, this.time, this.date, h('div', { class: 'compass' }, this.strip, h('div', { class: 'needle' }))),
        h('div', { class: 'hud-right' },
          h('div', { class: 'hud-card' }, this.money, this.load, this.mule, this.extra),
          h('div', { class: 'hud-buttons' },
            h('button', { onclick: a.map, title: 'Travel map (M)' }, 'Map'),
            h('button', { onclick: a.inventory, title: 'Inventory (I)' }, 'Pack'),
            h('button', { onclick: a.notebook, title: 'Notebook (N)' }, 'Notes'),
            h('button', { onclick: a.menu, title: 'Menu (Esc)' }, '☰'),
          ),
        ),
      ),
      h('div', { class: 'hud-bottom' },
        this.prompt,
        h('div', { class: 'quickbar' },
          h('button', { onclick: a.drink, title: 'Drink (1)' }, icon('drink', 22), '1 Drink'),
          h('button', { onclick: a.eat, title: 'Eat (2)' }, icon('eat', 22), '2 Eat'),
          h('button', { onclick: a.heal, title: 'Medical kit (3)' }, icon('heal', 22), '3 Heal'),
          this.campBtn,
        ),
      ),
      this.crosshair,
    );
    // Compass strip: repeated headings, scrolled by yaw.
    const marks = ['N', '·', 'NE', '·', 'E', '·', 'SE', '·', 'S', '·', 'SW', '·', 'W', '·', 'NW', '·'];
    for (let rep = 0; rep < 3; rep++) for (const m of marks) this.strip.appendChild(h('span', { style: { display: 'inline-block', width: '30px', textAlign: 'center', color: m === 'N' ? '#f0d27a' : '' } }, m));
    uiRoot().appendChild(this.el);
  }

  show(on: boolean) {
    this.el.style.display = on ? '' : 'none';
  }

  update(s: GameState, yaw: number, opts: { indoor: boolean; town: boolean }) {
    const set = (k: string, v: number) => {
      const b = this.bars[k];
      (b.firstChild as HTMLElement).style.width = `${Math.max(0, Math.min(100, v))}%`;
      b.classList.toggle('low', v < 25);
    };
    set('health', s.health);
    set('thirst', s.thirst);
    set('hunger', s.hunger);
    set('energy', s.energy);
    const lbl = (k: string, t: string) => { const e = this.el.querySelector(`[data-k="${k}"]`); if (e) e.textContent = t; };
    lbl('health', s.flags.poisoned ? 'bitten' : '');
    lbl('thirst', `${count(s, 'water').toFixed(1)}/${waterCapacity(s)} gal`);
    lbl('hunger', `${count(s, 'ration')} rations`);
    lbl('energy', '');
    this.time.textContent = timeLabel(s);
    this.date.textContent = dateLabel(s.day);
    this.money.textContent = `$${s.money.toFixed(2)}`;
    const w = packWeight(s), cap = packCapacity(s);
    this.load.textContent = `Load ${Math.round(w)}/${cap} lb`;
    this.load.style.color = w > cap ? '#ff8a6a' : '';
    this.mule.textContent = s.mule.present ? `${s.mule.name}: ${s.mule.condition > 70 ? 'fit' : s.mule.condition > 35 ? 'tired' : 'weak'}` : 'No mule';
    this.extra.textContent = opts.indoor ? `Lantern: ${lanternHoursLeft(s).toFixed(1)} h` : '';
    // Yaw 0 = facing north (+z). 30 px per 22.5 degrees.
    const deg = ((yaw * 180) / Math.PI + 360) % 360;
    const px = (deg / 22.5) * 30;
    this.strip.style.left = `${120 - 15 - 16 * 30 - px}px`;
    this.campBtn.style.display = opts.town || opts.indoor ? 'none' : '';
  }

  setPrompt(html: string) {
    if (this.prompt.innerHTML !== html) this.prompt.innerHTML = html;
  }
}
