// Act 2: the forest landing. Walk the stand, fell a tree (notch, then back cut), trim its crown,
// cut the trunk into logs, roll them down to the water (lever, skids, the mud chute), then lash
// them into a raft in the bay behind the boom.

import { Color3, Mesh, MeshBuilder, StandardMaterial, Vector3 } from '@babylonjs/core';
import { HeroView, type Tool } from '../render/hero';
import { Bursts, LashMarkers, LogViews, SkidViews, StandTreeView } from '../render/timber';
import { LEVER_IMPULSE, LogBody, stepLogs, type Skid } from '../sim/logs';
import { lashSpots, raftGroups, raftStats, type LashSpot } from '../sim/raft';
import { FallAnim, Felling, SPECIES, SWING_PERIOD, swingQuality, type StandTree } from '../sim/timber';
import { h } from '../ui/dom';
import type { GameCtx, Mode } from './types';

interface TreeSlot {
  tree: StandTree;
  view: StandTreeView;
  felling: Felling;
  fall: FallAnim | null;
  state: 'standing' | 'falling' | 'down';
  log: LogBody | null;
}

type Focus =
  | { kind: 'tree'; slot: TreeSlot }
  | { kind: 'limb'; slot: TreeSlot; log: LogBody }
  | { kind: 'log'; log: LogBody }
  | null;

const WALK = 3.2, RUN = 5.4;
const REACH_TREE = 1.7, REACH_LOG = 1.5;
const BUCK_PER_STROKE = 0.3, LIMB_NEEDED = 2.2;
const LASH_FILL = 1.3; // seconds to wrap fully
const LASH_ZONE: [number, number] = [0.74, 0.9];

export class ForestMode implements Mode {
  readonly name = 'forest';
  private hero: HeroView;
  private x: number;
  private z: number;
  private yaw: number;
  private speed = 0;
  private tool: Tool = 'axe';
  private slots: TreeSlot[];
  private skids: Skid[] = [];
  private carried = 0;
  private pileLeft = 8;
  private hold: { kind: 'swing' | 'lever' | 'lash'; t: number; spot?: LashSpot } | null = null;
  private strikeT = 0;
  private focus: Focus = null;
  private buck = new Map<LogBody, { at: number; progress: number }>();
  private limb = new Map<LogBody, number>();
  private building = false;
  private drag: { group: LogBody[]; anchor: LogBody; dx: number; dz: number } | null = null;
  private logViews: LogViews;
  private skidViews: SkidViews;
  private bursts: Bursts;
  private markers: LashMarkers;
  private cutMarker: Mesh;
  private told = new Set<string>();
  private el: { panel: HTMLElement; tool: HTMLElement; skids: HTMLElement; logs: HTMLElement; raft: HTMLElement };

  constructor(private ctx: GameCtx) {
    const { scene, valley } = ctx;
    const L = valley.landing;
    this.hero = new HeroView(scene);
    this.x = L.spawn.x;
    this.z = L.spawn.z;
    this.yaw = Math.atan2(L.inland.x, L.inland.z);
    // Draw the canoe up on the bank, empty.
    ctx.canoeView.showPaddler(false);
    ctx.canoeView.park(L.canoe.x, valley.groundAt(L.canoe.x, L.canoe.z) - 0.05, L.canoe.z, L.canoe.yaw, 0.08);
    const mat = new StandardMaterial('standMat', scene);
    mat.specularColor = Color3.Black();
    this.slots = L.trees.map((tree) => {
      const toRiver = Math.atan2(-L.inland.x, -L.inland.z);
      return { tree, view: new StandTreeView(scene, tree, valley.groundAt(tree.x, tree.z), toRiver, mat), felling: new Felling(tree), fall: null, state: 'standing', log: null };
    });
    this.logViews = new LogViews(scene);
    this.skidViews = new SkidViews(scene);
    this.bursts = new Bursts(scene);
    this.markers = new LashMarkers(scene);
    this.cutMarker = MeshBuilder.CreateTorus('cutMark', { diameter: 1, thickness: 0.05, tessellation: 20 }, scene);
    const cm = new StandardMaterial('cutMarkMat', scene);
    cm.emissiveColor = new Color3(1, 0.85, 0.4);
    cm.disableLighting = true;
    this.cutMarker.material = cm;
    this.cutMarker.isPickable = false;
    this.cutMarker.setEnabled(false);
    this.refreshPosts();

    const tool = h('div', { class: 'speed' }), skids = h('div', { class: 'speed' }), logs = h('div', { class: 'speed' }), raft = h('div', { class: 'speed' });
    this.el = { tool, skids, logs, raft, panel: h('div', null, h('div', { class: 'label' }, 'Tool'), tool, h('div', { class: 'label' }, 'Skids carried'), skids, h('div', { class: 'label' }, 'Logs'), logs, raft) };
    ctx.rig.recenter = false;
    ctx.rig.freeMouse = false;
    ctx.rig.baseYaw = 0;
    ctx.rig.yaw = this.yaw;
    ctx.rig.pitch = 0.3;
    ctx.rig.dist = 6;
    ctx.hint('The great trees with a pale blaze cut in the bark are worth taking. Walk up to one (W A S D) to look it over.', 8);
  }

