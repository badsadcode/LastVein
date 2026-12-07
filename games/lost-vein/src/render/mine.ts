// Builds a mine interior from a MineLayout: rock walls, timbering, seams, hazards.

import { Mesh, MeshBuilder, TransformNode, Vector3 } from '@babylonjs/core';
import { Rng } from '../../../../shared/rng';
import type { GameState } from '../game/state';
import type { MineLayout, Seam } from '../game/world';
import type { Stage } from './stage';
import { makeRock, merge, scatter } from './props';
import type { Poi } from './location';

export const CELL = 4;
const HALF = CELL / 2;
const HEIGHT = 3.2;
const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const; // N, E, S, W (z+ is "north")

export interface MineView {
  layout: MineLayout;
  pois: Poi[];
  spawn: Vector3;
  constrain: (from: Vector3, to: Vector3) => Vector3;
  cellAt: (x: number, z: number) => number;
  seamMeshes: Map<string, Mesh>;
}

const SEAM_MAT: Record<Seam['grade'], string> = { low: 'quartz', mid: 'quartz', high: 'quartz', silver: 'rockBlack', legend: 'quartzRose' };

export function buildMine(stage: Stage, s: GameState, layout: MineLayout): MineView {
  const scene = stage.scene, mats = stage.mats, root = stage.root;
  const r = new Rng(s.seed ^ layout.cells.length * 977);
  const key = (x: number, z: number) => `${x},${z}`;
  const index = new Map<string, number>();
  layout.cells.forEach((c, i) => index.set(key(c.x, c.z), i));
  const has = (x: number, z: number) => index.has(key(x, z));

  const walls: Mesh[] = [];
  const floors: Mesh[] = [];
  const timbers: Mesh[] = [];
  const rubble: [number, number, number, number, number][] = [];
  layout.cells.forEach((c, i) => {
    const cx = c.x * CELL, cz = c.z * CELL;
    const f = MeshBuilder.CreateBox('f', { width: CELL, height: 0.4, depth: CELL }, scene);
    f.position.set(cx, -0.2, cz);
    floors.push(f);
    const ceil = MeshBuilder.CreateBox('c', { width: CELL, height: 0.6, depth: CELL }, scene);
    ceil.position.set(cx, HEIGHT + 0.3 + r.range(-0.15, 0.15), cz);
    walls.push(ceil);
    DIRS.forEach(([dx, dz], side) => {
      if (has(c.x + dx, c.z + dz)) return;
      if (i === 0 && side === 2) return; // the portal opening
      const w = MeshBuilder.CreateBox('w', { width: dx ? 0.6 : CELL + 0.6, height: HEIGHT + 0.4, depth: dz ? 0.6 : CELL + 0.6 }, scene);
      w.position.set(cx + dx * (HALF + 0.3), HEIGHT / 2, cz + dz * (HALF + 0.3));
      walls.push(w);
      // Lumpy rock along the wall to hide the box.
      for (let k = 0; k < 3; k++) {
        const t = (k - 1) * 1.3 + r.range(-0.3, 0.3);
        rubble.push([cx + dx * HALF + (dz ? t : 0), r.range(0.3, HEIGHT - 0.3), cz + dz * HALF + (dx ? t : 0), r.range(0.45, 0.8), r.range(0, 6)]);
      }
    });
    // Timber sets every other cell, across the drift.
    if (i % 2 === 0) {
      const alongZ = has(c.x, c.z + 1) || has(c.x, c.z - 1);
      for (const sgn of [-1, 1]) {
        const post = MeshBuilder.CreateBox('post', { width: 0.22, height: HEIGHT, depth: 0.22 }, scene);
        post.position.set(cx + (alongZ ? sgn * (HALF - 0.25) : 0), HEIGHT / 2, cz + (alongZ ? 0 : sgn * (HALF - 0.25)));
        timbers.push(post);
      }
      const cap = MeshBuilder.CreateBox('cap', { width: alongZ ? CELL - 0.2 : 0.26, height: 0.26, depth: alongZ ? 0.26 : CELL - 0.2 }, scene);
      cap.position.set(cx, HEIGHT - 0.13, cz);
      timbers.push(cap);
    }
    if (c.hazard === 1) for (let k = 0; k < 4; k++) rubble.push([cx + r.range(-1.4, 1.4), 0.1, cz + r.range(-1.4, 1.4), r.range(0.15, 0.35), r.range(0, 6)]);
  });
  const wallMesh = merge(walls, 'mineWalls', root);
  wallMesh.material = mats.get('rock');
  wallMesh.receiveShadows = true;
  const floorMesh = merge(floors, 'mineFloor', root);
  floorMesh.material = mats.get('gravel');
  const timberMesh = merge(timbers, 'timbers', root);
  timberMesh.material = mats.get('woodDark');
  scatter(makeRock(scene, mats, 'rock', 17, 0.8), rubble, root);
  // Portal light: daylight spilling in at the entrance.
  const mouth = MeshBuilder.CreatePlane('daylight', { width: CELL, height: HEIGHT }, scene);
  mouth.position.set(0, HEIGHT / 2, -HALF - 0.05);
  mouth.rotation.y = Math.PI;
  mouth.material = mats.get('glass');
  mouth.parent = root;
  // Flooded cells.
  layout.cells.forEach((c) => {
    if (c.hazard !== 2) return;
    const wtr = MeshBuilder.CreateGround('pool', { width: CELL, height: CELL }, scene);
    wtr.position.set(c.x * CELL, 0.25, c.z * CELL);
    wtr.material = mats.get('water');
    wtr.parent = root;
  });

  const pois: Poi[] = [];
  const seamMeshes = new Map<string, Mesh>();
  for (const seam of layout.seams) {
    const c = layout.cells[seam.cell];
    const [dx, dz] = DIRS[seam.side];
    const node = new TransformNode(`seam:${seam.id}`, scene);
    node.parent = root;
    node.position.set(c.x * CELL + dx * (HALF - 0.05), 0, c.z * CELL + dz * (HALF - 0.05));
    node.rotation.y = Math.atan2(dx, dz);
    const band = MeshBuilder.CreateBox('band', { width: 2.4, height: seam.grade === 'legend' ? 1.4 : 0.7, depth: 0.25 }, scene);
    band.position.set(0, 1.5, 0);
    band.rotation.z = r.range(-0.35, 0.35);
    band.material = mats.get(SEAM_MAT[seam.grade]);
    band.parent = node;
    const specks = seam.grade === 'low' ? 3 : seam.grade === 'mid' ? 6 : seam.grade === 'silver' ? 2 : 12;
    for (let k = 0; k < specks; k++) {
      const g = MeshBuilder.CreateBox('speck', { size: seam.grade === 'legend' ? 0.12 : 0.07 }, scene);
      g.position.set(r.range(-1, 1), 1.5 + r.range(-0.25, 0.25), -0.14);
      g.rotation.set(r.next(), r.next(), r.next());
      g.material = mats.get(seam.grade === 'silver' ? 'tin' : 'gold');
      g.parent = node;
    }
    seamMeshes.set(seam.id, band);
    const pos = new Vector3(c.x * CELL - dx * 0.4, 0, c.z * CELL - dz * 0.4);
    pois.push({ id: seam.id, kind: 'outcrop', pos, r: 1.9, label: 'Seam', data: { seam }, meshes: [band], active: true });
  }
  if (layout.cache >= 0 && !s.collected[`relic:mine:${layout.mineId}`]) {
    const c = layout.cells[layout.cache];
    const p = new Vector3(c.x * CELL + 1, 0.12, c.z * CELL + 1);
    const tin = MeshBuilder.CreateBox('cache', { width: 0.45, height: 0.3, depth: 0.3 }, scene);
    tin.position = p;
    tin.material = mats.get('rustTin');
    tin.parent = root;
    pois.push({ id: `relic:mine:${layout.mineId}`, kind: 'relic', pos: p, r: 1.6, label: 'An old miner\'s box', meshes: [tin], active: true });
  }
  pois.push({ id: 'exit', kind: 'adit', pos: new Vector3(0, 0, -1.2), r: 1.6, label: 'Leave the mine', data: { exit: true }, meshes: [], active: true });

  const cellAt = (x: number, z: number) => index.get(key(Math.round(x / CELL), Math.round(z / CELL))) ?? -1;
  const M = 0.45; // body radius
  const constrain = (from: Vector3, to: Vector3): Vector3 => {
    const out = to.clone();
    const ci = cellAt(out.x, out.z);
    if (ci < 0) return from.clone();
    const c = layout.cells[ci];
    const lx = out.x - c.x * CELL, lz = out.z - c.z * CELL;
    if (!has(c.x + 1, c.z) && lx > HALF - M) out.x = c.x * CELL + HALF - M;
    if (!has(c.x - 1, c.z) && lx < -HALF + M) out.x = c.x * CELL - HALF + M;
    if (!has(c.x, c.z + 1) && lz > HALF - M) out.z = c.z * CELL + HALF - M;
    if (!has(c.x, c.z - 1) && lz < -HALF + M && ci !== 0) out.z = c.z * CELL - HALF + M;
    if (ci === 0 && lz < -HALF + 0.2) out.z = c.z * CELL - HALF + 0.2;
    // Corners: keep away from timber posts at cell corners.
    return out;
  };
  return { layout, pois, spawn: new Vector3(0, 0, -0.8), constrain, cellAt, seamMeshes };
}
