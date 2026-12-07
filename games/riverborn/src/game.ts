// The M0 journey: from the village, paddle upstream to the forest landing, then ride home.
// Owns the scene, the fixed-step simulation, input, the chase camera, the HUD, the map and pause.

import {
  Color3, FreeCamera, LinesMesh, MeshBuilder, Scene, Vector3, type AbstractEngine,
} from '@babylonjs/core';
import { RiverAudio } from './audio';
import { CanoeView } from './render/canoe';
import { Water } from './render/water';
import { LOOK, buildWorld, type WorldView } from './render/world';
import { RiverCourse } from './river/course';
import { saveBest, loadBest, type Settings } from './settings';
import { CanoeSim, type CanoeEvent, type WaterEnv } from './sim/canoe';
import { fmtTime, h, uiRoot } from './ui/dom';

type Phase = 'up' | 'down' | 'done';

export interface GameHooks {
  /** Leave to the title screen / launcher. */
  quit(): void;
  /** Start again (same or new river); the caller rebuilds the game. */
  restart(newRiver: boolean): void;
  /** Settings changed (some need a restart, which the caller handles). */
  settingsChanged(s: Settings, needsRebuild: boolean): void;
}

const STEP = 1 / 60;

export class Game {
  readonly scene: Scene;
  readonly course: RiverCourse;
  readonly sim: CanoeSim;
  private world: WorldView;
  private water: Water;
  private view: CanoeView;
  private cam: FreeCamera;
  private env: WaterEnv;
  private acc = 0;
  private t = 0;
  private phase: Phase = 'up';
  private runTime = 0;
  private upTime = 0;
  private paused = false;
  private disposed = false;
  // Camera orbit around the canoe (relative to its heading), pitch and distance.
  private camYaw = 0;
  private camPitch = 0.32;
  private camDist = 9;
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
    this.world = buildWorld(scene, this.course, settings.quality);
    this.water = new Water(scene, this.course, engine.isWebGPU, settings.quality);
    this.view = new CanoeView(scene);
    const c = this.course;
    this.env = { flowAt: (x, z) => c.flowAt(x, z), depthAt: (x, z) => c.depthAt(x, z), obstacles: c.obstacles };

    // Start at the village landing, facing upstream.
    const v = c.landmarks.find((l) => l.id === 'village')!;
    const vs = c.at(v.s);
    // The deepest water within a few metres of the landing, so the canoe starts afloat.
    let n = v.side * (vs.width / 2 - 5);
    for (let k = 5; k < vs.width / 2; k += 1) {
      n = v.side * (vs.width / 2 - k);
      const q = c.pointAt(v.s - 6, n);
      if (c.depthAt(q.x, q.z) > 1.0) break;
    }
    const start = c.pointAt(v.s - 6, n);
    this.sim = new CanoeSim(start.x, start.z, vs.theta + Math.PI);

