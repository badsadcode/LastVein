// Timber visuals: the trees of the stand (with a blaze mark and visible notch and back cut),
// felled logs rolling and floating, skids, the raft's cross-beams and oar, and the bursts of
// chips, leaves and spray that make the work feel physical.

import {
  Color3, Color4, DynamicTexture, InstancedMesh, Mesh, MeshBuilder, ParticleSystem, Quaternion, Scene,
  StandardMaterial, TransformNode, Vector3, VertexBuffer,
} from '@babylonjs/core';
import { Rng } from '../../../../shared/rng';
import { LogBody, restHeight, type LogEnv, type Skid } from '../sim/logs';
import type { RaftSim } from '../sim/raft';
import type { Valley } from '../sim/valley';
import { SPECIES, type Felling, type SpeciesId, type StandTree } from '../sim/timber';
import type { Vegetation } from './vegetation';
import { waveHeight } from './water';

/** The vegetation model that stands in for each timber species. */
const STAND_MODELS: Record<SpeciesId, string> = {
  mahogany: 'African_Mahogany_C', iroko: 'Kapok_C', obeche: 'Kapok_C', ebony: 'Kapok_B',
};

const c3 = (a: [number, number, number]) => new Color3(a[0], a[1], a[2]);

function vmat(scene: Scene, name: string): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.specularColor = Color3.Black();
  return m;
}

/** Bake a solid colour into a mesh's vertices, darker toward its base (fake shade). */
function paint(m: Mesh, c: Color3, shadeFrom = 0, shadeTo = 0) {
  const pos = m.getVerticesData(VertexBuffer.PositionKind)!;
  const col: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const k = shadeTo > shadeFrom ? 0.65 + 0.35 * Math.min(1, Math.max(0, (pos[i + 1] - shadeFrom) / (shadeTo - shadeFrom))) : 1;
    col.push(c.r * k, c.g * k, c.b * k, 1);
  }
  m.setVerticesData(VertexBuffer.ColorKind, col);
}

/** The trees of the forest landing's stand, built with the world so they can be seen from the river. */
export function buildStand(scene: Scene, valley: Valley, veg: Vegetation | null): StandTreeView[] {
  const L = valley.landing;
  const mat = vmat(scene, 'standMat');
  const toRiver = Math.atan2(-L.inland.x, -L.inland.z);
  return L.trees.map((tree) => new StandTreeView(scene, tree, valley.groundAt(tree.x, tree.z), toRiver, mat, veg));
}

// ---------------------------------------------------------------- standing trees

export class StandTreeView {
  /** Pivot at the base of the trunk: rotate it to fell the tree. */
  readonly pivot: TransformNode;
  readonly trunk: Mesh;
  readonly crown: Mesh;
  private notch: Mesh;
  private back: Mesh;
  private axis = new Vector3(1, 0, 0);

