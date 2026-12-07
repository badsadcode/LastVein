// Player settings, kept in localStorage, plus best journey times per river.

import type { Quality } from './render/world';

export interface Settings {
  quality: Quality;
  renderer: 'auto' | 'webgl';
  volume: number;
  invertLook: boolean;
  /** Timing assist: every axe stroke and lashing counts as at least "good". */
  assist: boolean;
  seed: number;
}

const KEY = 'riverborn.settings';
const BEST = 'riverborn.m0.best';

export function loadSettings(): Settings {
  const d: Settings = { quality: 'high', renderer: 'auto', volume: 0.8, invertLook: true, assist: false, seed: 1900 };
  try {
    return { ...d, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return d;
  }
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
}

export interface BestTimes { up?: number; total?: number }

export function loadBest(seed: number): BestTimes {
  try {
    return (JSON.parse(localStorage.getItem(BEST) ?? '{}') as Record<string, BestTimes>)[seed] ?? {};
  } catch {
    return {};
  }
}

export function saveBest(seed: number, b: BestTimes) {
  try {
    const all = JSON.parse(localStorage.getItem(BEST) ?? '{}') as Record<string, BestTimes>;
    all[seed] = b;
    localStorage.setItem(BEST, JSON.stringify(all));
  } catch { /* ignore */ }
}
