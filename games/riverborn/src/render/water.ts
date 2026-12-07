// The river surface: one ribbon mesh along the course, shaded by a custom material written twice,
// in WGSL (WebGPU) and GLSL (WebGL2), so WebGPU never has to download a GLSL converter.
// Keep the two versions in step: they are deliberately laid out line for line.
//
// Ideas borrowed from Tom's Godot river (github.com/badsadcode/river, Game/Shaders/River.gdshader):
// two-phase flow-mapped ripples at two scales that travel with the current, ripples that grow with
// speed, and one wave function shared by the shader and the boat's buoyancy (waveHeight below).
// New here: an analytic "jungle wall" reflection. The river knows its own width, so each pixel
// works out where its reflected ray meets the tree line on that bank: tree reflections without
// screen-space ray marching.

import {
  Color3, Mesh, RawTexture, ShaderLanguage, ShaderMaterial, Texture, VertexData, type Scene, type Vector3,
} from '@babylonjs/core';
import { normalMapBytes } from '../../../../shared/noise-texture';
import type { RiverCourse } from '../river/course';

/** Gentle swell (m). The canoe's bobbing uses this same function: keep it identical to the shaders. */
export function waveHeight(x: number, z: number, t: number): number {
  return 0.022 * Math.sin(x * 0.31 + t * 1.7) + 0.017 * Math.sin(z * 0.27 - t * 1.3 + 1.3) + 0.011 * Math.sin((x + z) * 0.53 + t * 2.3);
}

export interface WaterLook {
  skyZenith: Color3;
  skyHorizon: Color3;
  sunColor: Color3;
  sunDir: Vector3;
  fogColor: Color3;
  fogDensity: number;
}

const COMMON_UNIFORMS = [
  'world', 'viewProjection', 'time', 'camPos', 'sunDir', 'sunColor', 'skyZenith', 'skyHorizon',
  'deepColor', 'shallowColor', 'jungleColor', 'fogColor', 'fogDensity',
];

// ---------------------------------------------------------------- WGSL (WebGPU)

const WGSL_VERTEX = /* wgsl */ `
attribute position : vec3<f32>;
attribute flow : vec2<f32>;
attribute water : vec4<f32>;
uniform world : mat4x4<f32>;
uniform viewProjection : mat4x4<f32>;
uniform time : f32;
varying vWorld : vec3<f32>;
varying vFlow : vec2<f32>;
varying vWater : vec4<f32>;

fn waveHeight(p : vec2<f32>, t : f32) -> f32 {
  return 0.022 * sin(p.x * 0.31 + t * 1.7) + 0.017 * sin(p.y * 0.27 - t * 1.3 + 1.3) + 0.011 * sin((p.x + p.y) * 0.53 + t * 2.3);
}

@vertex
fn main(input : VertexInputs) -> FragmentInputs {
  var wp = uniforms.world * vec4<f32>(vertexInputs.position, 1.0);
  wp.y = wp.y + waveHeight(wp.xz, uniforms.time) * smoothstep(0.1, 0.8, vertexInputs.water.x);
  vertexOutputs.vWorld = wp.xyz;
  vertexOutputs.vFlow = vertexInputs.flow;
  vertexOutputs.vWater = vertexInputs.water;
  vertexOutputs.position = uniforms.viewProjection * wp;
}
`;