  constructor(scene: Scene, readonly tree: StandTree, groundY: number, toRiverYaw: number, mat: StandardMaterial, veg: Vegetation | null = null) {
    const sp = SPECIES[tree.species];
    const rng = new Rng(tree.id * 977 + 13);
    this.pivot = new TransformNode(`stand${tree.id}`, scene);
    this.pivot.position.set(tree.x, groundY - 0.15, tree.z);
    this.pivot.rotationQuaternion = Quaternion.Identity();
    const bark = c3(sp.bark);
    // The bole (the timber) and, above it, the crown with the upper trunk.
    const bole = MeshBuilder.CreateCylinder('bole', { height: tree.bole, diameterTop: tree.r * 1.7, diameterBottom: tree.r * 2.1, tessellation: 10 }, scene);
    bole.position.y = tree.bole / 2;
    const parts: Mesh[] = [bole];
    if (tree.species === 'obeche' || tree.species === 'iroko') {
      // Buttress roots.
      for (let k = 0; k < 4; k++) {
        const b = MeshBuilder.CreateBox('fin', { width: 0.12, height: 2.2, depth: tree.r * 3.4 }, scene);
        b.position.y = 0.9;
        b.rotation.y = (k / 4) * Math.PI + rng.range(-0.2, 0.2);
        b.scaling.set(1, 1, 1);
        parts.push(b);
      }
    }
    for (const m of parts) paint(m, bark, 0, 3);
    // The blaze: a pale cut in the bark facing the river, the mark of a tree worth taking.
    const blaze = MeshBuilder.CreateBox('blaze', { width: tree.r * 0.9, height: 0.5, depth: 0.06 }, scene);
    blaze.position.set(Math.sin(toRiverYaw) * tree.r * 0.98, 1.6, Math.cos(toRiverYaw) * tree.r * 0.98);
    blaze.rotation.y = toRiverYaw;
    paint(blaze, c3(sp.wood).scale(1.15));
    parts.push(blaze);
    this.trunk = Mesh.MergeMeshes(parts, true, true)!;
    this.trunk.material = mat;
    this.trunk.parent = this.pivot;

    const upper = tree.height - tree.bole;
    const crownParts: Mesh[] = [];
    const stem = MeshBuilder.CreateCylinder('stem', { height: upper * 0.7, diameterTop: tree.r * 0.6, diameterBottom: tree.r * 1.7, tessellation: 8 }, scene);
    stem.position.y = tree.bole + upper * 0.35;
    paint(stem, bark);
    crownParts.push(stem);
    const leaf = c3(sp.leaf);
    const R = Math.max(3, upper * 0.45);
    for (let k = 0; k < 9; k++) {
      const a = rng.range(0, Math.PI * 2), d = k === 0 ? 0 : R * rng.range(0.4, 0.8);
      const b = MeshBuilder.CreateIcoSphere('leaf', { radius: R * rng.range(0.5, 0.75), subdivisions: 1, flat: true }, scene);
      b.position.set(Math.cos(a) * d, tree.bole + upper * rng.range(0.45, 0.9), Math.sin(a) * d);
      b.scaling.y = 0.6;
      paint(b, leaf.scale(rng.range(0.8, 1.15)));
      crownParts.push(b);
    }
    // A few limbs reaching out under the crown.
    for (let k = 0; k < 3; k++) {
      const a = rng.range(0, Math.PI * 2);
      const limb = MeshBuilder.CreateCylinder('limb', { height: R * 1.2, diameterTop: 0.08, diameterBottom: tree.r * 0.6, tessellation: 5 }, scene);
      limb.position.set(Math.cos(a) * R * 0.4, tree.bole + upper * 0.25, Math.sin(a) * R * 0.4);
      limb.rotation.set(Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9);
      paint(limb, bark);
      crownParts.push(limb);
    }
    this.crown = Mesh.MergeMeshes(crownParts, true, true)!;
    this.crown.material = mat;
    this.crown.parent = this.pivot;
    if (veg) {
      // A modelled crown, cropped just below its lowest branches and set on top of our bole (which
      // keeps the blaze and the cut marks); the simple crown stays as the parent node only.
      const name = STAND_MODELS[tree.species];
      const full = veg.get(name);
      const cut = full.leafMin * 0.8;
      const model = veg.crown(name, cut);
      const s = Math.max(1.4, Math.min(2.6, (1.3 * (tree.height - tree.bole)) / (full.height - cut)));
      const node = veg.instance(model.name, this.crown);
      node.scaling.setAll(s);
      node.position.y = tree.bole - cut * s + 0.3;
      node.rotation.y = rng.range(0, Math.PI * 2);
      this.crown.isVisible = false;
    }

    const cut = vmat(scene, 'cut');
    cut.diffuseColor = c3(sp.wood).scale(0.8);
    this.notch = MeshBuilder.CreateBox('notch', { width: tree.r * 1.6, height: 0.42, depth: 1 }, scene);
    this.back = MeshBuilder.CreateBox('back', { width: tree.r * 1.6, height: 0.05, depth: 1 }, scene);
    for (const m of [this.notch, this.back]) {
      m.material = cut;
      m.parent = this.pivot;
      m.setEnabled(false);
    }
    for (const m of [this.trunk, this.crown, this.notch, this.back]) m.isPickable = false;
  }

  /** Show the notch and back cut biting into the trunk. */
  showCuts(f: Felling) {
    const r = this.tree.r;
    if (f.notchAngle !== null && f.notchDepth > 0) {
      const d = f.notchDepth * r * 0.9;
      this.notch.setEnabled(true);
      this.notch.scaling.z = d;
      this.notch.rotation.y = f.notchAngle;
      this.notch.position.set(Math.sin(f.notchAngle) * (r - d / 2 + 0.02), 0.75, Math.cos(f.notchAngle) * (r - d / 2 + 0.02));
    }
    const ba = f.backAngle;
    if (ba !== null) {
      const d = Math.min(1, f.backDepth) * r * 1.2;
      this.back.setEnabled(true);
      this.back.scaling.z = d;
      this.back.rotation.y = ba;
      this.back.position.set(Math.sin(ba) * (r - d / 2 + 0.02), 0.85, Math.cos(ba) * (r - d / 2 + 0.02));
    }
  }