  // ------------------------------------------------------------------ simulation

  step(dt: number) {
    const { ctx } = this;
    ctx.journey.times.forest += dt;
    if (!this.building) this.walk(dt);
    if (this.hold) this.hold.t += dt;
    this.strikeT = Math.max(0, this.strikeT - dt);
    // Falling trees.
    for (const s of this.slots)
      if (s.state === 'falling' && s.fall) {
        if (s.fall.step(dt)) this.landed(s);
        s.view.tip(s.felling.fallAngle!, s.fall.theta);
      }
    // Dragging logs in the bay: the grabbed group follows the mouse (moved directly, held level).
    if (this.drag) {
      const p = ctx.pickWater();
      if (p) {
        const a = this.drag.anchor;
        const tx = p.x - this.drag.dx, tz = p.z - this.drag.dz;
        const k = 1 - Math.exp(-dt * 6);
        let mx = (tx - a.x) * k, mz = (tz - a.z) * k;
        const m = Math.hypot(mx, mz), cap = 3 * dt;
        if (m > cap) { mx *= cap / m; mz *= cap / m; }
        for (const l of this.drag.group) { l.x += mx; l.z += mz; l.vx = l.vz = 0; }
      }
    }
    for (const e of stepLogs(ctx.journey.logs, dt, ctx.logEnv, this.skids)) {
      const at = new Vector3(e.log.x, 0.2, e.log.z);
      if (e.kind === 'splash') {
        ctx.audio.plunge(e.strength);
        this.bursts.burst('splash', at, 60, 1);
        this.tell('afloat', 'Afloat! The boom keeps the logs in the bay. When you have a few, press B to build the raft.', 7);
      } else if (e.kind === 'sink') {
        ctx.audio.plunge(0.8);
        this.bursts.burst('splash', at, 40, 0.6);
        ctx.hint('Gone to the bottom — ebony is heavier than water. Worth a fortune, but it can\'t be floated home.', 7);
      } else if (e.kind === 'thud') ctx.audio.thud(e.strength);
    }
  }

