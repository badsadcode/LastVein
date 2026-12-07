// The game controller. Owns the state and wires simulation, rendering, UI and audio together.
// Gameplay rules live in src/game; this file only orchestrates.

import { MeshBuilder, Vector3 } from '@babylonjs/core';
import { sound } from './audio/sound';
import { subRng } from '../../../shared/rng';
import { ITEMS } from './content/items';
import { LOCATION_BY_ID } from './content/locations';
import { NPCS } from './content/npcs';
import {
  barReading, breakOutcrop, burnLantern, catchFish, huntResult, lanternHoursLeft, mineSeam, panGravel, prospectBar, prospectOutcrop,
  seamReading, shoot,
} from './game/actions';
import { candidateLabel, collectPage } from './game/clues';
import { rollEncounter } from './game/encounters';
import { generateMystery, type Mystery } from './game/mystery';
import { deleteLocal, exportSave, hasLocalSave, importSaveFile, loadLocal, saveLocal, saveSettings, type Settings } from './game/save';
import { camp, dayRng, drink, eat, passTime, planRoute, refillWater, rescue, travelLeg, useMedkit, type TickResult } from './game/sim';
import { addItem, count, has, isDaylight, newGame, note, type GameState } from './game/state';
import { mineLayout, readingFor, remaining, type Outcrop, type PlacerBar, type Seam } from './game/world';
import { Actor } from './render/assets';
import { Animal, Bats, MuleFollower, Snake } from './render/creatures';
import type { EngineInfo } from '../../../shared/engine';
import { buildLocation, type LocationView, type Poi } from './render/location';
import { buildMine, CELL, type MineView } from './render/mine';
import { PlayerController, type MoveEnv } from './render/player';
import { Stage } from './render/stage';
import { closeAllModals, closeTopModal, h, messageBox, modalOpen, openModal, toast, uiRoot } from './ui/dom';
import type { GameApi } from './ui/gameapi';
import { Hud } from './ui/hud';
import { drawMap, MAP_H, MAP_W, SCALE } from './ui/mapview';
import { fishMinigame, panMinigame } from './ui/minigames';
import {
  openDefeat, openDialogue, openInventory, openMap, openNotebook, openNotices, openPause, openSummary, runEncounter,
} from './ui/panels';

/** Real seconds per game hour while exploring. */
const SECONDS_PER_HOUR = 100;

interface NpcActor { id: string; actor: Actor | null; pos: Vector3; yaw: number }

export class Game implements GameApi {
  s!: GameState;
  m!: Mystery;
  stage: Stage;
  player: PlayerController;
  hud: Hud;
  backend: string;
  private view: LocationView | null = null;
  private mine: MineView | null = null;
  private env: MoveEnv | null = null;
  private pois: Poi[] = [];
  private npcs: NpcActor[] = [];
  private animals: Animal[] = [];
  private snakes: Snake[] = [];
  private bats: Bats[] = [];
  private mule: MuleFollower | null = null;
  private loading = false;
  private timeAcc = 0;
  private hudAcc = 0;
  private focus: Poi | NpcActor | null = null;
  private swingCooldown = 0;
  private rockfall: { at: Vector3; t: number } | null = null;
  private looseTimer = 0;
  private lanternWarned = false;
  private summaryShown = false;
  private fadeEl: HTMLElement;
  private running = true;

  constructor(public engineInfo: EngineInfo, public settings: Settings, private onQuit: () => void) {
    this.backend = engineInfo.backend;
    (window as any).__lostVein = this; // handy for debugging from the console
    this.stage = new Stage(engineInfo.engine, settings.quality);
    this.player = new PlayerController(this.stage.camera, engineInfo.engine.getRenderingCanvas() as HTMLCanvasElement);
    this.hud = new Hud({
      map: () => this.openMapSafe(), inventory: () => openInventory(this), notebook: () => openNotebook(this), menu: () => openPause(this),
      drink: () => this.quick('drink'), eat: () => this.quick('eat'), heal: () => this.quick('heal'), camp: () => this.doCamp(),
    });
    this.fadeEl = h('div', { class: 'fade' });
    uiRoot().appendChild(this.fadeEl);
    this.stage.models.preload(['prospector.glb', 'mule.glb']);
    this.applySettings();
    window.addEventListener('keydown', this.onKey);
    const engine = engineInfo.engine;
    window.addEventListener('resize', () => engine.resize());
    engine.runRenderLoop(() => {
      if (!this.running) return;
      const dt = Math.min(0.1, engine.getDeltaTime() / 1000);
      this.frame(dt);
      this.stage.scene.render();
    });
  }

  // ---------- Lifecycle ----------