  /** Tip the tree over toward `fallAngle` by `theta` (0 upright, π/2 flat). */
  tip(fallAngle: number, theta: number) {
    // Rotate about the horizontal axis at right angles to the fall direction.
    this.axis.set(Math.cos(fallAngle), 0, -Math.sin(fallAngle));
    this.pivot.rotationQuaternion = Quaternion.RotationAxis(this.axis, theta);
  }

  dispose() {
    this.pivot.dispose(false, true);
  }
}

// ---------------------------------------------------------------- logs

/** One instanced cylinder per log, scaled to its length and radius, rolled and floated each frame. */
export class LogViews {
  private templates = new Map<SpeciesId, Mesh>();
  private views = new Map<LogBody, InstancedMesh>();
  private q = new Quaternion();

  constructor(private scene: Scene) {}

  private template(sp: SpeciesId): Mesh {
    let t = this.templates.get(sp);
    if (t) return t;
    // A unit log along +y: bark round the sides, pale end grain on the caps.
    t = MeshBuilder.CreateCylinder(`log_${sp}`, { height: 1, diameter: 2, tessellation: 12 }, this.scene);
    const pos = t.getVerticesData(VertexBuffer.PositionKind)!;
    const nor = t.getVerticesData(VertexBuffer.NormalKind)!;
    const bark = c3(SPECIES[sp].bark), wood = c3(SPECIES[sp].wood);
    const col: number[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      const cap = Math.abs(nor[i + 1]) > 0.9;
      const c = cap ? wood : bark.scale(0.85 + 0.3 * ((i * 7919) % 13) / 13);
      col.push(c.r, c.g, c.b, 1);
    }
    t.setVerticesData(VertexBuffer.ColorKind, col);
    t.material = vmat(this.scene, `logMat_${sp}`);
    t.isPickable = false;
    t.isVisible = false;
    this.templates.set(sp, t);
    return t;
  }

  sync(logs: LogBody[], env: LogEnv, t: number, raft: RaftSim | null) {
    for (const [log, inst] of this.views)
      if (!logs.includes(log)) { inst.dispose(); this.views.delete(log); }
    for (const log of logs) {
      let inst = this.views.get(log);
      if (!inst) {
        inst = this.template(log.species).createInstance(`log${log.id}`);
        inst.isPickable = false;
        inst.rotationQuaternion = new Quaternion();
        this.views.set(log, inst);
      }
      inst.scaling.set(log.r, log.len, log.r);
      let x = log.x, z = log.z, yaw = log.yaw, y: number;
      let tilt = 0;
      const part = raft?.parts.find((p) => p.log === log);
      if (part && raft) {
        const w = raft.toWorld(part.lx, part.lz);
        x = w.x; z = w.z; yaw = raft.psi + part.lyaw;
        y = -raft.draft + log.r + waveHeight(x, z, t) * 0.6;
      } else if (log.state === 'float') {
        const f = SPECIES[log.species].density / 1000;
        y = log.r * (1 - 2 * f) + waveHeight(x, z, t);
        const a = log.axis;
        tilt = (waveHeight(x + a.x * 2, z + a.z * 2, t) - waveHeight(x - a.x * 2, z - a.z * 2, t)) / 4;
      } else if (log.state === 'sunk') {
        y = env.groundAt(x, z) + log.r;
      } else {
        y = restHeight(log, env);
        const [e0, e1] = log.ends();
        tilt = Math.atan2(env.groundAt(e1.x, e1.z) - env.groundAt(e0.x, e0.z), log.len);
      }
      inst.position.set(x, y, z);
      // Lay the unit log along its axis (pitch it flat, then yaw), rolled about its own axis.
      Quaternion.RotationYawPitchRollToRef(yaw, Math.PI / 2 - tilt, 0, this.q);
      this.q.multiplyToRef(Quaternion.RotationAxis(Vector3.Up(), log.roll), inst.rotationQuaternion!);
    }
  }

  dispose() {
    for (const i of this.views.values()) i.dispose();
    for (const t of this.templates.values()) t.dispose();
  }
}

