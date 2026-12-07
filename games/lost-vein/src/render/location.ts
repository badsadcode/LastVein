// Builds an explorable outdoor scene for a location: terrain, vegetation, set pieces and
// points of interest. Layout is deterministic from the seed and the location id, so the
// same gravel bar is always in the same place.

import { Mesh, MeshBuilder, TransformNode, Vector3, VertexData } from '@babylonjs/core';
import { fbm, makeNoise2D, Rng, subRng } from '../../../../shared/rng';
import { LOCATION_BY_ID, type LocationDef } from '../content/locations';
import type { GameState } from '../game/state';
import type { Mystery, Plant, Rock } from '../game/mystery';
import { locationContent, mineIdFor, type LocationContent } from '../game/world';
import { pageAt } from '../game/clues';
import type { Stage } from './stage';
import {
  box, makeBuilding, makeBush, makeCampfire, makeGrass, makeOcotillo, makeRock, makeSaguaro, makeTimberPortal, makeTree,
  merge, paintVertices, scatter,
} from './props';

export type PoiKind =
  | 'bar' | 'outcrop' | 'water' | 'fish' | 'relic' | 'page' | 'adit' | 'npc' | 'mark' | 'notices' | 'trough' | 'camp' | 'carcass';

export interface Poi {
  id: string;
  kind: PoiKind;
  pos: Vector3;
  r: number;
  label: string;
  data?: any;
  meshes: Mesh[];
  active: boolean;
}

export interface Obstacle { x: number; z: number; r: number }

export interface NpcSpawn { npc: string; pos: Vector3; yaw: number }
export interface AnimalSpawn { species: 'hare' | 'pronghorn' | 'bighorn' | 'coyote'; pos: Vector3 }

export interface LocationView {
  loc: LocationDef;
  content: LocationContent;
  heightAt: (x: number, z: number) => number;
  spawn: Vector3;
  spawnYaw: number;
  pois: Poi[];
  obstacles: Obstacle[];
  bound: number;
  water: boolean;
  npcs: NpcSpawn[];
  animals: AnimalSpawn[];
  snakes: Vector3[];
  ambience: { wind: number; water: number; birds: boolean };
}

const SIZE = 170;
export const WALK_RADIUS = 60;

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Candidate canyon look, from the mystery. */
export function candidateLook(m: Mystery, id: string): { rock: Rock; plant: Plant } | null {
  const c = m.candidates.find((cc) => cc.id === id);
  return c ? { rock: c.rock, plant: c.plant } : null;
}

const ROCK_RGB: Record<string, [number, number, number]> = {
  tan: [0.62, 0.48, 0.36],
  red: [0.62, 0.3, 0.2],
  black: [0.2, 0.18, 0.17],
  white: [0.82, 0.78, 0.7],
  grey: [0.5, 0.47, 0.44],
};
const ROCK_MAT: Record<string, string> = { tan: 'rock', red: 'rockRed', black: 'rockBlack', white: 'rockWhite', grey: 'rock' };

