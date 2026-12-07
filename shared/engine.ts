// Engine creation shared by all games: WebGPU where supported, WebGL2 fallback, never a hard failure.
// Only Babylon's built-in materials and shaders written in both WGSL and GLSL are used, so WebGPU
// never needs to download its GLSL converters from a CDN.

import { Engine, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';

export interface EngineInfo {
  engine: AbstractEngine;
  backend: 'WebGPU' | 'WebGL2' | 'WebGL1';
}

export async function createEngine(canvas: HTMLCanvasElement, prefer: 'auto' | 'webgl', tag = 'game'): Promise<EngineInfo> {
  if (prefer === 'auto' && 'gpu' in navigator) {
    try {
      const ok = await Promise.race([
        WebGPUEngine.IsSupportedAsync,
        new Promise<boolean>((r) => setTimeout(() => r(false), 2500)),
      ]);
      if (ok) {
        const engine = new WebGPUEngine(canvas, { antialias: true, stencil: true, adaptToDeviceRatio: false });
        await Promise.race([
          engine.initAsync(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('WebGPU init timeout')), 6000)),
        ]);
        return { engine, backend: 'WebGPU' };
      }
    } catch (e) {
      console.warn(`[${tag}] WebGPU unavailable, falling back to WebGL:`, e);
    }
  }
  const engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }, false);
  return { engine, backend: engine.webGLVersion >= 2 ? 'WebGL2' : 'WebGL1' };
}
