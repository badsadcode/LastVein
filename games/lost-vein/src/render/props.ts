// Procedural low-poly props. Templates are built once per location and scattered with thin instances.

import {
  Color4, Matrix, Mesh, MeshBuilder, Quaternion, Vector3, VertexBuffer, VertexData, TransformNode, type Scene,
} from '@babylonjs/core';
import { Rng } from '../../../../shared/rng';
import type { Materials } from './materials';

export function merge(meshes: Mesh[], name: string, parent: TransformNode | null): Mesh {
  const m = Mesh.MergeMeshes(meshes, true, true, undefined, false, true)!;
  m.name = name;
  if (parent) m.parent = parent;
  return m;
}

/** Jitter vertices for an irregular, faceted look. */
function jitter(mesh: Mesh, r: Rng, amt: number, flatten = 1) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < pos.length; i += 3) {
    const k = `${pos[i].toFixed(3)},${pos[i + 1].toFixed(3)},${pos[i + 2].toFixed(3)}`;
    let d = seen.get(k);
    if (!d) { d = [r.range(-amt, amt), r.range(-amt, amt), r.range(-amt, amt)]; seen.set(k, d); }
    pos[i] += d[0];
    pos[i + 1] = (pos[i + 1] + d[1]) * flatten;
    pos[i + 2] += d[2];
  }
  mesh.updateVerticesData(VertexBuffer.PositionKind, pos);
}

export function makeRock(scene: Scene, mats: Materials, mat: string, seed: number, flatten = 0.65): Mesh {
  const r = new Rng(seed);
  const m = MeshBuilder.CreateIcoSphere('rock', { radius: 1, subdivisions: 1, flat: true }, scene);
  jitter(m, r, 0.28, flatten);
  m.bakeCurrentTransformIntoVertices();
  m.convertToFlatShadedMesh();
  m.material = mats.get(mat);
  return m;
}

export function makeSaguaro(scene: Scene, mats: Materials, seed: number): Mesh {
  const r = new Rng(seed);
  const parts: Mesh[] = [];
  const h = r.range(4, 7);
  const trunk = MeshBuilder.CreateCylinder('s', { height: h, diameterTop: 0.42, diameterBottom: 0.55, tessellation: 10 }, scene);
  trunk.position.y = h / 2;
  parts.push(trunk);
  const top = MeshBuilder.CreateSphere('s', { diameter: 0.42, segments: 6 }, scene);
  top.position.y = h;
  parts.push(top);
  const arms = r.int(1, 3);
  for (let i = 0; i < arms; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const ay = r.range(h * 0.35, h * 0.65);
    const out = MeshBuilder.CreateCylinder('a', { height: 0.9, diameter: 0.32, tessellation: 8 }, scene);
    out.rotation.z = (side * Math.PI) / 2;
    out.position.set(side * 0.5, ay, 0);
    const up = MeshBuilder.CreateCylinder('a', { height: r.range(1.2, 2.2), diameter: 0.32, tessellation: 8 }, scene);
    up.position.set(side * 0.9, ay + up.getBoundingInfo().boundingBox.extendSize.y, 0);
    const cap = MeshBuilder.CreateSphere('c', { diameter: 0.32, segments: 5 }, scene);
    cap.position.set(side * 0.9, ay + up.getBoundingInfo().boundingBox.extendSize.y * 2, 0);
    const rotY = r.range(0, Math.PI);
    for (const p of [out, up, cap]) { p.rotateAround(Vector3.Zero(), Vector3.Up(), rotY); parts.push(p); }
  }
  const m = merge(parts, 'saguaro', null);
  m.material = mats.get('cactus');
  return m;
}