export function buildLocation(stage: Stage, s: GameState, m: Mystery, locId: string): LocationView {
  const scene = stage.scene;
  const mats = stage.mats;
  const root = stage.root;
  const loc = LOCATION_BY_ID[locId];
  const content = locationContent(s.seed, locId);
  const r = subRng(s.seed, `scene:${locId}`);
  const noise = makeNoise2D(subRng(s.seed, `terrain:${locId}`).int(1, 1e9));
  const look = loc.kind === 'candidate' ? candidateLook(m, locId) : null;
  const rockTone = look ? look.rock : loc.kind === 'mesa' ? 'black' : loc.kind === 'canyon' && locId === 'chuckwalla_canyon' ? 'red' : 'tan';
  const phase = r.range(0, 6);

  // ---------- Terrain shape ----------
  const kind = loc.kind;
  const channelX = (z: number) => (kind === 'river' || kind === 'wash' || kind === 'canyon' || kind === 'candidate' ? 13 * Math.sin(z / 26 + phase) : 0);
  const amp = kind === 'town' ? 0.4 : kind === 'flats' ? 1.6 : 2.6;
  const raw = (x: number, z: number): number => {
    const rad = Math.hypot(x, z);
    let y = fbm(noise, x / 45, z / 45, 4) * amp * 2 + fbm(noise, x / 9 + 50, z / 9, 2) * 0.35;
    // Hills ringing the playable area.
    y += smooth(56, 82, rad) * (10 + fbm(noise, x / 20, z / 20, 3) * 10);
    const dc = Math.abs(x - channelX(z));
    switch (kind) {
      case 'river':
        y = y * smooth(4, 22, dc) - 3.4 * (1 - smooth(4.5, 10, dc));
        break;
      case 'wash':
        y = y * smooth(5, 18, dc) - 1.6 * (1 - smooth(5, 9, dc));
        break;
      case 'canyon':
      case 'candidate': {
        const wall = smooth(11, 19, dc) * (14 + fbm(noise, x / 14, z / 14, 3) * 10 + smooth(19, 40, dc) * 8);
        y = wall + (y * 0.25) - 0.9 * (1 - smooth(2.5, 6, dc));
        break;
      }
      case 'mesa': {
        const d = Math.hypot(x, z - 40);
        y += 24 * (1 - smooth(25, 30, d)) + 8 * (1 - smooth(30, 44, d)) * smooth(25, 30, d);
        break;
      }
      case 'spring':
      case 'cave': {
        y += smooth(24, 34, z) * (16 + fbm(noise, x / 10, 3, 2) * 6);
        const pd = Math.hypot(x, z - 18);
        if (kind === 'spring') y -= 1.4 * (1 - smooth(3, 6.5, pd));
        break;
      }
      case 'mine':
        y += smooth(12, 42, z) * 16 + smooth(12, 16, z) * 2;
        // Level pad in front of the portal.
        y = y * smooth(2, 8, Math.hypot(x, z - 10)) + 0.3 * (1 - smooth(2, 8, Math.hypot(x, z - 10)));
        break;
      case 'town':
        y *= smooth(12, 40, Math.abs(x) + Math.max(0, Math.abs(z) - 40));
        break;
      case 'landmark':
        y += 3 * (1 - smooth(4, 16, Math.hypot(x, z - 28)));
        break;
      default:
        break;
    }
    return y;
  };

  // Ground mesh built from a height grid; heightAt samples the same grid (bilinear).
  const sub = stage.quality === 'low' ? 110 : 150;
  const n1 = sub + 1;
  const heights = new Float32Array(n1 * n1);
  const step = SIZE / sub;
  for (let iz = 0; iz < n1; iz++)
    for (let ix = 0; ix < n1; ix++) heights[iz * n1 + ix] = raw(-SIZE / 2 + ix * step, -SIZE / 2 + iz * step);
  const heightAt = (x: number, z: number) => {
    const fx = (x + SIZE / 2) / step, fz = (z + SIZE / 2) / step;
    const ix = Math.max(0, Math.min(sub - 1, Math.floor(fx))), iz = Math.max(0, Math.min(sub - 1, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
    const h00 = heights[iz * n1 + ix], h10 = heights[iz * n1 + ix + 1], h01 = heights[(iz + 1) * n1 + ix], h11 = heights[(iz + 1) * n1 + ix + 1];
    // Match the triangle split used below.
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  };
  const ground = buildGround(scene, heights, sub, step);
  ground.parent = root;
  ground.material = mats.terrain();
  ground.receiveShadows = true;
  ground.isPickable = false;
  const rockRGB = ROCK_RGB[rockTone];
  const waterY = kind === 'river' ? -1.9 : kind === 'spring' ? -0.9 : null;
  paintVertices(ground, (x, y, z, ny) => {
    const slope = 1 - ny;
    const v = fbm(noise, x / 7, z / 7, 2) * 0.08;
    let c: [number, number, number] = kind === 'town' ? [0.74, 0.6, 0.44] : [0.8, 0.65, 0.46];
    if (kind === 'mesa' || kind === 'flats') c = [0.78, 0.6, 0.42];
    const dc = Math.abs(x - channelX(z));
    if ((kind === 'river' || kind === 'wash' || kind === 'canyon' || kind === 'candidate') && dc < (kind === 'river' ? 8 : 6)) c = kind === 'river' ? [0.45, 0.42, 0.38] : [0.86, 0.75, 0.58];
    const rockT = smooth(0.25, 0.55, slope) + smooth(9, 16, y) * 0.6;
    c = [c[0] + (rockRGB[0] - c[0]) * Math.min(1, rockT), c[1] + (rockRGB[1] - c[1]) * Math.min(1, rockT), c[2] + (rockRGB[2] - c[2]) * Math.min(1, rockT)];
    if (loc.water && waterY !== null && y < waterY + 1.6 && y > waterY - 0.5) c = [c[0] * 0.7, c[1] * 0.85, c[2] * 0.6];
    if (kind === 'town' && Math.abs(x) < 5) c = [0.66, 0.54, 0.4];
    return [c[0] + v, c[1] + v, c[2] + v * 0.8];
  });

  const pois: Poi[] = [];
  const obstacles: Obstacle[] = [];
  const npcs: NpcSpawn[] = [];
  const animals: AnimalSpawn[] = [];
  const snakes: Vector3[] = [];
  const at = (x: number, z: number, dy = 0) => new Vector3(x, heightAt(x, z) + dy, z);
  const addPoi = (p: Omit<Poi, 'meshes' | 'active'> & { meshes?: Mesh[] }) => {
    const poi: Poi = { meshes: [], active: true, ...p };
    pois.push(poi);
    return poi;
  };

  // ---------- Water surface ----------
  if (waterY !== null) {
    const w = MeshBuilder.CreateGround('water', { width: SIZE, height: SIZE, subdivisions: 1 }, scene);
    w.position.y = waterY;
    w.material = mats.get('water');
    w.parent = root;
    w.isPickable = false;
  }

  // ---------- Placement helpers ----------
  const free = (x: number, z: number, rad: number) => Math.hypot(x, z) < WALK_RADIUS + 4 && !obstacles.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + rad);
  const spawnZ = kind === 'town' ? -44 : kind === 'river' || kind === 'canyon' || kind === 'candidate' || kind === 'wash' ? -44 : -30;
  const spawn = kind === 'mine' ? new Vector3(0, 0, -20) : new Vector3(kind === 'town' ? 0 : channelX(spawnZ) + (kind === 'river' ? 10 : 0), 0, spawnZ);
  spawn.y = heightAt(spawn.x, spawn.z);
  const nearSpawn = (x: number, z: number) => Math.hypot(x - spawn.x, z - spawn.z) < 8;

  // ---------- Set pieces by kind ----------
  if (kind === 'town') buildTown(stage, root, heightAt, pois, obstacles, npcs, s);
  if (kind === 'mine' || (kind === 'candidate' && locId === m.trueSite) || kind === 'cave') {
    const portalZ = kind === 'mine' ? 13 : kind === 'cave' ? 25 : 0;
    const portalX = kind === 'candidate' ? channelX(30) + 11 : 0;
    const pz = kind === 'candidate' ? 30 : portalZ;
    const node = new TransformNode('adit', scene);
    node.parent = root;
    node.position = at(portalX, pz);
    if (kind === 'candidate') node.rotation.y = Math.PI / 2; // face -x, toward the canyon floor
    if (kind === 'cave') {
      const mouth = MeshBuilder.CreateSphere('mouth', { diameter: 7, segments: 8, slice: 0.5 }, scene);
      mouth.scaling.set(1, 0.8, 0.5);
      mouth.rotation.x = -Math.PI / 2;
      mouth.position.y = 0;
      mouth.material = mats.get('black');
      mouth.parent = node;
    } else {
      const portal = makeTimberPortal(scene, mats, node);
      stage.addShadowCaster(portal);
      const dark = MeshBuilder.CreatePlane('dark', { width: 2.2, height: 2.75 }, scene);
      dark.position.set(0, 1.4, 0.15);
      dark.material = mats.get('black');
      dark.parent = node;
      if (kind === 'mine') {
        // Waste dump and an old ore cart.
        const dump = makeRock(scene, mats, 'rockVertex', 3, 0.35);
        dump.scaling.set(5, 1.6, 4);
        dump.position.set(6, -0.2, -3);
        dump.parent = node;
        box(scene, 1.2, 0.8, 1.8, -3, 0.6, -2, 'rustTin', mats, node);
      }
    }
    const mineId = mineIdFor(locId, m.trueSite)!;
    addPoi({ id: `adit:${locId}`, kind: 'adit', pos: node.position.add(kind === 'candidate' ? new Vector3(-1.5, 0, 0) : new Vector3(0, 0, -1.5)), r: 2.6, label: kind === 'cave' ? 'Enter the cave' : 'Enter the mine', data: { mineId } });
    obstacles.push({ x: portalX + (kind === 'candidate' ? 1.5 : 0), z: pz + (kind === 'candidate' ? 0 : 1.5), r: 1.2 });
    if (kind === 'candidate') {
      // Thorne's mark: a T with a bar under it, cut into the wall beside the adit.
      const markNode = new TransformNode('mark', scene);
      markNode.parent = node;
      markNode.position.set(2.2, 1.6, -0.2);
      box(scene, 0.9, 0.12, 0.05, 0, 0.3, 0, 'mark', mats, markNode);
      box(scene, 0.12, 0.75, 0.05, 0, -0.1, 0, 'mark', mats, markNode);
      box(scene, 0.7, 0.1, 0.05, 0, -0.62, 0, 'mark', mats, markNode);
      const slab = makeRock(scene, mats, ROCK_MAT[rockTone], 77, 1);
      slab.scaling.set(2, 2.2, 0.6);
      slab.position.set(2.2, 1.4, 0.4);
      slab.parent = node;
      addPoi({ id: `mark:${locId}`, kind: 'mark', pos: node.position.add(new Vector3(-1.4, 0, -2.2)), r: 2.2, label: 'Examine the carving' });
    }
  }
  if (kind === 'mesa') {
    // Basalt cap rim: dark rocks along the mesa edge.
    const t = makeRock(scene, mats, 'rockBlack', 9, 0.8);
    const list: [number, number, number, number, number][] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const x = Math.cos(a) * 27.5, z = 40 + Math.sin(a) * 27.5;
      list.push([x, heightAt(x, z) - 1, z, r.range(1.8, 3.2), r.range(0, 6)]);
    }
    stage.addShadowCaster(scatter(t, list, root));
  }
  if (kind === 'landmark') {
    const spire = MeshBuilder.CreateCylinder(locId, locId === 'needle_rock'
      ? { height: 42, diameterTop: 2.5, diameterBottom: 13, tessellation: 9 }
      : { height: 22, diameterTop: 14, diameterBottom: 20, tessellation: 8 }, scene);
    spire.convertToFlatShadedMesh();
    spire.material = mats.get('rock');
    spire.parent = root;
    if (locId === 'needle_rock') {
      spire.position = at(0, 30, 19);
      obstacles.push({ x: 0, z: 30, r: 6.5 });
    } else {
      // Twin buttes: two flat-topped towers with a notch between.
      spire.position = at(-11, 34, 9);
      const twin = spire.clone('twin2');
      twin.position = at(11, 34, 9);
      obstacles.push({ x: -11, z: 34, r: 10 }, { x: 11, z: 34, r: 10 });
      stage.addShadowCaster(twin);
    }
    stage.addShadowCaster(spire);
  }
  if (kind === 'ruin') {
    // Melted adobe walls around a courtyard, and a roofless chapel.
    const walls: Mesh[] = [];
    const wall = (x: number, z: number, w: number, d: number, h: number) => {
      const b = MeshBuilder.CreateBox('w', { width: w, height: h, depth: d }, scene);
      b.position = at(x, z, h / 2 - 0.3);
      walls.push(b);
      obstacles.push(...segmentObstacles(x, z, w, d));
    };
    wall(-8, 10, 16, 0.8, 2.4); wall(-16, 18, 0.8, 16, 1.8); wall(0, 18, 0.8, 9, 2.8); wall(-8, 26, 16, 0.8, 1.2);
    wall(10, 22, 7, 0.9, 4.5); wall(13.5, 26, 0.9, 8, 4.5); wall(6.5, 26, 0.9, 8, 3.6); wall(10, 30, 7, 0.9, 5);
    const ruin = merge(walls, 'ruins', root);
    ruin.material = mats.get('adobe');
    stage.addShadowCaster(ruin);
    box(scene, 0.25, 3.4, 0.25, 10, heightAt(10, 32) + 6.2, 30.2, 'woodDark', mats, root);
    box(scene, 1.6, 0.25, 0.25, 10, heightAt(10, 32) + 7.2, 30.2, 'woodDark', mats, root);
  }
  if (kind === 'camp' || locId === 'thorne_camp' || kind === 'spring' || kind === 'river') {
    const cx = kind === 'river' ? channelX(-20) + 14 : 6, cz = kind === 'river' ? -20 : -14;
    const fire = new TransformNode('fire', scene);
    fire.parent = root;
    fire.position = at(cx, cz);
    makeCampfire(scene, mats, fire, false);
    addPoi({ id: 'camp', kind: 'camp', pos: fire.position.clone(), r: 2.5, label: 'Make camp' });
    obstacles.push({ x: cx, z: cz, r: 0.9 });
    if (locId === 'thorne_camp') {
      // Collapsed lean-to and rusty cans.
      const lt = MeshBuilder.CreatePlane('leanto', { width: 3.5, height: 2.5 }, scene);
      lt.position = at(cx + 3, cz + 3, 1);
      lt.rotation.set(-0.9, 0.4, 0.1);
      lt.material = mats.get('canvas');
      lt.parent = root;
      for (let i = 0; i < 5; i++) {
        const can = MeshBuilder.CreateCylinder('can', { height: 0.14, diameter: 0.09, tessellation: 8 }, scene);
        can.position = at(cx + r.range(-2, 2), cz + r.range(-2, 2), 0.05);
        can.rotation.z = r.chance(0.6) ? Math.PI / 2 : 0;
        can.material = mats.get('rust');
        can.parent = root;
      }
    }
  }
  if (kind === 'spring' || locId === 'hermit_canyon' || kind === 'cave') {
    const wp = kind === 'spring' ? at(0, 13) : kind === 'cave' ? at(3, 20) : at(channelX(10), 10);
    if (kind === 'cave') {
      const pool = MeshBuilder.CreateDisc('pool', { radius: 2.2, tessellation: 16 }, scene);
      pool.rotation.x = Math.PI / 2;
      pool.position = wp.add(new Vector3(0, 0.08, 1));
      pool.material = mats.get('water');
      pool.parent = root;
    }
    addPoi({ id: 'water', kind: 'water', pos: wp, r: 3.2, label: 'Fill canteens' });
  }
  if (kind === 'river') {
    for (let i = 0; i < 2; i++) {
      const z = i === 0 ? -8 : 22;
      const x = channelX(z) + (i === 0 ? 7.5 : -7.5);
      addPoi({ id: `fish:${i}`, kind: 'fish', pos: at(x, z), r: 2.6, label: 'Fish here', data: { toward: new Vector3(channelX(z), 0, z) } });
    }
    addPoi({ id: 'water', kind: 'water', pos: at(channelX(-36) + 7, -36), r: 3, label: 'Fill canteens' });
  }

  // ---------- Deposits ----------
  for (const bar of content.bars) {
    const z = -32 + bar.t * 70;
    const side = Math.cos(z / 26 + phase) > 0 ? 1 : -1;
    const x = channelX(z) + (kind === 'river' ? side * 6.2 : side * 1.5);
    const p = at(x, z);
    const patch = MeshBuilder.CreateDisc(`bar:${bar.id}`, { radius: 2.4, tessellation: 9 }, scene);
    patch.rotation.x = Math.PI / 2;
    patch.position = p.add(new Vector3(0, 0.06, 0));
    patch.material = mats.get('gravel');
    patch.parent = root;
    patch.scaling.y = 0.7;
    const pebbles = makeRock(scene, mats, 'gravel', bar.capacity * 13, 0.5);
    const pl: [number, number, number, number, number][] = [];
    const pr = new Rng(bar.capacity * 31);
    for (let i = 0; i < 9; i++) { const px = x + pr.range(-1.8, 1.8), pz = z + pr.range(-1.3, 1.3); pl.push([px, heightAt(px, pz), pz, pr.range(0.12, 0.3), pr.range(0, 6)]); }
    scatter(pebbles, pl, root);
    addPoi({ id: bar.id, kind: 'bar', pos: p, r: 2.8, label: bar.dry ? 'Dry gravel' : 'Gravel bar', data: bar, meshes: [patch] });
  }
  const placed: Vector3[] = [];
  for (const o of content.outcrops) {
    let x = 0, z = 0;
    const a = o.t * Math.PI * 2 + phase;
    for (let tries = 0; tries < 30; tries++) {
      if (kind === 'canyon' || kind === 'candidate') {
        z = -30 + o.t * 60 + r.range(-4, 4);
        x = channelX(z) + (r.chance(0.5) ? 1 : -1) * r.range(8.5, 10.5);
      } else if (kind === 'mesa') {
        x = Math.cos(a) * 32; z = 40 + Math.sin(a) * 32;
        if (z > 52 || Math.hypot(x, z) > WALK_RADIUS - 3) { x = Math.cos(a) * 25; z = 8 + Math.sin(a) * 10; }
      } else {
        const rad = r.range(14, 40);
        x = Math.cos(a) * rad; z = Math.sin(a) * rad;
      }
      if (free(x, z, 2.5) && !nearSpawn(x, z) && !placed.some((p) => Math.hypot(p.x - x, p.z - z) < 6)) break;
    }
    const p = at(x, z);
    placed.push(p);
    const node = new TransformNode(`out:${o.id}`, scene);
    node.parent = root;
    node.position = p;
    const big = makeRock(scene, mats, ROCK_MAT[rockTone], o.capacity * 7 + 1, 0.8);
    big.scaling.set(1.6, 1.2, 1.4);
    big.position.y = 0.5;
    big.parent = node;
    const q = makeRock(scene, mats, o.grade === 'barren' ? ROCK_MAT[rockTone] : 'quartz', o.capacity * 11 + 2, 0.7);
    q.scaling.set(0.9, 0.7, 0.5);
    q.position.set(0.9, 0.6, -0.6);
    q.parent = node;
    if (o.grade === 'fair' || o.grade === 'rich') {
      const stain = makeRock(scene, mats, 'rust', o.capacity * 3, 0.5);
      stain.scaling.setAll(0.35);
      stain.position.set(-0.6, 0.9, -0.9);
      stain.parent = node;
    }
    stage.addShadowCaster(big);
    obstacles.push({ x, z, r: 1.4 });
    addPoi({ id: o.id, kind: 'outcrop', pos: p, r: 3, label: 'Quartz outcrop', data: o, meshes: [big, q] });
  }

  // ---------- Relic and journal page ----------
  if (content.relic && !s.collected[`relic:${locId}`] && kind !== 'town') {
    const a = content.relicT * Math.PI * 2;
    let x = Math.cos(a) * 24, z = Math.sin(a) * 24;
    if (!free(x, z, 1)) { x *= 0.6; z *= 0.6; }
    const p = at(x, z);
    const glint = MeshBuilder.CreateBox('relic', { size: 0.25 }, scene);
    glint.position = p.add(new Vector3(0, 0.12, 0));
    glint.rotation.set(0.3, 0.7, 0.2);
    glint.material = mats.get('gold');
    glint.parent = root;
    addPoi({ id: `relic:${locId}`, kind: 'relic', pos: p, r: 2, label: 'Something glints in the dirt', meshes: [glint] });
  }
  const page = pageAt(s, m, locId);
  if (page !== null) {
    const spot = kind === 'ruin' ? [10, 27] : kind === 'camp' ? [9, -10] : kind === 'landmark' ? [7, 22] : kind === 'mesa' ? [6, 9] : kind === 'cave' ? [-4, 19] : kind === 'canyon' ? [channelX(16) + 7, 16] : [8, 8];
    const p = at(spot[0], spot[1]);
    const tin = MeshBuilder.CreateBox('tin', { width: 0.4, height: 0.15, depth: 0.28 }, scene);
    tin.position = p.add(new Vector3(0, 0.08, 0));
    tin.material = mats.get('rustTin');
    tin.parent = root;
    const cairn = makeRock(scene, mats, ROCK_MAT[rockTone], 501, 0.9);
    cairn.scaling.setAll(0.6);
    cairn.position = p.add(new Vector3(0.7, 0.3, 0.3));
    cairn.parent = root;
    addPoi({ id: `page:${page}`, kind: 'page', pos: p, r: 2.2, label: 'A rusted tin box under a cairn', data: { page }, meshes: [tin] });
  }

  // ---------- NPCs outside town ----------
  if (locId === 'hermit_canyon') {
    const p = at(channelX(4) + 5, 4);
    npcs.push({ npc: 'silas', pos: p, yaw: Math.PI });
    const shack = new TransformNode('shack', scene);
    shack.parent = root;
    shack.position = at(channelX(10) + 9, 10);
    box(scene, 4, 2.6, 3.5, 0, 1.3, 0, 'woodGrey', mats, shack);
    box(scene, 4.6, 0.15, 4.2, 0, 2.7, 0, 'rustTin', mats, shack, 0);
    obstacles.push({ x: shack.position.x, z: shack.position.z, r: 2.6 });
    makeCampfire(scene, mats, Object.assign(new TransformNode('hfire', scene), { parent: root, position: p.add(new Vector3(-2, 0, -2)) }), true);
  }

  // ---------- Vegetation and rocks ----------
  const plant: Plant | 'none' = look ? look.plant : 'none';
  const density = stage.quality === 'low' ? 0.65 : 1;
  const sc = (count: number) => Math.round(count * density);
  const scatterList = (count: number, minR: number, pred: (x: number, z: number) => boolean, scale: [number, number]): [number, number, number, number, number][] => {
    const out: [number, number, number, number, number][] = [];
    for (let i = 0, tries = 0; i < count && tries < count * 12; tries++) {
      const x = r.range(-80, 80), z = r.range(-80, 80);
      if (Math.hypot(x, z) > 82 || !pred(x, z) || nearSpawn(x, z)) continue;
      if (Math.hypot(x, z) < WALK_RADIUS && !free(x, z, minR)) continue;
      if (pois.some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) < 4)) continue;
      out.push([x, heightAt(x, z) - 0.05, z, r.range(scale[0], scale[1]), r.range(0, Math.PI * 2)]);
      i++;
    }
    return out;
  };
  const dry = (x: number, z: number) => (waterY === null || heightAt(x, z) > waterY + 0.4) && (kind !== 'town' || Math.abs(x) > 22 || Math.abs(z) > 48);
  const inChannel = (x: number, z: number) => Math.abs(x - channelX(z)) < (kind === 'river' ? 9 : 5);
  const flatish = (x: number, z: number) => Math.abs(heightAt(x + 1, z) - heightAt(x - 1, z)) + Math.abs(heightAt(x, z + 1) - heightAt(x, z - 1)) < 1.2;
  const sagCount = kind === 'flats' ? 70 : kind === 'town' ? 14 : kind === 'river' || kind === 'spring' ? 10 : plant === 'saguaro' ? 40 : 26;
  const sag = scatterList(sc(sagCount), 1, (x, z) => dry(x, z) && !inChannel(x, z) && flatish(x, z), [0.8, 1.15]);
  if (plant === 'saguaro') {
    // Thorne's twin saguaros at the turn of the wash.
    const zz = 18;
    for (const dx of [-1.6, 1.6]) sag.push([channelX(zz) + 6 + dx, heightAt(channelX(zz) + 6 + dx, zz), zz, 1.25, dx]);
  }
  for (const [x, , z, s2] of sag) if (Math.hypot(x, z) < WALK_RADIUS + 3) obstacles.push({ x, z, r: 0.45 * s2 });
  if (sag.length) stage.addShadowCaster(scatter(makeSaguaro(scene, mats, s.seed % 1000), sag, root));
  // A second saguaro shape for variety.
  const sag2 = scatterList(sc(Math.floor(sagCount / 2)), 1, (x, z) => dry(x, z) && !inChannel(x, z) && flatish(x, z), [0.7, 1]);
  for (const [x, , z, s2] of sag2) if (Math.hypot(x, z) < WALK_RADIUS + 3) obstacles.push({ x, z, r: 0.45 * s2 });
  if (sag2.length) stage.addShadowCaster(scatter(makeSaguaro(scene, mats, s.seed % 997 + 5), sag2, root));
  const greenTrees = loc.water && kind !== 'town';
  const treeCount = greenTrees ? 22 : plant === 'ironwood' || plant === 'paloverde' ? 30 : kind === 'town' ? 6 : 12;
  const trees = scatterList(sc(treeCount), 1.5, (x, z) => dry(x, z) && (greenTrees ? heightAt(x, z) < (waterY ?? 0) + 3 || kind === 'spring' : !inChannel(x, z) || kind === 'wash'), [0.8, 1.2]);
  if (kind === 'spring') for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const x = Math.cos(a) * 9, z = 15 + Math.sin(a) * 7; trees.push([x, heightAt(x, z), z, 1.1, a]); }
  for (const [x, , z] of trees) if (Math.hypot(x, z) < WALK_RADIUS + 3) obstacles.push({ x, z, r: 0.5 });
  if (trees.length) stage.addShadowCaster(scatter(makeTree(scene, mats, 11, greenTrees ? 'green' : 'desert'), trees, root));
  if (plant === 'ocotillo' || kind === 'canyon' || kind === 'mesa' || kind === 'landmark') {
    const oc = scatterList(sc(plant === 'ocotillo' ? 45 : 16), 0.6, (x, z) => dry(x, z), [0.8, 1.2]);
    if (oc.length) scatter(makeOcotillo(scene, mats, 5), oc, root);
  }
  const bushes = scatterList(sc(kind === 'town' ? 30 : 110), 0.6, dry, [0.7, 1.4]);
  if (bushes.length) scatter(makeBush(scene, mats, 3), bushes, root);
  const grass = scatterList(sc(stage.quality === 'low' ? 140 : 320), 0, dry, [0.8, 1.5]);
  if (grass.length) scatter(makeGrass(scene, mats), grass, root);
  const rocks = scatterList(sc(kind === 'canyon' || kind === 'candidate' || kind === 'mesa' ? 90 : 45), 1.2, () => true, [0.3, 1.6]);
  for (const [x, , z, s2] of rocks) if (s2 > 1 && Math.hypot(x, z) < WALK_RADIUS + 3) obstacles.push({ x, z, r: s2 * 0.9 });
  if (rocks.length) stage.addShadowCaster(scatter(makeRock(scene, mats, ROCK_MAT[rockTone], 21), rocks, root));
  const boulders = scatterList(sc(26), 3, (x, z) => Math.hypot(x, z) > 45, [2.5, 6]);
  if (boulders.length) stage.addShadowCaster(scatter(makeRock(scene, mats, ROCK_MAT[rockTone], 33), boulders, root));

  // ---------- Wildlife ----------
  const species: AnimalSpawn['species'][] = kind === 'flats' ? ['hare', 'pronghorn', 'hare'] : kind === 'canyon' || kind === 'mesa' ? ['bighorn', 'hare'] : ['hare', 'coyote'];
  for (let i = 0; i < content.game; i++) {
    const a = r.range(0, Math.PI * 2), rad = r.range(20, 45);
    const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
    animals.push({ species: species[i % species.length], pos: at(x, z) });
  }
  for (let i = 0; i < content.snakes; i++) {
    for (let tries = 0; tries < 20; tries++) {
      const x = r.range(-40, 40), z = r.range(-25, 45);
      if (free(x, z, 1) && Math.hypot(x - spawn.x, z - spawn.z) > 20 && !pois.some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) < 4)) { snakes.push(at(x, z)); break; }
    }
  }
  const spawnYaw = kind === 'town' ? 0 : Math.atan2(-spawn.x, -spawn.z);
  return {
    loc, content, heightAt, spawn, spawnYaw, pois, obstacles, bound: WALK_RADIUS, water: !!loc.water, npcs, animals, snakes,
    ambience: { wind: kind === 'town' ? 0.25 : kind === 'canyon' || kind === 'candidate' ? 0.5 : 0.4 + loc.exposure * 0.3, water: kind === 'river' ? 0.55 : kind === 'spring' || locId === 'hermit_canyon' ? 0.2 : 0, birds: !!loc.water || kind === 'flats' },
  };
}

