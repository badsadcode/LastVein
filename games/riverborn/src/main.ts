// Riverborn M1: the title screen appears at once; the engine and the river load on "Begin".

import './ui/style.css';
import type { AbstractEngine } from '@babylonjs/core';
import { RiverAudio } from './audio';
import { loadSettings, saveSettings } from './settings';
import { h, uiRoot } from './ui/dom';

const settings = loadSettings();
const audio = new RiverAudio();
audio.setVolume(settings.volume);
const canvas = document.getElementById('game') as HTMLCanvasElement;
// Start fetching the heavy modules while the player reads the title.
const gameModule = import('./game');
const engineModule = import('../../../shared/engine');

const FORCE_WEBGL = 'riverborn.forceWebGL';
const AUTO_BEGIN = 'riverborn.autoBegin';

let engine: { engine: AbstractEngine; backend: string } | null = null;
let game: import('./game').Game | null = null;

// Start fetching the rainforest models while the title is up (the game's loader then hits the cache).
void fetch('./assets/vegetation.glb').catch(() => undefined);

function title() {
  const root = uiRoot();
  root.innerHTML = '';
  const seedInput = h('input', { type: 'text', inputmode: 'numeric', value: String(settings.seed), 'aria-label': 'River number' });
  root.appendChild(h('div', { class: 'title-screen' },
    h('div', { class: 'title-block' },
      h('h1', null, 'RIVERBORN'),
      h('p', { class: 'tag' }, 'The river is the only road.'),
      h('p', { class: 'proto' }, 'M1 prototype · the full loop: river, forest, raft'),
    ),
    h('div', { class: 'title-buttons' },
      h('button', { onclick: () => begin(seedFrom(seedInput.value)) }, 'Begin'),
      h('div', { class: 'seed' }, 'River #', seedInput),
      h('p', { class: 'brief' },
        'Elder Nkasa needs roof beams for the meeting house. Paddle Kito upriver to the forest landing, fell great hardwoods, ',
        'roll the logs down to the water, lash a raft and ride the current home. Read the water: the current is gentlest on the inside of the bends.'),
    ),
    h('a', { class: 'back', href: '../../' }, '← All games'),
    h('div', { class: 'foot' }, 'An original game by Bad Ideas Works · a fictional river in a lush African valley, around 1900'),
  ));
}

function seedFrom(v: string): number {
  const n = Number(v.trim());
  if (v.trim() && Number.isFinite(n)) return n >>> 0;
  let x = 0;
  for (const ch of v) x = (Math.imul(x, 31) + ch.charCodeAt(0)) >>> 0;
  return x || 1900;
}

async function begin(seed: number) {
  audio.start(); // inside the click: browsers only allow sound after a gesture
  settings.seed = seed;
  saveSettings(settings);
  const root = uiRoot();
  root.innerHTML = '';
  root.appendChild(h('div', { class: 'loading' }, 'The river is waking…'));
  await new Promise((r) => setTimeout(r, 30)); // let the loading text paint
  try {
    if (!engine) {
      const { createEngine } = await engineModule;
      const forced = sessionStorage.getItem(FORCE_WEBGL) === '1';
      engine = await createEngine(canvas, forced ? 'webgl' : settings.renderer, 'Riverborn');
      window.addEventListener('resize', () => engine?.engine.resize());
      if (engine.backend === 'WebGPU') guardWebGPU(engine.engine, seed);
    }
    const { Game } = await gameModule;
    game?.dispose();
    game = new Game(engine.engine, canvas, engine.backend, settings, audio, {
      quit: () => { game?.dispose(); game = null; location.href = '../../'; },
      restart: (newRiver) => {
        if (newRiver) settings.seed = (Math.random() * 1e6) >>> 0;
        void begin(settings.seed);
      },
      settingsChanged: (s) => saveSettings(s),
    });
    await game.ready;
    (window as unknown as { __rb: unknown }).__rb = game;
    canvas.focus();
  } catch (e) {
    console.error(e);
    root.innerHTML = '';
    root.appendChild(h('div', { class: 'loading' }, `Sorry — the river would not start: ${(e as Error).message}`));
  }
}

/**
 * Some drivers lose the WebGPU device over and over (Babylon restores it, then it is lost again).
 * If that happens twice in quick succession, reload once on WebGL for this tab and carry on.
 */
function guardWebGPU(e: AbstractEngine, seed: number) {
  let last = -Infinity;
  e.onContextLostObservable.add(() => {
    const now = performance.now();
    if (now - last < 20000) {
      console.warn('[Riverborn] WebGPU keeps losing its device; switching to WebGL.');
      sessionStorage.setItem(FORCE_WEBGL, '1');
      sessionStorage.setItem(AUTO_BEGIN, String(seed));
      location.reload();
    }
    last = now;
  });
}

const auto = sessionStorage.getItem(AUTO_BEGIN);
if (auto !== null) {
  sessionStorage.removeItem(AUTO_BEGIN);
  // Sound needs a click, so it starts with the first one.
  window.addEventListener('pointerdown', () => audio.start(), { once: true });
  void begin(Number(auto));
} else title();
