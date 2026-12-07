// The valley around the river: sky and light, terrain carved around the channel, the jungle
// (real trees along the banks, a canopy surface standing in for the forest behind them),
// distant mountains, and the two landmarks (the village and the forest landing).

import type { StandTreeView } from './timber';
import type { BankClearing, Vegetation } from './vegetation';
import {
  Color3, Color4, DirectionalLight, HemisphericLight, Matrix, Mesh, MeshBuilder, Quaternion, Scene,
  StandardMaterial, Vector3, VertexBuffer, VertexData,
} from '@babylonjs/core';
import { Rng, fbm, makeNoise2D } from '../../../../shared/rng';
import type { RiverCourse } from '../river/course';
import type { WaterLook } from './water';
import { CHUTE_MUD, type Valley } from '../sim/valley';

const CHUTE_COLOR = new Color3(0.27, 0.19, 0.12);

export type Quality = 'low' | 'high';

/** Late golden afternoon: the sun low in the west-north-west, glinting on the water ahead when paddling upstream. */
export const LOOK: WaterLook = {
  skyZenith: new Color3(0.36, 0.52, 0.72),
  skyHorizon: new Color3(0.93, 0.8, 0.62),
  sunColor: new Color3(1.0, 0.86, 0.62),
  sunDir: sunDirection(22, -55),
  fogColor: new Color3(0.78, 0.74, 0.62),
  fogDensity: 0.0024,
};

function sunDirection(elevationDeg: number, azimuthDeg: number): Vector3 {
  const el = (elevationDeg * Math.PI) / 180, az = (azimuthDeg * Math.PI) / 180;
  return new Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
}

export interface WorldView {
  /** Ground height (terrain) at a point, for placing things. */
  groundAt(x: number, z: number): number;
  village: Vector3;
  forest: Vector3;
  /** Bank stretches kept clear of trees (the village). */
  clearings: BankClearing[];
  /** The rainforest model pack, once loaded (null until then, or if it could not load). */
  veg: Vegetation | null;
  /** The landing's stand of trees (built once the models are loaded). */
  stand: StandTreeView[] | null;
}