const WGSL_FRAGMENT = /* wgsl */ `
varying vWorld : vec3<f32>;
varying vFlow : vec2<f32>;
varying vWater : vec4<f32>;
var ripplesSampler : sampler;
var ripples : texture_2d<f32>;
uniform time : f32;
uniform camPos : vec3<f32>;
uniform sunDir : vec3<f32>;
uniform sunColor : vec3<f32>;
uniform skyZenith : vec3<f32>;
uniform skyHorizon : vec3<f32>;
uniform deepColor : vec3<f32>;
uniform shallowColor : vec3<f32>;
uniform jungleColor : vec3<f32>;
uniform fogColor : vec3<f32>;
uniform fogDensity : f32;

// Two-phase flow map: two copies of the texture slide with the current, half a cycle apart,
// cross-fading so neither ever stretches too far.
fn flowSample(xz : vec2<f32>, flow : vec2<f32>, scale : f32, cycle : f32, t : f32, off : vec2<f32>) -> vec4<f32> {
  let p0 = fract(t / cycle);
  let p1 = fract(t / cycle + 0.5);
  let w0 = 1.0 - abs(1.0 - 2.0 * p0);
  let a = textureSample(ripples, ripplesSampler, (xz - flow * p0 * cycle) / scale + off);
  let b = textureSample(ripples, ripplesSampler, (xz - flow * p1 * cycle) / scale + off + vec2<f32>(0.37, 0.61));
  return mix(b, a, w0);
}

// Where the reflected ray meets the tree line on the bank it faces: jungle below the canopy top, sky above.
fn reflection(R : vec3<f32>, pos : vec3<f32>, n : f32, halfW : f32, theta : f32) -> vec3<f32> {
  let axisL = vec2<f32>(-cos(theta), sin(theta));
  let lat = dot(R.xz, axisL);
  let side = select(-1.0, 1.0, lat >= 0.0);
  let dist = max(halfW + 4.0 - side * n, 0.5);
  let reach = dist / max(abs(lat), 0.001);
  let h = R.y * reach;
  let hit = pos.xz + R.xz * reach;
  let canopy = 21.0 + 6.0 * sin(hit.x * 0.21 + hit.y * 0.17) * sin(hit.x * 0.07 - hit.y * 0.11);
  let jungle = smoothstep(canopy + 1.5, canopy - 1.5, h);
  let sky = mix(uniforms.skyHorizon, uniforms.skyZenith, sqrt(clamp(R.y, 0.0, 1.0)));
  let wall = uniforms.jungleColor * (0.5 + 0.5 * clamp(h / canopy, 0.0, 1.0));
  return mix(sky, wall, jungle);
}

@fragment
fn main(input : FragmentInputs) -> FragmentOutputs {
  let pos = fragmentInputs.vWorld;
  let flow = fragmentInputs.vFlow;
  let depth = fragmentInputs.vWater.x;
  let speed = length(flow);
  let big = flowSample(pos.xz, flow, 9.0, 2.0, uniforms.time, vec2<f32>(0.0, 0.0));
  let small = flowSample(pos.xz, flow, 2.3, 1.4, uniforms.time, vec2<f32>(0.21, 0.83));
  let nb = big.xyz * 2.0 - 1.0;
  let ns = small.xyz * 2.0 - 1.0;
  let strength = 0.35 + 0.65 * smoothstep(0.1, 1.4, speed);
  let tn = vec3<f32>((nb.xy * 0.6 + ns.xy * 0.5) * strength, nb.z * ns.z);
  let N = normalize(vec3<f32>(tn.x, tn.z, tn.y));
  let V = normalize(uniforms.camPos - pos);
  let ndv = max(dot(N, V), 0.0);
  let fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
  let R = reflect(-V, N);
  let refl = reflection(R, pos, fragmentInputs.vWater.y, fragmentInputs.vWater.z, fragmentInputs.vWater.w);
  var body = mix(uniforms.shallowColor, uniforms.deepColor, smoothstep(0.15, 3.0, depth));
  body = body * (0.75 + 0.25 * max(uniforms.sunDir.y, 0.0));
  var col = mix(body, refl, clamp(fresnel * 1.15, 0.0, 1.0));
  let glint = pow(max(dot(R, uniforms.sunDir), 0.0), 320.0) * 5.0 + pow(max(dot(R, uniforms.sunDir), 0.0), 40.0) * 0.25;
  col = col + uniforms.sunColor * glint;
  let foam = smoothstep(0.12, 0.0, depth) * smoothstep(0.45, 0.8, small.w);
  col = mix(col, vec3<f32>(0.78, 0.74, 0.64), foam * 0.35);
  let d = length(uniforms.camPos - pos) * uniforms.fogDensity;
  col = mix(uniforms.fogColor, col, exp(-d * d));
  fragmentOutputs.color = vec4<f32>(col, 1.0);
}
`;

// ---------------------------------------------------------------- GLSL (WebGL2)

const GLSL_VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 flow;
attribute vec4 water;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
varying vec3 vWorld;
varying vec2 vFlow;
varying vec4 vWater;