function segmentObstacles(x: number, z: number, w: number, d: number): Obstacle[] {
  const out: Obstacle[] = [];
  const len = Math.max(w, d);
  const n = Math.ceil(len / 1.2);
  for (let i = 0; i <= n; i++) {
    const t = i / n - 0.5;
    out.push(w > d ? { x: x + t * w, z, r: Math.max(0.6, d / 2 + 0.3) } : { x, z: z + t * d, r: Math.max(0.6, w / 2 + 0.3) });
  }
  return out;
}

function buildGround(scene: any, heights: Float32Array, sub: number, step: number): Mesh {
  const n1 = sub + 1;
  const positions: number[] = [];
  const indices: number[] = [];
  const uvs: number[] = [];
  const half = (sub * step) / 2;
  for (let iz = 0; iz < n1; iz++)
    for (let ix = 0; ix < n1; ix++) {
      positions.push(-half + ix * step, heights[iz * n1 + ix], -half + iz * step);
      uvs.push(ix / sub, iz / sub);
    }
  for (let iz = 0; iz < sub; iz++)
    for (let ix = 0; ix < sub; ix++) {
      const a = iz * n1 + ix, b = a + 1, c = a + n1, d = c + 1;
      // Triangles (a, b, c) and (b, d, c): split along the b-c diagonal (matches heightAt).
      // This winding gives upward-facing normals in Babylon's left-handed system.
      indices.push(a, b, c, b, d, c);
    }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  vd.uvs = uvs;
  const mesh = new Mesh('ground', scene);
  vd.applyToMesh(mesh, true);
  return mesh;
}

