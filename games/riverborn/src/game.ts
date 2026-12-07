// A trip on the river (M1, the full loop): paddle upriver from Bosambe to the forest landing,
// fell and haul timber and build a raft, then float home and deliver the commission.
// The Game owns the scene, the fixed-step clock, input, the chase camera, the HUD, the map, the
// journal and pause; each act of the trip is a Mode (see modes/).

import {
  Color3, Color4, FreeCamera, LinesMesh, MeshBuilder, Plane, Scene, Vector3, type AbstractEngine,
} from '@babylonjs/core';
import { RiverAudio } from './audio';
import { CanoeMode } from './modes/canoe';
import { ForestMode } from './modes/forest';
import { RaftMode } from './modes/raft';
import type { CameraRig, GameCtx, Journey, Mode } from './modes/types';
import { CanoeView } from './render/canoe';
import { BankPlanting, loadVegetation } from './render/vegetation';
import { buildStand } from './render/timber';
import { Water } from './render/water';
import { LOOK, buildWorld, type WorldView } from './render/world';
import { RiverCourse } from './river/course';
import { loadBest, saveBest, type Settings } from './settings';
import { CanoeSim, type WaterEnv } from './sim/canoe';
import { MEETING_HOUSE, judge } from './sim/commission';
import type { LogEnv } from './sim/logs';
import { Valley } from './sim/valley';
import { fmtTime, h, uiRoot } from './ui/dom';

export interface GameHooks {
  /** Leave to the launcher. */
  quit(): void;
  /** Start again (same or new river); the caller rebuilds the game. */
  restart(newRiver: boolean): void;
  /** Settings changed (saved by the caller). */
  settingsChanged(s: Settings, needsRebuild: boolean): void;
}

const STEP = 1 / 60;

export class Game {
  readonly scene: Scene;
  readonly course: RiverCourse;
  readonly valley: Valley;
  readonly canoe: CanoeSim;
  readonly journey: Journey;
  private world: WorldView;
  private water: Water;
  private canoeView: CanoeView;
  private cam: FreeCamera;
  private env: WaterEnv;
  private logEnv: LogEnv;
  private rig: CameraRig;
  private ctx: GameCtx;
  private mode: Mode;
  private done = false;
  private acc = 0;
  private clock = 0;
  private paused = false;
  private disposed = false;
  private lookIdle = 10;
  private camPos = new Vector3();
  private keys = new Set<string>();
  private fastForward = false;
  private flowLines: LinesMesh | null = null;
  private flowTimer = 0;
  private ui: Record<string, HTMLElement> = {};
  private hintTimer = 0;
  private mapOpen = false;
  private bankPolys: { left: { x: number; z: number }[]; right: { x: number; z: number }[] } | null = null;
  private cleanup: (() => void)[] = [];
  private unlocking = false;
  private banks: BankPlanting | null = null;
  /** Resolves when the world is complete and the loop is running. */
  readonly ready: Promise<void>;