float waveHeight(vec2 p, float t) {
  return 0.022 * sin(p.x * 0.31 + t * 1.7) + 0.017 * sin(p.y * 0.27 - t * 1.3 + 1.3) + 0.011 * sin((p.x + p.y) * 0.53 + t * 2.3);
}

void main() {
  vec4 wp = world * vec4(position, 1.0);
  wp.y += waveHeight(wp.xz, time) * smoothstep(0.1, 0.8, water.x);
  vWorld = wp.xyz;
  vFlow = flow;
  vWater = water;
  gl_Position = viewProjection * wp;
}
`;

const GLSL_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec2 vFlow;
varying vec4 vWater;
uniform sampler2D ripples;
uniform float time;
uniform vec3 camPos;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform vec3 skyZenith;
uniform vec3 skyHorizon;
uniform vec3 deepColor;
uniform vec3 shallowColor;
uniform vec3 jungleColor;
uniform vec3 fogColor;
uniform float fogDensity;

vec4 flowSample(vec2 xz, vec2 flow, float scale, float cycle, float t, vec2 off) {
  float p0 = fract(t / cycle);
  float p1 = fract(t / cycle + 0.5);
  float w0 = 1.0 - abs(1.0 - 2.0 * p0);
  vec4 a = texture2D(ripples, (xz - flow * p0 * cycle) / scale + off);
  vec4 b = texture2D(ripples, (xz - flow * p1 * cycle) / scale + off + vec2(0.37, 0.61));
  return mix(b, a, w0);
}

vec3 reflection(vec3 R, vec3 pos, float n, float halfW, float theta) {
  vec2 axisL = vec2(-cos(theta), sin(theta));
  float lat = dot(R.xz, axisL);
  float side = lat >= 0.0 ? 1.0 : -1.0;
  float dist = max(halfW + 4.0 - side * n, 0.5);
  float reach = dist / max(abs(lat), 0.001);
  float h = R.y * reach;
  vec2 hit = pos.xz + R.xz * reach;
  float canopy = 21.0 + 6.0 * sin(hit.x * 0.21 + hit.y * 0.17) * sin(hit.x * 0.07 - hit.y * 0.11);
  float jungle = smoothstep(canopy + 1.5, canopy - 1.5, h);
  vec3 sky = mix(skyHorizon, skyZenith, sqrt(clamp(R.y, 0.0, 1.0)));
  vec3 wall = jungleColor * (0.5 + 0.5 * clamp(h / canopy, 0.0, 1.0));
  return mix(sky, wall, jungle);
}

void main() {
  vec3 pos = vWorld;
  vec2 flow = vFlow;
  float depth = vWater.x;
  float speed = length(flow);
  vec4 big = flowSample(pos.xz, flow, 9.0, 2.0, time, vec2(0.0, 0.0));
  vec4 small = flowSample(pos.xz, flow, 2.3, 1.4, time, vec2(0.21, 0.83));
  vec3 nb = big.xyz * 2.0 - 1.0;
  vec3 ns = small.xyz * 2.0 - 1.0;
  float strength = 0.35 + 0.65 * smoothstep(0.1, 1.4, speed);
  vec3 tn = vec3((nb.xy * 0.6 + ns.xy * 0.5) * strength, nb.z * ns.z);
  vec3 N = normalize(vec3(tn.x, tn.z, tn.y));
  vec3 V = normalize(camPos - pos);
  float ndv = max(dot(N, V), 0.0);
  float fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);
  vec3 R = reflect(-V, N);
  vec3 refl = reflection(R, pos, vWater.y, vWater.z, vWater.w);
  vec3 body = mix(shallowColor, deepColor, smoothstep(0.15, 3.0, depth));
  body = body * (0.75 + 0.25 * max(sunDir.y, 0.0));
  vec3 col = mix(body, refl, clamp(fresnel * 1.15, 0.0, 1.0));
  float glint = pow(max(dot(R, sunDir), 0.0), 320.0) * 5.0 + pow(max(dot(R, sunDir), 0.0), 40.0) * 0.25;
  col = col + sunColor * glint;
  float foam = smoothstep(0.12, 0.0, depth) * smoothstep(0.45, 0.8, small.w);
  col = mix(col, vec3(0.78, 0.74, 0.64), foam * 0.35);
  float d = length(camPos - pos) * fogDensity;
  col = mix(fogColor, col, exp(-d * d));
  gl_FragColor = vec4(col, 1.0);
}
`;