  async start(state: GameState) {
    this.s = state;
    this.m = generateMystery(state.seed);
    this.summaryShown = state.won;
    this.hud.show(true);
    await this.enterLocation(state.locationId, { banner: true });
    if (state.day === 1 && state.hour < 8.1 && !state.flags.introShown) {
      state.flags.introShown = true;
      // Not awaited: the caller removes the loading screen first.
      void messageBox('Copper Hollow, Arizona Territory',
        'April 14th, 1896. You step off the stage with forty dollars, a pick, a pan and a mule called Biscuit who has already bitten you twice.\n\nEveryone in this town has heard of Elias Thorne\'s lost vein. Most of them have stopped looking. The old-timers in the saloon still tell the story to anyone who buys them a drink.\n\nMake a living with your pan and pick. Keep your canteens full. And maybe, just maybe, find what Thorne found.',
        ['Begin']).then(() => toast('Walk with WASD, drag the mouse to look, press E to interact. M opens the map.', '', 9000));
    }
  }

  dispose() {
    this.running = false;
    window.removeEventListener('keydown', this.onKey);
    closeAllModals();
    this.hud.el.remove();
    this.fadeEl.remove();
    this.stage.scene.dispose();
    this.engineInfo.engine.dispose();
  }

  refresh() {
    if (!this.s) return;
    this.hud.update(this.s, this.player.yaw, { indoor: !!this.mine, town: this.view?.loc.kind === 'town' });
    if (this.s.won && !this.summaryShown) {
      this.summaryShown = true;
      this.save(true);
      setTimeout(() => openSummary(this), 400);
    }
  }

  save(silent: boolean) {
    if (!this.s) return;
    const ok = saveLocal(this.s);
    if (!silent) toast(ok ? 'Game saved.' : 'Could not save: browser storage is unavailable.', ok ? 'good' : 'warn');
  }

  hasSave() { return hasLocalSave(); }
  exportSave() { exportSave(this.s); }

  async importSave() {
    try {
      const st = await importSaveFile();
      closeAllModals();
      saveLocal(st);
      await this.start(st);
      toast('Save imported.', 'good');
    } catch (e) {
      messageBox('Import failed', (e as Error).message);
    }
  }

  quitToMenu() {
    this.save(true);
    this.dispose();
    this.onQuit();
  }

  newGame(seed?: number) {
    closeAllModals();
    deleteLocal();
    const st = newGame(seed ?? ((Math.random() * 2 ** 31) >>> 0));
    this.start(st);
  }

  applySettings() {
    const st = this.settings;
    saveSettings(st);
    sound.setVolume(st.volume, st.music);
    this.player.sensitivity = st.mouseSensitivity;
    this.player.invertY = st.invertY;
    document.documentElement.style.setProperty('--scale', String(st.textScale));
    if (st.quality !== this.stage.quality) {
      this.stage.applyQuality(st.quality);
      if (this.s && !this.loading) (this.mine ? this.enterMine(this.mine.layout.mineId) : this.enterLocation(this.s.locationId, { keepPos: true }));
    }
  }

  // ---------- Scene changes ----------

  private async fade(on: boolean) {
    this.fadeEl.classList.toggle('on', on);
    await new Promise((r) => setTimeout(r, on ? 500 : 50));
  }

  private clearActors() {
    for (const n of this.npcs) n.actor?.dispose();
    for (const a of this.animals) a.actor.dispose();
    this.mule?.actor.dispose();
    this.player.actor?.dispose();
    this.npcs = [];
    this.animals = [];
    this.snakes = [];
    this.bats = [];
    this.mule = null;
    this.player.actor = null;
    this.focus = null;
  }

