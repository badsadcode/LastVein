// The dugout and its paddler, built from code (placeholder art for M0), animated from the canoe
// simulation: the paddle follows each stroke (catch, pull, recovery), the hull rides the swell.

import {
  Color3, Color4, DynamicTexture, Mesh, MeshBuilder, ParticleSystem, Quaternion, Scene, StandardMaterial,
  TransformNode, Vector3, VertexBuffer, VertexData,
} from '@babylonjs/core';
import { CANOE, type CanoeSim } from '../sim/canoe';
import { waveHeight } from './water';

// Kito: orange shirt, red shorts (Tom's character design).
const SKIN = new Color3(0.42, 0.24, 0.14);
const CLOTH = new Color3(0.95, 0.52, 0.16);
const CLOTH2 = new Color3(0.78, 0.12, 0.09);
const WOOD = new Color3(0.45, 0.3, 0.18);

export class CanoeView {
  readonly root: TransformNode;
  private hull: TransformNode;
  private paddle: Mesh;
  private armL: Mesh;
  private armR: Mesh;
  private torso: Mesh;
  private head: Mesh;
  private splash: ParticleSystem;
  private lastPull = false;
  private crew: TransformNode[] = [];
  private crewOn = true;

  constructor(scene: Scene) {
    this.root = new TransformNode('canoe', scene);
    this.hull = new TransformNode('hullPivot', scene);
    this.hull.parent = this.root;
    const mat = new StandardMaterial('canoeMat', scene);
    mat.specularColor = new Color3(0.05, 0.05, 0.05);
    mat.backFaceCulling = false; // the dugout is seen inside and out
    mat.twoSidedLighting = true;
    const hullMesh = buildHull(scene);
    hullMesh.material = mat;
    hullMesh.parent = this.hull;

    const solid = (name: string, c: Color3) => {
      const m = new StandardMaterial(name, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(0.04, 0.04, 0.04);
      return m;
    };
    const skin = solid('skin', SKIN), cloth = solid('cloth', CLOTH), cloth2 = solid('cloth2', CLOTH2), wood = solid('paddleWood', WOOD.scale(1.15));
    // The paddler kneels a little behind the middle, facing the bow (+z).
    const body = new TransformNode('paddler', scene);
    this.crew.push(body);
    body.parent = this.hull;
    body.position.set(0, 0.02, -0.55);
    const hips = MeshBuilder.CreateSphere('hips', { diameterX: 0.42, diameterY: 0.3, diameterZ: 0.36, segments: 8 }, scene);
    hips.position.y = 0.22;
    hips.material = cloth2;
    hips.parent = body;
    const thighs = MeshBuilder.CreateBox('thighs', { width: 0.38, height: 0.18, depth: 0.5 }, scene);
    thighs.position.set(0, 0.12, 0.18);
    thighs.material = cloth2;
    thighs.parent = body;
    this.torso = MeshBuilder.CreateCapsule('torso', { height: 0.66, radius: 0.17, tessellation: 10 }, scene);
    this.torso.setPivotPoint(new Vector3(0, -0.33, 0));
    this.torso.position.y = 0.6;
    this.torso.material = cloth;
    this.torso.parent = body;
    this.head = MeshBuilder.CreateSphere('head', { diameter: 0.24, segments: 10 }, scene);
    this.head.position.set(0, 0.48, 0.02);
    this.head.material = skin;
    this.head.parent = this.torso;
    const hair = MeshBuilder.CreateSphere('hair', { diameter: 0.25, segments: 8, slice: 0.5 }, scene);
    hair.position.set(0, 0.5, 0.0);
    hair.material = solid('hair', new Color3(0.08, 0.06, 0.05));
    hair.parent = this.torso;
    this.armL = MeshBuilder.CreateCapsule('armL', { height: 1, radius: 0.055, tessellation: 6 }, scene);
    this.armR = MeshBuilder.CreateCapsule('armR', { height: 1, radius: 0.055, tessellation: 6 }, scene);
    this.armL.material = this.armR.material = skin;
    this.armL.parent = this.armR.parent = this.hull;
    // The paddle: a shaft and a leaf-shaped blade; its local +y points from the blade tip to the grip.
    const shaft = MeshBuilder.CreateCylinder('shaft', { height: 1.55, diameter: 0.045, tessellation: 6 }, scene);
    shaft.position.y = 0.95;
    const blade = MeshBuilder.CreateSphere('blade', { diameterX: 0.2, diameterY: 0.62, diameterZ: 0.035, segments: 8 }, scene);
    blade.position.y = 0.3;
    const grip = MeshBuilder.CreateBox('grip', { width: 0.14, height: 0.04, depth: 0.05 }, scene);
    grip.position.y = 1.72;
    this.paddle = Mesh.MergeMeshes([shaft, blade, grip], true)!;
    this.paddle.material = wood;
    this.paddle.parent = this.hull;
    this.crew.push(this.paddle, this.armL, this.armR);
    this.paddle.rotationQuaternion = new Quaternion();
    for (const m of [hullMesh, hips, thighs, this.torso, this.head, hair, this.armL, this.armR, this.paddle]) m.isPickable = false;

    this.splash = makeSplash(scene);
  }

  /** Show or hide the paddler (ashore, or riding on the raft) and his paddle. */
  showPaddler(on: boolean) {
    if (on === this.crewOn) return;
    this.crewOn = on;
    for (const n of this.crew) n.setEnabled(on);
  }

  /** Put the empty canoe somewhere (drawn up on a bank, or carried on the raft), with a tilt. */
  park(x: number, y: number, z: number, yaw: number, roll = 0) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    this.hull.rotation.set(0, 0, roll);
  }

