// Third-person player controller: keyboard movement relative to the camera, mouse-drag orbit,
// wheel zoom, optional aiming. Drives the prospector actor's animations.

import { Vector3, type ArcRotateCamera } from '@babylonjs/core';
import { sound } from '../audio/sound';
import type { Actor } from './assets';
import type { Obstacle } from './location';

export interface MoveEnv {
  heightAt: (x: number, z: number) => number;
  obstacles: Obstacle[];
  bound: number;
  constrain?: (from: Vector3, to: Vector3) => Vector3;
  slowAt?: (x: number, z: number) => number;
  indoor: boolean;
}

export class PlayerController {
  pos = new Vector3();
  yaw = 0;
  actor: Actor | null = null;
  camYaw = 0; // camera heading (radians), 0 = looking +z
  camPitch = 1.28;
  camDist = 6.5;
  keys = new Set<string>();
  enabled = true;
  aiming = false;
  moving = false;
  running = false;
  /** Seconds remaining of a locked action animation (no walking). */
  busy = 0;
  sensitivity = 1;
  invertY = false;
  tired = false;
  onShoot: (() => void) | null = null;
  private dragging = false;
  /** Mouse buttons currently held (bitmask: 1 = left, 2 = right). */
  private buttons = 0;
  /** True while both buttons are held as a walk chord (not an aim-and-fire). */
  private walkChord = false;
  private lastX = 0;
  private lastY = 0;
  private stepTimer = 0;
  private camTarget = new Vector3();

