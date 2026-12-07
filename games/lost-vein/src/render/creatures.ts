// Wildlife and companions: wandering game animals, rattlesnakes, the mule, cave bats.

import { Mesh, MeshBuilder, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import { Rng } from '../../../../shared/rng';
import { sound } from '../audio/sound';
import type { Actor } from './assets';
import type { Materials } from './materials';

type HeightFn = (x: number, z: number) => number;

function turnToward(cur: number, target: number, rate: number): number {
  let d = target - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return cur + Math.max(-rate, Math.min(rate, d));
}

/** A game animal that wanders, notices the player, and flees. */
export class Animal {
  pos: Vector3;
  yaw: number;
  target: Vector3;
  state: 'idle' | 'walk' | 'flee' | 'dead' = 'idle';
  timer = 0;
  harvested = false;
  constructor(public species: 'hare' | 'pronghorn' | 'bighorn' | 'coyote', public actor: Actor, start: Vector3, private rng: Rng) {
    this.pos = start.clone();
    this.yaw = rng.range(0, Math.PI * 2);
    this.target = start.clone();
    actor.root.position.copyFrom(start);
    actor.play('Idle');
  }

  get radius() { return this.species === 'hare' ? 0.45 : 0.9; }
  get chestY() { return this.species === 'hare' ? 0.25 : this.species === 'coyote' ? 0.5 : 0.9; }

  update(dt: number, player: Vector3, heightAt: HeightFn, bound: number) {
    if (this.state === 'dead') return;
    const dp = Vector3.Distance(this.pos, player);
    const wary = this.species === 'hare' ? 9 : this.species === 'coyote' ? 14 : 18;
    if (dp < wary && this.state !== 'flee') {
      this.state = 'flee';
      this.timer = 4 + this.rng.next() * 3;
      const away = this.pos.subtract(player);
      away.y = 0;
      away.normalize().scaleInPlace(30);
      this.target = this.pos.add(away);
    }
    this.timer -= dt;
    if (this.timer <= 0) {
      if (this.state === 'flee' || this.state === 'walk') { this.state = 'idle'; this.timer = 3 + this.rng.next() * 5; }
      else {
        this.state = 'walk';
        this.timer = 4 + this.rng.next() * 6;
        const a = this.rng.range(0, Math.PI * 2), r = this.rng.range(5, 15);
        this.target = this.pos.add(new Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
    }
    const lim = bound + 12;
    const tr = Math.hypot(this.target.x, this.target.z);
    if (tr > lim) this.target.scaleInPlace(lim / tr);
    if (this.state === 'walk' || this.state === 'flee') {
      const d = this.target.subtract(this.pos);
      d.y = 0;
      const len = d.length();
      if (len < 0.5) { this.state = 'idle'; this.timer = 2; }
      else {
        const speed = this.state === 'flee' ? (this.species === 'hare' ? 7 : 9) : 1.2;
        this.yaw = turnToward(this.yaw, Math.atan2(d.x, d.z), dt * 5);
        this.pos.x += Math.sin(this.yaw) * speed * dt;
        this.pos.z += Math.cos(this.yaw) * speed * dt;
      }
    }
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.actor.root.position.copyFrom(this.pos);
    this.actor.root.rotation.y = this.yaw;
    this.actor.play(this.state === 'flee' ? ['Gallop', 'Trot', 'Walk'] : this.state === 'walk' ? 'Walk' : ['Idle', 'Eat']);
  }

  kill() {
    this.state = 'dead';
    this.actor.play('Death', false);
  }
}

/** A coiled rattlesnake built from primitives. Rattles when you come close; strikes if you linger. */
export class Snake {
  node: TransformNode;
  alive = true;
  private warned = false;
  private close = 0;
  private head: Mesh;
  private strikeT = 0;
  constructor(scene: Scene, mats: Materials, parent: TransformNode, public pos: Vector3, seed: number) {
    const r = new Rng(seed);
    this.node = new TransformNode('snake', scene);
    this.node.parent = parent;
    this.node.position.copyFrom(pos);
    this.node.rotation.y = r.range(0, 6);
    const path: Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      const a = t * Math.PI * 4.2;
      const rad = 0.42 - t * 0.28;
      path.push(new Vector3(Math.cos(a) * rad, 0.07 + t * 0.18, Math.sin(a) * rad));
    }
    const body = MeshBuilder.CreateTube('snakeBody', { path, radiusFunction: (i) => 0.035 + Math.sin((i / 40) * Math.PI) * 0.04, tessellation: 6 }, scene);
    body.material = mats.get('snake');
    body.parent = this.node;
    this.head = MeshBuilder.CreateSphere('snakeHead', { diameterX: 0.12, diameterY: 0.08, diameterZ: 0.18, segments: 6 }, scene);
    this.head.position.set(0.12, 0.32, 0);
    this.head.material = mats.get('snake');
    this.head.parent = this.node;
    const rattle = MeshBuilder.CreateCylinder('rattle', { height: 0.12, diameterTop: 0.02, diameterBottom: 0.05, tessellation: 5 }, scene);
    rattle.position.set(0.42, 0.14, 0);
    rattle.rotation.z = 0.6;
    rattle.material = mats.get('bone');
    rattle.parent = this.node;
  }

  /** Returns 'bite' when it strikes the player. */
  update(dt: number, player: Vector3): 'bite' | 'rattle' | null {
    if (!this.alive) return null;
    const d = Math.hypot(player.x - this.pos.x, player.z - this.pos.z);
    this.head.position.y = 0.32 + Math.sin(performance.now() / 180) * 0.02;
    if (this.strikeT > 0) {
      this.strikeT -= dt;
      this.head.position.x = 0.12 + Math.sin((1 - this.strikeT / 0.3) * Math.PI) * 0.5;
    }
    if (d < 5) {
      if (!this.warned) { this.warned = true; sound.play('rattle', 0.9); return 'rattle'; }
    } else if (d > 8) this.warned = false;
    if (d < 1.7) {
      this.close += dt;
      if (this.close > 0.55) {
        this.close = -2.5; // cooldown after a strike
        this.strikeT = 0.3;
        sound.play('bite', 0.8);
        return 'bite';
      }
    } else this.close = Math.max(0, this.close - dt);
    return null;
  }

  kill() {
    this.alive = false;
    this.node.rotation.z = Math.PI / 2.2;
    this.node.position.y += 0.05;
  }
}

/** The mule follows a few paces behind the player. */
export class MuleFollower {
  pos: Vector3;
  yaw = 0;
  constructor(public actor: Actor, start: Vector3) {
    this.pos = start.clone();
    actor.root.position.copyFrom(start);
    actor.play('Idle');
  }

  update(dt: number, player: Vector3, heightAt: HeightFn, constrain?: (from: Vector3, to: Vector3) => Vector3) {
    const d = player.subtract(this.pos);
    d.y = 0;
    const len = d.length();
    let moving = false;
    if (len > 3.2) {
      const speed = Math.min(5.5, (len - 3) * 1.6);
      this.yaw = turnToward(this.yaw, Math.atan2(d.x, d.z), dt * 4);
      const next = this.pos.add(new Vector3(Math.sin(this.yaw) * speed * dt, 0, Math.cos(this.yaw) * speed * dt));
      this.pos = constrain ? constrain(this.pos, next) : next;
      moving = true;
      if (Math.random() < dt * 0.05) sound.play('tack', 0.25);
    }
    this.pos.y = heightAt(this.pos.x, this.pos.z);
    this.actor.root.position.copyFrom(this.pos);
    this.actor.root.rotation.y = this.yaw;
    this.actor.play(moving ? (len > 7 ? ['Trot', 'Walk'] : 'Walk') : ['Idle', 'Eat']);
    if (len > 25) this.pos = player.add(new Vector3(-2, 0, -2));
  }
}

/** Bats that burst from a mine cell when the lantern comes near. */
export class Bats {
  private bats: { m: Mesh; v: Vector3; life: number }[] = [];
  triggered = false;
  constructor(private scene: Scene, private mats: Materials, private parent: TransformNode, public at: Vector3) {}

  update(dt: number, player: Vector3): boolean {
    let fired = false;
    if (!this.triggered && Vector3.Distance(player, this.at) < 5) {
      this.triggered = true;
      fired = true;
      for (let i = 0; i < 10; i++) {
        const m = MeshBuilder.CreatePlane('bat', { width: 0.35, height: 0.15 }, this.scene);
        m.material = this.mats.get('bat');
        m.parent = this.parent;
        m.position = this.at.add(new Vector3(Math.random() - 0.5, 2 + Math.random(), Math.random() - 0.5));
        const dir = player.subtract(this.at).normalize();
        this.bats.push({ m, v: new Vector3(dir.x * 6 + (Math.random() - 0.5) * 4, (Math.random() - 0.3) * 1.5, dir.z * 6 + (Math.random() - 0.5) * 4), life: 2.5 + Math.random() });
      }
      sound.play('swish', 0.7);
    }
    for (const b of this.bats) {
      b.life -= dt;
      b.m.position.addInPlace(b.v.scale(dt));
      b.m.rotation.x = Math.sin(performance.now() / 40 + b.life * 10) * 0.8;
      b.m.position.y = Math.max(0.8, Math.min(3, b.m.position.y));
      if (b.life <= 0) b.m.setEnabled(false);
    }
    return fired;
  }
}