export function buildWorld(scene: Scene, course: RiverCourse, valley: Valley, quality: Quality): WorldView {
  scene.clearColor = Color4.FromColor3(LOOK.skyHorizon, 1);
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = LOOK.fogDensity;
  scene.fogColor = LOOK.fogColor;
  scene.ambientColor = new Color3(0.3, 0.3, 0.3);

  const hemi = new HemisphericLight('sky', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.55;
  hemi.diffuse = new Color3(0.85, 0.9, 1.0);
  hemi.groundColor = new Color3(0.32, 0.3, 0.2);
  hemi.specular = Color3.Black();
  const sun = new DirectionalLight('sun', LOOK.sunDir.scale(-1), scene);
  sun.intensity = 0.9;
  sun.diffuse = LOOK.sunColor;
  sun.specular = Color3.Black();

  const noise = makeNoise2D(course.seed ^ 0x7a11);
  const groundAt = (x: number, z: number) => valley.groundAt(x, z);

  buildSky(scene);
  buildMountains(scene, course);
  const mats = new Mats(scene);
  buildTerrain(scene, course, valley, quality, mats, noise);
  const clear = landmarkClearings(course);
  buildJungle(scene, course, valley, quality, mats, clear);
  const village = buildVillage(scene, course, groundAt, mats);
  const forest = buildForestLanding(scene, course, valley, mats);
  buildObstacles(scene, course, mats);
  return { groundAt, village, forest, clearings: clear, veg: null, stand: null };
}

/** Vertex-coloured, matte materials (cheap on old GPUs). */
class Mats {
  readonly vertex: StandardMaterial;
  readonly vertexTwoSided: StandardMaterial;
  constructor(scene: Scene) {
    this.vertex = new StandardMaterial('vcol', scene);
    this.vertex.specularColor = Color3.Black();
    this.vertexTwoSided = this.vertex.clone('vcol2');
    this.vertexTwoSided.backFaceCulling = false;
  }
}

// ---------------------------------------------------------------- sky and mountains

function buildSky(scene: Scene) {
  const dome = MeshBuilder.CreateSphere('sky', { diameter: 6000, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene);
  const pos = dome.getVerticesData(VertexBuffer.PositionKind)!;
  const col: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const y = pos[i + 1] / 3000;
    const t = Math.pow(Math.max(0, y), 0.45);
    const c = Color3.Lerp(LOOK.skyHorizon, LOOK.skyZenith, t);
    // Warmer toward the sun.
    const d = new Vector3(pos[i], pos[i + 1], pos[i + 2]).normalize();
    const warm = Math.pow(Math.max(0, Vector3.Dot(d, LOOK.sunDir)), 6) * 0.35;
    col.push(Math.min(1, c.r + warm), Math.min(1, c.g + warm * 0.7), Math.min(1, c.b + warm * 0.3), 1);
  }
  dome.setVerticesData(VertexBuffer.ColorKind, col);
  const m = new StandardMaterial('skyMat', scene);
  m.disableLighting = true;
  m.emissiveColor = Color3.White();
  m.diffuseColor = Color3.Black();
  m.specularColor = Color3.Black();
  m.fogEnabled = false;
  dome.material = m;
  dome.infiniteDistance = true;
  dome.isPickable = false;
  // The sun disc.
  const disc = MeshBuilder.CreateDisc('sunDisc', { radius: 70, tessellation: 32 }, scene);
  disc.position = LOOK.sunDir.scale(2800);
  disc.billboardMode = Mesh.BILLBOARDMODE_ALL;
  disc.infiniteDistance = true;
  const sm = new StandardMaterial('sunMat', scene);
  sm.disableLighting = true;
  sm.emissiveColor = new Color3(1, 0.95, 0.82);
  sm.fogEnabled = false;
  disc.material = sm;
}

/** Blue-grey ridges in the haze, highest to the north (upstream), where the forest climbs to them. */
function buildMountains(scene: Scene, course: RiverCourse) {
  const n = makeNoise2D(course.seed ^ 0x3011);
  const cx = (course.samples[0].x + course.samples[course.samples.length - 1].x) / 2;
  const cz = (course.samples[0].z + course.samples[course.samples.length - 1].z) / 2;
  const layers = [
    { r: 2700, h: 260, col: new Color3(0.56, 0.6, 0.66) },
    { r: 2300, h: 170, col: new Color3(0.5, 0.56, 0.56) },
  ];
  for (const [li, L] of layers.entries()) {
    const positions: number[] = [], colors: number[] = [], indices: number[] = [];
    const N = 180;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const north = 0.35 + 0.65 * Math.max(0, Math.cos(a)); // higher to the north (+z)
      const h = L.h * north * (0.45 + 0.9 * fbm(n, i * 0.09 + li * 10, 0.3, 4));
      const x = cx + Math.sin(a) * L.r, z = cz + Math.cos(a) * L.r;
      positions.push(x, -30, z, x, h, z);
      const top = Color3.Lerp(L.col, LOOK.skyHorizon, 0.25);
      colors.push(L.col.r, L.col.g, L.col.b, 1, top.r, top.g, top.b, 1);
      if (i < N) { const b = i * 2; indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const m = new Mesh(`mountains${li}`, scene);
    const vd = new VertexData();
    vd.positions = positions; vd.colors = colors; vd.indices = indices;
    vd.applyToMesh(m);
    const mat = new StandardMaterial(`mtn${li}`, scene);
    mat.disableLighting = true;
    mat.emissiveColor = Color3.White();
    mat.fogEnabled = false;
    mat.backFaceCulling = false;
    m.material = mat;
    m.isPickable = false;
  }
}

// ---------------------------------------------------------------- terrain and canopy

/** Distance (m) beyond the waterline at which the canopy surface takes over from real trees. */
const CANOPY_START = 30;

function buildTerrain(scene: Scene, course: RiverCourse, valley: Valley, quality: Quality, mats: Mats, noise: ReturnType<typeof makeNoise2D>) {
  const groundAt = (x: number, z: number) => valley.groundAt(x, z);
  const corridor = quality === 'high' ? 320 : 220;
  const TILE = 96;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of course.samples) {
    minX = Math.min(minX, c.x); maxX = Math.max(maxX, c.x);
    minZ = Math.min(minZ, c.z); maxZ = Math.max(maxZ, c.z);
  }
  const gStep = quality === 'high' ? 3 : 4;
  const cStep = 6;
  const ground: Mesh[] = [], canopy: Mesh[] = [];
  for (let tx = Math.floor((minX - corridor) / TILE); tx <= Math.floor((maxX + corridor) / TILE); tx++)
    for (let tz = Math.floor((minZ - corridor) / TILE); tz <= Math.floor((maxZ + corridor) / TILE); tz++) {
      const x0 = tx * TILE, z0 = tz * TILE;
      const p = course.project(x0 + TILE / 2, z0 + TILE / 2);
      const off = Math.abs(p.n) - p.sample.width / 2;
      if (off > corridor + TILE * 0.7) continue;
      ground.push(heightTile(scene, x0, z0, TILE, gStep, (x, z) => {
        const y = groundAt(x, z);
        return { y, color: valley.frictionAt(x, z) === CHUTE_MUD && y > -0.3 ? CHUTE_COLOR : groundColor(course, x, z, y, noise) };
      }));
      if (off > CANOPY_START - TILE) canopy.push(heightTile(scene, x0, z0, TILE, cStep, (x, z) => canopyPoint(course, valley, x, z, noise)));
    }
  const g = Mesh.MergeMeshes(ground, true, true)!;
  g.name = 'terrain';
  g.material = mats.vertex;
  g.isPickable = false;
  if (canopy.length) {
    const c = Mesh.MergeMeshes(canopy, true, true)!;
    c.name = 'canopy';
    c.material = mats.vertex;
    c.isPickable = false;
  }
}

function heightTile(scene: Scene, x0: number, z0: number, size: number, step: number, at: (x: number, z: number) => { y: number; color: Color3 }): Mesh {
  const n = Math.round(size / step);
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      const p = at(x, z);
      positions.push(x, p.y, z);
      colors.push(p.color.r, p.color.g, p.color.b, 1);
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      indices.push(a, b, c, b, d, c); // Babylon's winding: normals up, faces seen from above
    }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const m = new Mesh('tile', scene);
  const vd = new VertexData();
  vd.positions = positions; vd.indices = indices; vd.normals = normals; vd.colors = colors;
  vd.applyToMesh(m);
  return m;
}