  constructor(private cam: ArcRotateCamera, canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.buttons = 0; this.walkChord = false; this.dragging = false; });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      canvas.focus();
      this.buttons = e.buttons;
      if (!this.enabled) return;
      if (e.button === 2 && this.onShoot) { this.aiming = true; return; }
      if (e.button === 0 && this.aiming) { this.onShoot?.(); return; }
      this.dragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointerup', (e) => {
      this.buttons = e.buttons;
      if (!this.bothButtons()) this.walkChord = false;
      if (e.button === 2) this.aiming = false;
      this.dragging = this.buttons !== 0 && !this.aiming;
    });
    canvas.addEventListener('pointermove', (e) => {
      // A second button pressed while another is held arrives as a pointermove, not a pointerdown.
      const was = this.buttons;
      this.buttons = e.buttons;
      if (!this.enabled) return;
      if (this.bothButtons() && (was & 3) !== 3) {
        if (this.aiming && (was & 2)) {
          // Right held to aim, then left: fire.
          this.onShoot?.();
        } else {
          // Both buttons: walk forward, steering with the mouse.
          this.aiming = false;
          this.walkChord = true;
          if (!this.dragging) { this.dragging = true; this.lastX = e.clientX; this.lastY = e.clientY; canvas.setPointerCapture(e.pointerId); }
        }
      }
      if (!this.bothButtons()) this.walkChord = false;
      if (this.aiming && !(this.buttons & 2)) this.aiming = false;
      if (!this.dragging && !this.aiming) return;
      const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      if (this.aiming && !this.dragging) {
        this.camYaw += e.movementX * 0.003 * this.sensitivity;
        this.camPitch += (this.invertY ? 1 : -1) * e.movementY * 0.003 * this.sensitivity;
      } else {
        this.camYaw += dx * 0.006 * this.sensitivity;
        this.camPitch += (this.invertY ? 1 : -1) * dy * 0.005 * this.sensitivity;
      }
      this.camPitch = Math.max(0.35, Math.min(1.45, this.camPitch));
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      this.camDist = Math.max(2.5, Math.min(16, this.camDist * (e.deltaY > 0 ? 1.1 : 0.9)));
      e.preventDefault();
    }, { passive: false });
  }

  private bothButtons(): boolean {
    return (this.buttons & 3) === 3;
  }

  place(p: Vector3, yaw: number) {
    this.pos.copyFrom(p);
    this.yaw = yaw;
    this.camYaw = yaw;
    this.camTarget.copyFrom(p);
    if (this.actor) {
      this.actor.root.position.copyFrom(p);
      this.actor.root.rotation.y = yaw;
    }
  }

  /** Play a one-shot action clip and lock movement for `secs`. */
  act(clips: string | string[], secs: number, loop = true) {
    this.busy = secs;
    this.actor?.play(clips, loop);
  }

  update(dt: number, env: MoveEnv) {
    const k = this.keys;
    let fx = 0, fz = 0;
    if (this.enabled && this.busy <= 0) {
      if (k.has('KeyW') || k.has('ArrowUp') || this.walkChord) fz += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) fz -= 1;
      if (k.has('KeyA')) fx -= 1;
      if (k.has('KeyD')) fx += 1;
      if (k.has('ArrowLeft')) this.camYaw -= dt * 1.8;
      if (k.has('ArrowRight')) this.camYaw += dt * 1.8;
    }
    if (this.busy > 0) this.busy -= dt;
    this.moving = fx !== 0 || fz !== 0;
    this.running = this.moving && (k.has('ShiftLeft') || k.has('ShiftRight')) && !this.aiming && !this.tired;
    if (this.moving) {
      const len = Math.hypot(fx, fz);
      fx /= len; fz /= len;
      const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
      const wx = fx * cos + fz * sin;
      const wz = -fx * sin + fz * cos;
      let speed = this.aiming ? 1.4 : this.running ? 5.2 : this.tired ? 1.7 : 2.6;
      speed *= env.slowAt ? env.slowAt(this.pos.x, this.pos.z) : 1;
      const next = this.pos.add(new Vector3(wx * speed * dt, 0, wz * speed * dt));
      // Slide around obstacles.
      for (const o of env.obstacles) {
        const dx = next.x - o.x, dz = next.z - o.z;
        const d = Math.hypot(dx, dz), min = o.r + 0.35;
        if (d < min && d > 1e-4) { next.x = o.x + (dx / d) * min; next.z = o.z + (dz / d) * min; }
      }
      const rr = Math.hypot(next.x, next.z);
      if (!env.indoor && rr > env.bound) { next.x *= env.bound / rr; next.z *= env.bound / rr; }
      // Don't climb cliffs: refuse steps that rise too steeply.
      const h0 = env.heightAt(this.pos.x, this.pos.z), h1 = env.heightAt(next.x, next.z);
      const run = Math.hypot(next.x - this.pos.x, next.z - this.pos.z) || 1e-4;
      const ok = env.indoor || (h1 - h0) / run < 1.25;
      const fin = env.constrain ? env.constrain(this.pos, next) : next;
      if (ok) { this.pos.x = fin.x; this.pos.z = fin.z; }
      const targetYaw = this.aiming ? this.camYaw : Math.atan2(wx, wz);
      let dy = targetYaw - this.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      this.yaw += dy * Math.min(1, dt * 10);
      this.stepTimer -= dt * (this.running ? 1.6 : 1);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.5;
        sound.play(env.indoor ? 'stepRock' : 'step', this.running ? 0.5 : 0.3);
      }
    } else if (this.aiming) {
      this.yaw = this.camYaw;
    }
    this.pos.y = env.heightAt(this.pos.x, this.pos.z);
    if (this.actor) {
      this.actor.root.position.copyFrom(this.pos);
      this.actor.root.rotation.y = this.yaw;
      if (this.busy <= 0) {
        if (this.aiming) this.actor.play(['RifleAim', 'RifleReady', 'Idle']);
        else if (this.moving) this.actor.play(this.running ? 'Run' : this.tired ? ['WalkTired', 'Walk'] : 'Walk');
        else this.actor.play(this.tired ? ['IdleTired', 'Idle'] : 'Idle');
      }
    }
    this.updateCamera(dt, env);
  }

  private updateCamera(dt: number, env: MoveEnv) {
    const cam = this.cam;
    const head = this.pos.add(new Vector3(0, env.indoor ? 1.25 : 2.0, 0));
    if (env.indoor && !this.aiming) {
      // Over the right shoulder so the hat does not hide the drift ahead.
      head.addInPlace(new Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw)).scale(0.45));
    }
    if (this.aiming) {
      const right = new Vector3(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      head.addInPlace(right.scale(0.7)).addInPlace(new Vector3(0, 0.15, 0));
    }
    Vector3.LerpToRef(this.camTarget, head, Math.min(1, dt * 10), this.camTarget);
    let dist = this.aiming ? 2.2 : env.indoor ? Math.min(this.camDist, 3.6) : this.camDist;
    const pitch = env.indoor ? Math.min(this.camPitch, 1.12) : this.camPitch;
    // Keep the camera above ground and inside mine drifts.
    for (let i = 0; i < 8; i++) {
      const cp = this.camPos(this.camTarget, dist, pitch);
      const groundOk = env.indoor ? cp.y < 3.1 : cp.y > env.heightAt(cp.x, cp.z) + 0.4;
      const wallOk = !env.constrain || env.constrain(this.camTarget, cp).subtract(cp).length() < 0.05;
      if (groundOk && wallOk) break;
      dist *= 0.8;
    }
    cam.target.copyFrom(this.camTarget);
    // ArcRotate alpha is measured from +x; we want the camera behind (opposite) the heading.
    cam.alpha = -this.camYaw - Math.PI / 2;
    cam.beta = pitch;
    cam.radius = dist;
  }

  private camPos(target: Vector3, dist: number, pitch: number): Vector3 {
    const alpha = -this.camYaw - Math.PI / 2;
    return new Vector3(
      target.x + dist * Math.cos(alpha) * Math.sin(pitch),
      target.y + dist * Math.cos(pitch),
      target.z + dist * Math.sin(alpha) * Math.sin(pitch),
    );
  }

  /** Ray from the camera through the screen centre (for aiming). */
  aimRay(): { origin: Vector3; dir: Vector3 } {
    const origin = this.cam.position.clone();
    const dir = this.cam.getForwardRay(1).direction.clone();
    return { origin, dir };
  }
}
