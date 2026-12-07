// The Bad Ideas Works game shelf: a tiny page (no 3D engine) linking to each game.

import './style.css';
import { GAMES, type GameEntry } from './games';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** A painted SVG scene for games that have no cover art yet. */
function jungleRiver(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 640 360');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  svg.innerHTML = `
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#f2c27a"/><stop offset="0.55" stop-color="#e59b5a"/><stop offset="1" stop-color="#9fb58a"/>
      </linearGradient>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#c8a868"/><stop offset="1" stop-color="#5f6b3c"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#sky)"/>
    <circle cx="470" cy="120" r="34" fill="#fff1c9" opacity="0.9"/>
    <path d="M0 175 L70 140 L120 158 L190 110 L250 150 L320 122 L390 160 L460 128 L540 150 L640 118 L640 200 L0 200 Z" fill="#8aa4a8" opacity="0.75"/>
    <path d="M0 205 Q160 180 320 200 T640 190 L640 240 L0 240 Z" fill="#3f6b34"/>
    <path d="M300 200 Q360 230 300 260 Q230 300 330 360 L470 360 Q380 300 430 262 Q480 228 360 200 Z" fill="url(#water)"/>
    <path d="M0 215 Q40 170 80 210 Q110 160 150 205 Q190 165 230 212 Q260 190 300 215 L300 360 L0 360 Z" fill="#2f5a2a"/>
    <path d="M0 260 Q50 220 100 262 Q140 225 190 268 Q230 240 260 280 L300 360 L0 360 Z" fill="#244a22"/>
    <path d="M640 212 Q600 165 560 208 Q520 170 480 210 Q450 185 420 214 L430 360 L640 360 Z" fill="#2f5a2a"/>
    <path d="M640 255 Q590 222 545 262 Q505 230 470 270 L470 360 L640 360 Z" fill="#1f4220"/>
    <path d="M60 360 L64 200 M64 205 Q40 190 22 200 M64 205 Q88 186 108 196 M64 205 Q50 180 44 166 M64 205 Q78 182 92 172" stroke="#1a3418" stroke-width="5" fill="none"/>
    <path d="M352 292 L420 292 L414 300 L358 300 Z" fill="#5a3a20"/>
    <path d="M372 292 L380 270 M380 270 L392 292" stroke="#3a2410" stroke-width="3" fill="none"/>
  `;
  return svg;
}

function card(g: GameEntry): HTMLElement {
  const playable = !!g.href;
  const c = el(playable ? 'a' : 'div', `card${playable ? ' playable' : ''}`) as HTMLElement;
  if (playable) (c as HTMLAnchorElement).href = g.href!;
  const cover = el('div', 'cover');
  if (g.art) {
    cover.style.backgroundImage = `url("${g.art.background}")`;
    if (g.art.logo) {
      const logo = el('img', 'logo');
      logo.src = g.art.logo;
      logo.alt = g.title;
      cover.appendChild(logo);
    }
  } else if (g.paint === 'jungle-river') {
    cover.appendChild(jungleRiver());
    cover.appendChild(el('div', 'cover-title', g.title));
  }
  if (g.status) cover.appendChild(el('span', 'badge', g.status));
  c.appendChild(cover);
  const body = el('div', 'body');
  body.appendChild(el('h2', '', g.title));
  body.appendChild(el('p', 'tagline', g.tagline));
  body.appendChild(el('p', 'blurb', g.blurb));
  const actions = el('div', 'actions');
  if (playable) actions.appendChild(el('span', 'play', 'Play ▸'));
  if (g.extra) {
    const a = el('a', 'extra', g.extra.label);
    a.href = g.extra.href;
    a.target = '_blank';
    a.rel = 'noopener';
    actions.appendChild(a);
  }
  body.appendChild(actions);
  c.appendChild(body);
  return c;
}

const root = document.getElementById('app')!;
const header = el('header');
header.appendChild(el('h1', '', 'Bad Ideas Works'));
header.appendChild(el('p', 'motto', 'Where bad ideas receive suspiciously serious engineering.'));
root.appendChild(header);
const shelf = el('main', 'shelf');
for (const g of GAMES) shelf.appendChild(card(g));
root.appendChild(shelf);
const foot = el('footer', '', 'Original games that run in your browser. No install, no account. Saves stay on your computer.');
root.appendChild(foot);