function groundColor(course: RiverCourse, x: number, z: number, y: number, noise: ReturnType<typeof makeNoise2D>): Color3 {
  const v = fbm(noise, x * 0.08, z * 0.08, 2);
  if (y < -0.05) {
    // River bed: wet sand in the shallows (sandbars break the surface here), dark silt in depth.
    return Color3.Lerp(new Color3(0.42, 0.35, 0.24).scale(0.9 + v * 0.2), new Color3(0.2, 0.17, 0.1), smoothstep01((-y - 0.4) / 1.6));
  }
  const p = course.project(x, z);
  const off = Math.abs(p.n) - p.sample.width / 2;
  const sand = new Color3(0.44, 0.37, 0.25).scale(0.9 + v * 0.2);
  const laterite = new Color3(0.46, 0.27, 0.16).scale(0.85 + v * 0.3);
  const floor = new Color3(0.2, 0.24, 0.1).scale(0.8 + v * 0.4);
  if (off < 0) return sand.scale(0.85); // sandbars standing out of the channel
  if (off < 1.5 && y < 1.0) return Color3.Lerp(sand, laterite, 0.35).scale(0.8); // the wet shore
  if (y < 1.2 && off < 12) return Color3.Lerp(sand, floor, Math.min(1, 0.15 + off / 10)); // sandy point bars, grassing over
  // Red earth shows on steep cut banks; leaf litter and undergrowth beyond.
  return Color3.Lerp(laterite, floor, Math.min(1, Math.max(0, (off - 2) / 6)));
}

/** The canopy surface: hidden below ground near the river, a bumpy green roof of forest beyond. */
function canopyPoint(course: RiverCourse, valley: Valley, x: number, z: number, noise: ReturnType<typeof makeNoise2D>): { y: number; color: Color3 } {
  const p = course.project(x, z);
  const off = Math.abs(p.n) - p.sample.width / 2;
  const g = valley.groundAt(x, z);
  const crowns = fbm(noise, x * 0.045, z * 0.045, 3);
  const top = 17 + 9 * crowns + 4 * fbm(noise, x * 0.011 + 40, z * 0.011, 2);
  // Hidden near the river, and over the worked-open forest at the landing.
  const y = off < CANOPY_START || valley.inClearing(x, z, 10) ? g - 4 : g + top;
  // Lit crowns are lighter; hollows between them darker. A few emergent trees catch more light.
  const shade = 0.55 + 0.6 * crowns;
  const base = Color3.Lerp(new Color3(0.13, 0.24, 0.08), new Color3(0.27, 0.38, 0.12), fbm(noise, x * 0.02 + 9, z * 0.02, 2));
  return { y, color: base.scale(shade) };
}

// ---------------------------------------------------------------- vegetation

interface Part { mesh: Mesh; color: Color3 }

/** Merge coloured primitives into one vertex-coloured template mesh (darker toward the ground: fake shade). */
function template(scene: Scene, name: string, parts: Part[], shadeHeight: number): Mesh {
  for (const p of parts) {
    const pos = p.mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const col: number[] = [];
    // Bake the part's transform so heights are in template space.
    p.mesh.computeWorldMatrix(true);
    const wm = p.mesh.getWorldMatrix();
    for (let i = 0; i < pos.length; i += 3) {
      const y = Vector3.TransformCoordinates(new Vector3(pos[i], pos[i + 1], pos[i + 2]), wm).y;
      const k = 0.62 + 0.38 * Math.min(1, Math.max(0, y / shadeHeight));
      col.push(p.color.r * k, p.color.g * k, p.color.b * k, 1);
    }
    p.mesh.setVerticesData(VertexBuffer.ColorKind, col);
  }
  const m = Mesh.MergeMeshes(parts.map((p) => p.mesh), true, true)!;
  m.name = name;
  m.isPickable = false;
  return m;
}