  private walk(dt: number) {
    const { ctx } = this;
    const k = ctx.keys;
    const planted = this.hold !== null;
    let fx = 0, fz = 0;
    const cy = ctx.rig.baseYaw + ctx.rig.yaw;
    const f = { x: Math.sin(cy), z: Math.cos(cy) }, r = { x: Math.cos(cy), z: -Math.sin(cy) };
    if (k.has('KeyW') || k.has('ArrowUp')) { fx += f.x; fz += f.z; }
    if (k.has('KeyS') || k.has('ArrowDown')) { fx -= f.x; fz -= f.z; }
    if (k.has('KeyD') || k.has('ArrowRight')) { fx += r.x; fz += r.z; }
    if (k.has('KeyA') || k.has('ArrowLeft')) { fx -= r.x; fz -= r.z; }
    const len = Math.hypot(fx, fz);
    const want = planted || len < 1e-3 ? 0 : k.has('ShiftLeft') || k.has('ShiftRight') ? RUN : WALK;
    this.speed += (want - this.speed) * Math.min(1, dt * 8);
    if (len > 1e-3 && !planted) {
      fx /= len; fz /= len;
      let d = Math.atan2(fx, fz) - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 10);
    } else if (this.focus) {
      // Face what you're working on.
      const t = this.focusPoint();
      let d = Math.atan2(t.x - this.x, t.z - this.z) - this.yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      this.yaw += d * Math.min(1, dt * 6);
    }
    if (this.speed < 0.01) return;
    const mx = Math.sin(this.yaw) * this.speed * dt, mz = Math.cos(this.yaw) * this.speed * dt;
    // Try the move, then each axis alone (slide along obstacles).
    for (const [dx, dz] of [[mx, mz], [mx, 0], [0, mz]]) {
      if (this.free(this.x + dx, this.z + dz)) { this.x += dx; this.z += dz; break; }
    }
  }

  /** Can the hero stand here? Not in deep water, not out of the clearing, not inside trunks or logs. */
  private free(x: number, z: number): boolean {
    const { ctx } = this;
    if (ctx.course.depthAt(x, z) > 0.7) return false;
    if (!ctx.valley.inClearing(x, z, -3)) return false;
    for (const s of this.slots) if (s.state !== 'down' && Math.hypot(x - s.tree.x, z - s.tree.z) < s.tree.r + 0.45) return false;
    for (const l of ctx.journey.logs) if (l.state === 'land' && l.distance(x, z) < 0.3) return false;
    return true;
  }

  private refreshPosts() {
    this.ctx.logEnv.posts = this.slots.filter((s) => s.state === 'standing').map((s) => ({ x: s.tree.x, z: s.tree.z, r: s.tree.r }));
  }

  // ------------------------------------------------------------------ felling and cutting

  private landed(s: TreeSlot) {
    const { ctx } = this;
    s.state = 'down';
    const a = s.felling.fallAngle!;
    const t = s.tree;
    const d = { x: Math.sin(a), z: Math.cos(a) };
    const log = new LogBody(t.species, t.x + d.x * (t.bole / 2 + 0.3), t.z + d.z * (t.bole / 2 + 0.3), a, t.bole, t.r * 0.95);
    log.crown = true;
    s.log = log;
    ctx.journey.logs.push(log);
    s.view.trunk.setEnabled(false);
    this.refreshPosts();
    ctx.audio.crash();
    ctx.rig.shake = 0.6;
    const crownAt = new Vector3(t.x + d.x * (t.bole + 3), ctx.valley.groundAt(t.x + d.x * t.bole, t.z + d.z * t.bole) + 1.5, t.z + d.z * (t.bole + 3));
    this.bursts.burst('leaves', crownAt, 160, 3);
    this.bursts.burst('dust', new Vector3(log.x, crownAt.y - 1, log.z), 50, 3);
    this.bursts.burst('birds', crownAt.add(new Vector3(0, 6, 0)), 14, 4);
    this.tell('felled', 'Down! Before it can move, trim off the crown: go to the branches and chop.', 7);
  }

  /** Release of an axe swing: apply a stroke of the given quality to whatever is in focus. */
  private strike(q: number) {
    const { ctx } = this;
    const f = this.focus;
    if (!f) return;
    this.strikeT = 0.22;
    ctx.audio.chop(q);
    const at = this.focusPoint();
    const chipAt = new Vector3(at.x, at.y, at.z);
    this.bursts.burst('chips', chipAt, Math.round(6 + q * 14), 0.15);
    if (q >= 1) this.tell('clean', 'A clean stroke! Release right at the top of the swing for the deepest cuts.', 4);
    if (f.kind === 'tree') {
      const s = f.slot;
      const from = Math.atan2(this.x - s.tree.x, this.z - s.tree.z);
      const r = s.felling.chop(from, q);
      s.view.showCuts(s.felling);
      if (r === 'notch') this.tell('notch', 'Cutting the notch. The tree will fall toward the side you notch, so choose with care: toward open ground, down toward the river is handy.', 8);
      else if (r === 'notchDone') ctx.hint('Notch done. Now go round to the opposite side and make the back cut.', 6);
      else if (r === 'finishNotch') ctx.hint('Finish the notch first — on the side where you started it.', 4);
      else if (r === 'wrongSide') ctx.hint('The back cut goes on the side opposite the notch.', 4);
      else if (r === 'fall') {
        s.state = 'falling';
        s.fall = new FallAnim(s.tree.height);
        ctx.audio.creak(1.8);
        ctx.hint('It\'s going… TIMBER!', 4);
      }
    } else if (f.kind === 'limb') {
      const p = (this.limb.get(f.log) ?? 0) + q;
      this.limb.set(f.log, p);
      this.bursts.burst('leaves', chipAt, 20, 1);
      if (p >= LIMB_NEEDED) {
        f.log.crown = false;
        f.slot.view.crown.setEnabled(false);
        this.bursts.burst('leaves', chipAt.add(new Vector3(0, 1, 0)), 120, 4);
        ctx.audio.thud(0.8);
        this.tell('limbed', `Crown off: a clean trunk of ${f.log.len} m. Cut it into logs — stand where you want the cut, and chop. Beams must be at least 5 m long.`, 9);
      }
    } else if (f.kind === 'log') {
      const at2 = this.cutAt(f.log);
      if (at2 === null) { ctx.hint('Too short to cut again — logs shorter than 1.5 m are no use.', 4); return; }
      const prev = this.buck.get(f.log);
      const progress = (prev && Math.abs(prev.at - at2) < 0.3 ? prev.progress : 0) + q * BUCK_PER_STROKE;
      if (progress >= 1) {
        const [a, b] = f.log.split(at2);
        const logs = ctx.journey.logs;
        logs.splice(logs.indexOf(f.log), 1, a, b);
        this.buck.delete(f.log);
        ctx.audio.thud(0.6);
        ctx.hint(`Cut through: ${a.len.toFixed(1)} m and ${b.len.toFixed(1)} m.`, 4);
        this.tell('bucked', 'Now get the logs to the water. Press Q for the lever: hold the mouse to strain, release to heave. Logs roll sideways — push near one end to swing a log round.', 10);
      } else this.buck.set(f.log, { at: at2, progress });
    }
  }

  /** Where a cut would go on this log (distance from its start end), snapped to half metres, or null. */
  private cutAt(log: LogBody): number | null {
    if (log.len < 3.2) return null;
    const t = log.along(this.x, this.z) + log.len / 2;
    return Math.max(1.5, Math.min(log.len - 1.5, Math.round(t * 2) / 2));
  }

  private heave(strain: number) {
    const f = this.focus;
    if (!f || f.kind !== 'log') return;
    const log = f.log;
    const t = log.along(this.x, this.z), a = log.axis;
    const px = log.x + a.x * t, pz = log.z + a.z * t;
    let dx = px - this.x, dz = pz - this.z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    const J = LEVER_IMPULSE * (0.35 + 0.65 * strain);
    log.push(px, pz, dx * J, dz * J);
    this.ctx.audio.thud(0.4 + strain * 0.4);
    if (log.speed < 0.05) this.tell('stuck', 'The mud holds it. Lay skids under it (F at the skid pile, then F to lay them as rails), or find a steeper slope — or the mud chute.', 9);
  }

  private findFocus(): Focus {
    const { x, z } = this;
    for (const s of this.slots)
      if (s.state === 'standing' && Math.hypot(x - s.tree.x, z - s.tree.z) - s.tree.r < REACH_TREE) return { kind: 'tree', slot: s };
    for (const s of this.slots)
      if (s.state === 'down' && s.log?.crown) {
        const end = s.log.ends()[1];
        if (Math.hypot(x - end.x, z - end.z) < 4) return { kind: 'limb', slot: s, log: s.log };
      }
    let best: LogBody | null = null, bd = REACH_LOG;
    for (const l of this.ctx.journey.logs)
      if (l.state === 'land' && !l.crown) {
        const d = l.distance(x, z);
        if (d < bd) { bd = d; best = l; }
      }
    return best ? { kind: 'log', log: best } : null;
  }

  private focusPoint(): { x: number; y: number; z: number } {
    const f = this.focus!;
    const g = (x: number, z: number) => this.ctx.valley.groundAt(x, z);
    if (f.kind === 'tree') {
      const t = f.slot.tree, a = Math.atan2(this.x - t.x, this.z - t.z);
      return { x: t.x + Math.sin(a) * t.r, y: g(t.x, t.z) + 0.8, z: t.z + Math.cos(a) * t.r };
    }
    if (f.kind === 'limb') { const e = f.log.ends()[1]; return { x: e.x, y: g(e.x, e.z) + 0.8, z: e.z }; }
    const t = f.log.along(this.x, this.z), a = f.log.axis;
    const px = f.log.x + a.x * t, pz = f.log.z + a.z * t;
    return { x: px, y: g(px, pz) + f.log.r * 1.5, z: pz };
  }

  // ------------------------------------------------------------------ skids

  private skidAction() {
    const { ctx } = this;
    const L = ctx.valley.landing;
    const nearPile = Math.hypot(this.x - L.skidPile.x, this.z - L.skidPile.z) < 3;
    if (nearPile && this.pileLeft > 0 && this.carried < 4) {
      this.pileLeft--;
      this.carried++;
      ctx.hint(`You take a skid (${this.carried} carried). F again to take more, or to lay one down where you stand.`, 4);
      return;
    }
    const near = this.skids.findIndex((k) => distToSeg(this.x, this.z, k) < 1.3);
    if (near >= 0 && (this.carried === 0 || nearPile)) {
      this.skids.splice(near, 1);
      this.carried++;
      return;
    }
    if (nearPile && this.carried > 0) {
      this.pileLeft++;
      this.carried--;
      return;
    }
    if (this.carried > 0) {
      // Laid as a rail ahead of you, pointing the way you face: the log rolls along it.
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      this.skids.push({ x1: this.x + fx * 0.6, z1: this.z + fz * 0.6, x2: this.x + fx * 3.6, z2: this.z + fz * 3.6 });
      this.carried--;
      ctx.audio.thud(0.3);
      this.tell('skid', 'Skids are rails: lay two or three in a row, pointing the way the log should roll. A log lying across them rolls easily.', 8);
    } else if (this.skids.length) ctx.hint('No skids in hand — the pile is by the top of the chute.', 4);
  }

  // ------------------------------------------------------------------ the raft bay

  private toggleBuild() {
    const { ctx } = this;
    if (this.building) {
      this.building = false;
      this.drag = null;
      ctx.rig.freeMouse = false;
      ctx.rig.pitch = 0.3;
      ctx.rig.dist = 6;
      ctx.rig.yaw = this.yaw;
      ctx.rig.baseYaw = 0;
      return;
    }
    const L = ctx.valley.landing;
    if (!ctx.journey.logs.some((l) => l.state === 'float')) { ctx.hint('No logs afloat yet. Roll some down into the water first.', 4); return; }
    if (Math.hypot(this.x - L.bay.x, this.z - L.bay.z) > 36) { ctx.hint('Go down to the bay by the chute to build the raft.', 4); return; }
    this.building = true;
    this.hold = null;
    ctx.rig.freeMouse = true;
    ctx.rig.baseYaw = Math.atan2(-L.inland.x, -L.inland.z);
    ctx.rig.yaw = 0;
    ctx.rig.pitch = 1.0;
    ctx.rig.dist = 24;
    this.tell('build', 'Drag logs side by side (wheel or R to turn them). Where two lie close and parallel a gold ring appears: hold the mouse on it to wrap the vine, and release in the gold zone for a tight lashing.', 12);
  }

  private grab() {
    const { ctx } = this;
    const p = ctx.pickWater();
    if (!p) return;
    const spots = lashSpots(ctx.journey.logs, ctx.journey.lashings);
    const spot = spots.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 0.9);
    if (spot) { this.hold = { kind: 'lash', t: 0, spot }; return; }
    const log = ctx.journey.logs.filter((l) => l.state === 'float').find((l) => l.distance(p.x, p.z) < 0.4);
    if (!log) return;
    const group = raftGroups(ctx.journey.logs.filter((l) => l.state === 'float'), ctx.journey.lashings).find((g) => g.includes(log)) ?? [log];
    this.drag = { group, anchor: log, dx: p.x - log.x, dz: p.z - log.z };
    for (const l of group) l.pinned = true;
  }

  private letGo() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    // Snap alongside the nearest parallel log, so lashing is easy.
    const others = this.ctx.journey.logs.filter((l) => l.state === 'float' && !d.group.includes(l));
    let best: { other: LogBody; me: LogBody; gap: number } | null = null;
    for (const me of d.group)
      for (const o of others) {
        let dy = Math.abs(((me.yaw - o.yaw) % Math.PI + Math.PI) % Math.PI);
        dy = Math.min(dy, Math.PI - dy);
        if (dy > 0.4) continue;
        const p = o.perp;
        const lat = Math.abs((me.x - o.x) * p.x + (me.z - o.z) * p.z);
        const gap = lat - (me.r + o.r);
        if (gap > -0.3 && gap < 0.8 && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { other: o, me, gap };
      }
    if (best) {
      const { other, me } = best;
      // Turn the group to lie parallel (about `me`), then slide it to just touch.
      let turn = ((other.yaw - me.yaw) % Math.PI + Math.PI) % Math.PI;
      if (turn > Math.PI / 2) turn -= Math.PI;
      rotateGroup(d.group, me.x, me.z, turn);
      const p = other.perp;
      const side = Math.sign((me.x - other.x) * p.x + (me.z - other.z) * p.z) || 1;
      const lat = (me.x - other.x) * p.x + (me.z - other.z) * p.z;
      const want = side * (me.r + other.r + 0.02);
      for (const l of d.group) { l.x += p.x * (want - lat); l.z += p.z * (want - lat); }
    }
    const lashed = new Set(this.ctx.journey.lashings.flatMap((L) => [L.a, L.b]));
    for (const l of d.group) l.pinned = lashed.has(l);
  }

  private finishLash() {
    const { ctx } = this;
    const h0 = this.hold;
    if (!h0 || h0.kind !== 'lash' || !h0.spot) return;
    const fill = h0.t / LASH_FILL;
    let q = fill >= LASH_ZONE[0] && fill <= LASH_ZONE[1] ? 1 : fill >= 0.6 && fill <= 1.0 ? 0.7 : 0.45;
    if (ctx.settings.assist) q = Math.max(q, 0.7);
    const s = h0.spot;
    ctx.journey.lashings.push({ a: s.a, b: s.b, x: s.x, z: s.z, quality: q, strength: 1 });
    s.a.pinned = s.b.pinned = true;
    ctx.audio.lash(q);
    ctx.hint(q >= 1 ? 'Tight and neat — that will hold in any water.' : q >= 0.7 ? 'Lashed. A little loose, but it will do.' : fill > 1 ? 'Pulled too hard: the vine slipped. It holds, but loosely.' : 'A sloppy lashing — it may work loose on a hard knock.', 4);
    const g = raftGroups(ctx.journey.logs.filter((l) => l.state === 'float'), ctx.journey.lashings)[0];
    if (g && g.length >= 2) this.tell('launch', 'That is a raft! Lash on more logs if you like, then press L to launch and float home.', 8);
  }

  private launch() {
    const { ctx } = this;
    const g = raftGroups(ctx.journey.logs.filter((l) => l.state === 'float'), ctx.journey.lashings)[0];
    if (!g || g.length < 2) { ctx.hint('Lash at least two logs together first.', 4); return; }
    const st = raftStats(g, ctx.journey.commission.beamLength);
    if (st.load > 0.95) { ctx.hint('Too heavy: it would sink. Add a light log (obeche floats high).', 5); return; }
    ctx.goto('raft');
  }

  // ------------------------------------------------------------------ input

  key(code: string, down: boolean) {
    if (!down) { if (code === 'Space') this.pointer(0, false); return; }
    switch (code) {
      case 'KeyQ': if (!this.building) { this.tool = this.tool === 'axe' ? 'lever' : 'axe'; this.hold = null; } break;
      case 'Digit1': this.tool = 'axe'; break;
      case 'Digit2': this.tool = 'lever'; break;
      case 'KeyF': if (!this.building) this.skidAction(); break;
      case 'KeyB': this.toggleBuild(); break;
      case 'KeyL': if (this.building) this.launch(); else this.ctx.hint('Press B by the bay to build the raft first.', 3); break;
      case 'KeyR': if (this.drag) rotateGroup(this.drag.group, this.drag.anchor.x, this.drag.anchor.z, Math.PI / 12); break;
      case 'Space': this.pointer(0, true); break;
    }
  }

  pointer(button: number, down: boolean) {
    if (button !== 0) return;
    if (this.building) {
      if (down) this.grab();
      else { if (this.hold?.kind === 'lash') this.finishLash(); this.hold = null; this.letGo(); }
      return;
    }
    if (down) {
      if (!this.focus) return;
      if (this.tool === 'axe') this.hold = { kind: 'swing', t: 0 };
      else if (this.focus.kind === 'log') this.hold = { kind: 'lever', t: 0 };
      else this.ctx.hint('The lever is for moving logs. Q switches back to the axe.', 3);
    } else if (this.hold) {
      const h0 = this.hold;
      this.hold = null;
      if (h0.kind === 'swing') this.strike(swingQuality(h0.t / SWING_PERIOD, this.ctx.settings.assist));
      else if (h0.kind === 'lever') this.heave(Math.min(1, h0.t / 0.9));
    }
  }

  wheel(dy: number): boolean {
    if (!this.drag) return false;
    rotateGroup(this.drag.group, this.drag.anchor.x, this.drag.anchor.z, Math.sign(dy) * Math.PI / 24);
    return true;
  }

  // ------------------------------------------------------------------ per frame

  frame(dt: number) {
    const { ctx } = this;
    const g = ctx.valley.groundAt(this.x, this.z);
    if (!this.building) {
      this.focus = this.findFocus();
      if (this.hold && this.hold.kind !== 'lash' && !this.focus) this.hold = null;
    }
    // Hero.
    const swingPhase = this.hold?.kind === 'swing' ? (this.hold.t / SWING_PERIOD) % 1 : 0;
    this.hero.place(this.x, g, this.z, this.yaw);
    this.hero.pose({
      speed: this.speed,
      tool: this.tool,
      raise: this.hold?.kind === 'swing' ? Math.sin(Math.PI * swingPhase) : 0,
      strike: this.strikeT > 0 ? this.strikeT / 0.22 : 0,
      strain: this.hold?.kind === 'lever' ? Math.min(1, this.hold.t / 0.9) : 0,
      oar: null,
    }, dt);
    ctx.rig.target.set(this.building ? ctx.valley.landing.bay.x : this.x, (this.building ? 0 : g) + 1.5, this.building ? ctx.valley.landing.bay.z : this.z);

    // Meters.
    if (this.hold?.kind === 'swing') ctx.meter({ value: Math.sin(Math.PI * swingPhase), zone: [Math.sin(Math.PI * 0.43), 1], label: 'Release at the top of the swing' });
    else if (this.hold?.kind === 'lever') ctx.meter({ value: Math.min(1, this.hold.t / 0.9), zone: [0.95, 1], label: 'Heave!' });
    else if (this.hold?.kind === 'lash') ctx.meter({ value: Math.min(1.1, this.hold.t / LASH_FILL), zone: LASH_ZONE, label: 'Wrap… and pull tight in the gold' });
    else ctx.meter(null);

    // Visuals.
    const raftLogs = raftGroups(ctx.journey.logs.filter((l) => l.state === 'float'), ctx.journey.lashings)[0];
    this.logViews.sync(ctx.journey.logs, ctx.logEnv, ctx.water.clock, null);
    this.skidViews.sync(this.skids, (x, z) => ctx.valley.groundAt(x, z));
    this.markers.sync(this.building ? lashSpots(ctx.journey.logs, ctx.journey.lashings) : [], this.building ? ctx.journey.lashings.map((L) => ({ x: L.a.x * 0.5 + L.b.x * 0.5, z: L.a.z * 0.5 + L.b.z * 0.5 })) : [], ctx.clock);
    this.showCutMarker();

    // HUD.
    this.el.tool.textContent = this.tool === 'axe' ? 'Axe  (Q: lever)' : 'Lever  (Q: axe)';
    this.el.skids.textContent = `${this.carried}  ·  ${this.pileLeft} at the pile`;
    const logs = ctx.journey.logs;
    const onLand = logs.filter((l) => l.state === 'land').length, afloat = logs.filter((l) => l.state === 'float').length;
    this.el.logs.textContent = `${onLand} on land · ${afloat} afloat`;
    if (raftLogs) {
      const st = raftStats(raftLogs, ctx.journey.commission.beamLength);
      this.el.raft.textContent = `Raft: ${st.logs} logs · ${st.beams}/${ctx.journey.commission.beams} beams · ${Math.round(st.load * 100)}% loaded`;
    } else this.el.raft.textContent = '';
    ctx.prompt(this.promptText());
    ctx.card(this.building ? null : this.cardFor());
  }

  private showCutMarker() {
    const f = this.focus;
    const at = f?.kind === 'log' && this.tool === 'axe' && !this.building ? this.cutAt(f.log) : null;
    if (!f || f.kind !== 'log' || at === null) { this.cutMarker.setEnabled(false); return; }
    const log = f.log, a = log.axis, start = log.ends()[0];
    const x = start.x + a.x * at, z = start.z + a.z * at;
    this.cutMarker.setEnabled(true);
    this.cutMarker.position.set(x, this.ctx.valley.groundAt(x, z) + log.r, z);
    this.cutMarker.scaling.setAll(log.r * 2.3);
    this.cutMarker.rotation.set(Math.PI / 2, log.yaw, 0);
  }

  private promptText(): string {
    if (this.building) return 'Drag logs · wheel / R turn · hold on a gold ring to lash · L launch · B back to the bank';
    const f = this.focus;
    const L = this.ctx.valley.landing;
    if (Math.hypot(this.x - L.skidPile.x, this.z - L.skidPile.z) < 3) return `F — take a skid (${this.pileLeft} left)`;
    if (!f) {
      if (this.ctx.journey.logs.some((l) => l.state === 'float') && Math.hypot(this.x - L.bay.x, this.z - L.bay.z) < 36) return 'B — build the raft in the bay';
      return this.carried ? 'F — lay a skid as a rail ahead of you' : '';
    }
    if (f.kind === 'tree') return this.tool === 'axe' ? 'Hold the mouse to swing, release at the top' : 'Q — switch to the axe to fell it';
    if (f.kind === 'limb') return 'Chop the crown off (hold and release to swing)';
    if (this.tool === 'axe') {
      const at = this.cutAt(f.log);
      return at === null ? 'Q — lever this log toward the water' : `Chop here: ${at.toFixed(1)} m + ${(f.log.len - at).toFixed(1)} m  ·  Q — lever`;
    }
    return 'Hold the mouse to strain on the lever, release to heave';
  }

  private cardFor(): HTMLElement | null {
    const f = this.focus;
    let tree: StandTree | null = f?.kind === 'tree' ? f.slot.tree : null;
    if (!tree && !f) {
      // Looking over a tree from a few paces away.
      const near = this.slots.filter((s) => s.state === 'standing').map((s) => ({ s, d: Math.hypot(this.x - s.tree.x, this.z - s.tree.z) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < 7) tree = near.s.tree;
    }
    if (tree) {
      const sp = SPECIES[tree.species];
      return h('div', { class: 'card' },
        h('b', null, sp.name),
        h('div', null, `${Math.round(tree.height)} m tall · ${Math.round(tree.r * 200)} cm across`),
        h('div', null, `About ${tree.bole} m of clear trunk · ${sp.density < 1000 ? (sp.density < 450 ? 'floats high' : 'floats') : 'sinks!'}`),
        h('p', null, sp.note),
      );
    }
    if (f?.kind === 'log') {
      const sp = SPECIES[f.log.species];
      const beam = sp.hardwood && sp.density < 1000 && f.log.len >= this.ctx.journey.commission.beamLength;
      return h('div', { class: 'card' }, h('b', null, `${sp.name} log`), h('div', null, `${f.log.len.toFixed(1)} m long · ${Math.round(f.log.mass)} kg`), beam ? h('div', { class: 'good' }, '✓ good for a roof beam') : null);
    }
    return null;
  }

  objective(): string {
    const logs = this.ctx.journey.logs;
    const c = this.ctx.journey.commission;
    if (this.building) return 'Build the raft: lash logs side by side, then launch (L)';
    if (this.slots.some((s) => s.state === 'falling')) return 'Timber!';
    if (!logs.length) return `Fell a hardwood (mahogany or iroko) — the elders need ${c.beams} beams of ${c.beamLength} m`;
    if (logs.some((l) => l.crown)) return 'Trim the crown off the fallen tree';
    const land = logs.filter((l) => l.state === 'land');
    if (land.some((l) => l.len > 2 * c.beamLength + 1)) return `Cut the trunk into logs (beams: ${c.beamLength} m or more)`;
    if (land.length) return 'Get the logs down to the water: lever (Q), skids (F), the mud chute';
    if (logs.some((l) => l.state === 'float')) return 'Build the raft in the bay (B)';
    return 'Fell another tree';
  }

  panel() { return this.el.panel; }

  help() {
    return [
      [h('kbd', null, 'W A S D'), ' walk  ', h('kbd', null, 'Shift'), ' run  · mouse to look'],
      ['Hold the mouse to swing the axe, release at the top · ', h('kbd', null, 'Q'), ' axe / lever'],
      [h('kbd', null, 'F'), ' take / lay / pick up skids  ', h('kbd', null, 'B'), ' raft bay  ', h('kbd', null, 'L'), ' launch'],
    ];
  }

  canFastForward() { return false; }

  goal() {
    const logs = this.ctx.journey.logs;
    const L = this.ctx.valley.landing;
    if (!logs.length) {
      const t = this.slots.find((s) => s.state === 'standing' && SPECIES[s.tree.species].hardwood && SPECIES[s.tree.species].density < 1000);
      return t ? { x: t.tree.x, z: t.tree.z } : null;
    }
    if (logs.some((l) => l.state === 'land')) return this.ctx.valley.world(L.chute.length, 0);
    return L.bay;
  }

  dispose() {
    this.hero.root.dispose(false, true);
    for (const s of this.slots) s.view.dispose();
    this.logViews.dispose();
    this.skidViews.dispose();
    this.markers.dispose();
    this.bursts.dispose();
    this.cutMarker.dispose();
    this.ctx.prompt('');
    this.ctx.card(null);
    this.ctx.meter(null);
  }

  /** Tell something once per trip. */
  private tell(id: string, text: string, secs: number) {
    if (this.told.has(id)) return;
    this.told.add(id);
    this.ctx.hint(text, secs);
  }

  /** For tests and debugging. */
  debug() {
    return { x: this.x, z: this.z, slots: this.slots, skids: this.skids, building: this.building, focus: this.focus };
  }

  /** Debug/test helper: stand somewhere. */
  teleport(x: number, z: number, yaw = this.yaw) {
    this.x = x; this.z = z; this.yaw = yaw;
  }
}

function rotateGroup(group: LogBody[], cx: number, cz: number, a: number) {
  const c = Math.cos(a), s = Math.sin(a);
  for (const l of group) {
    const dx = l.x - cx, dz = l.z - cz;
    // Yaw increases from +z toward +x, so rotate positions the same way.
    l.x = cx + dx * c + dz * s;
    l.z = cz - dx * s + dz * c;
    l.yaw += a;
  }
}

function distToSeg(x: number, z: number, k: Skid): number {
  const sx = k.x2 - k.x1, sz = k.z2 - k.z1;
  const t = Math.max(0, Math.min(1, ((x - k.x1) * sx + (z - k.z1) * sz) / (sx * sx + sz * sz)));
  return Math.hypot(x - (k.x1 + sx * t), z - (k.z1 + sz * t));
}