  async enterLocation(id: string, opts: { banner?: boolean; keepPos?: boolean; at?: Vector3 } = {}) {
    if (this.loading) return;
    this.loading = true;
    const keep = opts.keepPos && this.view ? this.player.pos.clone() : null;
    await this.fade(true);
    this.clearActors();
    this.stage.clearLocation();
    this.stage.indoor = false;
    this.mine = null;
    const v = (this.view = buildLocation(this.stage, this.s, this.m, id));
    this.pois = v.pois;
    this.env = { heightAt: v.heightAt, obstacles: v.obstacles, bound: v.bound, indoor: false, slowAt: v.water ? (x, z) => (v.heightAt(x, z) < -1.5 ? 0.55 : 1) : undefined };
    this.stage.setTime(this.s.hour, true);
    await this.spawnPlayer(opts.at ?? keep ?? v.spawn, v.spawnYaw);
    // Companions and locals (loaded in the background).
    if (this.s.mule.present) {
      this.stage.models.instance('mule.glb', this.stage.root).then((a) => {
        if (!a || this.view !== v) return a?.dispose();
        this.mule = new MuleFollower(a, this.player.pos.add(new Vector3(Math.cos(this.player.yaw) * 2.5, 0, -Math.sin(this.player.yaw) * 2.5)));
        this.stage.addShadowCaster(a.meshes[0]);
        a.castShadows(this.stage.shadows);
      });
    }
    for (const n of v.npcs) {
      const rec: NpcActor = { id: n.npc, actor: null, pos: n.pos, yaw: n.yaw };
      this.npcs.push(rec);
      this.stage.models.instance(NPCS[n.npc].model, this.stage.root).then((a) => {
        if (!a || this.view !== v) return a?.dispose();
        rec.actor = a;
        a.root.position.copyFrom(n.pos);
        a.root.rotation.y = n.yaw;
        a.play([NPCS[n.npc].idleClip, 'Idle']);
        a.castShadows(this.stage.shadows);
      });
    }
    const rng = subRng(this.s.seed, `fauna:${id}:${this.s.day}`);
    if (isDaylight(this.s.hour)) {
      for (const sp of v.animals) {
        this.stage.models.instance(`${sp.species}.glb`, this.stage.root).then((a) => {
          if (!a || this.view !== v) return a?.dispose();
          this.animals.push(new Animal(sp.species, a, sp.pos, rng));
          a.castShadows(this.stage.shadows);
        });
      }
    }
    v.snakes.forEach((p, i) => this.snakes.push(new Snake(this.stage.scene, this.stage.mats, this.stage.root, p, this.s.seed + i)));
    this.setAmbience();
    await this.fade(false);
    this.loading = false;
    if (opts.banner) this.banner(LOCATION_BY_ID[id].kind === 'candidate' ? candidateLabel(id) : LOCATION_BY_ID[id].name, LOCATION_BY_ID[id].desc);
    this.refresh();
  }

  private async spawnPlayer(at: Vector3, yaw: number) {
    const a = await this.stage.models.instance('prospector.glb', this.stage.root);
    if (a) {
      this.player.actor = a;
      a.castShadows(this.stage.shadows);
    }
    this.player.place(at, yaw);
    this.player.onShoot = has(this.s, 'rifle') ? () => this.fire() : null;
  }

  async enterMine(mineId: string) {
    if (this.loading) return;
    if (!has(this.s, 'lantern')) { messageBox('Too dark', 'Ten steps in, the daylight gives out and you are standing in pitch black. You need a lantern (and oil) to work underground. Bloom\'s store sells both.'); return; }
    if (lanternHoursLeft(this.s) <= 0) { messageBox('No oil', 'Your lantern is dry. Buy lantern oil before going underground.'); return; }
    this.loading = true;
    await this.fade(true);
    this.clearActors();
    this.stage.clearLocation();
    this.stage.indoor = true;
    const layout = mineLayout(this.s.seed, mineId);
    const mv = (this.mine = buildMine(this.stage, this.s, layout));
    this.pois = mv.pois;
    this.env = {
      heightAt: () => 0, obstacles: [], bound: 999, indoor: true, constrain: mv.constrain,
      slowAt: (x, z) => (layout.cells[mv.cellAt(x, z)]?.hazard === 2 ? 0.5 : 1),
    };
    this.stage.setTime(this.s.hour, true);
    await this.spawnPlayer(mv.spawn, 0);
    this.player.camPitch = 1.2;
    for (const ci of layout.critters) {
      const c = layout.cells[ci];
      this.bats.push(new Bats(this.stage.scene, this.stage.mats, this.stage.root, new Vector3(c.x * CELL, 0, c.z * CELL)));
    }
    if (burnLantern(this.s, 0.01)) this.stage.lantern.intensity = 6;
    this.lanternWarned = false;
    this.setAmbience();
    await this.fade(false);
    this.loading = false;
    this.banner(mineId === 'lost_vein' ? 'Thorne\'s Adit' : `${LOCATION_BY_ID[mineId]?.name ?? 'The mine'}`, 'The air is cool and smells of wet stone and old timber.');
    this.refresh();
  }

  private async exitMine() {
    if (!this.view) return;
    const adit = this.view.pois.find((p) => p.kind === 'adit');
    const at = adit ? adit.pos.clone() : undefined;
    await this.enterLocation(this.s.locationId, { at });
  }

  private setAmbience() {
    const night = !isDaylight(this.s.hour);
    if (this.mine) {
      sound.setBeds({ cave: 0.5, lantern: this.stage.lantern.intensity > 0.2 ? 1 : 0 });
      sound.birdsEnabled = false;
      sound.setMusic('mine');
      return;
    }
    const v = this.view!;
    sound.setBeds({ wind: v.ambience.wind * (night ? 0.7 : 1), water: v.ambience.water, night: night ? 1 : 0, crowd: v.loc.kind === 'town' ? 0.25 : 0 });
    sound.birdsEnabled = v.ambience.birds && !night;
    sound.setMusic(v.loc.kind === 'town' ? 'town' : 'desert');
  }

  private banner(title: string, sub: string) {
    const b = h('div', { class: 'location-banner' }, h('h1', null, title), h('div', null, sub.split('.')[0] + '.'));
    uiRoot().appendChild(b);
    setTimeout(() => b.remove(), 4600);
  }

