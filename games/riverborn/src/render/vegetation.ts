// The rainforest vegetation pack (Tom's models: kapok, mahogany, fig, raffia palm, riverbank shrub,
// arrowleaf, lianas and vine curtains). It is packed into one GLB (one shared atlas texture,
// quantized meshes), loaded once, and each model is baked into plain world-space meshes (one per
// material) so it can be drawn many times with thin instances.
//
// Along the river the models make the front rows of the bank, in chunks that vanish with distance
// (the cheap procedural jungle stays behind them). At the forest landing the stand trees get model
// crowns (see StandTreeView).

import {
  type AbstractMesh, Color3, LoadAssetContainerAsync, Matrix, Mesh, Quaternion, Scene, StandardMaterial, type Texture,
  TransformNode, Vector3, VertexBuffer,
} from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
import { Rng } from '../../../../shared/rng';
import type { RiverCourse } from '../river/course';
import type { Valley } from '../sim/valley';
import type { Quality } from './world';

export const VEGETATION_URL = `${import.meta.env.BASE_URL}assets/vegetation.glb`;

/** One model: a mesh per material (bark, foliage), baked to model space (metres, Y up, origin at soil). */
export interface VegModel {
  name: string;
  parts: Mesh[];
  height: number;
  /** Mean trunk radius 1.5–3 m up (0 for plants without a trunk). */
  trunkR: number;
  /** Height of the lowest leaves: where the crown starts. */
  leafMin: number;
}

export class Vegetation {
  readonly models = new Map<string, VegModel>();
  readonly bark: StandardMaterial;
  readonly foliage: StandardMaterial;

  constructor(private scene: Scene, texture: Texture | null) {
    this.bark = new StandardMaterial('vegBark', scene);
    this.bark.specularColor = Color3.Black();
    this.foliage = new StandardMaterial('vegFoliage', scene);
    this.foliage.specularColor = Color3.Black();
    this.foliage.backFaceCulling = false;
    this.foliage.twoSidedLighting = true;
    if (texture) this.bark.diffuseTexture = this.foliage.diffuseTexture = texture;
  }

  get(name: string): VegModel {
    const m = this.models.get(name);
    if (!m) throw new Error(`no vegetation model ${name}`);
    return m;
  }

  /**
   * The model with everything below `yCut` (model metres) cut away: a crown to set on top of a
   * trunk of our own. Cached per model.
   */
  crown(name: string, yCut: number): VegModel {
    const key = `${name}#crown`;
    const have = this.models.get(key);
    if (have) return have;
    const m = this.get(name);
    const parts = m.parts.map((src) => {
      const pos = src.getVerticesData(VertexBuffer.PositionKind)!;
      const idx = src.getIndices()!;
      const keep: number[] = [];
      for (let i = 0; i < idx.length; i += 3)
        if (Math.max(pos[idx[i] * 3 + 1], pos[idx[i + 1] * 3 + 1], pos[idx[i + 2] * 3 + 1]) > yCut) keep.push(idx[i], idx[i + 1], idx[i + 2]);
      const c = new Mesh(`${src.name}#crown`, this.scene);
      for (const kind of [VertexBuffer.PositionKind, VertexBuffer.NormalKind, VertexBuffer.UVKind, VertexBuffer.ColorKind]) {
        const d = src.getVerticesData(kind);
        if (d) c.setVerticesData(kind, d, false, kind === VertexBuffer.ColorKind ? d.length / (pos.length / 3) : undefined);
      }
      c.setIndices(keep);
      c.material = src.material;
      c.isPickable = false;
      c.isVisible = false;
      return c;
    });
    const out = { ...m, name: key, parts };
    this.models.set(key, out);
    return out;
  }

  /** A movable copy of a model (instances of its parts) under a new node. */
  instance(name: string, parent: TransformNode | null): TransformNode {
    const m = this.get(name);
    const root = new TransformNode(`veg:${name}`, this.scene);
    for (const p of m.parts) {
      const inst = p.createInstance(`${name}:${p.name}`);
      inst.parent = root;
      inst.isPickable = false;
    }
    root.parent = parent;
    return root;
  }
}