    this.cam = new FreeCamera('cam', new Vector3(start.x, 4, start.z - 10), scene);
    this.cam.minZ = 0.2;
    this.cam.maxZ = 2600;
    this.cam.fov = 0.9;
    this.placeCamera(1);
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, settings.quality === 'high' ? 1.5 : 1));

    this.buildHud();
    this.bindInput();
    this.hint('Paddle upstream to the forest landing — look for the red cloth. A / D or the mouse buttons to paddle, alternating.', 9);
    engine.runRenderLoop(() => this.frame());
  }

  // ------------------------------------------------------------------ loop

  private frame() {
    if (this.disposed) return;
    const dt = Math.min(0.1, this.engine.getDeltaTime() / 1000);
    if (!this.paused) {
      const scale = this.fastForward && !this.sim.stroke && !this.sim.holding && this.phase !== 'done' ? 3 : 1;
      this.acc += dt * scale;
      let n = 0;
      while (this.acc >= STEP && n++ < 24) {
        this.sim.step(STEP, this.env);
        this.acc -= STEP;
        this.t += STEP;
        if (this.phase !== 'done') this.runTime += STEP;
      }
      if (n >= 24) this.acc = 0;
      for (const e of this.sim.drainEvents()) this.onEvent(e);
      this.checkObjective();
      this.audio.update(dt, this.sim.speed);
      this.lookIdle += dt;
      this.flowTimer -= dt;
      if (this.flowLines && this.flowTimer <= 0) this.drawFlow();
    }
    this.view.update(this.sim, this.water.clock);
    this.placeCamera(dt);
    this.water.update(this.paused ? 0 : dt, this.camPos, LOOK);
    this.updateHud(dt);
    this.scene.render();
  }

  private placeCamera(dt: number) {
    const s = this.sim;
    // Drift back behind the canoe when the player hasn't looked around for a while.
    if (this.lookIdle > 2.5) this.camYaw *= Math.exp(-dt * 0.8);
    const yaw = s.psi + this.camYaw;
    const d = this.camDist;
    const target = new Vector3(s.x, 1.0, s.z);
    const want = new Vector3(
      s.x - Math.sin(yaw) * Math.cos(this.camPitch) * d,
      1.0 + Math.sin(this.camPitch) * d,
      s.z - Math.cos(yaw) * Math.cos(this.camPitch) * d,
    );
    const floor = Math.max(0.7, this.world.groundAt(want.x, want.z) + 1.2);
    if (want.y < floor) want.y = floor;
    const k = 1 - Math.exp(-dt * 6);
    this.camPos = Vector3.Lerp(this.camPos.lengthSquared() ? this.camPos : want, want, k);
    this.cam.position.copyFrom(this.camPos);
    this.cam.setTarget(target);
  }

  private onEvent(e: CanoeEvent) {
    const s = this.sim;
    switch (e) {
      case 'catch':
        if (s.stroke?.kind !== 'pole') this.audio.splash(s.stroke?.power ?? 1);
        if (s.streak > 0 && s.stroke?.kind === 'forward' && s.stroke.power === 1) this.audio.kalimba(s.streak);
        break;
      case 'rushed': this.hint('Too quick — let each stroke finish before the next.', 3); break;
      case 'tooDeep': this.hint('Too deep to pole here. The pole only reaches the bottom in the shallows.', 3); break;
      case 'tired': this.hint('You are tiring. Rest your arms: drift, or hold on to the bank or a snag (E).', 4); break;
      case 'ground': this.audio.scrape(); this.hint('Scraping the sandbar. Back off (S) or pole off (Q).', 3); break;
      case 'bump': this.audio.bump(); break;
      case 'grab': this.hint('Holding on. Catch your breath — E to let go.', 3); break;
      case 'noGrip': this.hint('Nothing to hold on to here. Get close to the bank, a rock or a snag.', 3); break;
      case 'release': break;
    }
  }

  private checkObjective() {
    if (this.phase === 'done') return;
    const target = this.phase === 'up' ? this.world.forest : this.world.village;
    const d = Math.hypot(this.sim.x - target.x, this.sim.z - target.z);
    if (d > 14) return;
    if (this.phase === 'up') {
      this.phase = 'down';
      this.upTime = this.runTime;
      this.audio.fanfare();
      this.hint(`The forest landing, in ${fmtTime(this.upTime)}. In the full game, this is where the timber work begins. For now — let the river carry you home.`, 10);
    } else {
      this.phase = 'done';
      this.audio.fanfare();
      this.finish();
    }
  }

  // ------------------------------------------------------------------ input

  private bindInput() {
    const on = <K extends keyof (WindowEventMap & DocumentEventMap)>(t: EventTarget, type: K, f: (e: (WindowEventMap & DocumentEventMap)[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(type, f as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(type, f as EventListener, opts));
    };
    const stroke = (side: 'left' | 'right') => { if (!this.paused && this.phase !== 'done') this.sim.paddle(side); };
    on(window, 'keydown', (e) => {
      if (e.repeat) { if (e.code === 'Tab') e.preventDefault(); return; }
      const k = e.code;
      this.keys.add(k);
      if (k === 'Escape') { this.togglePause(); return; }
      if (this.paused) return;
      switch (k) {
        case 'KeyA': stroke('left'); break;
        case 'KeyD': stroke('right'); break;
        case 'KeyS': this.sim.backPaddle(); break;
        case 'KeyQ': this.sim.pole(this.env); break;
        case 'KeyE': this.sim.toggleHold(this.env); break;
        case 'Tab': e.preventDefault(); this.fastForward = true; break;
        case 'KeyM': this.toggleMap(); break;
        case 'KeyH': this.ui.help.classList.toggle('hidden'); break;
        case 'F3': e.preventDefault(); this.toggleFlow(); break;
      }
    });
    on(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'KeyA') this.sim.release('left');
      if (e.code === 'KeyD') this.sim.release('right');
      if (e.code === 'Tab') this.fastForward = false;
    });
    on(window, 'blur', () => { this.keys.clear(); this.fastForward = false; });
    on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    on(this.canvas, 'pointerdown', (e) => {
      this.canvas.focus();
      if (this.paused) return;
      if (document.pointerLockElement !== this.canvas) {
        void this.canvas.requestPointerLock?.();
        return; // the click that captures the mouse isn't a stroke
      }
      if (e.button === 0) stroke('left');
      else if (e.button === 2) stroke('right');
    });
    on(window, 'pointerup', (e) => {
      if (e.button === 0) this.sim.release('left');
      else if (e.button === 2) this.sim.release('right');
    });
    on(window, 'pointermove', (e) => {
      if (document.pointerLockElement !== this.canvas || this.paused) return;
      this.camYaw += e.movementX * 0.0035;
      this.camPitch += e.movementY * 0.0035 * (this.settings.invertLook ? 1 : -1);
      this.camPitch = Math.max(0.05, Math.min(1.25, this.camPitch));
      this.lookIdle = 0;
    });
    on(this.canvas, 'wheel', (e) => {
      e.preventDefault();
      this.camDist = Math.max(4.5, Math.min(26, this.camDist * Math.exp(e.deltaY * 0.001)));
    }, { passive: false });
    on(document, 'pointerlockchange', () => {
      // Esc releases the mouse before any keydown reaches the page: treat that as "pause".
      if (document.pointerLockElement !== this.canvas && !this.paused && this.phase !== 'done' && !this.disposed) this.togglePause();
    });
    on(document, 'visibilitychange', () => { if (document.hidden && !this.paused && this.phase !== 'done') this.togglePause(); });
  }

  // ------------------------------------------------------------------ HUD

  private buildHud() {
    const root = uiRoot();
    root.innerHTML = '';
    const pips = h('div', { class: 'pips' }, ...[0, 1, 2, 3].map(() => h('i')));
    this.ui = {
      stamina: h('div', { class: 'bar-fill' }),
      pips,
      objective: h('div', { class: 'objective' }),
      timer: h('div', { class: 'timer' }),
      speed: h('div', { class: 'speed' }),
      hint: h('div', { class: 'hint' }),
      help: h('div', { class: 'help' },
        h('b', null, 'Paddling'),
        h('div', null, h('kbd', null, 'A'), ' / ', h('kbd', null, 'D'), ' or left / right mouse — stroke on that side'),
        h('div', null, 'Alternate sides in a steady rhythm; hold a stroke to sweep (turn)'),
        h('div', null, h('kbd', null, 'S'), ' back stroke  ', h('kbd', null, 'Q'), ' pole (shallows)  ', h('kbd', null, 'E'), ' hold the bank'),
        h('div', null, h('kbd', null, 'Tab'), ' drift faster  ', h('kbd', null, 'M'), ' map  ', h('kbd', null, 'F3'), ' currents  ', h('kbd', null, 'H'), ' hide help'),
        h('div', null, 'Click to look around with the mouse · wheel to zoom · ', h('kbd', null, 'Esc'), ' pause'),
      ),
      compass: h('div', { class: 'compass' }, h('span', { class: 'needle' }, '▲')),
      backend: h('div', { class: 'backend' }, this.backend),
    };
    const hud = h('div', { class: 'hud' },
      h('div', { class: 'hud-top' }, this.ui.objective, this.ui.timer),
      h('div', { class: 'hud-left' },
        h('div', { class: 'label' }, 'Stamina'),
        h('div', { class: 'bar' }, this.ui.stamina),
        h('div', { class: 'label' }, 'Rhythm'),
        pips,
        this.ui.speed,
      ),
      this.ui.compass,
      this.ui.hint,
      this.ui.help,
      this.ui.backend,
    );
    root.appendChild(hud);
  }

  private updateHud(dt: number) {
    const s = this.sim;
    this.ui.stamina.style.width = `${Math.round(s.stamina * 100)}%`;
    this.ui.stamina.classList.toggle('low', s.stamina < 0.25);
    [...this.ui.pips.children].forEach((p, i) => p.classList.toggle('on', i < s.streak));
    this.ui.speed.textContent = `${(s.speed * 3.6).toFixed(1)} km/h${s.holding ? ' · holding on' : s.grounded ? ' · aground' : ''}${this.fastForward ? ' · ⏩' : ''}`;
    this.ui.timer.textContent = fmtTime(this.runTime);
    if (this.phase !== 'done') {
      const target = this.phase === 'up' ? 'forest' : 'village';
      const l = this.course.landmarks.find((m) => m.id === target)!;
      const here = this.course.project(s.x, s.z).s;
      const left = Math.max(0, Math.abs(l.s - here));
      const dir = l.s < here ? 'upstream' : 'downstream';
      this.ui.objective.textContent = this.phase === 'up'
        ? `Paddle to the forest landing · ${Math.round(left)} m ${dir}`
        : `Return to the village · ${Math.round(left)} m ${dir}`;
      // The compass points at the target.
      const tp = this.phase === 'up' ? this.world.forest : this.world.village;
      const camYaw = s.psi + this.camYaw;
      const bearing = Math.atan2(tp.x - s.x, tp.z - s.z) - camYaw;
      (this.ui.compass.firstChild as HTMLElement).style.transform = `rotate(${bearing}rad)`;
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
    // North (+z, upstream) at the top.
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
    const mark = (v: Vector3, color: string, label: string) => {
      const [x, y] = P(v.x, v.z);
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, 6, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f4ead0';
      g.font = '14px Georgia, serif';
      g.fillText(label, x + 9, y + 5);
    };
    mark(this.world.village, '#e8b04a', 'Village');
    mark(this.world.forest, '#d23a24', 'Forest landing');
    const [x, y] = P(this.sim.x, this.sim.z);
    g.save();
    g.translate(x, y);
    g.rotate(this.sim.psi);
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
    const colors: import('@babylonjs/core').Color4[][] = [];
    const s = this.sim;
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
    if (this.phase === 'done') return;
    this.paused = !this.paused;
    document.querySelector('.pause')?.remove();
    this.audio.suspend(this.paused);
    if (!this.paused) return;
    if (document.pointerLockElement) document.exitPointerLock();
    const s = this.settings;
    const sel = <T extends string>(value: T, opts: [T, string][], onChange: (v: T) => void) =>
      h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T) },
        ...opts.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
    const note = h('div', { class: 'note' });
    const panel = h('div', { class: 'pause' },
      h('div', { class: 'panel' },
        h('h2', null, 'Paused'),
        h('button', { onclick: () => this.togglePause() }, 'Resume'),
        h('label', null, 'Quality ', sel(s.quality, [['high', 'High'], ['low', 'Low (older PCs)']], (v) => {
          s.quality = v; this.hooks.settingsChanged(s, false); note.textContent = 'Applies when you restart the run.';
        })),
        h('label', null, 'Renderer ', sel(s.renderer, [['auto', 'Auto (WebGPU if available)'], ['webgl', 'WebGL']], (v) => {
          s.renderer = v; this.hooks.settingsChanged(s, false); note.textContent = 'Applies after reloading the page.';
        })),
        h('label', null, 'Volume ', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s.volume, oninput: (e: Event) => {
          s.volume = Number((e.target as HTMLInputElement).value); this.audio.setVolume(s.volume); this.hooks.settingsChanged(s, false);
        } })),
        h('label', null, h('input', { type: 'checkbox', checked: s.invertLook, onchange: (e: Event) => {
          s.invertLook = (e.target as HTMLInputElement).checked; this.hooks.settingsChanged(s, false);
        } }), ' Invert mouse look up/down'),
        note,
        h('div', { class: 'row' },
          h('button', { onclick: () => this.hooks.restart(false) }, 'Restart run'),
          h('button', { onclick: () => this.hooks.restart(true) }, 'New river'),
        ),
        h('button', { class: 'secondary', onclick: () => this.hooks.quit() }, '← All games'),
        h('div', { class: 'note' }, `River #${s.seed} · ${this.backend}`),
      ));
    uiRoot().appendChild(panel);
  }

  private finish() {
    if (document.pointerLockElement) document.exitPointerLock();
    const seed = this.settings.seed;
    const best = loadBest(seed);
    const total = this.runTime, up = this.upTime;
    const newUp = !best.up || up < best.up, newTotal = !best.total || total < best.total;
    saveBest(seed, { up: newUp ? up : best.up, total: newTotal ? total : best.total });
    const row = (label: string, t: number, prev: number | undefined, isNew: boolean) =>
      h('tr', null, h('td', null, label), h('td', null, fmtTime(t)), h('td', { class: isNew ? 'new' : '' }, isNew ? (prev ? `best! (was ${fmtTime(prev)})` : 'first time') : `best ${fmtTime(prev!)}`));
    uiRoot().appendChild(h('div', { class: 'pause' },
      h('div', { class: 'panel' },
        h('h2', null, 'Home again'),
        h('p', null, 'The village fires are lit as you draw the canoe up on the sand.'),
        h('table', { class: 'times' },
          row('Upriver', up, best.up, newUp),
          row('Round trip', total, best.total, newTotal),
        ),
        h('div', { class: 'row' },
          h('button', { onclick: () => this.hooks.restart(false) }, 'Paddle again'),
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
    this.scene.dispose();
    uiRoot().innerHTML = '';
  }

  /** For automated tests and debugging. */
  debug() {
    return { sim: this.sim, course: this.course, world: this.world, phase: this.phase, runTime: this.runTime, cam: this.camPos };
  }
}