  // ---------- Frame ----------

  private frame(dt: number) {
    if (!this.s || this.loading || !this.env) return;
    const paused = modalOpen();
    this.player.enabled = !paused;
    if (paused) {
      this.stage.setTime(this.s.hour);
      return;
    }
    this.player.tired = this.s.energy < 15 || this.s.health < 25;
    this.player.update(dt, this.env);
    const pp = this.player.pos;
    this.mule?.update(dt, pp, this.env.heightAt, this.env.constrain);
    for (const a of this.animals) a.update(dt, pp, this.env.heightAt, this.env.bound);
    for (const n of this.npcs) {
      if (!n.actor) continue;
      const d = Vector3.Distance(n.pos, pp);
      const target = d < 5 ? Math.atan2(pp.x - n.pos.x, pp.z - n.pos.z) : n.yaw;
      let dy = target - n.actor.root.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      n.actor.root.rotation.y += dy * Math.min(1, dt * 3);
    }
    for (const sn of this.snakes) {
      const r = sn.update(dt, pp);
      if (r === 'rattle') toast('A rattlesnake is buzzing nearby. Back away!', 'warn', 3000);
      if (r === 'bite') {
        this.s.health = Math.max(0, this.s.health - 18);
        this.s.flags.poisoned = true;
        this.s.flags.poisonHours = 6;
        sound.play('hurt', 0.8);
        toast('Bitten by a rattlesnake! Use a medical kit (3).', 'warn');
        this.player.act(['HitTorsoFront'], 0.6, false);
      }
    }
    for (const b of this.bats) if (b.update(dt, pp)) toast('Bats! A cloud of them pours past your head.', '', 3000);
    if (this.mine) this.mineHazards(dt);
    // Time passes.
    this.timeAcc += dt / SECONDS_PER_HOUR;
    if (this.timeAcc >= 0.05) {
      const hours = this.timeAcc;
      this.timeAcc = 0;
      const res = passTime(this.s, hours, this.view?.loc.kind === 'town' && !this.mine ? 'town' : 'explore', this.mine ? 0.1 : undefined);
      if (this.mine && !burnLantern(this.s, hours * 60)) {
        this.stage.lantern.intensity = 0.06;
        if (!this.lanternWarned) { this.lanternWarned = true; toast('Your lantern sputters and dies. Feel your way back to daylight.', 'warn', 8000); sound.setBeds({ cave: 0.5, lantern: 0 }); }
      }
      this.handleTick(res);
    }
    if (this.mine) {
      const flick = this.stage.lantern.intensity > 0.2 ? 6 + Math.sin(performance.now() / 70) * 0.25 + Math.random() * 0.2 : this.stage.lantern.intensity;
      this.stage.lantern.intensity = flick;
      this.stage.lantern.position.copyFrom(pp.add(new Vector3(Math.sin(this.player.yaw) * 0.9, 1.6, Math.cos(this.player.yaw) * 0.9)));
    }
    this.stage.setTime(this.s.hour);
    if (this.swingCooldown > 0) this.swingCooldown -= dt;
    this.updateFocus();
    this.hudAcc += dt;
    if (this.hudAcc > 0.25) {
      this.hudAcc = 0;
      this.refresh();
      this.hud.crosshair.style.display = this.player.aiming ? '' : 'none';
    }
  }

  private handleTick(res: TickResult) {
    for (const msg of res.messages) toast(msg, 'warn');
    if (res.defeated) this.defeated();
  }

  private mineHazards(dt: number) {
    const mv = this.mine!;
    const ci = mv.cellAt(this.player.pos.x, this.player.pos.z);
    const cell = mv.layout.cells[ci];
    if (this.rockfall) {
      this.rockfall.t -= dt;
      if (this.rockfall.t <= 0) {
        const at = this.rockfall.at;
        this.rockfall = null;
        sound.play('rockfall', 1);
        // Leave a pile of fallen rock as a visual reminder.
        for (let i = 0; i < 6; i++) {
          const b = MeshBuilder.CreateIcoSphere('fallen', { radius: 0.2 + Math.random() * 0.25, subdivisions: 1, flat: true }, this.stage.scene);
          b.position.set(at.x + (Math.random() - 0.5) * 1.6, 0.15, at.z + (Math.random() - 0.5) * 1.6);
          b.material = this.stage.mats.get('rock');
          b.parent = this.stage.root;
        }
        if (Vector3.Distance(at, this.player.pos) < 2.2) {
          this.s.health = Math.max(0, this.s.health - 22);
          sound.play('hurt', 0.8);
          toast('Rocks crash down on you!', 'warn');
          this.player.act(['HitHeadFront', 'HitTorsoFront'], 0.7, false);
          if (this.s.health <= 0) this.defeated();
        } else toast('The roof comes down behind you. That was close.', 'warn');
      }
      return;
    }
    if (cell?.hazard === 1) {
      this.looseTimer += dt;
      if (this.looseTimer > 1.5 && Math.random() < dt * 0.25) {
        this.looseTimer = 0;
        this.rockfall = { at: this.player.pos.clone(), t: 1.4 };
        sound.play('creak', 0.9);
        toast('Dust trickles from the roof and the timbers groan. Move!', 'warn', 3000);
      }
    } else this.looseTimer = 0;
  }

