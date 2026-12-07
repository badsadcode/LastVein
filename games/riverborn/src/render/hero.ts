// The hero on foot (placeholder figure built from code): walks, swings the axe, strains on the
// lever, and works the steering oar on the raft. Poses are set each frame from simple numbers.

import { Color3, Mesh, MeshBuilder, Quaternion, Scene, StandardMaterial, TransformNode, Vector3 } from '@babylonjs/core';
import { limb, quatFromUp } from './canoe';

export type Tool = 'axe' | 'lever' | 'none';

export interface HeroPose {
  /** Walking speed (m/s): drives the stride. */
  speed: number;
  tool: Tool;
  /** Axe: 0 = resting, rising to 1 = raised high (wind-up); `strike` > 0 while the blow lands. */
  raise: number;
  strike: number;
  /** Lever: 0..1 strain. */
  strain: number;
  /** Raft: steering oar angle (rad), or null when not on the raft. */
  oar: number | null;
}

// Kito: orange shirt, red shorts (Tom's character design).
const SKIN = new Color3(0.42, 0.24, 0.14);
const CLOTH = new Color3(0.95, 0.52, 0.16);
const CLOTH2 = new Color3(0.78, 0.12, 0.09);

export class HeroView {
  readonly root: TransformNode;
  private torso: TransformNode;
  private legs: Mesh[];
  private arms: Mesh[];
  private axe: Mesh;
  private lever: Mesh;
  private stride = 0;

  constructor(scene: Scene) {
    const mat = (n: string, c: Color3) => {
      const m = new StandardMaterial(n, scene);
      m.diffuseColor = c;
      m.specularColor = new Color3(0.04, 0.04, 0.04);
      return m;
    };
    const skin = mat('heroSkin', SKIN), cloth = mat('heroCloth', CLOTH), wrap = mat('heroWrap', CLOTH2), wood = mat('heroWood', new Color3(0.5, 0.36, 0.22));
    this.root = new TransformNode('hero', scene);
    const hips = MeshBuilder.CreateSphere('hhips', { diameterX: 0.36, diameterY: 0.3, diameterZ: 0.26, segments: 8 }, scene);
    hips.position.y = 0.95;
    hips.material = wrap;
    hips.parent = this.root;
    this.torso = new TransformNode('htorsoPivot', scene);
    this.torso.parent = this.root;
    this.torso.position.y = 1.0;
    const chest = MeshBuilder.CreateCapsule('hchest', { height: 0.62, radius: 0.16, tessellation: 10 }, scene);
    chest.position.y = 0.3;
    chest.material = cloth;
    chest.parent = this.torso;
    const head = MeshBuilder.CreateSphere('hhead', { diameter: 0.24, segments: 10 }, scene);
    head.position.y = 0.72;
    head.material = skin;
    head.parent = this.torso;
    const hair = MeshBuilder.CreateSphere('hhair', { diameter: 0.25, segments: 8, slice: 0.5 }, scene);
    hair.position.y = 0.74;
    hair.material = mat('heroHair', new Color3(0.08, 0.06, 0.05));
    hair.parent = this.torso;
    this.legs = [0, 1].map((i) => {
      const l = MeshBuilder.CreateCapsule(`hleg${i}`, { height: 1, radius: 0.07, tessellation: 6 }, scene);
      l.material = skin;
      l.parent = this.root;
      return l;
    });
    this.arms = [0, 1].map((i) => {
      const a = MeshBuilder.CreateCapsule(`harm${i}`, { height: 1, radius: 0.055, tessellation: 6 }, scene);
      a.material = skin;
      a.parent = this.root;
      return a;
    });
    // The axe: a haft with a stone-and-iron head. Local +y runs from the grip end to the head.
    const haft = MeshBuilder.CreateCylinder('haft', { height: 0.85, diameter: 0.04, tessellation: 6 }, scene);
    haft.position.y = 0.42;
    const blade = MeshBuilder.CreateBox('blade', { width: 0.05, height: 0.12, depth: 0.2 }, scene);
    blade.position.set(0, 0.8, 0.08);
    this.axe = Mesh.MergeMeshes([haft, blade], true)!;
    this.axe.material = mat('axeMat', new Color3(0.38, 0.34, 0.3));
    this.axe.parent = this.root;
    this.axe.rotationQuaternion = new Quaternion();
    this.lever = MeshBuilder.CreateCylinder('lever', { height: 2.4, diameter: 0.07, tessellation: 6 }, scene);
    this.lever.material = wood;
    this.lever.parent = this.root;
    this.lever.rotationQuaternion = new Quaternion();
    for (const m of [hips, chest, head, hair, ...this.legs, ...this.arms, this.axe, this.lever]) m.isPickable = false;
  }