export function makeTree(scene: Scene, mats: Materials, seed: number, kind: 'desert' | 'green' = 'desert'): Mesh {
  const r = new Rng(seed);
  const h = kind === 'green' ? r.range(5, 8) : r.range(2.5, 4);
  const trunk = MeshBuilder.CreateCylinder('t', { height: h * 0.6, diameterTop: 0.18, diameterBottom: kind === 'green' ? 0.6 : 0.3, tessellation: 6 }, scene);
  trunk.position.y = h * 0.3;
  trunk.material = mats.get('bark');
  const blobs: Mesh[] = [];
  const n = kind === 'green' ? 5 : 4;
  for (let i = 0; i < n; i++) {
    const b = MeshBuilder.CreateIcoSphere('l', { radius: kind === 'green' ? r.range(1.4, 2.2) : r.range(0.9, 1.4), subdivisions: 1, flat: true }, scene);
    b.scaling.y = 0.6;
    b.position.set(r.range(-1, 1) * (kind === 'green' ? 1.4 : 1), h * 0.7 + r.range(-0.3, 0.6), r.range(-1, 1) * (kind === 'green' ? 1.4 : 1));
    blobs.push(b);
  }
  const canopy = merge(blobs, 'canopy', null);
  canopy.material = mats.get(kind === 'green' ? 'leafGreen' : 'leafDesert');
  const m = Mesh.MergeMeshes([trunk, canopy], true, true, undefined, false, true)!;
  m.name = 'tree';
  return m;
}

export function makeBush(scene: Scene, mats: Materials, seed: number): Mesh {
  const r = new Rng(seed);
  const parts: Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const b = MeshBuilder.CreateIcoSphere('b', { radius: r.range(0.35, 0.6), subdivisions: 1, flat: true }, scene);
    b.position.set(r.range(-0.4, 0.4), 0.3, r.range(-0.4, 0.4));
    b.scaling.y = 0.75;
    parts.push(b);
  }
  const m = merge(parts, 'bush', null);
  m.material = mats.get('leafDesert');
  return m;
}

export function makeOcotillo(scene: Scene, mats: Materials, seed: number): Mesh {
  const r = new Rng(seed);
  const parts: Mesh[] = [];
  for (let i = 0; i < 9; i++) {
    const h = r.range(2.2, 3.8);
    const s = MeshBuilder.CreateCylinder('o', { height: h, diameterTop: 0.03, diameterBottom: 0.08, tessellation: 4 }, scene);
    s.position.y = h / 2;
    s.rotation.z = r.range(-0.35, 0.35);
    s.rotation.x = r.range(-0.35, 0.35);
    s.position.x += Math.sin(s.rotation.z) * -h * 0.5;
    s.position.z += Math.sin(s.rotation.x) * h * 0.5;
    parts.push(s);
  }
  const m = merge(parts, 'ocotillo', null);
  m.material = mats.get('ocotillo');
  return m;
}

export function makeGrass(scene: Scene, mats: Materials): Mesh {
  const parts: Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const p = MeshBuilder.CreatePlane('g', { width: 0.7, height: 0.45 }, scene);
    p.position.y = 0.2;
    p.rotation.y = (i * Math.PI) / 3;
    parts.push(p);
  }
  const m = merge(parts, 'grass', null);
  m.material = mats.get('dryGrass');
  return m;
}

/** Place thin instances of a template. Each entry: [x, y, z, scale, rotY]. */
export function scatter(template: Mesh, entries: [number, number, number, number, number][], parent: TransformNode): Mesh {
  template.parent = parent;
  const buf = new Float32Array(entries.length * 16);
  const m = new Matrix();
  entries.forEach(([x, y, z, s, ry], i) => {
    Matrix.ComposeToRef(new Vector3(s, s, s), Quaternion.RotationYawPitchRoll(ry, 0, 0), new Vector3(x, y, z), m);
    m.copyToArray(buf, i * 16);
  });
  template.thinInstanceSetBuffer('matrix', buf, 16, true);
  template.alwaysSelectAsActiveMesh = false;
  template.thinInstanceRefreshBoundingInfo(false);
  return template;
}

// ---------- Buildings and set pieces ----------

export function box(scene: Scene, w: number, h: number, d: number, x: number, y: number, z: number, mat: string, mats: Materials, parent: TransformNode | null, ry = 0): Mesh {
  const b = MeshBuilder.CreateBox('box', { width: w, height: h, depth: d }, scene);
  b.position.set(x, y, z);
  b.rotation.y = ry;
  b.material = mats.get(mat);
  metricUVs(b, 2.5);
  if (parent) b.parent = parent;
  return b;
}