  // ---------- Interaction ----------

  private updateFocus() {
    const pp = this.player.pos;
    let best: Poi | NpcActor | null = null;
    let bd = Infinity;
    for (const p of this.pois) {
      if (!p.active) continue;
      const d = Math.hypot(p.pos.x - pp.x, p.pos.z - pp.z);
      if (d < p.r && d < bd) { bd = d; best = p; }
    }
    for (const n of this.npcs) {
      const d = Math.hypot(n.pos.x - pp.x, n.pos.z - pp.z);
      if (d < 2.6 && d < bd) { bd = d; best = n; }
    }
    for (const a of this.animals) {
      if (a.state !== 'dead' || a.harvested) continue;
      const d = Math.hypot(a.pos.x - pp.x, a.pos.z - pp.z);
      if (d < 2.2 && d < bd) { bd = d; best = { id: 'carcass', kind: 'carcass', pos: a.pos, r: 2.2, label: `Butcher the ${a.species}`, data: a, meshes: [], active: true } as Poi; }
    }
    this.focus = best;
    this.hud.setPrompt(best ? `<kbd>E</kbd>${this.promptFor(best)}` : '');
  }

  private promptFor(f: Poi | NpcActor): string {
    if (!('kind' in f)) return `Talk to ${NPCS[f.id].name}`;
    const s = this.s;
    switch (f.kind) {
      case 'bar': {
        const bar = f.data as PlacerBar;
        const left = remaining(s, bar.id, bar.capacity);
        const rd = readingFor(s, bar.id);
        return `${f.label}${rd !== 'unknown' ? ` (${left <= 0 ? 'worked out' : rd})` : ''}: pan or prospect`;
      }
      case 'outcrop': {
        if (f.data?.seam) {
          const seam = f.data.seam as Seam;
          const left = remaining(s, seam.id, seam.capacity);
          return left > 0 ? `Strike the seam: ${seamReading(seam.grade)}` : 'This seam is worked out';
        }
        const o = f.data as Outcrop;
        const rd = readingFor(s, o.id);
        return rd === 'unknown' ? `${f.label}: prospect` : rd === 'fair' || rd === 'rich' ? `Break ore (${rd}) · ${remaining(s, o.id, o.capacity)} lb left` : `${f.label} (${rd})`;
      }
      case 'fish': return has(s, 'rod') ? 'Fish here' : 'Fish here (you need a rod)';
      case 'adit': return f.data?.exit ? 'Leave the mine' : `${f.label}${has(s, 'lantern') ? ` (lantern: ${lanternHoursLeft(s).toFixed(1)} h)` : ' (you need a lantern)'}`;
      default: return f.label;
    }
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.s || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (e.code === 'Escape') {
      if (!closeTopModal() && !modalOpen()) openPause(this);
      e.preventDefault();
      return;
    }
    if (modalOpen() || this.loading) return;
    switch (e.code) {
      case 'KeyE': this.interact(); break;
      case 'KeyM': this.openMapSafe(); break;
      case 'KeyI': openInventory(this); break;
      case 'KeyN': openNotebook(this); break;
      case 'KeyC': this.doCamp(); break;
      case 'Digit1': this.quick('drink'); break;
      case 'Digit2': this.quick('eat'); break;
      case 'Digit3': this.quick('heal'); break;
    }
  };

  private quick(what: 'drink' | 'eat' | 'heal') {
    const msg = what === 'drink' ? drink(this.s) : what === 'eat' ? eat(this.s) : useMedkit(this.s);
    toast(msg);
    if (what === 'heal') this.player.act(['BandageArm', 'Idle'], 1.5);
    if (what === 'eat') this.player.act(['Eat', 'Idle'], 1.2);
    if (what === 'drink') this.player.act(['Drink', 'Idle'], 1);
    this.refresh();
  }

  private openMapSafe() {
    if (this.mine) { toast('You are underground. Leave the mine first.'); return; }
    openMap(this);
  }