// ---------- Copper Hollow ----------

function buildTown(stage: Stage, root: TransformNode, heightAt: (x: number, z: number) => number, pois: Poi[], obstacles: Obstacle[], npcs: NpcSpawn[], s: GameState) {
  const scene = stage.scene, mats = stage.mats;
  const lots: { z: number; side: 1 | -1; w: number; d: number; h: number; sign: string; wall: string; npc?: string; porch?: boolean }[] = [
    { z: -24, side: -1, w: 9, d: 11, h: 4.2, sign: 'BLOOM\'S GENERAL STORE', wall: 'plank', npc: 'hattie', porch: true },
    { z: -10, side: -1, w: 11, d: 13, h: 5.2, sign: 'THE THIRSTY LIZARD', wall: 'woodGrey', npc: 'gus', porch: true },
    { z: 6, side: -1, w: 7, d: 8, h: 3.8, sign: 'BARBER & BATHS', wall: 'plank' },
    { z: 20, side: -1, w: 8, d: 9, h: 3.6, sign: 'SHERIFF', wall: 'adobe' },
    { z: -24, side: 1, w: 8, d: 10, h: 4, sign: 'KETTLE ASSAY OFFICE', wall: 'adobe', npc: 'ambrose', porch: true },
    { z: -6, side: 1, w: 12, d: 14, h: 5.5, sign: 'REYES LIVERY & FEED', wall: 'woodDark', npc: 'mateo', porch: false },
    { z: 12, side: 1, w: 7, d: 8, h: 3.6, sign: 'HOTEL', wall: 'plank', porch: true },
    { z: 26, side: 1, w: 6, d: 7, h: 3.2, sign: 'POST & TELEGRAPH', wall: 'woodGrey' },
  ];
  for (const lot of lots) {
    const node = new TransformNode('lot', scene);
    node.parent = root;
    const x = lot.side * 9;
    node.position.set(x, heightAt(x, lot.z), lot.z);
    node.rotation.y = lot.side === -1 ? -Math.PI / 2 : Math.PI / 2;
    const b = makeBuilding(scene, mats, node, { w: lot.w, d: lot.d, h: lot.h, sign: lot.sign, wall: lot.wall, porch: lot.porch ?? false });
    for (const ch of b.getChildMeshes()) { stage.addShadowCaster(ch, false); ch.receiveShadows = true; }
    // Footprint obstacles (building body lies on the far side of the facade).
    const cx = x + lot.side * (lot.d / 2);
    for (let i = -1; i <= 1; i++) obstacles.push({ x: cx, z: lot.z + (i * lot.w) / 3, r: Math.max(lot.w / 3, lot.d / 2) });
    if (lot.npc) {
      const front = x - lot.side * (lot.porch ? 1.6 : 1.4);
      npcs.push({ npc: lot.npc, pos: new Vector3(front, heightAt(front, lot.z + 1.8), lot.z + 1.8), yaw: lot.side === -1 ? Math.PI / 2 : -Math.PI / 2 });
      if (lot.npc === 'gus') {
        // Old Ned sits on a bench outside the saloon.
        const bx = x - lot.side * 2, bz = lot.z - 3;
        box(scene, 0.5, 0.45, 2, bx, heightAt(bx, bz) + 0.225, bz, 'woodDark', mats, root);
        npcs.push({ npc: 'ned', pos: new Vector3(bx, heightAt(bx, bz), bz), yaw: Math.PI / 2 });
      }
    }
  }
  // Noticeboard, well and trough.
  const nb = new TransformNode('noticeboard', scene);
  nb.parent = root;
  nb.position.set(-4, heightAt(-4, -36), -36);
  box(scene, 2.4, 1.6, 0.12, 0, 1.6, 0, 'plank', mats, nb);
  box(scene, 0.15, 2.4, 0.15, -1.1, 1.2, 0.05, 'woodDark', mats, nb);
  box(scene, 0.15, 2.4, 0.15, 1.1, 1.2, 0.05, 'woodDark', mats, nb);
  for (let i = 0; i < 5; i++) box(scene, 0.45, 0.6, 0.02, -0.8 + i * 0.4, 1.6 + (i % 2) * 0.2, -0.08, 'paper', mats, nb);
  pois.push({ id: 'notices', kind: 'notices', pos: nb.position.add(new Vector3(0, 0, -1.2)), r: 2.2, label: 'Read the noticeboard', meshes: [], active: true });
  obstacles.push({ x: -4, z: -36, r: 1.3 });
  const trough = new TransformNode('trough', scene);
  trough.parent = root;
  trough.position.set(4, heightAt(4, -16), -16);
  box(scene, 0.9, 0.6, 3, 0, 0.3, 0, 'woodDark', mats, trough);
  const w = MeshBuilder.CreatePlane('tw', { width: 0.7, height: 2.8 }, scene);
  w.rotation.x = Math.PI / 2;
  w.position.y = 0.55;
  w.material = mats.get('water');
  w.parent = trough;
  pois.push({ id: 'water', kind: 'trough', pos: trough.position.add(new Vector3(-1, 0, 0)), r: 2.2, label: 'Fill canteens at the trough', meshes: [], active: true });
  obstacles.push({ x: 4, z: -16, r: 1.2 }, { x: 4, z: -15, r: 1.2 }, { x: 4, z: -17, r: 1.2 });
  // Hitching rails, barrels and a wagon for life.
  for (const [x, z] of [[-5.5, -19], [5.5, -30], [-5.5, -4]]) {
    box(scene, 0.12, 1, 0.12, x, heightAt(x, z) + 0.5, z - 1.4, 'wood', mats, root);
    box(scene, 0.12, 1, 0.12, x, heightAt(x, z) + 0.5, z + 1.4, 'wood', mats, root);
    box(scene, 0.1, 0.1, 3, x, heightAt(x, z) + 0.95, z, 'wood', mats, root);
  }
  for (const [x, z] of [[-6.2, -28], [6.4, -21], [-6.4, -15], [-6, 1]]) {
    const b = MeshBuilder.CreateCylinder('barrel', { height: 1, diameterTop: 0.6, diameterBottom: 0.6, tessellation: 10 }, scene);
    b.position.set(x, heightAt(x, z) + 0.5, z);
    b.material = mats.get('wood');
    b.parent = root;
    stage.addShadowCaster(b);
    obstacles.push({ x, z, r: 0.45 });
  }
  void s;
}