// ---------------------------------------------------------------- skids, raft fittings

export class SkidViews {
  private meshes: Mesh[] = [];
  private mat: StandardMaterial;
  constructor(private scene: Scene) {
    this.mat = vmat(scene, 'skidMat');
    this.mat.diffuseColor = new Color3(0.52, 0.42, 0.3);
  }
  sync(skids: Skid[], groundAt: (x: number, z: number) => number) {
    while (this.meshes.length > skids.length) this.meshes.pop()!.dispose();
    skids.forEach((k, i) => {
      let m = this.meshes[i];
      if (!m) {
        m = MeshBuilder.CreateCylinder('skid', { height: 1, diameter: 0.16, tessellation: 6 }, this.scene);
        m.material = this.mat;
        m.isPickable = false;
        this.meshes.push(m);
      }
      const len = Math.hypot(k.x2 - k.x1, k.z2 - k.z1);
      const mx = (k.x1 + k.x2) / 2, mz = (k.z1 + k.z2) / 2;
      m.scaling.y = len;
      m.position.set(mx, (groundAt(k.x1, k.z1) + groundAt(k.x2, k.z2)) / 2 + 0.08, mz);
      m.rotation.set(Math.PI / 2 - Math.atan2(groundAt(k.x2, k.z2) - groundAt(k.x1, k.z1), len), Math.atan2(k.x2 - k.x1, k.z2 - k.z1), 0);
    });
  }
  dispose() { for (const m of this.meshes) m.dispose(); }
}

/** Cross-beams lashed over the logs, and the long steering oar at the stern. */
export class RaftFittings {
  readonly root: TransformNode;
  private oar: TransformNode;
  constructor(scene: Scene, raft: RaftSim) {
    this.root = new TransformNode('raftFit', scene);
    const mat = vmat(scene, 'beamMat');
    mat.diffuseColor = new Color3(0.48, 0.38, 0.26);
    const lxs = raft.parts.map((p) => p.lx);
    const minX = Math.min(...lxs) - 0.4, maxX = Math.max(...lxs) + 0.4;
    for (const z of [-raft.length * 0.3, raft.length * 0.3]) {
      const b = MeshBuilder.CreateCylinder('beam', { height: maxX - minX, diameter: 0.18, tessellation: 6 }, scene);
      b.rotation.z = Math.PI / 2;
      b.position.set((minX + maxX) / 2, 0.42, z);
      b.material = mat;
      b.parent = this.root;
      b.isPickable = false;
    }
    // The oar pivots on a crutch at the stern.
    this.oar = new TransformNode('oarPivot', scene);
    this.oar.parent = this.root;
    this.oar.position.set(0, 0.9, -raft.length / 2 - 0.1);
    const loom = MeshBuilder.CreateCylinder('oar', { height: 4.4, diameter: 0.09, tessellation: 6 }, scene);
    loom.rotation.x = Math.PI / 2 + 0.28;
    loom.position.set(0, -0.35, -1.1);
    const blade = MeshBuilder.CreateBox('oarBlade', { width: 0.05, height: 0.5, depth: 1.2 }, scene);
    blade.position.set(0, -0.9, -3.2);
    blade.rotation.x = 0.28;
    for (const m of [loom, blade]) { m.material = mat; m.parent = this.oar; m.isPickable = false; }
    const crutch = MeshBuilder.CreateCylinder('crutch', { height: 0.9, diameter: 0.1, tessellation: 5 }, scene);
    crutch.position.set(0, 0.45, -raft.length / 2 - 0.1);
    crutch.material = mat;
    crutch.parent = this.root;
  }
  sync(raft: RaftSim, t: number) {
    const y = -raft.draft + waveHeight(raft.x, raft.z, t) * 0.6;
    this.root.position.set(raft.x, y, raft.z);
    this.root.rotation.y = raft.psi;
    this.oar.rotation.y = -raft.oar;
  }
  dispose() { this.root.dispose(false, true); }
}

// ---------------------------------------------------------------- bursts

function dotTexture(scene: Scene): DynamicTexture {
  const tex = new DynamicTexture('dot', { width: 32, height: 32 }, scene, false);
  const g = tex.getContext() as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  tex.update();
  tex.hasAlpha = true;
  return tex;
}

export type BurstKind = 'chips' | 'leaves' | 'splash' | 'birds' | 'dust';

