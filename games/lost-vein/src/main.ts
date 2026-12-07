// Entry point: the main menu appears immediately; the 3D engine loads in the background.

import './ui/style.css';
import { sound } from './audio/sound';
import { hasLocalSave, importSaveFile, loadLocal, loadSettings, saveSettings, type Settings } from './game/save';
import { newGame, type GameState } from './game/state';
import { findArt, h, messageBox, openModal, uiRoot } from './ui/dom';

const settings: Settings = loadSettings();
document.documentElement.style.setProperty('--scale', String(settings.textScale));

// Start fetching the heavy modules right away so "New Adventure" feels instant.
const appModule = import('./app');
const engineModule = import('../../../shared/engine');

let game: { dispose(): void } | null = null;

function mesaSvg(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 200');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('class', 'mesas');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M0 200 L0 150 L80 150 L95 110 L230 110 L250 150 L400 155 L430 70 L445 20 L460 70 L480 150 L620 150 L640 90 L780 90 L800 150 L1000 150 L1000 200 Z');
  p.setAttribute('fill', '#3a2416');
  svg.appendChild(p);
  // A saguaro.
  const s = document.createElementNS(ns, 'path');
  s.setAttribute('d', 'M870 150 L870 95 Q870 88 876 88 Q882 88 882 95 L882 150 Z M870 120 L858 120 L858 104 Q858 99 862 99 Q866 99 866 104 L866 114 L870 114 Z M882 112 L892 112 L892 100 Q892 95 896 95 Q900 95 900 100 L900 118 L882 118 Z');
  s.setAttribute('fill', '#2a1a10');
  svg.appendChild(s);
  return svg;
}

function showMenu() {
  const root = uiRoot();
  root.innerHTML = '';
  const seedInput = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'random', 'aria-label': 'Adventure seed' });
  const canContinue = hasLocalSave();
  const menu = h('div', { class: 'menu-screen' },
    mesaSvg(),
    h('div', { class: 'menu-title' }, h('h1', null, 'THE LOST VEIN'), h('p', null, 'Somewhere beneath the Arizona dust, a fortune awaits.')),
    h('div', { class: 'menu-buttons' },
      h('button', { onclick: () => begin(newGame(seedValue(seedInput.value))) }, 'New Adventure'),
      h('button', { disabled: !canContinue, onclick: () => { const s = loadLocal(); if (s) begin(s); else messageBox('No save', 'That save could not be read.'); } }, 'Continue'),
      h('button', { onclick: async () => { try { begin(await importSaveFile()); } catch (e) { messageBox('Import failed', (e as Error).message); } } }, 'Load Save File'),
      h('button', { onclick: menuSettings }, 'Settings'),
      h('div', { class: 'menu-seed' }, 'Seed', seedInput),
    ),
    h('a', { class: 'menu-back', href: '../../' }, '← All games'),
    h('div', { class: 'menu-foot' }, 'An original frontier prospecting adventure · Bad Ideas Works · 1896, Tinaja District, Arizona Territory (fictional)'),
  );
  root.appendChild(menu);
  applyTitleArt(menu);
}

/** Use optional title art (assets/title/background, assets/title/logo) when the files exist. */
function applyTitleArt(menu: HTMLElement) {
  void findArt('title/background').then((url) => {
    if (!url) return;
    menu.style.backgroundImage = `url("${url}")`;
    menu.classList.add('has-art');
  });
  // The logo needs transparency, so JPEG is not accepted.
  void findArt('title/logo', ['webp', 'png']).then((url) => {
    if (!url) return;
    const h1 = menu.querySelector('.menu-title h1');
    if (!h1) return;
    h1.replaceChildren(h('img', { class: 'menu-logo', src: url, alt: 'The Lost Vein', draggable: false }));
  });
}

function seedValue(v: string): number {
  const t = v.trim();
  if (!t) return (Math.random() * 2 ** 31) >>> 0;
  const n = Number(t);
  if (Number.isFinite(n)) return n >>> 0;
  let x = 0;
  for (const ch of t) x = (Math.imul(x, 31) + ch.charCodeAt(0)) >>> 0;
  return x;
}

function menuSettings() {
  const row = (label: string, input: HTMLElement) => h('label', { class: 'row', style: { justifyContent: 'space-between', margin: '0.4em 0' } }, h('span', null, label), input);
  openModal(h('div', { style: { minWidth: 'min(86vw, 420px)' } },
    h('h2', null, 'Settings'),
    row('Graphics quality', h('select', { onchange: (e: Event) => { settings.quality = (e.target as HTMLSelectElement).value as any; saveSettings(settings); } },
      h('option', { value: 'low', selected: settings.quality === 'low' }, 'Low (integrated graphics)'),
      h('option', { value: 'high', selected: settings.quality === 'high' }, 'High'))),
    row('Renderer', h('select', { onchange: (e: Event) => { settings.renderer = (e.target as HTMLSelectElement).value as any; saveSettings(settings); } },
      h('option', { value: 'auto', selected: settings.renderer === 'auto' }, 'WebGPU if available'),
      h('option', { value: 'webgl', selected: settings.renderer === 'webgl' }, 'WebGL2 only'))),
    row('Invert vertical look', h('input', { type: 'checkbox', checked: settings.invertY, onchange: (e: Event) => { settings.invertY = (e.target as HTMLInputElement).checked; saveSettings(settings); } })),
    row('Sound volume', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: settings.volume, oninput: (e: Event) => { settings.volume = +(e.target as HTMLInputElement).value; saveSettings(settings); } })),
    row('Music volume', h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: settings.music, oninput: (e: Event) => { settings.music = +(e.target as HTMLInputElement).value; saveSettings(settings); } })),
    row('Text size', h('input', { type: 'range', min: 0.85, max: 1.35, step: 0.05, value: settings.textScale, oninput: (e: Event) => { settings.textScale = +(e.target as HTMLInputElement).value; document.documentElement.style.setProperty('--scale', String(settings.textScale)); saveSettings(settings); } })),
  ), { title: 'Settings' });
}

async function begin(state: GameState) {
  sound.init(); // user gesture: audio may start
  sound.setVolume(settings.volume, settings.music);
  const root = uiRoot();
  root.innerHTML = '';
  const loading = h('div', { class: 'loading' }, 'Saddling the mule...');
  root.appendChild(loading);
  try {
    const [{ Game }, { createEngine }] = await Promise.all([appModule, engineModule]);
    const canvas = document.getElementById('game') as HTMLCanvasElement;
    const info = await createEngine(canvas, settings.renderer, 'LostVein');
    console.info(`[LostVein] renderer: ${info.backend}`);
    const g = new Game(info, settings, () => { game = null; showMenu(); });
    game = g;
    await g.start(state);
    loading.remove();
    canvas.focus();
  } catch (e) {
    console.error(e);
    loading.remove();
    await messageBox('Could not start', `Your browser could not start the 3D renderer (${(e as Error).message}). Try enabling hardware acceleration, or another browser.`);
    showMenu();
  }
}

document.addEventListener('visibilitychange', () => sound.suspend(document.hidden));
showMenu();
void game;