export async function loadVegetation(scene: Scene): Promise<Vegetation> {
  const c = await LoadAssetContainerAsync(VEGETATION_URL, scene, { pluginExtension: '.glb' });
  const tex = (c.textures[0] as Texture | undefined) ?? null;
  if (tex) scene.addTexture(tex);
  const veg = new Vegetation(scene, tex);
  // The packer put each model under a node named after its file.
  for (const holder of c.transformNodes.filter((n) => n.parent?.name === '__root__')) {
    const parts: Mesh[] = [];
    let height = 0, trunk = 0, n = 0, leafMin = Infinity;
    for (const src of holder.getChildMeshes(false) as AbstractMesh[]) {
      if (!(src instanceof Mesh) || !src.getTotalVertices()) continue;
      const isBark = src.material?.name === 'Bark';
      const mesh = bake(src, `${holder.name}:${isBark ? 'bark' : 'leaf'}`, scene);
      mesh.material = isBark ? veg.bark : veg.foliage;
      mesh.isPickable = false;
      mesh.isVisible = false; // templates: drawn only through their instances and clones
      const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
      for (let i = 0; i < pos.length; i += 3) {
        height = Math.max(height, pos[i + 1]);
        if (!isBark) leafMin = Math.min(leafMin, pos[i + 1]);
        if (isBark && pos[i + 1] > 1.5 && pos[i + 1] < 3) { trunk += Math.hypot(pos[i], pos[i + 2]); n++; }
      }
      parts.push(mesh);
    }
    veg.models.set(holder.name, { name: holder.name, parts, height, trunkR: n ? trunk / n : 0, leafMin: Number.isFinite(leafMin) ? leafMin : 0 });
  }
  // Everything we need was copied out: let the loaded originals go.
  for (const m of c.meshes) m.dispose(false, false);
  for (const m of c.materials) m.dispose(false, false);
  return veg;
}

/**
 * Copy a loaded glTF primitive into a fresh mesh with its whole world transform baked in (this
 * takes the quantization scale and the right-to-left-handed flip out of the node tree), so thin
 * instance matrices place it directly in the world.
 */
function bake(src: Mesh, name: string, scene: Scene): Mesh {
  const W = src.computeWorldMatrix(true);
  const pos = src.getVerticesData(VertexBuffer.PositionKind)!;
  const nor = src.getVerticesData(VertexBuffer.NormalKind);
  const uv = src.getVerticesData(VertexBuffer.UVKind);
  const col = src.getVerticesData(VertexBuffer.ColorKind);
  const idx = src.getIndices()!;
  const N = W.clone().invert().transpose(); // normals transform by the inverse transpose
  const p = new Float32Array(pos.length), q = nor ? new Float32Array(nor.length) : null;
  const v = new Vector3();
  for (let i = 0; i < pos.length; i += 3) {
    Vector3.TransformCoordinatesFromFloatsToRef(pos[i], pos[i + 1], pos[i + 2], W, v);
    p[i] = v.x; p[i + 1] = v.y; p[i + 2] = v.z;
    if (nor && q) {
      Vector3.TransformNormalFromFloatsToRef(nor[i], nor[i + 1], nor[i + 2], N, v);
      v.normalize();
      q[i] = v.x; q[i + 1] = v.y; q[i + 2] = v.z;
    }
  }
  // A mirroring transform turns the triangles inside out: swap two corners of each.
  const ind = Array.from(idx);
  if (W.determinant() < 0) for (let i = 0; i < ind.length; i += 3) { const t = ind[i + 1]; ind[i + 1] = ind[i + 2]; ind[i + 2] = t; }
  const m = new Mesh(name, scene);
  m.setVerticesData(VertexBuffer.PositionKind, p, false);
  if (q) m.setVerticesData(VertexBuffer.NormalKind, q, false);
  if (uv) m.setVerticesData(VertexBuffer.UVKind, uv, false);
  if (col) m.setVerticesData(VertexBuffer.ColorKind, col, false, col.length / (pos.length / 3));
  m.setIndices(ind);
  return m;
}

// ---------------------------------------------------------------- the river banks

const BANK_TREES = ['Kapok_A_LOD1', 'Kapok_B_LOD1', 'Kapok_C_LOD1', 'Rainforest_Fig_A_LOD1', 'Rainforest_Fig_B_LOD1', 'Rainforest_Fig_C_LOD1',
  'African_Mahogany_A_LOD1', 'African_Mahogany_B_LOD1', 'African_Mahogany_C_LOD1'];
const PALMS = ['Raffia_Palm_A_LOD1', 'Raffia_Palm_B_LOD1', 'Raffia_Palm_C_LOD1'];
const EDGE = ['Arrowleaf_A', 'Arrowleaf_B', 'Arrowleaf_C', 'Riverbank_Shrub_A', 'Riverbank_Shrub_B'];
const VINES = ['Vine_Curtain_A', 'Vine_Curtain_B', 'Vine_Curtain_C', 'Twisted_Liana_A', 'Twisted_Liana_B', 'Twisted_Liana_C'];

/** A stretch of bank along the river, kept clear (the village). */
export interface BankClearing { s: number; side: number; reach: number; len: number }

/**
 * The front rows of both banks, planted with the models: plants leaning over the water's edge,
 * raffia palms, big trees a few metres back with vines hanging from their crowns toward the river.
 * There is one mesh per model part for the whole river; every so often `update` refills its
 * instance buffer with just the instances near the camera (thin-instance buffers live on the
 * geometry, so per-chunk clones of a mesh cannot each have their own).
 */
export class BankPlanting {
  private groups: { meshes: Mesh[]; at: Float32Array; mats: Float32Array; buf: Float32Array }[] = [];
  private last = new Vector3(1e9, 0, 1e9);
  private far: number;

