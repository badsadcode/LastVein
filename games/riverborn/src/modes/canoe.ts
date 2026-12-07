// Act 1: paddle the dugout upriver to the forest landing.

import { h, fmtTime } from '../ui/dom';
import type { CanoeEvent } from '../sim/canoe';
import type { GameCtx, Mode } from './types';

export class CanoeMode implements Mode {
  readonly name = 'canoe';
  private el: { stamina: HTMLElement; pips: HTMLElement; speed: HTMLElement; panel: HTMLElement };
  private atLanding = false;
  private time = 0;

  constructor(private ctx: GameCtx) {
    const stamina = h('div', { class: 'bar-fill' });
    const pips = h('div', { class: 'pips' }, ...[0, 1, 2, 3].map(() => h('i')));
    const speed = h('div', { class: 'speed' });
    this.el = {
      stamina, pips, speed,
      panel: h('div', null, h('div', { class: 'label' }, 'Stamina'), h('div', { class: 'bar' }, stamina), h('div', { class: 'label' }, 'Rhythm'), pips, speed),
    };
    ctx.canoeView.showPaddler(true);
    ctx.rig.recenter = true;
    ctx.rig.freeMouse = false;
    ctx.rig.dist = 9;
    ctx.hint('Paddle upriver to the forest landing — look for the red cloth. A / D or the mouse buttons, alternating sides.', 9);
  }

  step(dt: number) {
    const c = this.ctx.canoe;
    c.step(dt, this.ctx.env);
    this.time += dt;
    this.ctx.journey.times.up += dt;
    for (const e of c.drainEvents()) this.onEvent(e);
  }

  frame(_dt: number) {
    const { ctx } = this;
    const c = ctx.canoe;
    ctx.canoeView.update(c, ctx.water.clock);
    ctx.rig.target.set(c.x, 1.0, c.z);
    ctx.rig.baseYaw = c.psi;
    this.el.stamina.style.width = `${Math.round(c.stamina * 100)}%`;
    this.el.stamina.classList.toggle('low', c.stamina < 0.25);
    [...this.el.pips.children].forEach((p, i) => p.classList.toggle('on', i < c.streak));
    this.el.speed.textContent = `${(c.speed * 3.6).toFixed(1)} km/h${c.holding ? ' · holding on' : c.grounded ? ' · aground' : ''}`;
    const L = ctx.valley.landing;
    const near = Math.hypot(c.x - L.bay.x, c.z - L.bay.z) < L.bay.r + 10;
    if (near && !this.atLanding) {
      ctx.audio.fanfare();
      ctx.hint(`The forest landing, after ${fmtTime(ctx.journey.times.up)} on the river.`, 5);
    }
    this.atLanding = near;
    ctx.prompt(near ? 'E — draw the canoe up and go ashore' : '');
  }

  private onEvent(e: CanoeEvent) {
    const { ctx } = this;
    const s = ctx.canoe;
    switch (e) {
      case 'catch':
        if (s.stroke?.kind !== 'pole') ctx.audio.splash(s.stroke?.power ?? 1);
        if (s.streak > 0 && s.stroke?.kind === 'forward' && s.stroke.power === 1) ctx.audio.kalimba(s.streak);
        break;
      case 'rushed': ctx.hint('Too quick — let each stroke finish before the next.', 3); break;
      case 'tooDeep': ctx.hint('Too deep to pole here. The pole only reaches the bottom in the shallows.', 3); break;
      case 'tired': ctx.hint('You are tiring. Rest your arms: drift, or hold on to the bank or a snag (E).', 4); break;
      case 'ground': ctx.audio.scrape(); ctx.hint('Scraping the sandbar. Back off (S) or pole off (Q).', 3); break;
      case 'bump': ctx.audio.bump(); break;
      case 'grab': ctx.hint('Holding on. Catch your breath — E to let go.', 3); break;
      case 'noGrip': ctx.hint('Nothing to hold on to here. Get close to the bank, a rock or a snag.', 3); break;
      case 'release': break;
    }
  }

  key(code: string, down: boolean) {
    const { ctx } = this;
    const c = ctx.canoe;
    if (!down) {
      if (code === 'KeyA') c.release('left');
      if (code === 'KeyD') c.release('right');
      return;
    }
    switch (code) {
      case 'KeyA': c.paddle('left'); break;
      case 'KeyD': c.paddle('right'); break;
      case 'KeyS': c.backPaddle(); break;
      case 'KeyQ': c.pole(ctx.env); break;
      case 'KeyE':
        if (this.atLanding) ctx.goto('forest');
        else c.toggleHold(ctx.env);
        break;
    }
  }

  pointer(button: number, down: boolean) {
    const c = this.ctx.canoe;
    const side = button === 0 ? 'left' : button === 2 ? 'right' : null;
    if (!side) return;
    if (down) c.paddle(side);
    else c.release(side);
  }

  objective(): string {
    const { course } = this.ctx;
    const here = course.project(this.ctx.canoe.x, this.ctx.canoe.z).s;
    const left = Math.max(0, here - this.ctx.valley.landing.s);
    return this.atLanding ? 'Go ashore at the forest landing (E)' : `Paddle upriver to the forest landing · ${Math.round(left)} m`;
  }

  panel() { return this.el.panel; }

  help() {
    return [
      [h('kbd', null, 'A'), ' / ', h('kbd', null, 'D'), ' or left / right mouse — stroke on that side'],
      ['Alternate sides in a steady rhythm; hold a stroke to sweep (turn)'],
      [h('kbd', null, 'S'), ' back stroke  ', h('kbd', null, 'Q'), ' pole (shallows)  ', h('kbd', null, 'E'), ' hold the bank'],
    ];
  }

  canFastForward() { return !this.ctx.canoe.stroke && !this.ctx.canoe.holding; }
  goal() { return this.ctx.valley.landing.bay; }
  dispose() { this.ctx.prompt(''); }
}