function blob(scene: Scene, r: number, x: number, y: number, z: number, sy = 0.65, rng?: Rng): Mesh {
  const b = MeshBuilder.CreateIcoSphere('b', { radius: r, subdivisions: 1, flat: true }, scene);
  b.position.set(x, y, z);
  b.scaling.set(1, sy, 1);
  if (rng) b.rotation.y = rng.range(0, Math.PI);
  return b;
}

function broadleaf(scene: Scene, rng: Rng, h: number, i: number): Mesh {
  const trunkH = h * 0.5;
  const trunk = MeshBuilder.CreateCylinder('t', { height: trunkH + 1, diameterTop: 0.35, diameterBottom: 0.9, tessellation: 6 }, scene);
  trunk.position.y = trunkH / 2;
  const leaf = [new Color3(0.2, 0.36, 0.12), new Color3(0.26, 0.4, 0.14), new Color3(0.17, 0.3, 0.1)][i % 3];
  const parts: Part[] = [{ mesh: trunk, color: new Color3(0.5, 0.44, 0.34) }];
  const crownR = h * 0.26;
  // A deep crown in tiers: a broad lower skirt, a full middle, a rounded top.
  for (let k = 0; k < 8; k++) {
    const tier = k < 3 ? 0 : k < 6 ? 1 : 2;
    const a = (k / 3) * Math.PI * 2 + rng.range(0, 1) + tier;
    const d = tier === 2 ? crownR * 0.2 : crownR * (tier === 0 ? 0.75 : 0.5);
    const y = trunkH * (tier === 0 ? 0.75 : 1) + crownR * (tier === 0 ? 0 : tier === 1 ? 0.45 : 0.9);
    const r = crownR * (tier === 0 ? rng.range(0.55, 0.7) : rng.range(0.65, 0.85));
    parts.push({ mesh: blob(scene, r, Math.cos(a) * d, y, Math.sin(a) * d, 0.62, rng), color: leaf.scale(rng.range(0.85, 1.15)) });
  }
  return template(scene, `broadleaf${i}`, parts, h);
}

/** Understorey: small trees and shrubs, leafy from knee height up, that close the gaps between trunks. */
function understory(scene: Scene, rng: Rng, i: number): Mesh {
  const h = rng.range(5, 8);
  const parts: Part[] = [];
  const stem = MeshBuilder.CreateCylinder('t', { height: h * 0.6, diameterTop: 0.12, diameterBottom: 0.25, tessellation: 5 }, scene);
  stem.position.y = h * 0.3;
  parts.push({ mesh: stem, color: new Color3(0.4, 0.34, 0.24) });
  const leaf = [new Color3(0.24, 0.4, 0.13), new Color3(0.2, 0.34, 0.1)][i % 2];
  for (let k = 0; k < 7; k++) {
    const y = 0.8 + (k / 6) * (h - 1.8);
    const a = rng.range(0, Math.PI * 2);
    const r = rng.range(1.3, 2.2) * (1 - (k / 7) * 0.4);
    parts.push({ mesh: blob(scene, r, Math.cos(a) * 0.8, y, Math.sin(a) * 0.8, 0.8, rng), color: leaf.scale(rng.range(0.8, 1.2)) });
  }
  return template(scene, `understory${i}`, parts, h);
}

function emergent(scene: Scene, rng: Rng, i: number): Mesh {
  const h = 34;
  const trunk = MeshBuilder.CreateCylinder('t', { height: h * 0.8, diameterTop: 0.5, diameterBottom: 1.6, tessellation: 7 }, scene);
  trunk.position.y = h * 0.4;
  const parts: Part[] = [{ mesh: trunk, color: new Color3(0.62, 0.58, 0.5) }];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    parts.push({ mesh: blob(scene, 5.5, Math.cos(a) * 5, h * 0.8 + rng.range(0, 2), Math.sin(a) * 5, 0.35, rng), color: new Color3(0.24, 0.38, 0.13) });
  }
  parts.push({ mesh: blob(scene, 6, 0, h * 0.84, 0, 0.4, rng), color: new Color3(0.28, 0.42, 0.15) });
  return template(scene, `emergent${i}`, parts, h);
}

