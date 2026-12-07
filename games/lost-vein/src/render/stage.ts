// The persistent 3D stage: one Babylon scene, lights, sky, fog, shadows and post-processing.
// Locations build their content under `stage.root` and dispose it when the player leaves.

import {
  ArcRotateCamera, Color3, Color4, DefaultRenderingPipeline, DirectionalLight, HemisphericLight, ImageProcessingConfiguration,
  Mesh, MeshBuilder, PointLight, Scene, ShadowGenerator, StandardMaterial, TransformNode, Vector3, VertexBuffer, type AbstractEngine,
  type AbstractMesh,
} from '@babylonjs/core';
import { makeNoise2D, fbm } from '../../../../shared/rng';
import { ModelLibrary } from './assets';
import { Materials } from './materials';

export type Quality = 'low' | 'high';

interface SkyKey { h: number; zenith: [number, number, number]; horizon: [number, number, number]; sun: [number, number, number]; sunI: number; amb: number }

// Keyframes through the day: colour of zenith, horizon, sunlight, intensities.
const SKY: SkyKey[] = [
  { h: 0, zenith: [0.02, 0.03, 0.08], horizon: [0.07, 0.08, 0.15], sun: [0.5, 0.6, 0.9], sunI: 0.25, amb: 0.22 },
  { h: 5, zenith: [0.04, 0.05, 0.13], horizon: [0.2, 0.15, 0.22], sun: [0.6, 0.6, 0.9], sunI: 0.25, amb: 0.25 },
  { h: 6, zenith: [0.25, 0.32, 0.55], horizon: [0.95, 0.55, 0.35], sun: [1, 0.6, 0.35], sunI: 1.2, amb: 0.4 },
  { h: 8, zenith: [0.3, 0.5, 0.8], horizon: [0.85, 0.78, 0.68], sun: [1, 0.88, 0.7], sunI: 2.6, amb: 0.55 },
  { h: 13, zenith: [0.25, 0.48, 0.85], horizon: [0.82, 0.82, 0.8], sun: [1, 0.97, 0.9], sunI: 3.4, amb: 0.65 },
  { h: 17, zenith: [0.28, 0.45, 0.78], horizon: [0.9, 0.78, 0.6], sun: [1, 0.85, 0.6], sunI: 2.6, amb: 0.55 },
  { h: 19, zenith: [0.22, 0.25, 0.48], horizon: [1, 0.48, 0.25], sun: [1, 0.5, 0.25], sunI: 1.2, amb: 0.4 },
  { h: 20.5, zenith: [0.04, 0.05, 0.14], horizon: [0.25, 0.14, 0.2], sun: [0.6, 0.6, 0.9], sunI: 0.3, amb: 0.25 },
  { h: 24, zenith: [0.02, 0.03, 0.08], horizon: [0.07, 0.08, 0.15], sun: [0.5, 0.6, 0.9], sunI: 0.25, amb: 0.22 },
];

function sampleSky(hour: number): SkyKey {
  for (let i = 0; i < SKY.length - 1; i++) {
    const a = SKY[i], b = SKY[i + 1];
    if (hour >= a.h && hour <= b.h) {
      const t = (hour - a.h) / (b.h - a.h || 1);
      const mix = (p: [number, number, number], q: [number, number, number]) => p.map((v, k) => v + (q[k] - v) * t) as [number, number, number];
      return { h: hour, zenith: mix(a.zenith, b.zenith), horizon: mix(a.horizon, b.horizon), sun: mix(a.sun, b.sun), sunI: a.sunI + (b.sunI - a.sunI) * t, amb: a.amb + (b.amb - a.amb) * t };
    }
  }
  return SKY[0];
}

export class Stage {
  scene: Scene;
  camera: ArcRotateCamera;
  sun: DirectionalLight;
  hemi: HemisphericLight;
  shadows: ShadowGenerator | null = null;
  lantern: PointLight;
  models: ModelLibrary;
  mats: Materials;
  root: TransformNode;
  private sky: Mesh;
  private mountains: Mesh;
  private pipeline: DefaultRenderingPipeline | null = null;
  private lastSkyHour = -1;
  quality: Quality;
  /** Underground: no sky, no sun. */
  indoor = false;