export class Water {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private time = 0;

  constructor(scene: Scene, course: RiverCourse, webgpu: boolean, quality: 'low' | 'high') {
    this.mesh = buildRibbon(scene, course, quality);
    const wgsl = webgpu;
    this.material = new ShaderMaterial('water', scene,
      wgsl ? { vertexSource: WGSL_VERTEX, fragmentSource: WGSL_FRAGMENT } : { vertexSource: GLSL_VERTEX, fragmentSource: GLSL_FRAGMENT },
      {
        attributes: ['position', 'flow', 'water'],
        uniforms: COMMON_UNIFORMS,
        samplers: ['ripples'],
        shaderLanguage: wgsl ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
      });
    const size = 256;
    const tex = RawTexture.CreateRGBATexture(normalMapBytes(size, 6, 4242, 3.2), size, size, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;
    this.material.setTexture('ripples', tex);
    // Muddy, tannin-brown tropical river: olive-brown in depth, silty ochre in the shallows.
    this.material.setColor3('deepColor', new Color3(0.16, 0.15, 0.08));
    this.material.setColor3('shallowColor', new Color3(0.33, 0.28, 0.16));
    this.material.setColor3('jungleColor', new Color3(0.09, 0.17, 0.07));
    this.material.backFaceCulling = false; // belt and braces for any remaining fold
    this.mesh.material = this.material;
  }

  update(dt: number, camPos: Vector3, look: WaterLook) {
    this.time += dt;
    const m = this.material;
    m.setFloat('time', this.time);
    m.setVector3('camPos', camPos);
    m.setVector3('sunDir', look.sunDir);
    m.setColor3('sunColor', look.sunColor);
    m.setColor3('skyZenith', look.skyZenith);
    m.setColor3('skyHorizon', look.skyHorizon);
    m.setColor3('fogColor', look.fogColor);
    m.setFloat('fogDensity', look.fogDensity);
  }

  /** The same clock as the shader's waves (for the canoe's bobbing). */
  get clock(): number {
    return this.time;
  }
}

/**
 * The water ribbon: rows across the river every few metres, extending a little under the banks
 * (the terrain hides the overlap). Per vertex: the current, and (depth, n, half-width, heading)
 * for the shader's colour, foam and jungle reflections.
 */
function buildRibbon(scene: Scene, course: RiverCourse, quality: 'low' | 'high'): Mesh {
  const step = quality === 'high' ? 2 : 3;
  const cols = quality === 'high' ? 24 : 16;
  const positions: number[] = [], flow: number[] = [], water: number[] = [], indices: number[] = [];
  let rows = 0;
  for (let s = 0; s <= course.length + 1e-6; s += step) {
    const c = course.at(s);
    // On the inside of a tight bend, rows reaching past the bend's centre would cross each other
    // (folded, culled triangles show as holes), so the inner side stops short of the radius.
    let k = 0;
    for (let ds = -12; ds <= 12; ds += 4) k = Math.max(k, Math.abs(course.at(Math.max(0, Math.min(course.length, s + ds))).kappa));
    const half = c.width / 2 + 7;
    const innerHalf = k > 1e-4 ? Math.min(half, Math.max(c.width / 2 + 1, 0.8 / k)) : half;
    const left = c.kappa > 0 ? innerHalf : half, right = c.kappa < 0 ? innerHalf : half;
    for (let j = 0; j <= cols; j++) {
      const n = -right + ((left + right) * j) / cols;
      const p = course.pointAt(s, n);
      positions.push(p.x, 0, p.z);
      const q = course.project(p.x, p.z);
      const f = course.flowAt(p.x, p.z, q);
      flow.push(f.x, f.z);
      water.push(Math.max(-1, course.depthAt(p.x, p.z, q)), q.n, q.sample.width / 2, q.sample.theta);
    }
    rows++;
  }
  for (let i = 0; i < rows - 1; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  const mesh = new Mesh('river', scene);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.applyToMesh(mesh);
  mesh.setVerticesData('flow', flow, false, 2);
  mesh.setVerticesData('water', water, false, 4);
  mesh.isPickable = false;
  return mesh;
}
