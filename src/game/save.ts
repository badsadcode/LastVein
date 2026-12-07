// Local saves (localStorage) plus JSON export/import.

import { ITEMS } from '../content/items';
import { LOCATION_BY_ID } from '../content/locations';
import { SAVE_VERSION, type GameState } from './state';

const KEY = 'lostvein.save.v1';
const SETTINGS_KEY = 'lostvein.settings.v1';

export function saveLocal(s: GameState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export function hasLocalSave(): boolean {
  try { return !!localStorage.getItem(KEY); } catch { return false; }
}

export function loadLocal(): GameState | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseSave(raw) : null;
  } catch {
    return null;
  }
}

export function deleteLocal(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}

/** Validate and normalise a save; throws a readable error for bad input. */
export function parseSave(json: string): GameState {
  let data: any;
  try { data = JSON.parse(json); } catch { throw new Error('That file is not valid JSON.'); }
  if (!data || typeof data !== 'object') throw new Error('That file is not a Lost Vein save.');
  if (data.version !== SAVE_VERSION) throw new Error(`Unsupported save version: ${data.version}.`);
  for (const k of ['seed', 'day', 'hour', 'money', 'health'] as const) {
    if (typeof data[k] !== 'number' || !Number.isFinite(data[k])) throw new Error(`Save is missing "${k}".`);
  }
  if (!LOCATION_BY_ID[data.locationId]) throw new Error('Save refers to an unknown location.');
  if (typeof data.inventory !== 'object') throw new Error('Save has no inventory.');
  for (const id of Object.keys(data.inventory)) if (!ITEMS[id]) delete data.inventory[id];
  return data as GameState;
}

export function exportSave(s: GameState): void {
  const blob = new Blob([JSON.stringify(s, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `lost-vein-day${s.day}-seed${s.seed}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function importSaveFile(): Promise<GameState> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return reject(new Error('No file chosen.'));
      try { resolve(parseSave(await f.text())); } catch (e) { reject(e); }
    };
    input.click();
  });
}

// ---------- Settings ----------

export interface Settings {
  quality: 'low' | 'high';
  volume: number; // 0..1
  music: number; // 0..1
  mouseSensitivity: number; // 0.5..2
  invertY: boolean;
  renderer: 'auto' | 'webgl';
  textScale: number; // 0.9..1.3
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'low', volume: 0.8, music: 0.5, mouseSensitivity: 1, invertY: false, renderer: 'auto', textScale: 1,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