  constructor(public engine: AbstractEngine, quality: Quality) {
    this.quality = quality;
    const scene = (this.scene = new Scene(engine));
    scene.clearColor = new Color4(0.6, 0.7, 0.85, 1);
    scene.ambientColor = new Color3(0.3, 0.3, 0.3);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0042;
    scene.skipPointerMovePicking = true;
    scene.autoClear = true;
    this.camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.15, 7, new Vector3(0, 1.5, 0), scene);
    this.camera.minZ = 0.1;
    this.camera.maxZ = 900;
    this.camera.fov = 0.9;
    this.camera.inputs.clear(); // the player controller drives the camera
    this.sun = new DirectionalLight('sun', new Vector3(-0.4, -1, 0.3), scene);
    this.sun.position = new Vector3(40, 80, -30);
    this.hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    this.hemi.groundColor = new Color3(0.35, 0.25, 0.18);
    this.lantern = new PointLight('lantern', new Vector3(0, 2, 0), scene);
    this.lantern.diffuse = new Color3(1, 0.72, 0.38);
    this.lantern.intensity = 0;
    this.lantern.range = 16;
    this.models = new ModelLibrary(scene);
    this.mats = new Materials(scene);
    this.root = new TransformNode('locationRoot', scene);
    this.sky = this.makeSky();
    this.mountains = this.makeMountains();
    this.applyQuality(quality);
    scene.imageProcessingConfiguration.toneMappingEnabled = true;
    scene.imageProcessingConfiguration.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    scene.imageProcessingConfiguration.exposure = 1.0;
    scene.imageProcessingConfiguration.contrast = 1.15;
  }

  applyQuality(q: Quality) {
    this.quality = q;
    const scene = this.scene;
    this.engine.setHardwareScalingLevel(q === 'low' ? Math.max(1, window.devicePixelRatio > 1.5 ? 1.5 : 1) : 1 / Math.min(window.devicePixelRatio, 1.5));
    this.shadows?.dispose();
    this.shadows = new ShadowGenerator(q === 'low' ? 1024 : 2048, this.sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = q === 'low' ? ShadowGenerator.QUALITY_LOW : ShadowGenerator.QUALITY_MEDIUM;
    this.shadows.bias = 0.002;
    this.shadows.normalBias = 0.02;
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 220;
    this.sun.autoUpdateExtends = false;
    this.sun.orthoLeft = -45; this.sun.orthoRight = 45; this.sun.orthoTop = 45; this.sun.orthoBottom = -45;
    this.pipeline?.dispose();
    this.pipeline = null;
    if (q === 'high') {
      const p = (this.pipeline = new DefaultRenderingPipeline('pp', true, scene, [this.camera]));
      p.fxaaEnabled = true;
      p.bloomEnabled = true;
      p.bloomThreshold = 0.85;
      p.bloomWeight = 0.25;
      p.bloomKernel = 48;
      p.imageProcessingEnabled = true;
      p.imageProcessing.vignetteEnabled = true;
      p.imageProcessing.vignetteWeight = 1.6;
      p.imageProcessing.toneMappingEnabled = true;
      p.imageProcessing.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
      p.imageProcessing.contrast = 1.15;
      p.grainEnabled = true;
      p.grain.intensity = 6;
      p.grain.animated = true;
    }
  }

  addShadowCaster(m: AbstractMesh | null | undefined, children = true) {
    if (m && this.shadows) this.shadows.addShadowCaster(m, children);
  }

  /** Big gradient sky dome with vertex colours, updated as the hours pass. */
  private makeSky(): Mesh {
    const sky = MeshBuilder.CreateSphere('sky', { diameter: 1400, segments: 16, sideOrientation: Mesh.BACKSIDE }, this.scene);
    const m = new StandardMaterial('skyMat', this.scene);
    m.disableLighting = true; // unlit: output = emissive (white) x vertex colour
    m.diffuseColor = Color3.Black();
    m.emissiveColor = Color3.White();
    m.specularColor = Color3.Black();
    m.fogEnabled = false;
    sky.material = m;
    sky.infiniteDistance = true;
    sky.isPickable = false;
    sky.applyFog = false;
    return sky;
  }

  /** A ring of distant, hazy mountain silhouettes. */
  private makeMountains(): Mesh {
    const n = makeNoise2D(4242);
    const seg = 160;
    const paths: Vector3[][] = [];
    for (let row = 0; row < 2; row++) {
      const path: Vector3[] = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const r = 330;
        const hgt = row === 0 ? -10 : 30 + Math.max(0, fbm(n, Math.cos(a) * 3, Math.sin(a) * 3, 4)) * 160 + Math.abs(fbm(n, a * 5, 1, 2)) * 30;
        path.push(new Vector3(Math.cos(a) * r, hgt, Math.sin(a) * r));
      }
      paths.push(path);
    }
    const mt = MeshBuilder.CreateRibbon('mountains', { pathArray: paths, sideOrientation: Mesh.DOUBLESIDE }, this.scene);
    const mat = new StandardMaterial('mtnMat', this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(0.55, 0.5, 0.55);
    mat.fogEnabled = false;
    mt.material = mat;
    mt.isPickable = false;
    return mt;
  }

  /** Update sky colours and light for the given hour (0..24). */
  setTime(hour: number, force = false) {
    if (!force && Math.abs(hour - this.lastSkyHour) < 0.05) return;
    this.lastSkyHour = hour;
    const k = sampleSky(hour);
    // Sun arc: rises in the east (+x) at 6, sets in the west at 19.
    const dayT = (hour - 6) / 13;
    const isDay = dayT > -0.05 && dayT < 1.05;
    const ang = Math.PI * Math.min(1, Math.max(0, dayT));
    const dir = isDay
      ? new Vector3(-Math.cos(ang), -Math.max(0.12, Math.sin(ang)), 0.35).normalize()
      : new Vector3(0.3, -0.8, -0.5).normalize(); // moonlight
    this.sun.direction = dir;
    this.sun.position = dir.scale(-90);
    this.sun.diffuse = new Color3(...k.sun);
    this.sun.intensity = this.indoor ? 0 : k.sunI;
    this.hemi.intensity = this.indoor ? 0.09 : k.amb;
    this.hemi.diffuse = new Color3(...k.zenith).scale(0.6).add(new Color3(0.45, 0.42, 0.4));
    const horizon = new Color3(...k.horizon);
    const zenith = new Color3(...k.zenith);
    this.scene.fogColor = this.indoor ? new Color3(0.01, 0.01, 0.01) : horizon.scale(0.92);
    this.scene.clearColor = this.indoor ? new Color4(0, 0, 0, 1) : new Color4(horizon.r, horizon.g, horizon.b, 1);
    this.sky.isVisible = !this.indoor;
    this.mountains.isVisible = !this.indoor;
    // Paint the dome: horizon at the bottom, zenith above, a warm glow towards the sun.
    const pos = this.sky.getVerticesData(VertexBuffer.PositionKind)!;
    const col = new Float32Array((pos.length / 3) * 4);
    const sunDir = dir.scale(-1);
    for (let i = 0, j = 0; i < pos.length; i += 3, j += 4) {
      const v = new Vector3(pos[i], pos[i + 1], pos[i + 2]).normalize();
      const up = Math.max(0, v.y);
      const t = Math.pow(up, 0.45);
      let r = horizon.r + (zenith.r - horizon.r) * t;
      let g = horizon.g + (zenith.g - horizon.g) * t;
      let b = horizon.b + (zenith.b - horizon.b) * t;
      if (isDay) {
        const glow = Math.pow(Math.max(0, Vector3.Dot(v, sunDir)), 12) * (1 - up * 0.5);
        r += glow * 0.6; g += glow * 0.45; b += glow * 0.2;
      }
      if (v.y < 0) { r *= 0.7; g *= 0.65; b *= 0.6; }
      col[j] = r; col[j + 1] = g; col[j + 2] = b; col[j + 3] = 1;
    }
    this.sky.setVerticesData(VertexBuffer.ColorKind, col);
    const mm = this.mountains.material as StandardMaterial;
    mm.emissiveColor = horizon.scale(0.75).add(zenith.scale(0.2));
  }

  /** Remove everything the current location created. */
  clearLocation() {
    this.root.dispose(false, false);
    this.root = new TransformNode('locationRoot', this.scene);
    this.lantern.intensity = 0;
    if (this.shadows) {
      const map = this.shadows.getShadowMap();
      if (map?.renderList) map.renderList.length = 0;
    }
  }
}