  constructor(veg: Vegetation, course: RiverCourse, valley: Valley, quality: Quality, clearings: BankClearing[]) {
    this.far = quality === 'high' ? 320 : 220;
    const rng = new Rng(course.seed ^ 0xb4a7c5);
    const density = quality === 'high' ? 1 : 0.6;
    const groundAt = (x: number, z: number) => valley.groundAt(x, z);
    const cleared = (s: number, side: number, off: number, x: number, z: number) =>
      clearings.some((c) => c.side === side && Math.abs(s - c.s) < c.len && off < c.reach) || valley.inClearing(x, z, 3);
    const lists = new Map<string, Matrix[]>();
    const put = (name: string, x: number, y: number, z: number, scale: number, yaw = rng.range(0, Math.PI * 2)) => {
      let l = lists.get(name);
      if (!l) lists.set(name, (l = []));
      l.push(Matrix.Compose(new Vector3(scale, scale, scale), Quaternion.RotationAxis(Vector3.Up(), yaw), new Vector3(x, y, z)));
    };
    for (let s = 0; s < course.length; s += rng.range(3, 6) / density) {
      const c = course.at(s);
      for (const side of [1, -1]) {
        // The water's edge: arrowleaf and shrubs where the ground just rises out of the river.
        for (let k = 0; k < 2; k++) {
          const off = rng.range(0.2, 3.5);
          const p = course.pointAt(s + rng.range(-2, 2), side * (c.width / 2 + off));
          const y = groundAt(p.x, p.z);
          if (y < 0.05 || y > 3 || cleared(s, side, off, p.x, p.z)) continue;
          if (rng.next() < 0.75) put(EDGE[rng.int(0, EDGE.length - 1)], p.x, y - 0.1, p.z, rng.range(0.9, 1.6));
        }
        const r = rng.next();
        const off = rng.range(3, 13);
        const p = course.pointAt(s + rng.range(-2, 2), side * (c.width / 2 + off));
        const y = groundAt(p.x, p.z);
        if (y < 0.15 || cleared(s, side, off, p.x, p.z)) continue;
        if (r < 0.25) {
          put(PALMS[rng.int(0, 2)], p.x, y - 0.1, p.z, rng.range(1.0, 1.5));
        } else if (r < 0.75) {
          // A big tree near the water, scaled up toward the height of the jungle around it…
          const name = BANK_TREES[rng.int(0, BANK_TREES.length - 1)];
          const t = veg.get(name);
          const scale = Math.min(2.6, rng.range(16, 26) / Math.max(8, t.height));
          put(name, p.x, y - 0.2, p.z, scale);
          // …often with a vine or two hanging from its crown on the river side.
          const nVines = rng.chance(0.7) ? rng.int(1, 2) : 0;
          for (let v = 0; v < nVines; v++) {
            const hang = course.pointAt(s + rng.range(-3, 3), side * (c.width / 2 + off - rng.range(1.5, 4)));
            const top = y + t.height * scale * rng.range(0.45, 0.6);
            put(VINES[rng.int(0, VINES.length - 1)], hang.x, top, hang.z, rng.range(1.2, 2.2), c.theta + (side > 0 ? 0 : Math.PI) + rng.range(-0.5, 0.5));
          }
        }
      }
    }
    for (const [name, list] of lists) {
      const mats = new Float32Array(list.length * 16);
      const at = new Float32Array(list.length * 2);
      list.forEach((mx, i) => { mx.copyToArray(mats, i * 16); at[i * 2] = mats[i * 16 + 12]; at[i * 2 + 1] = mats[i * 16 + 14]; });
      const buf = new Float32Array(mats.length);
      const meshes = veg.get(name).parts.map((part) => {
        const m = part.clone(`${part.name}@bank`, null, true, false) as Mesh;
        m.isVisible = true;
        m.isPickable = false;
        m.thinInstanceSetBuffer('matrix', buf, 16, false);
        m.thinInstanceCount = 0;
        m.alwaysSelectAsActiveMesh = true; // only nearby instances are in the buffer anyway
        return m;
      });
      this.groups.push({ meshes, at, mats, buf });
    }
  }

  /** Refill the instance buffers with what is near `cam` (cheap; does nothing until it moved a bit). */
  update(cam: Vector3) {
    if (Math.hypot(cam.x - this.last.x, cam.z - this.last.z) < 8) return;
    this.last.copyFrom(cam);
    const f2 = this.far * this.far;
    for (const g of this.groups) {
      let n = 0;
      for (let i = 0; i < g.at.length / 2; i++) {
        const dx = g.at[i * 2] - cam.x, dz = g.at[i * 2 + 1] - cam.z;
        if (dx * dx + dz * dz > f2) continue;
        g.buf.set(g.mats.subarray(i * 16, i * 16 + 16), n * 16);
        n++;
      }
      for (const m of g.meshes) {
        m.thinInstanceBufferUpdated('matrix');
        m.thinInstanceCount = n;
      }
    }
  }
}