  setEnabled(on: boolean) {
    this.root.setEnabled(on);
  }

  place(x: number, y: number, z: number, yaw: number) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
  }

  pose(p: HeroPose, dt: number) {
    // Legs: a stride from the hips to the feet.
    this.stride += dt * p.speed * 2.6;
    const swing = Math.min(1, p.speed / 2) * 0.45;
    const stance = p.oar !== null ? 0.18 : p.strain > 0 ? 0.22 : 0.12;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      const ph = Math.sin(this.stride + i * Math.PI) * swing;
      const brace = p.strain * 0.35 * (i ? -1 : 1); // one foot forward, one back
      const hip = new Vector3(s * 0.1, 0.95, 0);
      const foot = new Vector3(s * stance * 0.6, 0.05 + Math.max(0, Math.cos(this.stride + i * Math.PI)) * swing * 0.25, Math.sin(ph) * 0.9 + brace);
      limb(this.legs[i], hip, foot);
    }
    // Torso: bob while walking, lean into a blow or a lever.
    const bob = Math.abs(Math.sin(this.stride)) * 0.04 * Math.min(1, p.speed);
    this.torso.position.y = 1.0 + bob;
    const lean = p.tool === 'axe' ? -0.25 * p.raise + 0.45 * p.strike : p.tool === 'lever' ? 0.35 + p.strain * 0.25 : 0.04;
    this.torso.rotation.set(lean, 0, 0);
    const shoulderY = 1.0 + bob + 0.52;
    const sh = (s: number) => new Vector3(s * 0.2, shoulderY - Math.abs(lean) * 0.08, Math.sin(lean) * 0.5);
    let handL: Vector3, handR: Vector3;
    this.axe.setEnabled(p.tool === 'axe');
    this.lever.setEnabled(p.tool === 'lever');
    if (p.oar !== null) {
      // Both hands on the oar loom, out to the side behind him.
      const a = p.oar;
      handL = new Vector3(0.25 + Math.sin(a) * 0.3, 1.25, -0.25);
      handR = new Vector3(0.45 + Math.sin(a) * 0.5, 1.05, -0.55);
    } else if (p.tool === 'axe') {
      let d: Vector3;
      if (p.raise === 0 && p.strike === 0) {
        // At rest the axe hangs by his right side.
        handR = new Vector3(0.27, 0.95, 0.05);
        handL = new Vector3(-0.27, 0.95, 0);
        d = new Vector3(0.1, -0.9, 0.35).normalize();
      } else {
        // 0 = blade forward and level (the blow lands), 1 = raised up and back over the shoulder.
        const up = p.strike > 0 ? 1 - p.strike : p.raise;
        const ang = -0.5 + up * 2.6;
        d = new Vector3(0, Math.sin(ang), Math.cos(ang));
        handR = new Vector3(0.1, 1.05 + up * 0.6, 0.45 - up * 0.5);
        handL = handR.add(new Vector3(-0.06, -0.1, 0.04));
      }
      this.axe.position.copyFrom(handR.subtract(d.scale(0.12)));
      this.axe.rotationQuaternion = quatFromUp(d);
    } else if (p.tool === 'lever') {
      // The lever runs from his hands down to the ground in front, under the log.
      const k = p.strain;
      handR = new Vector3(0.12, 1.2 - k * 0.35, 0.35 + k * 0.1);
      handL = new Vector3(-0.12, 1.15 - k * 0.35, 0.3 + k * 0.1);
      const tip = new Vector3(0, 0.05, 1.5);
      const top = handR.add(handL).scale(0.5).add(new Vector3(0, 0.25, -0.25));
      const d = tip.subtract(top);
      this.lever.position.copyFrom(top.add(tip).scale(0.5));
      this.lever.rotationQuaternion = quatFromUp(d.normalize());
    } else {
      const ph = Math.sin(this.stride) * swing * 0.6;
      handL = new Vector3(-0.27, 0.9, ph * 0.5);
      handR = new Vector3(0.27, 0.9, -ph * 0.5);
    }
    limb(this.arms[0], sh(-1), handL);
    limb(this.arms[1], sh(1), handR);
  }
}