/** Little particle bursts for chopping, crashing trees, splashes and startled birds. */
export class Bursts {
  private systems = new Map<BurstKind, ParticleSystem>();
  constructor(scene: Scene) {
    const tex = dotTexture(scene);
    const make = (kind: BurstKind, c1: Color4, c2: Color4, size: [number, number], life: [number, number], power: [number, number], gravity: number, up: number) => {
      const ps = new ParticleSystem(kind, 400, scene);
      ps.particleTexture = tex;
      ps.emitter = Vector3.Zero();
      ps.minEmitBox = new Vector3(-0.2, 0, -0.2);
      ps.maxEmitBox = new Vector3(0.2, 0.2, 0.2);
      ps.color1 = c1;
      ps.color2 = c2;
      ps.colorDead = new Color4(c2.r, c2.g, c2.b, 0);
      ps.minSize = size[0];
      ps.maxSize = size[1];
      ps.minLifeTime = life[0];
      ps.maxLifeTime = life[1];
      ps.minEmitPower = power[0];
      ps.maxEmitPower = power[1];
      ps.gravity = new Vector3(0, gravity, 0);
      ps.direction1 = new Vector3(-1, up * 0.6, -1);
      ps.direction2 = new Vector3(1, up, 1);
      ps.emitRate = 0;
      ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      ps.start();
      this.systems.set(kind, ps);
    };
    make('chips', new Color4(0.85, 0.7, 0.45, 1), new Color4(0.6, 0.45, 0.3, 1), [0.04, 0.1], [0.4, 0.9], [1.5, 3], -9.8, 1.5);
    make('leaves', new Color4(0.3, 0.5, 0.15, 1), new Color4(0.2, 0.35, 0.1, 1), [0.15, 0.35], [2, 4], [2, 6], -1.2, 1.2);
    make('splash', new Color4(0.85, 0.82, 0.72, 0.9), new Color4(0.7, 0.66, 0.55, 0.7), [0.1, 0.3], [0.5, 1.1], [2, 4.5], -9.8, 2.5);
    make('birds', new Color4(0.1, 0.1, 0.1, 1), new Color4(0.25, 0.2, 0.15, 1), [0.2, 0.35], [3, 5], [4, 7], 0.6, 1.5);
    make('dust', new Color4(0.55, 0.45, 0.32, 0.6), new Color4(0.45, 0.38, 0.28, 0.3), [0.4, 1.0], [1, 2], [0.5, 1.5], -0.3, 0.6);
  }
  burst(kind: BurstKind, at: Vector3, count: number, spread = 0.2) {
    const ps = this.systems.get(kind)!;
    ps.emitter = at.clone();
    ps.minEmitBox.set(-spread, 0, -spread);
    ps.maxEmitBox.set(spread, spread, spread);
    ps.manualEmitCount = count;
  }
  dispose() { for (const ps of this.systems.values()) ps.dispose(); }
}

/** Markers floating over the water where two logs can be lashed. */
export class LashMarkers {
  private pool: Mesh[] = [];
  private mat: StandardMaterial;
  private doneMat: StandardMaterial;
  constructor(private scene: Scene) {
    this.mat = vmat(scene, 'lashMark');
    this.mat.emissiveColor = new Color3(0.9, 0.7, 0.25);
    this.mat.disableLighting = true;
    this.doneMat = vmat(scene, 'lashDone');
    this.doneMat.diffuseColor = new Color3(0.55, 0.45, 0.25);
  }
  sync(spots: { x: number; z: number }[], done: { x: number; z: number }[], t: number) {
    const all = [...spots.map((p) => ({ ...p, open: true })), ...done.map((p) => ({ ...p, open: false }))];
    while (this.pool.length < all.length) {
      const m = MeshBuilder.CreateTorus('lash', { diameter: 0.6, thickness: 0.12, tessellation: 16 }, this.scene);
      m.isPickable = false;
      this.pool.push(m);
    }
    this.pool.forEach((m, i) => {
      const p = all[i];
      m.setEnabled(!!p);
      if (!p) return;
      m.material = p.open ? this.mat : this.doneMat;
      m.position.set(p.x, p.open ? 0.75 + Math.sin(t * 3 + i) * 0.08 : 0.4, p.z);
      m.scaling.setAll(p.open ? 1 : 0.7);
    });
  }
  dispose() { for (const m of this.pool) m.dispose(); }
}