  private async interact() {
    const f = this.focus;
    if (!f || this.player.busy > 0) return;
    const s = this.s;
    if (!('kind' in f)) {
      openDialogue(this, f.id);
      f.actor?.play(['Talk', 'Idle']);
      return;
    }
    switch (f.kind) {
      case 'bar': return this.workBar(f);
      case 'outcrop': return f.data?.seam ? this.strikeSeam(f) : this.workOutcrop(f);
      case 'water':
      case 'trough': {
        const got = refillWater(s);
        this.player.act(['FillBottle', 'SearchLow'], 1.6);
        sound.play('splash', 0.5);
        passTime(s, 0.15, 'rest');
        toast(got > 0.01 ? `You fill your canteens (${got.toFixed(1)} gallons)${s.mule.present ? ' and let the mule drink' : ''}.` : 'Your canteens are already full.');
        s.thirst = Math.max(s.thirst, 95);
        break;
      }
      case 'fish': {
        if (!has(s, 'rod')) { toast('You need a fishing rod. Bloom\'s store sells cane poles.'); return; }
        this.player.act(['FishCast', 'FishIdle'], 999);
        const q = await fishMinigame();
        this.player.busy = 0;
        if (q === null) return;
        const bait = has(s, 'bait');
        if (bait) addItem(s, 'bait', -1);
        const msg = catchFish(s, q > 0 ? Math.min(1, q + (bait ? 0.1 : 0)) : 0, dayRng(s, 'fish'));
        toast(msg, q > 0 ? 'good' : '');
        break;
      }
      case 'relic': {
        f.active = false;
        f.meshes.forEach((m) => m.setEnabled(false));
        s.collected[f.id] = true;
        addItem(s, 'relic', 1);
        this.player.act(['SearchLow'], 1.2, false);
        const what = dayRng(s, f.id).pick(['a Spanish spur', 'a brass compass', 'an old tintype photograph', 'a miner\'s candlestick', 'a silver concho', 'an army canteen from the \'60s']);
        note(s, `Found ${what} at ${LOCATION_BY_ID[s.locationId].name}. Hattie might buy it.`, 'find');
        toast(`You find ${what}. A relic Hattie might buy.`, 'good');
        break;
      }
      case 'page': {
        const page = f.data.page as number;
        f.active = false;
        f.meshes.forEach((m) => m.setEnabled(false));
        this.player.act(['SearchLow'], 1.2, false);
        sound.play('page', 0.8);
        const text = collectPage(s, this.m, page);
        this.save(true);
        await messageBox(`Thorne's journal, page ${page}`, text, ['Copy it into my notebook']);
        toast(page === 1 ? 'Thorne\'s six canyons are now marked on your map.' : 'A new place is marked on your map.', 'good');
        break;
      }
      case 'adit':
        if (f.data?.exit) return this.exitMine();
        return this.enterMine(f.data.mineId);
      case 'mark':
        messageBox('A mark in the rock', 'Cut deep into the canyon wall beside the old adit: a T with a bar beneath it. The edges are weathered soft. Twenty-five years of wind. This is Thorne\'s mark.');
        if (!s.flags.markSeen) { s.flags.markSeen = true; note(s, 'Found Thorne\'s mark, a T over a bar, cut beside an old adit. The vein must be inside.', 'clue'); }
        break;
      case 'notices': openNotices(this); break;
      case 'camp': this.doCamp(); break;
      case 'carcass': {
        const a = f.data as Animal;
        a.harvested = true;
        this.player.act(['SearchLow', 'Craft'], 2, false);
        passTime(s, 0.5, 'work');
        toast(huntResult(s, a.species), 'good');
        a.actor.root.setEnabled(false);
        break;
      }
      case 'npc': break;
    }
    this.refresh();
  }

