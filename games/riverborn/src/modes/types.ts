// The three acts of a trip are modes: paddling upriver, working in the forest, rafting home.
// The Game owns the scene, camera, HUD and input routing; the active mode does the rest.

import type { Scene, Vector3 } from '@babylonjs/core';
import type { RiverAudio } from '../audio';
import type { CanoeView } from '../render/canoe';
import type { Water } from '../render/water';
import type { WorldView } from '../render/world';
import type { RiverCourse } from '../river/course';
import type { Settings } from '../settings';
import type { CanoeSim, WaterEnv } from '../sim/canoe';
import type { Commission } from '../sim/commission';
import type { LogBody, LogEnv } from '../sim/logs';
import type { Lashing } from '../sim/raft';
import type { Valley } from '../sim/valley';

/** The chase camera: modes say what to look at and from where; the Game handles mouse look and smoothing. */
export interface CameraRig {
  target: Vector3;
  /** Yaw the camera sits behind (a heading); the player's mouse look is added on top. */
  baseYaw: number;
  /** Player look offset (rad) and pitch, changed by the mouse. */
  yaw: number;
  pitch: number;
  dist: number;
  /** Swing back behind `baseYaw` when the player stops looking around. */
  recenter: boolean;
  /** Screen shake (decays). */
  shake: number;
  /** Mouse look is on (pointer locked) or the mouse is free for dragging. */
  freeMouse: boolean;
}

/** What carries over from act to act. */
export interface Journey {
  commission: Commission;
  /** Seconds spent in each act. */
  times: { up: number; forest: number; down: number };
  /** Every log cut on this trip (on land, afloat, sunk, or on the raft). */
  logs: LogBody[];
  lashings: Lashing[];
}

export interface GameCtx {
  scene: Scene;
  course: RiverCourse;
  valley: Valley;
  world: WorldView;
  water: Water;
  canoeView: CanoeView;
  audio: RiverAudio;
  settings: Settings;
  env: WaterEnv;
  logEnv: LogEnv;
  rig: CameraRig;
  journey: Journey;
  /** Keys held right now (KeyboardEvent.code). */
  keys: Set<string>;
  /** Seconds of simulation since the trip began (drives the water clock too). */
  readonly clock: number;
  hint(text: string, secs?: number): void;
  /** A one-line prompt near the bottom centre (e.g. "E — go ashore"), or '' to hide it. */
  prompt(text: string): void;
  /** The timing meter: value 0..1 with a highlighted target zone, or null to hide it. */
  meter(m: { value: number; zone: [number, number]; label: string } | null): void;
  /** A card of details (e.g. a tree's species and size), or null. */
  card(html: Node | null): void;
  /** Move on to the next act. */
  goto(mode: 'forest' | 'raft' | 'done'): void;
  /** The canoe from the journey upriver (parked while ashore). */
  canoe: CanoeSim;
  /** Pick a point on the water plane under the mouse (for dragging logs), or null. */
  pickWater(): { x: number; z: number } | null;
}

export interface Mode {
  readonly name: 'canoe' | 'forest' | 'raft';
  /** Fixed-step simulation. */
  step(dt: number): void;
  /** Once per rendered frame: visuals, camera target, HUD text. */
  frame(dt: number): void;
  key(code: string, down: boolean): void;
  pointer(button: number, down: boolean): void;
  /** Mouse wheel; return true if the mode used it (otherwise it zooms the camera). */
  wheel?(dy: number): boolean;
  objective(): string;
  /** The left HUD panel's contents for this mode. */
  panel(): HTMLElement;
  /** Lines of help for this mode. */
  help(): (string | Node)[][];
  /** Tab speeds time up while this is true. */
  canFastForward(): boolean;
  /** The point the compass should point at, or null. */
  goal(): { x: number; z: number } | null;
  dispose(): void;
}
