// Shared PBR material library with procedurally generated detail textures (no image files).

import { Color3, PBRMaterial, RawTexture, Texture, type Scene, DynamicTexture } from '@babylonjs/core';
import { makeNoise2D, fbm } from '../../../../shared/rng';


export class Materials {
  private cache = new Map<string, PBRMaterial>();
  private grain: Texture;
  private woodTex: Texture;
  private bumpTex: Texture;

  constructor(private scene: Scene) {
    this.grain = this.noiseTexture(256, 6, 0.55, 1, 'grain');
    this.woodTex = this.woodTexture();
    this.bumpTex = this.normalFromNoise(256, 'bump');
  }

  /** A grey, seamlessly tiling noise texture used to break up flat albedo colours. */
  private noiseTexture(size: number, scale: number, lo: number, hi: number, name: string): Texture {
    const h = tileableField(size, scale, 1234);
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      const c = Math.round((lo + (hi - lo) * h[i]) * 255);
      data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = c;
      data[i * 4 + 3] = 255;
    }
    const t = RawTexture.CreateRGBATexture(data, size, size, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.name = name;
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    return t;
  }

  private normalFromNoise(size: number, name: string): Texture {
    const h = tileableField(size, 8, 99);
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const hx = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)];
        const hy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x];
        const nx = -hx * 6, ny = -hy * 6, nz = 1;
        const l = Math.hypot(nx, ny, nz);
        const i = (y * size + x) * 4;
        data[i] = Math.round(((nx / l) * 0.5 + 0.5) * 255);
        data[i + 1] = Math.round(((ny / l) * 0.5 + 0.5) * 255);
        data[i + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
        data[i + 3] = 255;
      }
    const t = RawTexture.CreateRGBATexture(data, size, size, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.name = name;
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    return t;
  }

  private woodTexture(): Texture {
    const size = 128;
    const data = new Uint8Array(size * size * 4);
    const n = makeNoise2D(7);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const g = Math.sin(x * 0.35 + fbm(n, x * 0.05, y * 0.01, 3) * 6) * 0.5 + 0.5;
        const v = 0.7 + g * 0.3 + fbm(n, x * 0.2, y * 0.2, 2) * 0.15;
        const i = (y * size + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = Math.round(Math.min(1, v) * 255);
        data[i + 3] = 255;
      }
    const t = RawTexture.CreateRGBATexture(data, size, size, this.scene, true, false, Texture.TRILINEAR_SAMPLINGMODE);
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    return t;
  }

  get(name: string): PBRMaterial {
    const hit = this.cache.get(name);
    if (hit) return hit;
    const m = new PBRMaterial(name, this.scene);
    m.metallic = 0;
    m.roughness = 0.9;
    m.environmentIntensity = 0;
    m.directIntensity = 1.0;
    const spec = MAT[name] ?? MAT.default;
    m.albedoColor = Color3.FromHexString(spec.color).toLinearSpace();
    if (spec.rough !== undefined) m.roughness = spec.rough;
    if (spec.metal !== undefined) m.metallic = spec.metal;
    if (spec.tex === 'grain') { m.albedoTexture = this.grain; (m.albedoTexture as Texture).uScale = (m.albedoTexture as Texture).vScale = 1; }
    if (spec.tex === 'wood') m.albedoTexture = this.woodTex;
    if (spec.bump) { m.bumpTexture = this.bumpTex; m.bumpTexture.level = spec.bump; }
    if (spec.emissive) m.emissiveColor = Color3.FromHexString(spec.emissive);
    if (spec.alpha !== undefined) { m.alpha = spec.alpha; m.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND; }
    if (spec.vertex) { m.albedoColor = Color3.White(); }
    if (spec.twoSided) m.backFaceCulling = false;
    this.cache.set(name, m);
    return m;
  }

  /** Terrain uses vertex colours multiplied by grain, with a tiled detail normal map. */
  terrain(): PBRMaterial {
    const hit = this.cache.get('terrain');
    if (hit) return hit;
    const m = new PBRMaterial('terrain', this.scene);
    m.metallic = 0;
    m.roughness = 0.95;
    m.environmentIntensity = 0;
    m.directIntensity = 1.0;
    m.albedoColor = Color3.White();
    const g = this.noiseTexture(256, 4, 0.78, 1, 'terrainGrain');
    g.uScale = g.vScale = 14;
    m.albedoTexture = g;
    const b = this.normalFromNoise(256, 'terrainBump');
    b.uScale = b.vScale = 40;
    b.level = 0.6;
    m.bumpTexture = b;
    this.cache.set('terrain', m);
    return m;
  }

  /** A painted wooden sign as a texture. */
  sign(text: string, w = 512, h = 128): PBRMaterial {
    const key = `sign:${text}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const t = new DynamicTexture(key, { width: w, height: h }, this.scene, true);
    const g = t.getContext() as CanvasRenderingContext2D;
    g.fillStyle = '#5a3a20';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(0,0,0,${0.08 + (i % 2) * 0.06})`; g.fillRect(0, (i * h) / 6, w, 2); }
    g.strokeStyle = '#2b1d10'; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#efe0bd';
    g.font = `bold ${Math.floor(h * 0.5)}px Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4, w - 30);
    t.update();
    const m = new PBRMaterial(key, this.scene);
    m.albedoTexture = t;
    m.metallic = 0; m.roughness = 0.85; m.environmentIntensity = 0; m.directIntensity = 1.0;
    this.cache.set(key, m);
    return m;
  }
}

interface MatSpec { color: string; rough?: number; metal?: number; tex?: 'grain' | 'wood'; bump?: number; emissive?: string; alpha?: number; vertex?: boolean; twoSided?: boolean }

const MAT: Record<string, MatSpec> = {
  default: { color: '#9a8a70' },
  rock: { color: '#a07a5a', tex: 'grain', bump: 0.8 },
  rockRed: { color: '#a5563a', tex: 'grain', bump: 0.8 },
  rockBlack: { color: '#3d3734', tex: 'grain', bump: 0.8, rough: 0.8 },
  rockWhite: { color: '#d8cfbd', tex: 'grain', bump: 0.8 },
  rockVertex: { color: '#ffffff', tex: 'grain', bump: 0.7, vertex: true },
  quartz: { color: '#efe8dc', rough: 0.35, tex: 'grain' },
  quartzRose: { color: '#e8b8b0', rough: 0.3, tex: 'grain', emissive: '#2a1010' },
  gold: { color: '#e8b830', metal: 1, rough: 0.3, emissive: '#3a2a00' },
  rust: { color: '#9a4a22', tex: 'grain' },
  gravel: { color: '#6f6658', tex: 'grain', bump: 1 },
  sand: { color: '#d2b084', tex: 'grain' },
  wood: { color: '#8a6440', tex: 'wood' },
  woodDark: { color: '#5a3c24', tex: 'wood' },
  woodGrey: { color: '#8f8578', tex: 'wood' },
  plank: { color: '#a47a4c', tex: 'wood' },
  adobe: { color: '#b88a62', tex: 'grain', bump: 0.6 },
  tin: { color: '#8a8e90', metal: 0.7, rough: 0.5 },
  rustTin: { color: '#8a5a3a', metal: 0.4, rough: 0.7 },
  canvas: { color: '#d8ccb0', tex: 'grain', twoSided: true },
  cactus: { color: '#5a7a3e', tex: 'grain', bump: 0.5 },
  leafDesert: { color: '#7a8a4a', tex: 'grain' },
  leafGreen: { color: '#4f7a32', tex: 'grain' },
  bark: { color: '#5e4a38', tex: 'grain', bump: 0.6 },
  ocotillo: { color: '#4e4a36' },
  dryGrass: { color: '#c4a868', twoSided: true },
  water: { color: '#2f5560', rough: 0.05, alpha: 0.78 },
  black: { color: '#1a1410' },
  fire: { color: '#ff9a30', emissive: '#ff7a20' },
  glass: { color: '#ffe8a0', emissive: '#ffcc66' },
  paper: { color: '#efe0bd', emissive: '#302818' },
  cloth: { color: '#8a3a2a', tex: 'grain', twoSided: true },
  snake: { color: '#8a7350', tex: 'grain' },
  bone: { color: '#e0d6c0' },
  mark: { color: '#2a1d14' },
  bat: { color: '#2a2220' },
};

/**
 * Seamlessly tiling fractal noise in [0, 1]: lattice values wrap with the texture size,
 * so the left/right and top/bottom edges match exactly.
 */
function tileableField(size: number, cells: number, seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1, norm = 0;
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let oct = 0; oct < 5; oct++) {
    const n = Math.max(2, Math.round(cells * 2 ** oct));
    const lat = new Float32Array(n * n).map(() => rnd());
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * n, fy = (y / size) * n;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const v = (i: number, j: number) => lat[((j % n) * n) + (i % n)];
        const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * sx;
        const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    norm += amp;
    amp *= 0.5;
  }
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < out.length; i++) { out[i] /= norm; lo = Math.min(lo, out[i]); hi = Math.max(hi, out[i]); }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo || 1);
  return out;
}