function palm(scene: Scene, rng: Rng, i: number): Mesh {
  const h = rng.range(7, 11);
  const parts: Part[] = [];
  // A gently curved trunk from stacked segments.
  let x = 0, y = 0;
  const lean = rng.range(0.03, 0.12);
  for (let k = 0; k < 5; k++) {
    const seg = MeshBuilder.CreateCylinder('t', { height: h / 5 + 0.05, diameterTop: 0.32, diameterBottom: 0.4, tessellation: 6 }, scene);
    seg.position.set(x, y + h / 10, 0);
    seg.rotation.z = -lean * (k + 1) * 0.6;
    parts.push({ mesh: seg, color: new Color3(0.45, 0.38, 0.28) });
    x += Math.sin(lean * (k + 1) * 0.6) * (h / 5);
    y += h / 5;
  }
  for (let k = 0; k < 9; k++) {
    const frond = MeshBuilder.CreateBox('f', { width: 0.7, height: 0.06, depth: 4.2 }, scene);
    const a = (k / 9) * Math.PI * 2;
    frond.position.set(x + Math.sin(a) * 1.9, y - 0.5, Math.cos(a) * 1.9);
    frond.rotation.set(0.45, a, 0);
    parts.push({ mesh: frond, color: new Color3(0.3, 0.45, 0.15).scale(rng.range(0.85, 1.1)) });
  }
  return template(scene, `palm${i}`, parts, h);
}

function bush(scene: Scene, rng: Rng, i: number): Mesh {
  const parts: Part[] = [];
  for (let k = 0; k < 4; k++) {
    const a = rng.range(0, Math.PI * 2);
    parts.push({ mesh: blob(scene, rng.range(0.9, 1.6), Math.cos(a) * 1.1, rng.range(0.6, 1.2), Math.sin(a) * 1.1, 0.75, rng), color: new Color3(0.22, 0.36, 0.12).scale(rng.range(0.8, 1.2)) });
  }
  return template(scene, `bush${i}`, parts, 2.5);
}

function reeds(scene: Scene, rng: Rng): Mesh {
  const parts: Part[] = [];
  for (let k = 0; k < 9; k++) {
    const h = rng.range(1.2, 2.2);
    const r = MeshBuilder.CreateCylinder('r', { height: h, diameterTop: 0, diameterBottom: 0.07, tessellation: 3 }, scene);
    r.position.set(rng.range(-0.7, 0.7), h / 2, rng.range(-0.7, 0.7));
    r.rotation.set(rng.range(-0.25, 0.25), 0, rng.range(-0.25, 0.25));
    parts.push({ mesh: r, color: new Color3(0.5, 0.55, 0.25) });
  }
  return template(scene, 'reeds', parts, 2);
}

/** Thin-instance a template at the given transforms. */
function plant(mesh: Mesh, mats: Mats, list: Matrix[]) {
  mesh.material = mats.vertex;
  if (!list.length) { mesh.setEnabled(false); return; }
  const buf = new Float32Array(list.length * 16);
  list.forEach((m, i) => m.copyToArray(buf, i * 16));
  mesh.thinInstanceSetBuffer('matrix', buf, 16, true);
  mesh.thinInstanceRefreshBoundingInfo(false);
}

/** Places along the bank kept clear of trees (the village and the forest landing). */
function landmarkClearings(course: RiverCourse): BankClearing[] {
  return course.landmarks.filter((l) => l.id === 'village').map((l) => ({ s: l.s, side: l.side, reach: 40, len: 45 }));
}