  private async workBar(f: Poi) {
    const s = this.s;
    const bar = f.data as PlacerBar;
    const left = remaining(s, bar.id, bar.capacity);
    const rd = readingFor(s, bar.id);
    const choice = await new Promise<string>((resolve) => {
      let pick = 'cancel';
      const btn = (id: string, label: string, hint: string, disabled = false) => h('button', { disabled, onclick: () => { pick = id; m.close(); } }, label, h('span', { class: 'hint' }, hint));
      const canPan = has(s, 'pan');
      const m = openModal(h('div', { style: { maxWidth: '520px' } },
        h('h2', null, f.label),
        h('p', null, left <= 0 ? 'This bar has been worked out.' : rd === 'unknown' ? 'You have not tested this gravel yet.' : `Your reading: ${rd}${has(s, 'loupe') ? `, about ${bar.richness.toFixed(1)} dwt a pan` : ''}. Roughly ${left} pans of pay gravel left.`),
        bar.dry ? h('p', { class: 'small-text muted' }, `Dry gravel: carrying water to it helps (uses a quart a pan). You have ${count(s, 'water').toFixed(1)} gal.`) : '',
        h('div', { class: 'choices' },
          btn('pan', 'Pan by hand', '(skill game, 20 min)', !canPan || left <= 0),
          btn('auto', 'Quick pan', '(automatic, average result, 30 min)', !canPan || left <= 0),
          has(s, 'rocker') && !bar.dry ? btn('rocker', 'Run the rocker box', '(3 pans of gravel, good recovery, 1 h)', left <= 0) : '',
          btn('prospect', 'Test the gravel', '(15 min)', left <= 0 || rd !== 'unknown'),
          h('button', { class: 'ghost', onclick: () => m.close() }, 'Leave it'),
        ),
        !canPan ? h('p', { class: 'warn small-text' }, 'You need a gold pan.') : '',
      ), { title: 'Gravel', onClose: () => resolve(pick) });
    });
    if (choice === 'cancel') return;
    const rng = dayRng(s, `pan:${bar.id}:${remaining(s, bar.id, bar.capacity)}`);
    if (choice === 'prospect') {
      this.player.act(['SearchLow'], 1.5, false);
      const r = prospectBar(s, bar);
      toast(r.text);
      this.handleTick(r);
      return;
    }
    let tech = 0.7;
    if (choice === 'pan') {
      this.player.act(['FillBottle', 'SearchLow'], 999);
      const t = await panMinigame({ dry: bar.dry, hint: rd === 'unknown' ? 'Unknown gravel.' : `Reading: ${rd}.` });
      this.player.busy = 0;
      if (t === null) return;
      tech = t;
    } else {
      this.player.act(['FillBottle', 'SearchLow'], 2);
    }
    const res = panGravel(s, bar, tech, choice as 'pan' | 'auto' | 'rocker', rng);
    if (res.dwt > 0 || res.nuggets) sound.play('coin', 0.5);
    toast(`${choice === 'pan' ? `Technique ${Math.round(tech * 100)}%. ` : ''}${res.text}`, res.dwt > 0.5 || res.nuggets ? 'good' : '');
    s.readings[bar.id] = barReading(bar);
    this.handleTick(res);
    this.refresh();
  }

  private workOutcrop(f: Poi) {
    const s = this.s;
    const o = f.data as Outcrop;
    const rd = readingFor(s, o.id);
    if (rd === 'unknown') {
      this.player.act(['Hammer', 'SearchLow'], 1.8, false);
      sound.play('pick', 0.4);
      const r = prospectOutcrop(s, o);
      toast(r.text, r.reading === 'rich' ? 'good' : '');
      this.handleTick(r);
      return;
    }
    if (rd !== 'fair' && rd !== 'rich') { toast('Not worth breaking. Look for quartz with rust and specks.'); return; }
    this.swing(() => breakOutcrop(s, o, dayRng(s, `brk:${o.id}:${remaining(s, o.id, o.capacity)}`)));
  }

  private strikeSeam(f: Poi) {
    const s = this.s;
    const seam = (f.data as { seam: Seam }).seam;
    if (this.stage.lantern.intensity < 0.2) { toast('You cannot see the seam in the dark.'); return; }
    this.swing(() => {
      const r = mineSeam(s, seam, dayRng(s, `seam:${seam.id}:${remaining(s, seam.id, seam.capacity)}`));
      if (r.legendFound) {
        sound.play('success', 0.8);
        sound.setMusic('triumph');
        this.save(true);
        setTimeout(() => messageBox('The Lost Vein', r.text + '\n\nNow get it back to the assay office in Copper Hollow, and don\'t let anyone take it from you.'), 600);
      }
      return r;
    });
  }

  private swing(fn: () => { text: string; got: string | null } & TickResult) {
    if (this.swingCooldown > 0) return;
    if (!has(this.s, 'pick') && !has(this.s, 'steelpick')) { toast('You need a pick.'); return; }
    this.swingCooldown = has(this.s, 'steelpick') ? 0.55 : 0.85;
    this.player.act(['AxeChop', 'Hammer', 'ShovelDig'], this.swingCooldown, false);
    setTimeout(() => {
      const r = fn();
      sound.play(r.got === 'richore' || r.got === 'specimen' || r.got === 'heartstone' ? 'pickRich' : 'pick', 0.7);
      toast(r.got ? `${r.text} (+1 ${ITEMS[r.got].name.replace(' (lb)', ' lb')})` : r.text, r.got === 'richore' || r.got === 'specimen' ? 'good' : '', 2500);
      this.handleTick(r);
      this.refresh();
    }, 350);
  }

  private fire() {
    if (!shoot(this.s)) { toast(has(this.s, 'rifle') ? 'Out of cartridges.' : 'You have no rifle.'); return; }
    sound.play('shot', 0.8);
    const { origin, dir } = this.player.aimRay();
    let hit: { t: number; kill: () => void; what: string } | null = null;
    const test = (center: Vector3, radius: number) => {
      const oc = center.subtract(origin);
      const t = Vector3.Dot(oc, dir);
      if (t < 0 || t > 120) return null;
      const d = oc.subtract(dir.scale(t)).length();
      return d < radius ? t : null;
    };
    for (const a of this.animals) {
      if (a.state === 'dead') continue;
      const t = test(a.pos.add(new Vector3(0, a.chestY, 0)), a.radius);
      if (t !== null && (!hit || t < hit.t)) hit = { t, kill: () => a.kill(), what: a.species };
    }
    for (const sn of this.snakes) {
      if (!sn.alive) continue;
      const t = test(sn.pos.add(new Vector3(0, 0.2, 0)), 0.5);
      if (t !== null && (!hit || t < hit.t)) hit = { t, kill: () => sn.kill(), what: 'rattlesnake' };
    }
    if (hit) {
      hit.kill();
      toast(hit.what === 'rattlesnake' ? 'The snake is dead.' : `A clean shot. The ${hit.what} is down.`, 'good', 2500);
    } else toast('Missed.', '', 1500);
    this.refresh();
  }

