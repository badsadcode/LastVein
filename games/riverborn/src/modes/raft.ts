// Act 3: ride the raft home. The river does the work; you steer with the long stern oar,
// pole off sandbars, and keep clear of snags that would work the lashings loose.

import { HeroView } from '../render/hero';
import { LogViews, RaftFittings } from '../render/timber';
import { stepLogs } from '../sim/logs';
import { RaftSim, raftGroups, raftStats, type RaftEvent } from '../sim/raft';
import { h } from '../ui/dom';
import type { GameCtx, Mode } from './types';

export class RaftMode implements Mode {
  readonly name = 'raft';
  readonly raft: RaftSim;
  private hero: HeroView;
  private fittings: RaftFittings;
  private logViews: LogViews;
  private arrived = false;
  private el: { panel: HTMLElement; speed: HTMLElement; hold: HTMLElement; load: HTMLElement; cargo: HTMLElement };

  constructor(private ctx: GameCtx) {
    const floating = ctx.journey.logs.filter((l) => l.state === 'float');
    const group = raftGroups(floating, ctx.journey.lashings)[0];
    for (const l of group) l.pinned = false;
    this.raft = new RaftSim(group, ctx.journey.lashings);
    // Point the raft downstream (a raft is the same either way round).
    const c = ctx.course.at(ctx.course.project(this.raft.x, this.raft.z).s);
    if (Math.cos(this.raft.psi - c.theta) < 0) {
      this.raft.psi += Math.PI;
      for (const p of this.raft.parts) { p.lx = -p.lx; p.lz = -p.lz; }
    }
    this.hero = new HeroView(ctx.scene);
    this.fittings = new RaftFittings(ctx.scene, this.raft);
    this.logViews = new LogViews(ctx.scene);
    ctx.canoeView.showPaddler(false);
    const speed = h('div', { class: 'speed' }), hold = h('div', { class: 'bar-fill' }), load = h('div', { class: 'speed' }), cargo = h('div', { class: 'speed' });
    this.el = { speed, hold, load, cargo, panel: h('div', null, h('div', { class: 'label' }, 'Lashings'), h('div', { class: 'bar' }, hold), cargo, load, speed) };
    ctx.rig.recenter = true;
    ctx.rig.freeMouse = false;
    ctx.rig.yaw = 0;
    ctx.rig.pitch = 0.36;
    ctx.rig.dist = 15;
    ctx.hint('Afloat and away! The river carries you home. A / D swing the stern oar (the raft turns slowly — plan bends early), Space poles off the bottom toward where you look, Tab lets the river hurry.', 12);
  }

  step(dt: number) {
    const { ctx, raft } = this;
    raft.step(dt, ctx.env);
    ctx.journey.times.down += dt;
    for (const e of raft.drainEvents()) this.onEvent(e);
    // Logs that broke loose drift on with the current.
    if (raft.lost.length) stepLogs(raft.lost, dt, ctx.logEnv, []);
    const v = ctx.world.village;
    if (!this.arrived && Math.hypot(raft.x - v.x, raft.z - v.z) < 30) {
      this.arrived = true;
      ctx.audio.drums();
      ctx.goto('done');
    }
  }

  private onEvent(e: RaftEvent) {
    const { ctx } = this;
    switch (e) {
      case 'bump': ctx.audio.bump(); ctx.rig.shake = 0.25; break;
      case 'ground': ctx.audio.scrape(); ctx.hint('Aground on the sandbar! Pole off (Space) toward deeper water.', 4); break;
      case 'loosen': ctx.hint('A lashing is working loose — steer clear of snags and rocks.', 4); break;
      case 'lost': ctx.audio.plunge(0.7); ctx.hint('A lashing gave way and a log broke free! It drifts on down the river…', 6); break;
      case 'pole': ctx.audio.thud(0.5); break;
      case 'tooDeep': ctx.hint('Too deep for the pole here.', 2); break;
    }
  }

  frame(dt: number) {
    const { ctx, raft } = this;
    const t = ctx.water.clock;
    this.fittings.sync(raft, t);
    this.logViews.sync(ctx.journey.logs.filter((l) => l.state !== 'land' || raft.lost.includes(l)), ctx.logEnv, t, raft);
    const top = -raft.draft + 0.85;
    const stern = raft.toWorld(0.35, -raft.length / 2 + 0.6);
    this.hero.place(stern.x, top, stern.z, raft.psi);
    this.hero.pose({ speed: 0, tool: 'none', raise: 0, strike: 0, strain: 0, oar: raft.oar }, dt);
    const mid = raft.toWorld(-0.3, 0.6);
    ctx.canoeView.park(mid.x, top + 0.1, mid.z, raft.psi, 0);
    ctx.rig.target.set(raft.x, 1.2, raft.z);
    ctx.rig.baseYaw = raft.psi;

    const live = raft.lashings.filter((L) => L.strength > 0);
    const weakest = live.length ? Math.min(...live.map((L) => L.strength)) : 0;
    this.el.hold.style.width = `${Math.round(weakest * 100)}%`;
    this.el.hold.classList.toggle('low', weakest < 0.4);
    const st = raftStats(raft.parts.map((p) => p.log), ctx.journey.commission.beamLength);
    this.el.cargo.textContent = `${st.logs} logs · ${st.beams}/${ctx.journey.commission.beams} beams`;
    this.el.load.textContent = raft.lost.length ? `${raft.lost.length} lost on the way` : '';
    this.el.speed.textContent = `${(raft.speed * 3.6).toFixed(1)} km/h${raft.grounded ? ' · aground' : ''}`;
    ctx.prompt('');
  }

  key(code: string, down: boolean) {
    const k = this.ctx.keys;
    const left = k.has('KeyA') || k.has('ArrowLeft'), right = k.has('KeyD') || k.has('ArrowRight');
    this.raft.oarInput = left === right ? 0 : left ? -1 : 1;
    if (down && code === 'Space') this.raft.pole(this.ctx.rig.baseYaw + this.ctx.rig.yaw, this.ctx.env);
  }

  pointer(button: number, down: boolean) {
    // Mouse buttons work the oar too.
    if (button === 0) this.raft.oarInput = down ? -1 : 0;
    else if (button === 2) this.raft.oarInput = down ? 1 : 0;
  }

  objective(): string {
    const { course } = this.ctx;
    const here = course.project(this.raft.x, this.raft.z).s;
    const v = course.landmarks.find((l) => l.id === 'village')!;
    return `Float home to Bosambe · ${Math.max(0, Math.round(v.s - here))} m`;
  }

  panel() { return this.el.panel; }

  help() {
    return [
      [h('kbd', null, 'A'), ' / ', h('kbd', null, 'D'), ' or mouse buttons — swing the stern oar (turn)'],
      [h('kbd', null, 'Space'), ' pole toward where you look (shallows)  ', h('kbd', null, 'Tab'), ' drift faster'],
    ];
  }

  canFastForward() { return !this.raft.grounded; }
  goal() { return this.ctx.world.village; }

  dispose() {
    this.hero.root.dispose(false, true);
    this.fittings.dispose();
    this.logViews.dispose();
  }
}