function buildJungle(scene: Scene, course: RiverCourse, valley: Valley, quality: Quality, mats: Mats, clear: ReturnType<typeof landmarkClearings>) {
  const groundAt = (x: number, z: number) => valley.groundAt(x, z);
  const rng = new Rng(course.seed ^ 0x7ee5);
  const trees = [0, 1, 2].map((i) => broadleaf(scene, rng, rng.range(16, 24), i));
  const tall = emergent(scene, rng, 0);
  const palms = [0, 1].map((i) => palm(scene, rng, i));
  const bushes = [0, 1].map((i) => bush(scene, rng, i));
  const unders = [0, 1].map((i) => understory(scene, rng, i));
  const reed = reeds(scene, rng);
  const lists = { trees: trees.map(() => [] as Matrix[]), tall: [] as Matrix[], palms: palms.map(() => [] as Matrix[]), bushes: bushes.map(() => [] as Matrix[]), unders: unders.map(() => [] as Matrix[]), reeds: [] as Matrix[] };
  const spacing = quality === 'high' ? 6 : 8.5;
  const place = (x: number, z: number, scale: number, list: Matrix[], sink = 0.2) => {
    const y = groundAt(x, z) - sink;
    list.push(Matrix.Compose(new Vector3(scale, scale, scale), Quaternion.RotationAxis(Vector3.Up(), rng.range(0, Math.PI * 2)), new Vector3(x, y, z)));
  };
  const inClearing = (s: number, side: number, off: number) =>
    clear.some((c) => c.side === side && Math.abs(s - c.s) < c.len && off < c.reach);
  for (let s = 0; s < course.length; s += spacing * 0.5) {
    const c = course.at(s);
    for (const side of [1, -1]) {
      // Rows outward from the bank: the front row is dense, so the canopy surface's edge stays hidden.
      for (let off = rng.range(0, 2); off < CANOPY_START + 6; off += spacing * rng.range(0.7, 1.3)) {
        const o = off + rng.range(-1, 1);
        const n = side * (c.width / 2 + o);
        const p = course.pointAt(s + rng.range(-2, 2), n);
        const y = groundAt(p.x, p.z);
        if (y < 0.15) continue; // sandbars and shallows stay open
        if (inClearing(s, side, o) || valley.inClearing(p.x, p.z, 2)) continue;
        const r = rng.next();
        // The front rows by the water belong to the modelled plants (render/vegetation.ts): keep
        // only reeds and a few bushes there, and thin the trees just behind them.
        if (o < 3.5) {
          if (r < 0.3) place(p.x, p.z, rng.range(0.8, 1.3), lists.reeds, 0.1);
          else if (r < 0.5) place(p.x, p.z, rng.range(1.0, 1.8), lists.bushes[rng.int(0, 1)]);
          continue;
        }
        if (o < 12 && rng.chance(0.5)) continue;
        if (r < 0.05) place(p.x, p.z, rng.range(0.85, 1.15), lists.tall);
        else if (r < 0.14) place(p.x, p.z, rng.range(0.8, 1.15), lists.palms[rng.int(0, 1)]);
        else if (r < 0.42) place(p.x, p.z, rng.range(0.8, 1.3), lists.unders[rng.int(0, 1)]);
        else place(p.x, p.z, rng.range(0.75, 1.25), lists.trees[rng.int(0, 2)]);
        // Undergrowth between the trees near the water, so the forest reads as a wall, not a colonnade.
        if (o < 16 && rng.chance(0.6)) {
          const q = course.pointAt(s + rng.range(-3, 3), side * (c.width / 2 + o + rng.range(-2, 2)));
          if (groundAt(q.x, q.z) > 0.15 && !valley.inClearing(q.x, q.z, 2)) place(q.x, q.z, rng.range(1.0, 1.7), lists.bushes[rng.int(0, 1)]);
        }
      }
    }
  }
  trees.forEach((t, i) => plant(t, mats, lists.trees[i]));
  plant(tall, mats, lists.tall);
  palms.forEach((t, i) => plant(t, mats, lists.palms[i]));
  bushes.forEach((t, i) => plant(t, mats, lists.bushes[i]));
  unders.forEach((t, i) => plant(t, mats, lists.unders[i]));
  plant(reed, mats, lists.reeds);
}

// ---------------------------------------------------------------- landmarks and obstacles

function landmarkSpot(course: RiverCourse, id: 'village' | 'forest', off: number): { x: number; z: number; theta: number; side: number } {
  const l = course.landmarks.find((m) => m.id === id)!;
  const c = course.at(l.s);
  const p = course.pointAt(l.s, l.side * (c.width / 2 + off));
  return { x: p.x, z: p.z, theta: c.theta, side: l.side };
}

function partsMesh(scene: Scene, name: string, parts: Part[], mats: Mats, at: Vector3, rotY: number): Mesh {
  const m = template(scene, name, parts, 6);
  m.material = mats.vertex;
  m.position.copyFrom(at);
  m.rotation.y = rotY;
  return m;
}