  /** Place and animate everything for this frame. */
  update(sim: CanoeSim, t: number) {
    // Ride the swell: heave from the wave at the middle, pitch and roll from the slope along and across.
    const fx = Math.sin(sim.psi), fz = Math.cos(sim.psi);
    const h = (dx: number, dz: number) => waveHeight(sim.x + dx, sim.z + dz, t);
    const mid = h(0, 0);
    const pitch = Math.atan2(h(fx * 2, fz * 2) - h(-fx * 2, -fz * 2), 4);
    const roll = Math.atan2(h(fz * 0.6, -fx * 0.6) - h(-fz * 0.6, fx * 0.6), 1.2);
    // Leaning into the stroke and into turns.
    const s = sim.stroke;
    const pullShare = s ? Math.min(1, s.t / (CANOE.pullShare * s.dur)) : 1;
    const pulling = !!s && pullShare < 1;
    const strokeLean = pulling ? (s!.side === 'right' ? 1 : -1) * 0.035 * Math.sin(Math.PI * pullShare) : 0;
    this.root.position.set(sim.x, mid - CANOE.draft + 0.06, sim.z);
    this.root.rotation.y = sim.psi;
    this.hull.rotation.set(-pitch, 0, roll + strokeLean - sim.omega * 0.12);

    // The paddle: blade (B) and top grip (G) in hull space (x right, y up, z forward).
    const side = s ? (s.side === 'right' ? 1 : -1) : sim.lastSide === 'right' ? 1 : -1;
    let B: Vector3, G: Vector3;
    if (!s) {
      // Resting across the gunwales.
      B = new Vector3(side * 0.75, 0.38, -0.25);
      G = new Vector3(-side * 0.55, 0.5, -0.35);
    } else {
      const p = Math.min(1, s.t / s.dur);
      const pull = CANOE.pullShare;
      if (p < pull) {
        const k = p / pull; // 0 = catch forward, 1 = blade out by the hip
        const back = s.kind === 'back';
        const reach = back ? -0.55 + 1.15 * k : 0.6 - 1.15 * k;
        const wide = s.sweep ? Math.sin(Math.PI * k) * 0.75 : 0;
        const depth = s.kind === 'pole' ? -1.0 : -0.32;
        B = new Vector3(side * (0.55 + wide), depth + 0.12 * Math.sin(Math.PI * k) * 0, reach);
        G = new Vector3(side * 0.1, 1.15, reach * 0.35 - 0.3);
      } else {
        const k = (p - pull) / (1 - pull); // recovery: lift and swing forward
        B = new Vector3(side * 0.62, 0.15 + 0.2 * Math.sin(Math.PI * k), -0.55 + 1.15 * k);
        G = new Vector3(side * 0.05, 1.12, -0.5 + 0.4 * k);
      }
    }
    B.addInPlace(new Vector3(0, 0, -0.55));
    G.addInPlace(new Vector3(0, 0, -0.55));
    const up = G.subtract(B);
    const len = up.length();
    up.scaleInPlace(1 / len);
    // The paddle's tip sits at local y = 0 (blade centre at 0.3): put it just past the blade point.
    const tip = B.subtract(up.scale(0.3));
    this.paddle.position.copyFrom(tip);
    this.paddle.rotationQuaternion = quatFromUp(up);

    // Arms from the shoulders to the hands on the shaft.
    const torsoLean = pulling && s!.kind !== 'back' ? 0.25 * (1 - pullShare) : 0.05;
    this.torso.rotation.set(torsoLean, 0, -side * 0.06);
    const shoulderY = 0.02 + 0.6 + 0.24;
    const shoulderL = new Vector3(-0.2, shoulderY, -0.55 + 0.08 + torsoLean * 0.2);
    const shoulderR = new Vector3(0.2, shoulderY, -0.55 + 0.08 + torsoLean * 0.2);
    const lowHand = B.add(up.scale(0.55));
    const topHand = tip.add(up.scale(1.65));
    const [handL, handR] = side > 0 ? [topHand, lowHand] : [lowHand, topHand];
    limb(this.armL, shoulderL, handL);
    limb(this.armR, shoulderR, handR);

    // Splash when the blade bites and when it leaves.
    if (pulling !== this.lastPull && s && s.kind !== 'pole') {
      const world = Vector3.TransformCoordinates(B, this.hull.getWorldMatrix());
      this.splash.emitter = world;
      this.splash.manualEmitCount = pulling ? 26 : 12;
    }
    this.lastPull = pulling;
  }
}