/**
 * Replace a mesh's 0..1-per-face UVs with box-projected ones measured in metres (one texture
 * repeat per `tile` metres), so wood grain and stone keep the same scale on big and small boxes.
 */
export function metricUVs(m: Mesh, tile: number) {
  const pos = m.getVerticesData(VertexBuffer.PositionKind);
  const nrm = m.getVerticesData(VertexBuffer.NormalKind);
  if (!pos || !nrm) return;
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const [ax, ay, az] = [Math.abs(nrm[i * 3]), Math.abs(nrm[i * 3 + 1]), Math.abs(nrm[i * 3 + 2])];
    // Project onto the plane the face mostly lies in; walls keep v vertical so planks stand upright.
    const [u, v] = ay >= ax && ay >= az ? [x, z] : ax >= az ? [z, y] : [x, y];
    uv[i * 2] = u / tile;
    uv[i * 2 + 1] = v / tile;
  }
  m.setVerticesData(VertexBuffer.UVKind, uv);
}

/**
 * A gable roof: ridge along local z from z0 to z1, eaves at x = ±halfW and height y0, ridge at y0 + rise.
 * Every face is built two-sided with flat normals, so it looks right from any angle.
 */
function gableRoof(scene: Scene, halfW: number, y0: number, rise: number, z0: number, z1: number): Mesh {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const face = (pts: Vector3[]) => {
    const n = Vector3.Cross(pts[1].subtract(pts[0]), pts[2].subtract(pts[0])).normalize();
    for (const flip of [false, true]) {
      const base = positions.length / 3;
      for (const p of pts) { positions.push(p.x, p.y, p.z); normals.push(flip ? -n.x : n.x, flip ? -n.y : n.y, flip ? -n.z : n.z); }
      for (let k = 1; k + 1 < pts.length; k++) {
        // Babylon is left-handed: (0, k+1, k) faces along +n.
        if (flip) indices.push(base, base + k, base + k + 1);
        else indices.push(base, base + k + 1, base + k);
      }
    }
  };
  const L0 = new Vector3(-halfW, y0, z0), L1 = new Vector3(-halfW, y0, z1);
  const R0 = new Vector3(halfW, y0, z0), R1 = new Vector3(halfW, y0, z1);
  const T0 = new Vector3(0, y0 + rise, z0), T1 = new Vector3(0, y0 + rise, z1);
  face([L0, L1, T1, T0]); // left slope
  face([R0, T0, T1, R1]); // right slope
  face([L1, R1, T1]); // back gable
  face([L0, T0, R0]); // front gable (mostly hidden by the false front)
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.indices = indices;
  vd.uvs = new Array((positions.length / 3) * 2).fill(0);
  const m = new Mesh('roof', scene);
  vd.applyToMesh(m);
  return m;
}

/** A false-front frontier building facing -z (toward the street at local origin). */
export function makeBuilding(scene: Scene, mats: Materials, parent: TransformNode, opts: { w: number; d: number; h: number; sign: string; wall: string; porch: boolean }): TransformNode {
  const root = new TransformNode('building', scene);
  root.parent = parent;
  const { w, d, h } = opts;
  box(scene, w, h, d, 0, h / 2, d / 2, opts.wall, mats, root);
  // Pitched roof behind the false front.
  const roof = gableRoof(scene, w / 2 + 0.35, h, Math.min(2.2, w * 0.22), 0, d + 0.4);
  roof.material = mats.get('rustTin');
  roof.parent = root;
  // False front facade.
  box(scene, w + 0.2, h + 2.2, 0.25, 0, (h + 2.2) / 2, -0.1, opts.wall, mats, root);
  box(scene, w + 0.5, 0.25, 0.4, 0, h + 2.25, -0.1, 'woodDark', mats, root);
  // Sign.
  const sign = MeshBuilder.CreatePlane('sign', { width: Math.min(w - 0.4, 6), height: 1.1 }, scene);
  sign.position.set(0, h + 1.1, -0.24);
  sign.material = mats.sign(opts.sign); // a default plane faces -z: toward the street
  sign.parent = root;
  // Door and windows.
  box(scene, 1.2, 2.2, 0.1, 0, 1.1, -0.27, 'woodDark', mats, root);
  for (const sx of [-1, 1]) if (w > 5) box(scene, 1.1, 1.1, 0.1, sx * (w / 2 - 1.3), 1.6, -0.27, 'black', mats, root);
  if (opts.porch) {
    box(scene, w + 0.4, 0.2, 2.4, 0, 0.1, -1.3, 'plank', mats, root);
    box(scene, w + 0.6, 0.12, 2.6, 0, 3.0, -1.4, 'woodDark', mats, root);
    for (const sx of [-1, 1]) box(scene, 0.16, 3, 0.16, sx * (w / 2), 1.5, -2.4, 'wood', mats, root);
  }
  return root;
}

