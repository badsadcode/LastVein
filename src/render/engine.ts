// Engine creation: WebGPU where supported, WebGL2 fallback, never a hard failure.

import { Engine, WebGPUEngine, type AbstractEngine } from '@babylonjs/core';

export interface EngineInfo {
  engine: AbstractEngine;
  backend: 'WebGPU' | 'WebGL2' | 'WebGL1';
}

export async function createEngine(canvas: HTMLCanvasElement, prefer: 'auto' | 'webgl'): Promise<EngineInfo> {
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
      console.warn('[LostVein] WebGPU unavailable, falling back to WebGL:', e);
    }
  }
  const engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }, false);
  return { engine, backend: engine.webGLVersion >= 2 ? 'WebGL2' : 'WebGL1' };
}