/** A few round huts with thatched roofs, a landing with canoes drawn up, drying racks. */
function buildVillage(scene: Scene, course: RiverCourse, groundAt: (x: number, z: number) => number, mats: Mats): Vector3 {
  const rng = new Rng(course.seed ^ 0x1111);
  const spot = landmarkSpot(course, 'village', 0);
  const l = course.landmarks.find((m) => m.id === 'village')!;
  const c = course.at(l.s);
  for (let k = 0; k < 6; k++) {
    const s = l.s + rng.range(-32, 32);
    const off = rng.range(12, 34);
    const p = course.pointAt(s, l.side * (c.width / 2 + off));
    const y = groundAt(p.x, p.z);
    const r = rng.range(2.2, 3.2);
    const wall = MeshBuilder.CreateCylinder('w', { height: 2.2, diameter: r * 2, tessellation: 12 }, scene);
    wall.position.y = 1.1;
    const roof = MeshBuilder.CreateCylinder('r', { height: 2.6, diameterTop: 0, diameterBottom: r * 2.7, tessellation: 12 }, scene);
    roof.position.y = 2.2 + 1.3;
    const door = MeshBuilder.CreateBox('d', { width: 0.9, height: 1.6, depth: 0.2 }, scene);
    door.position.set(0, 0.8, -r);
    partsMesh(scene, 'hut', [
      { mesh: wall, color: new Color3(0.62, 0.42, 0.28) },
      { mesh: roof, color: new Color3(0.66, 0.56, 0.32) },
      { mesh: door, color: new Color3(0.18, 0.12, 0.08) },
    ], mats, new Vector3(p.x, y - 0.1, p.z), Math.atan2(spot.x - p.x, spot.z - p.z) + Math.PI);
  }
  // Canoes drawn up on the bank and a small plank landing.
  for (let k = 0; k < 3; k++) {
    const p = course.pointAt(l.s + (k - 1) * 4, l.side * (c.width / 2 + 2.5));
    const hull = MeshBuilder.CreateCylinder('h', { height: 4.8, diameter: 0.7, tessellation: 8 }, scene);
    hull.rotation.x = Math.PI / 2;
    hull.scaling.set(1, 1, 0.55);
    partsMesh(scene, 'beached', [{ mesh: hull, color: new Color3(0.4, 0.27, 0.16) }], mats, new Vector3(p.x, groundAt(p.x, p.z) + 0.2, p.z), c.theta + Math.PI / 2 + rng.range(-0.3, 0.3));
  }
  for (let k = 0; k < 2; k++) {
    const p = course.pointAt(l.s + 10 + k * 3, l.side * (c.width / 2 + 7));
    const parts: Part[] = [];
    for (const dx of [-1.2, 1.2]) {
      const post = MeshBuilder.CreateCylinder('p', { height: 2, diameter: 0.12, tessellation: 5 }, scene);
      post.position.set(dx, 1, 0);
      parts.push({ mesh: post, color: new Color3(0.4, 0.3, 0.2) });
    }
    const bar = MeshBuilder.CreateCylinder('b', { height: 2.6, diameter: 0.08, tessellation: 5 }, scene);
    bar.rotation.z = Math.PI / 2;
    bar.position.y = 1.9;
    parts.push({ mesh: bar, color: new Color3(0.4, 0.3, 0.2) });
    const fish = MeshBuilder.CreateBox('f', { width: 2.2, height: 0.5, depth: 0.05 }, scene);
    fish.position.y = 1.55;
    parts.push({ mesh: fish, color: new Color3(0.55, 0.5, 0.4) });
    partsMesh(scene, 'rack', parts, mats, new Vector3(p.x, groundAt(p.x, p.z), p.z), c.theta);
  }
  const land = course.pointAt(l.s, l.side * (c.width / 2 - 3));
  return new Vector3(land.x, 0, land.z);
}

/**
 * The forest landing: a pole with a red cloth to spot it from the water, the mud chute with its
 * stakes, a pile of skids, and the vine boom that keeps floating logs in the bay.
 */