  constructor(
    private engine: AbstractEngine,
    private canvas: HTMLCanvasElement,
    readonly backend: string,
    private settings: Settings,
    private audio: RiverAudio,
    private hooks: GameHooks,
  ) {
    const scene = (this.scene = new Scene(engine));
    scene.skipPointerMovePicking = true;
    this.course = new RiverCourse(settings.seed);
    this.valley = new Valley(this.course);
    this.world = buildWorld(scene, this.course, this.valley, settings.quality);
    this.water = new Water(scene, this.course, engine.isWebGPU, settings.quality);
    this.canoeView = new CanoeView(scene);
    const c = this.course, v = this.valley;
    this.env = { flowAt: (x, z) => c.flowAt(x, z), depthAt: (x, z) => c.depthAt(x, z), obstacles: c.obstacles };
    this.logEnv = {
      groundAt: (x, z) => v.groundAt(x, z),
      depthAt: (x, z) => c.depthAt(x, z),
      flowAt: (x, z) => c.flowAt(x, z),
      frictionAt: (x, z) => v.frictionAt(x, z),
      bay: v.landing.bay,
      posts: [],
    };

    // Start at the village landing, in deep enough water, facing upstream.
    const vl = c.landmarks.find((l) => l.id === 'village')!;
    const vs = c.at(vl.s);
    let n = vl.side * (vs.width / 2 - 5);
    for (let k = 5; k < vs.width / 2; k += 1) {
      n = vl.side * (vs.width / 2 - k);
      const q = c.pointAt(vl.s - 6, n);
      if (c.depthAt(q.x, q.z) > 1.0) break;
    }
    const start = c.pointAt(vl.s - 6, n);
    this.canoe = new CanoeSim(start.x, start.z, vs.theta + Math.PI);
    this.journey = { commission: MEETING_HOUSE, times: { up: 0, forest: 0, down: 0 }, logs: [], lashings: [] };

    this.cam = new FreeCamera('cam', new Vector3(start.x, 4, start.z - 10), scene);
    this.cam.minZ = 0.2;
    this.cam.maxZ = 2600;
    this.cam.fov = 0.9;
    this.rig = { target: new Vector3(start.x, 1, start.z), baseYaw: this.canoe.psi, yaw: 0, pitch: 0.32, dist: 9, recenter: true, shake: 0, freeMouse: false };
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, settings.quality === 'high' ? 1.5 : 1));

    this.buildHud();
    const loading = h('div', { class: 'loading' }, 'The forest is growing…');
    uiRoot().appendChild(loading);
    const self = this;
    this.ctx = {
      scene, course: c, valley: v, world: this.world, water: this.water, canoeView: this.canoeView,
      audio, settings, env: this.env, logEnv: this.logEnv, rig: this.rig, journey: this.journey, keys: this.keys,
      get clock() { return self.clock; },
      canoe: this.canoe,
      hint: (t, s = 5) => this.hint(t, s),
      prompt: (t) => { this.ui.prompt.textContent = t; this.ui.prompt.classList.toggle('show', !!t); },
      meter: (m) => this.showMeter(m),
      card: (n) => { this.ui.card.replaceChildren(...(n ? [n] : [])); this.ui.card.classList.toggle('hidden', !n); },
      goto: (m) => this.goto(m),
      pickWater: () => this.pickWater(),
    };
    this.mode = new CanoeMode(this.ctx);
    this.modeChanged();
    this.bindInput();
    this.placeCamera(1);
    // The rainforest models load alongside; the river starts drawing once they are planted (or
    // failed to load: the procedural jungle alone still makes a forest).
    this.ready = loadVegetation(scene)
      .then((veg) => {
        if (this.disposed) return;
        this.world.veg = veg;
        this.world.stand = buildStand(scene, v, veg);
        this.banks = new BankPlanting(veg, c, v, settings.quality, this.world.clearings);
      })
      .catch((e) => {
        console.warn('[Riverborn] vegetation models did not load', e);
        this.world.stand = buildStand(scene, v, null);
      })
      .finally(() => {
        loading.remove();
        if (this.disposed) return;
        engine.runRenderLoop(() => this.frame());
        this.hint(`${MEETING_HOUSE.from}: "${MEETING_HOUSE.text}"`, 12);
      });
  }

  // ------------------------------------------------------------------ loop

  private frame() {
    if (this.disposed) return;
    const dt = Math.min(0.1, this.engine.getDeltaTime() / 1000);
    if (!this.paused && !this.done) {
      const scale = this.fastForward && this.mode.canFastForward() ? 3 : 1;
      this.acc += dt * scale;
      let n = 0;
      while (this.acc >= STEP && n++ < 24 && !this.done) {
        this.mode.step(STEP);
        this.acc -= STEP;
        this.clock += STEP;
      }
      if (n >= 24) this.acc = 0;
      this.lookIdle += dt;
      this.flowTimer -= dt;
      if (this.flowLines && this.flowTimer <= 0) this.drawFlow();
    }
    if (!this.done) this.mode.frame(dt);
    this.audio.update(dt, this.mode.name === 'canoe' ? this.canoe.speed : this.mode.name === 'raft' ? 1 : 0.3);
    this.placeCamera(dt);
    this.water.update(this.paused ? 0 : dt, this.camPos, LOOK);
    this.banks?.update(this.camPos);
    this.updateHud(dt);
    this.scene.render();
  }

  private placeCamera(dt: number) {
    const r = this.rig;
    if (r.recenter && this.lookIdle > 2.5) r.yaw *= Math.exp(-dt * 0.8);
    const yaw = r.baseYaw + r.yaw;
    const t = r.target;
    const want = new Vector3(
      t.x - Math.sin(yaw) * Math.cos(r.pitch) * r.dist,
      t.y + Math.sin(r.pitch) * r.dist,
      t.z - Math.cos(yaw) * Math.cos(r.pitch) * r.dist,
    );
    const floor = Math.max(0.7, this.valley.groundAt(want.x, want.z) + 1.2);
    if (want.y < floor) want.y = floor;
    const k = 1 - Math.exp(-dt * 6);
    this.camPos = Vector3.Lerp(this.camPos.lengthSquared() ? this.camPos : want, want, k);
    this.cam.position.copyFrom(this.camPos);
    if (r.shake > 0.01) {
      this.cam.position.addInPlace(new Vector3((Math.random() - 0.5) * r.shake, (Math.random() - 0.5) * r.shake, (Math.random() - 0.5) * r.shake));
      r.shake *= Math.exp(-dt * 5);
    }
    this.cam.setTarget(t);
  }

  private goto(next: 'forest' | 'raft' | 'done') {
    this.mode.dispose();
    this.showMeter(null);
    if (next === 'done') { this.done = true; this.finish(); return; }
    this.mode = next === 'forest' ? new ForestMode(this.ctx) : new RaftMode(this.ctx);
    this.modeChanged();
    if (this.rig.freeMouse && document.pointerLockElement) { this.unlocking = true; document.exitPointerLock(); }
  }

  private modeChanged() {
    this.ui.panel.replaceChildren(this.mode.panel());
    const lines = [...this.mode.help(),
      [h('kbd', null, 'M'), ' map  ', h('kbd', null, 'J'), ' journal  ', h('kbd', null, 'F3'), ' currents  ', h('kbd', null, 'H'), ' hide help'],
      ['Click to look around with the mouse · wheel to zoom · ', h('kbd', null, 'Esc'), ' pause']];
    this.ui.help.replaceChildren(h('b', null, this.mode.name === 'canoe' ? 'Paddling' : this.mode.name === 'forest' ? 'In the forest' : 'On the raft'),
      ...lines.map((l) => h('div', null, ...l)));
  }

  /** The point on the water surface under the mouse pointer. */
  private pickWater(): { x: number; z: number } | null {
    const ray = this.scene.createPickingRay(this.scene.pointerX, this.scene.pointerY, null, this.cam);
    const d = ray.intersectsPlane(Plane.FromPositionAndNormal(Vector3.Zero(), Vector3.Up()));
    if (d === null) return null;
    const p = ray.origin.add(ray.direction.scale(d));
    return { x: p.x, z: p.z };
  }

  // ------------------------------------------------------------------ input

  private bindInput() {
    const on = <K extends keyof (WindowEventMap & DocumentEventMap)>(t: EventTarget, type: K, f: (e: (WindowEventMap & DocumentEventMap)[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, f as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, f as EventListener, opts));
    };
    on(window, 'keydown', (e) => {
      if (['Tab', 'Space', 'F3'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      const k = e.code;
      this.keys.add(k);
      if (k === 'Escape') { if (this.mapOpen) this.toggleMap(); else this.togglePause(); return; }
      if (this.paused || this.done) return;
      switch (k) {
        case 'Tab': this.fastForward = true; return;
        case 'KeyM': this.toggleMap(); return;
        case 'KeyJ': this.toggleJournal(); return;
        case 'KeyH': this.ui.help.classList.toggle('hidden'); return;
        case 'F3': this.toggleFlow(); return;
      }
      this.mode.key(k, true);
    });
    on(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Tab') this.fastForward = false;
      if (!this.paused && !this.done) this.mode.key(e.code, false);
    });
    on(window, 'blur', () => { this.keys.clear(); this.fastForward = false; });
    on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    on(this.canvas, 'pointerdown', (e) => {
      this.canvas.focus();
      if (this.paused || this.done) return;
      if (!this.rig.freeMouse && document.pointerLockElement !== this.canvas) {
        void this.canvas.requestPointerLock?.();
        return; // the click that captures the mouse isn't an action
      }
      this.mode.pointer(e.button, true);
    });
    on(window, 'pointerup', (e) => { if (!this.paused && !this.done) this.mode.pointer(e.button, false); });
    on(window, 'pointermove', (e) => {
      if (document.pointerLockElement !== this.canvas || this.paused) return;
      this.rig.yaw += e.movementX * 0.0035;
      this.rig.pitch += e.movementY * 0.0035 * (this.settings.invertLook ? 1 : -1);
      this.rig.pitch = Math.max(0.02, Math.min(1.3, this.rig.pitch));
      this.lookIdle = 0;
    });
    on(this.canvas, 'wheel', (e) => {
      e.preventDefault();
      if (this.mode.wheel?.(e.deltaY)) return;
      this.rig.dist = Math.max(3, Math.min(40, this.rig.dist * Math.exp(e.deltaY * 0.001)));
    }, { passive: false });
    on(document, 'pointerlockchange', () => {
      // Esc releases the mouse before any keydown reaches the page: treat that as "pause".
      const lost = document.pointerLockElement !== this.canvas;
      if (lost && this.unlocking) { this.unlocking = false; return; }
      if (lost && !this.rig.freeMouse && !this.paused && !this.done && !this.disposed) this.togglePause();
    });
    on(document, 'visibilitychange', () => { if (document.hidden && !this.paused && !this.done) this.togglePause(); });
  }

  // ------------------------------------------------------------------ HUD

  private buildHud() {
    const root = uiRoot();
    root.innerHTML = '';
    this.ui = {
      panel: h('div', { class: 'hud-left' }),
      objective: h('div', { class: 'objective' }),
      timer: h('div', { class: 'timer' }),
      hint: h('div', { class: 'hint' }),
      prompt: h('div', { class: 'prompt' }),
      meter: h('div', { class: 'meter hidden' }, h('div', { class: 'zone' }), h('div', { class: 'fill' }), h('span', null)),
      card: h('div', { class: 'card-slot hidden' }),
      help: h('div', { class: 'help' }),
      compass: h('div', { class: 'compass' }, h('span', { class: 'needle' }, '▲')),
      backend: h('div', { class: 'backend' }, this.backend),
    };
    root.appendChild(h('div', { class: 'hud' },
      h('div', { class: 'hud-top' }, this.ui.objective, this.ui.timer),
      this.ui.panel, this.ui.compass, this.ui.meter, this.ui.prompt, this.ui.hint, this.ui.card, this.ui.help, this.ui.backend,
    ));
  }

  private showMeter(m: { value: number; zone: [number, number]; label: string } | null) {
    const el = this.ui.meter;
    el.classList.toggle('hidden', !m);
    if (!m) return;
    const [zone, fill, label] = [...el.children] as HTMLElement[];
    zone.style.bottom = `${m.zone[0] * 100}%`;
    zone.style.height = `${(Math.min(1, m.zone[1]) - m.zone[0]) * 100}%`;
    fill.style.height = `${Math.min(1, Math.max(0, m.value)) * 100}%`;
    fill.classList.toggle('hot', m.value >= m.zone[0] && m.value <= m.zone[1]);
    label.textContent = m.label;
  }

  private updateHud(dt: number) {
    const t = this.journey.times;
    this.ui.timer.textContent = fmtTime(t.up + t.forest + t.down);
    if (!this.done) {
      this.ui.objective.textContent = this.mode.objective();
      const g = this.mode.goal();
      const needle = this.ui.compass.firstChild as HTMLElement;
      this.ui.compass.classList.toggle('hidden', !g);
      if (g) {
        const camYaw = this.rig.baseYaw + this.rig.yaw;
        const bearing = Math.atan2(g.x - this.rig.target.x, g.z - this.rig.target.z) - camYaw;
        needle.style.transform = `rotate(${bearing}rad)`;
      }
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.ui.hint.classList.remove('show');
    }
    if (this.mapOpen) this.drawMap();
  }

  private hint(text: string, secs: number) {
    this.ui.hint.textContent = text;
    this.ui.hint.classList.add('show');
    this.hintTimer = secs;
  }

  private toggleJournal() {
    const open = document.querySelector('.journal');
    if (open) { open.remove(); return; }
    const c = this.journey.commission;
    uiRoot().appendChild(h('div', { class: 'journal panel' },
      h('h2', null, 'Journal'),
      h('b', null, c.title),
      h('p', null, `${c.from}: "${c.text}"`),
      h('p', null, `Wanted: ${c.beams} hardwood beams (mahogany or iroko), at least ${c.beamLength} m long.`),
      h('p', { class: 'note' }, 'J to close'),
    ));
  }

  // ------------------------------------------------------------------ map

  private toggleMap() {
    this.mapOpen = !this.mapOpen;
    let el = document.querySelector('.map') as HTMLCanvasElement | null;
    if (!this.mapOpen) { el?.remove(); return; }
    if (!el) {
      el = h('canvas', { class: 'map', width: 520, height: 520 });
      uiRoot().appendChild(el);
    }
    if (!this.bankPolys) {
      const left: { x: number; z: number }[] = [], right: { x: number; z: number }[] = [];
      for (let i = 0; i < this.course.samples.length; i += 2) {
        const c = this.course.samples[i];
        left.push(this.course.pointAt(c.s, c.width / 2));
        right.push(this.course.pointAt(c.s, -c.width / 2));
      }
      this.bankPolys = { left, right };
    }
    this.drawMap();
  }

  private drawMap() {
    const el = document.querySelector('.map') as HTMLCanvasElement | null;
    if (!el || !this.bankPolys) return;
    const g = el.getContext('2d')!;
    const { left, right } = this.bankPolys;
    const all = [...left, ...right];
    const minX = Math.min(...all.map((p) => p.x)), maxX = Math.max(...all.map((p) => p.x));
    const minZ = Math.min(...all.map((p) => p.z)), maxZ = Math.max(...all.map((p) => p.z));
    const span = Math.max(maxX - minX, maxZ - minZ) * 1.1;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const W = el.width;
    const P = (x: number, z: number): [number, number] => [W / 2 + ((x - cx) / span) * W, W / 2 - ((z - cz) / span) * W];
    g.fillStyle = '#3f5a2a';
    g.fillRect(0, 0, W, W);
    g.beginPath();
    left.forEach((p, i) => (i ? g.lineTo(...P(p.x, p.z)) : g.moveTo(...P(p.x, p.z))));
    for (let i = right.length - 1; i >= 0; i--) g.lineTo(...P(right[i].x, right[i].z));
    g.closePath();
    g.fillStyle = '#7a6a45';
    g.fill();
    g.strokeStyle = '#d9c99a';
    g.lineWidth = 1;
    g.stroke();
    const mark = (v: { x: number; z: number }, color: string, label: string) => {
      const [x, y] = P(v.x, v.z);
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f4ead0';
      g.font = '14px Georgia, serif';
      g.fillText(label, x + 9, y + 5);
    };
    mark(this.world.village, '#e8b04a', 'Bosambe');
    mark(this.valley.landing.bay, '#d23a24', 'Forest landing');
    const me = this.rig.target;
    const [x, y] = P(me.x, me.z);
    g.save();
    g.translate(x, y);
    g.rotate(this.rig.baseYaw + (this.mode.name === 'forest' ? this.rig.yaw : 0));
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(0, -9);
    g.lineTo(5, 7);
    g.lineTo(-5, 7);
    g.closePath();
    g.fill();
    g.restore();
    g.fillStyle = '#f4ead0';
    g.font = '13px Georgia, serif';
    g.fillText('N ↑   upstream is north · M to close', 12, W - 12);
  }

  // ------------------------------------------------------------------ flow arrows (F3)

  private toggleFlow() {
    if (this.flowLines) { this.flowLines.dispose(); this.flowLines = null; return; }
    this.drawFlow();
  }

  private drawFlow() {
    this.flowTimer = 0.3;
    const lines: Vector3[][] = [];
    const colors: Color4[][] = [];
    const s = this.rig.target;
    for (let i = -10; i <= 10; i++)
      for (let j = -10; j <= 10; j++) {
        const x = Math.round(s.x / 4) * 4 + i * 4, z = Math.round(s.z / 4) * 4 + j * 4;
        if (this.course.depthAt(x, z) <= 0.05) continue;
        const f = this.course.flowAt(x, z);
        const sp = Math.hypot(f.x, f.z);
        const a = new Vector3(x, 0.15, z), b = new Vector3(x + f.x * 1.6, 0.15, z + f.z * 1.6);
        const side = new Vector3(-f.z, 0, f.x).scale(0.25 / Math.max(sp, 0.01));
        const head = b.subtract(new Vector3(f.x, 0, f.z).scale(0.35 / Math.max(sp, 0.01)));
        lines.push([a, b], [b, head.add(side)], [b, head.subtract(side)]);
        const c = Color3.Lerp(new Color3(0.3, 0.6, 1), new Color3(1, 0.3, 0.2), Math.min(1, sp / 2)).toColor4(1);
        colors.push([c, c], [c, c], [c, c]);
      }
    this.flowLines?.dispose();
    this.flowLines = MeshBuilder.CreateLineSystem('flow', { lines, colors }, this.scene);
    this.flowLines.isPickable = false;
  }

  // ------------------------------------------------------------------ pause and finish

  private togglePause() {
    if (this.done) return;
    this.paused = !this.paused;
    document.querySelector('.pause')?.remove();
    this.audio.suspend(this.paused);
    if (!this.paused) return;
    if (document.pointerLockElement) document.exitPointerLock();
    const s = this.settings;
    const sel = <T extends string>(value: T, opts: [T, string][], onChange: (v: T) => void) =>
      h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T) },
        ...opts.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
    const check = (label: string, value: boolean, set: (v: boolean) => void) =>
      h('label', null, h('input', { type: 'checkbox', checked: value, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); this.hooks.settingsChanged(s, false); } }), ` ${label}`);
    const note = h('div', { class: 'note' });
    uiRoot().appendChild(h('div', { class: 'pause' },
      h('div', { class: 'panel' },
        h('h2', null, 'Paused'),
        h('button', { onclick: () => this.togglePause() }, 'Resume'),
        h('label', null, 'Quality ', sel(s.quality, [['high', 'High'], ['low', 'Low (older PCs)']], (v) => {
          s.quality = v; this.hooks.settingsChanged(s, false); note.textContent = 'Applies when you restart the trip.';
        })),
        h('label', null, 'Renderer ', sel(s.renderer, [['auto', 'Auto (WebGPU if available)'], ['webgl', 'WebGL']], (v) => {
          s.renderer = v; this.hooks.settingsChanged(s, false); note.textContent = 'Applies after reloading the page.';
        })),
        h('label', null, 'Volume ', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.volume, oninput: (e: Event) => {
          s.volume = Number((e.target as HTMLInputElement).value); this.audio.setVolume(s.volume); this.hooks.settingsChanged(s, false);
        } })),
        check('Invert mouse look up/down', s.invertLook, (v) => { s.invertLook = v; }),
        check('Timing assist (every stroke counts as good)', s.assist, (v) => { s.assist = v; }),
        note,
        h('div', { class: 'row' },
          h('button', { onclick: () => this.hooks.restart(false) }, 'Restart trip'),
          h('button', { onclick: () => this.hooks.restart(true) }, 'New river'),
        ),
        h('button', { class: 'secondary', onclick: () => this.hooks.quit() }, '← All games'),
        h('div', { class: 'note' }, `River #${s.seed} · ${this.backend}`),
      )));
  }

  private finish() {
    if (document.pointerLockElement) document.exitPointerLock();
    const raft = this.mode instanceof RaftMode ? this.mode.raft : null;
    const delivered = raft ? raft.parts.map((p) => p.log) : [];
    const d = judge(this.journey.commission, delivered);
    const t = this.journey.times, total = t.up + t.forest + t.down;
    const seed = this.settings.seed;
    const best = loadBest(seed);
    const newBest = d.complete && (!best.total || total < best.total);
    if (newBest) saveBest(seed, { up: best.up && best.up < t.up ? best.up : t.up, total });
    const row = (label: string, v: string) => h('tr', null, h('td', null, label), h('td', null, v));
    uiRoot().appendChild(h('div', { class: 'pause' },
      h('div', { class: 'panel finish' },
        h('h2', null, d.complete ? 'Home with the beams' : 'Home again'),
        h('p', null, 'Drums roll out across the water as the raft noses onto the sand at Bosambe. Children race along the bank shouting Kito\'s name.'),
        h('p', { class: 'reply' }, `${this.journey.commission.from}: ${d.reply}`),
        h('table', { class: 'times' },
          row('Beams', `${d.beams} of ${this.journey.commission.beams}`),
          row('Timber', `${d.logs} logs · worth ${d.value} cowries`),
          row('Upriver', fmtTime(t.up)),
          row('In the forest', fmtTime(t.forest)),
          row('Downriver', fmtTime(t.down)),
          row('Whole trip', `${fmtTime(total)}${newBest ? ' — best yet!' : best.total ? ` (best ${fmtTime(best.total)})` : ''}`),
        ),
        h('div', { class: 'row' },
          h('button', { onclick: () => this.hooks.restart(false) }, 'Another trip'),
          h('button', { onclick: () => this.hooks.restart(true) }, 'New river'),
        ),
        h('button', { class: 'secondary', onclick: () => this.hooks.quit() }, '← All games'),
      )));
  }

  dispose() {
    this.disposed = true;
    this.cleanup.forEach((f) => f());
    this.engine.stopRenderLoop();
    if (document.pointerLockElement) document.exitPointerLock();
    this.mode.dispose();
    this.scene.dispose();
    uiRoot().innerHTML = '';
  }

  /** For automated tests and debugging. */
  debug() {
    return { canoe: this.canoe, course: this.course, valley: this.valley, world: this.world, mode: this.mode, journey: this.journey, rig: this.rig, done: this.done };
  }
}