  // ---------- Camping, sleeping, travel ----------

  private async doCamp() {
    if (this.mine || this.loading) return;
    if (this.view?.loc.kind === 'town') { toast('Gus rents rooms at the saloon for $1.50.'); return; }
    const s = this.s;
    const choice = await messageBox('Make camp', `${isDaylight(s.hour) ? 'It is still daylight. ' : ''}Sleep until morning?${has(s, 'bedroll') ? ' Your bedroll will help.' : ''}`, ['Sleep until dawn', 'Rest two hours in the shade', 'Cancel']);
    if (choice === 2) return;
    await this.fade(true);
    if (choice === 1) {
      const r = passTime(s, 2, 'rest', (this.view?.loc.exposure ?? 0.5) * 0.6);
      this.handleTick(r);
    } else {
      const r = camp(s, dayRng(s, 'camp'));
      this.handleTick(r);
      if (r.event) toast(r.event);
      if (!r.defeated) { this.save(true); toast(`You wake at ${Math.floor(s.hour)} o'clock. Game saved.`, 'good'); }
    }
    this.stage.setTime(s.hour, true);
    this.setAmbience();
    await this.fade(false);
    this.refresh();
  }

  async sleepInTown() {
    const s = this.s;
    s.money = Math.round((s.money - 1.5) * 100) / 100;
    await this.fade(true);
    const hours = s.hour >= 7 ? 24 - s.hour + 7 : 7 - s.hour;
    passTime(s, Math.max(4, hours), 'sleep', 0.1);
    s.health = Math.min(100, s.health + 30);
    s.energy = 100;
    s.flags.poisoned = false;
    this.save(true);
    this.stage.setTime(s.hour, true);
    this.setAmbience();
    await this.fade(false);
    toast('A real bed. You wake rested at 7 o\'clock. Game saved.', 'good');
    this.refresh();
  }

  async travel(to: string) {
    const s = this.s;
    const plan = planRoute(s, to);
    if (!plan || this.loading) return;
    // Travel overlay: the map with a marker walking the route.
    const cv = h('canvas', { class: 'mapcanvas', width: MAP_W * SCALE, height: MAP_H * SCALE });
    const status = h('p', null, 'On the trail...');
    const modal = openModal(h('div', null, h('h2', null, `To ${LOCATION_BY_ID[to].kind === 'candidate' ? candidateLabel(to) : LOCATION_BY_ID[to].name}`), cv, status), { wide: true, locked: true, title: 'Travelling' });
    sound.setBeds({ wind: 0.35 });
    sound.play('tack', 0.4);
    for (const leg of plan.legs) {
      const a = LOCATION_BY_ID[leg.from], b = LOCATION_BY_ID[leg.to];
      const steps = 40;
      const rng = dayRng(s, `enc:${leg.from}:${leg.to}`);
      const enc = rollEncounter(s, leg, rng);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        drawMap(cv, s, this.m, { selected: to, hover: null, path: plan.path, traveller: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t } });
        if (enc && i === steps / 2) await runEncounter(this, enc);
        await new Promise((r) => setTimeout(r, 18));
      }
      const res = travelLeg(s, leg);
      for (const msg of res.messages) toast(msg, 'warn');
      if (res.discovered.length) toast(`New on your map: ${res.discovered.map((d) => LOCATION_BY_ID[d].name).join(', ')}`, 'good');
      status.textContent = `${LOCATION_BY_ID[leg.to].name} · ${Math.round(s.hour)}:00 · water ${count(s, 'water').toFixed(1)} gal`;
      this.refresh();
      if (res.defeated) {
        modal.close();
        return this.defeated();
      }
    }
    modal.close();
    this.save(true);
    await this.enterLocation(to, { banner: true });
  }

  private defeating = false;

  private async defeated() {
    if (this.defeating) return;
    this.defeating = true;
    closeAllModals();
    sound.play('hurt', 1);
    const c = await openDefeat(this);
    this.defeating = false;
    if (c === 'load') {
      const st = loadLocal();
      if (st) { await this.start(st); return; }
    }
    const msg = rescue(this.s);
    this.save(true);
    await this.enterLocation('copper_hollow', { banner: true });
    messageBox('Rescued', msg);
  }
}