function buildForestLanding(scene: Scene, course: RiverCourse, valley: Valley, mats: Mats): Vector3 {
  const L = valley.landing;
  const g = (x: number, z: number) => valley.groundAt(x, z);
  const yawAlong = Math.atan2(L.along.x, L.along.z);
  const fp = valley.world(3, 9);
  const pole = MeshBuilder.CreateCylinder('p', { height: 6, diameter: 0.16, tessellation: 6 }, scene);
  pole.position.y = 3;
  const cloth = MeshBuilder.CreateBox('c', { width: 1.4, height: 0.8, depth: 0.04 }, scene);
  cloth.position.set(0.75, 5.4, 0);
  partsMesh(scene, 'flag', [
    { mesh: pole, color: new Color3(0.42, 0.32, 0.22) },
    { mesh: cloth, color: new Color3(0.85, 0.2, 0.12) },
  ], mats, new Vector3(fp.x, g(fp.x, fp.z), fp.z), yawAlong + Math.PI / 2);
  // Stakes along both sides of the chute.
  const wood = new Color3(0.4, 0.31, 0.22);
  for (let u = 0; u <= L.chute.length; u += 3)
    for (const v of [-L.chute.halfWidth - 0.4, L.chute.halfWidth + 0.4]) {
      const p = valley.world(u, v);
      const st = MeshBuilder.CreateCylinder('stake', { height: 1.1, diameterTop: 0.06, diameterBottom: 0.12, tessellation: 5 }, scene);
      st.position.y = 0.4;
      partsMesh(scene, 'stake', [{ mesh: st, color: wood }], mats, new Vector3(p.x, g(p.x, p.z), p.z), 0);
    }
  // The skid pile: a neat stack of thin poles.
  const pile: Part[] = [];
  for (let k = 0; k < 8; k++) {
    const sk = MeshBuilder.CreateCylinder('sk', { height: 3, diameter: 0.16, tessellation: 6 }, scene);
    sk.rotation.x = Math.PI / 2;
    sk.position.set((k % 4) * 0.18 - 0.27 + (k >= 4 ? 0.09 : 0), 0.08 + (k >= 4 ? 0.15 : 0), 0);
    pile.push({ mesh: sk, color: new Color3(0.55, 0.45, 0.32) });
  }
  partsMesh(scene, 'skidPile', pile, mats, new Vector3(L.skidPile.x, g(L.skidPile.x, L.skidPile.z), L.skidPile.z), Math.atan2(L.inland.x, L.inland.z));
  // The boom: floats on a vine in an arc around the bay, tied to stakes on the bank.
  const pts: Vector3[] = [];
  for (let k = 0; k <= 14; k++) {
    const a = Math.PI / 2 + (k / 14) * Math.PI;
    const r = L.bay.r + 1.5;
    const x = L.bay.x + L.inland.x * Math.cos(a) * r + L.along.x * Math.sin(a) * r;
    const z = L.bay.z + L.inland.z * Math.cos(a) * r + L.along.z * Math.sin(a) * r;
    pts.push(new Vector3(x, 0.08, z));
    if (k % 2 === 0) {
      const fl = MeshBuilder.CreateCylinder('float', { height: 1.2, diameter: 0.3, tessellation: 6 }, scene);
      fl.rotation.z = Math.PI / 2;
      partsMesh(scene, 'boomFloat', [{ mesh: fl, color: new Color3(0.5, 0.42, 0.3) }], mats, new Vector3(x, 0.02, z), Math.atan2(x - L.bay.x, z - L.bay.z));
    }
  }
  for (const p of [pts[0], pts[pts.length - 1]]) {
    const st = MeshBuilder.CreateCylinder('boomStake', { height: 2, diameter: 0.14, tessellation: 5 }, scene);
    st.position.y = 0.4;
    partsMesh(scene, 'stake', [{ mesh: st, color: wood }], mats, new Vector3(p.x, Math.max(0, g(p.x, p.z)), p.z), 0);
  }
  const vine = MeshBuilder.CreateLines('boomVine', { points: pts }, scene);
  vine.color = new Color3(0.25, 0.3, 0.12);
  vine.isPickable = false;
  return new Vector3(L.bay.x, 0, L.bay.z);
}

/** Rocks break the surface; snags are fallen trees reaching into the river from the bank. */
function buildObstacles(scene: Scene, course: RiverCourse, mats: Mats) {
  const rng = new Rng(course.seed ^ 0x5a6);
  for (const o of course.obstacles) {
    if (o.kind === 'rock') {
      const r = MeshBuilder.CreateIcoSphere('rock', { radius: o.r, subdivisions: 1, flat: true }, scene);
      r.scaling.set(1, 0.55, 1.1);
      partsMesh(scene, 'rock', [{ mesh: r, color: new Color3(0.38, 0.33, 0.28) }], mats, new Vector3(o.x, -0.2, o.z), rng.range(0, 6));
    } else {
      // A trunk from the nearest bank out to the snag point, tilted into the water.
      const p = course.project(o.x, o.z);
      const side = Math.sign(p.n) || 1;
      const bank = course.pointAt(p.s, side * (p.sample.width / 2 + 2));
      const len = Math.hypot(bank.x - o.x, bank.z - o.z) + o.r;
      const trunk = MeshBuilder.CreateCylinder('trunk', { height: len, diameterTop: 0.35, diameterBottom: 0.75, tessellation: 7 }, scene);
      trunk.rotation.x = Math.PI / 2 - 0.08;
      trunk.position.z = len / 2;
      const parts: Part[] = [{ mesh: trunk, color: new Color3(0.66, 0.6, 0.52) }];
      for (let k = 0; k < 4; k++) {
        const b = MeshBuilder.CreateCylinder('br', { height: rng.range(1.5, 3), diameterTop: 0.03, diameterBottom: 0.14, tessellation: 4 }, scene);
        b.position.set(0, 0.3, len * rng.range(0.4, 0.95));
        b.rotation.set(rng.range(-0.8, 0.8), 0, rng.range(-1.2, 1.2));
        parts.push({ mesh: b, color: new Color3(0.6, 0.55, 0.48) });
      }
      partsMesh(scene, 'snag', parts, mats, new Vector3(bank.x, 0.1, bank.z), Math.atan2(o.x - bank.x, o.z - bank.z));
    }
  }
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}