/** A rotation turning +y onto `dir`. */
export function quatFromUp(dir: Vector3): Quaternion {
  const from = Vector3.Up();
  const d = Vector3.Dot(from, dir);
  if (d > 0.9999) return Quaternion.Identity();
  if (d < -0.9999) return Quaternion.RotationAxis(Vector3.Right(), Math.PI);
  const axis = Vector3.Cross(from, dir).normalize();
  return Quaternion.RotationAxis(axis, Math.acos(d));
}

/** Stretch a unit capsule between two points. */
export function limb(m: Mesh, a: Vector3, b: Vector3) {
  const d = b.subtract(a);
  const len = Math.max(0.05, d.length());
  m.position.copyFrom(a.add(b).scale(0.5));
  m.scaling.set(1, len, 1);
  m.rotationQuaternion = quatFromUp(d.scale(1 / len));
}

/**
 * A dugout hull: rings of a half-ellipse cross-section along the length, pointed and slightly
 * raised at the ends, with an inner surface and a rim. Carved wood colours: lighter outside.
 */
function buildHull(scene: Scene): Mesh {
  const L = CANOE.length, rings = 28, around = 10;
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const outer = (i: number) => i * (around + 1);
  const innerBase = (rings + 1) * (around + 1);
  for (const inner of [false, true])
    for (let i = 0; i <= rings; i++) {
      const t = i / rings, u = 2 * t - 1;
      const shape = Math.pow(Math.max(0, 1 - u * u), 0.55);
      const beam = 0.38 * shape - (inner ? 0.05 : 0);
      const depth = 0.4 * Math.pow(shape, 0.4) - (inner ? 0.06 : 0);
      const top = 0.18 + 0.14 * Math.pow(Math.abs(u), 4);
      for (let j = 0; j <= around; j++) {
        const a = (j / around) * Math.PI;
        const x = Math.cos(a) * Math.max(beam, 0.005);
        const y = top - Math.sin(a) * Math.max(depth, 0.01);
        positions.push(x, y, u * (L / 2) * (inner ? 0.94 : 1));
        const c = inner ? WOOD.scale(0.6) : WOOD.scale(0.85 + 0.15 * Math.sin(i * 1.7 + j));
        colors.push(c.r, c.g, c.b, 1);
      }
    }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < around; j++) {
      const a = outer(i) + j, b = a + 1, c = a + around + 1, d = c + 1;
      indices.push(a, b, c, b, d, c); // outer, facing out
      const ia = innerBase + a, ib = innerBase + b, ic = innerBase + c, id = innerBase + d;
      indices.push(ia, ic, ib, ib, ic, id); // inner, facing in
    }
  // The rim joins the outer and inner top edges on both sides.
  for (let i = 0; i < rings; i++)
    for (const j of [0, around]) {
      const a = outer(i) + j, b = outer(i + 1) + j, c = innerBase + a, d = innerBase + b;
      if (j === 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const m = new Mesh('hull', scene);
  const vd = new VertexData();
  vd.positions = positions; vd.indices = indices; vd.normals = normals; vd.colors = colors;
  vd.applyToMesh(m);
  m.hasVertexAlpha = false;
  m.useVertexColors = true;
  m.getVerticesData(VertexBuffer.ColorKind);
  return m;
}

function makeSplash(scene: Scene): ParticleSystem {
  const tex = new DynamicTexture('drop', { width: 32, height: 32 }, scene, false);
  const g = tex.getContext() as CanvasRenderingContext2D;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  tex.update();
  tex.hasAlpha = true;
  const ps = new ParticleSystem('splash', 200, scene);
  ps.particleTexture = tex;
  ps.emitter = Vector3.Zero();
  ps.minEmitBox = new Vector3(-0.1, 0, -0.1);
  ps.maxEmitBox = new Vector3(0.1, 0.05, 0.1);
  ps.color1 = new Color4(0.85, 0.82, 0.72, 0.9);
  ps.color2 = new Color4(0.7, 0.66, 0.55, 0.7);
  ps.colorDead = new Color4(0.6, 0.58, 0.5, 0);
  ps.minSize = 0.04;
  ps.maxSize = 0.12;
  ps.minLifeTime = 0.35;
  ps.maxLifeTime = 0.7;
  ps.emitRate = 0;
  ps.manualEmitCount = 0;
  ps.gravity = new Vector3(0, -9.81, 0);
  ps.direction1 = new Vector3(-0.8, 2.2, -0.8);
  ps.direction2 = new Vector3(0.8, 3.4, 0.8);
  ps.minEmitPower = 0.6;
  ps.maxEmitPower = 1.1;
  ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
  ps.start();
  return ps;
}