export function makeTimberPortal(scene: Scene, mats: Materials, parent: TransformNode): Mesh {
  const parts: Mesh[] = [];
  const post = (x: number) => { const p = MeshBuilder.CreateBox('p', { width: 0.3, height: 2.8, depth: 0.3 }, scene); p.position.set(x, 1.4, 0); return p; };
  parts.push(post(-1.1), post(1.1));
  const cap = MeshBuilder.CreateBox('c', { width: 3, height: 0.35, depth: 0.4 }, scene);
  cap.position.y = 2.9;
  parts.push(cap);
  const m = merge(parts, 'portal', parent);
  m.material = mats.get('woodDark');
  return m;
}

export function makeCampfire(scene: Scene, mats: Materials, parent: TransformNode, lit: boolean): Mesh[] {
  const out: Mesh[] = [];
  const stones: Mesh[] = [];
  for (let i = 0; i < 8; i++) {
    const s = MeshBuilder.CreateIcoSphere('st', { radius: 0.22, subdivisions: 1, flat: true }, scene);
    const a = (i / 8) * Math.PI * 2;
    s.position.set(Math.cos(a) * 0.65, 0.08, Math.sin(a) * 0.65);
    stones.push(s);
  }
  const ring = merge(stones, 'firering', parent);
  ring.material = mats.get('rock');
  out.push(ring);
  const logs: Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const l = MeshBuilder.CreateCylinder('log', { height: 0.9, diameter: 0.12, tessellation: 6 }, scene);
    l.rotation.z = Math.PI / 2;
    l.rotation.y = (i * Math.PI) / 3;
    l.position.y = 0.1;
    logs.push(l);
  }
  const lm = merge(logs, 'logs', parent);
  lm.material = mats.get('woodDark');
  out.push(lm);
  if (lit) {
    const f = MeshBuilder.CreateCylinder('flame', { height: 0.7, diameterTop: 0, diameterBottom: 0.45, tessellation: 5 }, scene);
    f.position.y = 0.4;
    f.material = mats.get('fire');
    f.parent = parent;
    out.push(f);
  }
  return out;
}

/** Paint per-vertex colours onto a mesh with a callback (used for terrain). */
export function paintVertices(mesh: Mesh, fn: (x: number, y: number, z: number, ny: number) => [number, number, number]) {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
  const nrm = mesh.getVerticesData(VertexBuffer.NormalKind)!;
  const col = new Float32Array((pos.length / 3) * 4);
  for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
    const [r, g, b] = fn(pos[i], pos[i + 1], pos[i + 2], nrm[i + 1]);
    // Colours are authored in sRGB; PBR shading expects linear values.
    col[j] = Math.pow(Math.max(0, r), 2.2); col[j + 1] = Math.pow(Math.max(0, g), 2.2); col[j + 2] = Math.pow(Math.max(0, b), 2.2); col[j + 3] = 1;
  }
  mesh.setVerticesData(VertexBuffer.ColorKind, col);
}

export const C4 = (r: number, g: number, b: number) => new Color4(r, g, b, 1);
