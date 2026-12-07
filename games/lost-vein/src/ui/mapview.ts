// The regional travel map, drawn on a canvas in an old survey style.

import { fbm, makeNoise2D } from '../../../../shared/rng';
import { LOCATIONS, LOCATION_BY_ID, RIVERS, ROUTES, type LocationDef } from '../content/locations';
import type { GameState } from '../game/state';
import type { Mystery } from '../game/mystery';
import { PLANT_TEXT, ROCK_TEXT } from '../game/mystery';

export const MAP_W = 42, MAP_H = 32, SCALE = 20;

let terrainCache: HTMLCanvasElement | null = null;

/** Parchment, hill shading and contour hatching (static). */
function terrainLayer(): HTMLCanvasElement {
  if (terrainCache) return terrainCache;
  const c = document.createElement('canvas');
  c.width = MAP_W * SCALE;
  c.height = MAP_H * SCALE;
  const g = c.getContext('2d')!;
  const img = g.createImageData(c.width, c.height);
  const n = makeNoise2D(1896);
  const elev = (x: number, y: number) => {
    // Mountains rise to the north-east; mesas and buttes add bumps.
    const base = (x / MAP_W) * 0.7 + (1 - y / MAP_H) * 0.25 + fbm(n, x / 6, y / 6, 4) * 0.5;
    const bump = (cx: number, cy: number, r: number, hgt: number) => hgt * Math.max(0, 1 - Math.hypot(x - cx, y - cy) / r);
    return base + bump(30, 25, 4, 0.5) + bump(31, 14, 2, 0.6) + bump(36, 21, 3, 0.4) + bump(39, 9, 6, 0.4);
  };
  for (let py = 0; py < c.height; py++)
    for (let px = 0; px < c.width; px++) {
      const x = px / SCALE, y = py / SCALE;
      const e = elev(x, y);
      const ex = elev(x + 0.1, y) - e, ey = elev(x, y + 0.1) - e;
      const shade = Math.max(-1, Math.min(1, (-ex + -ey) * 12));
      const grain = fbm(n, px / 3, py / 3, 2) * 14;
      const band = Math.abs(((e * 9) % 1) - 0.5) < 0.04 ? -28 : 0;
      const i = (py * c.width + px) * 4;
      img.data[i] = 232 + shade * 14 + grain + band * 0.6;
      img.data[i + 1] = 212 + shade * 12 + grain + band * 0.8;
      img.data[i + 2] = 165 + shade * 8 + grain + band;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  // Stains and a border.
  g.strokeStyle = '#6b4226';
  g.lineWidth = 6;
  g.strokeRect(3, 3, c.width - 6, c.height - 6);
  g.lineWidth = 1.5;
  g.strokeRect(12, 12, c.width - 24, c.height - 24);
  terrainCache = c;
  return c;
}

const KIND_GLYPH: Record<LocationDef['kind'], string> = {
  town: '⌂', river: '≈', wash: '∴', spring: '◉', canyon: '⋀', landmark: '▲', mesa: '▬', ruin: '⌧', camp: '△', mine: '⚒', cave: '◗', flats: '✱', candidate: '?',
};

export interface MapDrawOpts {
  selected: string | null;
  hover: string | null;
  path: string[] | null;
  traveller?: { x: number; y: number } | null;
}

export function drawMap(cv: HTMLCanvasElement, s: GameState, m: Mystery, o: MapDrawOpts) {
  const g = cv.getContext('2d')!;
  g.drawImage(terrainLayer(), 0, 0);
  const P = (x: number, y: number) => [x * SCALE, y * SCALE] as const;
  // Rivers.
  for (const r of RIVERS) {
    g.strokeStyle = '#3f6f88';
    g.lineWidth = r.name === 'Cinder River' ? 5 : 3;
    g.beginPath();
    r.points.forEach(([x, y], i) => (i ? g.lineTo(...P(x, y)) : g.moveTo(...P(x, y))));
    g.stroke();
    const [lx, ly] = r.points[r.label ?? Math.floor(r.points.length / 2)];
    g.fillStyle = '#2f5a78';
    g.font = 'italic 13px Georgia';
    g.fillText(r.name, lx * SCALE - 30, ly * SCALE - 8);
  }
  // Routes between known places.
  for (const rt of ROUTES) {
    if (!s.known[rt.a] || !s.known[rt.b]) continue;
    const a = LOCATION_BY_ID[rt.a], b = LOCATION_BY_ID[rt.b];
    g.strokeStyle = rt.kind === 'road' ? '#5a3a20' : rt.kind === 'wash' ? '#9a7a4a' : '#6b4a2a';
    g.lineWidth = rt.kind === 'road' ? 3.5 : rt.kind === 'rough' ? 1.5 : 2.2;
    g.setLineDash(rt.kind === 'road' ? [] : rt.kind === 'trail' ? [8, 5] : rt.kind === 'wash' ? [2, 5] : [4, 6]);
    g.beginPath(); g.moveTo(...P(a.x, a.y)); g.lineTo(...P(b.x, b.y)); g.stroke();
  }
  g.setLineDash([]);
  // Planned path.
  if (o.path && o.path.length > 1) {
    g.strokeStyle = '#9c2f1f';
    g.lineWidth = 4;
    g.setLineDash([10, 6]);
    g.beginPath();
    o.path.forEach((id, i) => { const l = LOCATION_BY_ID[id]; if (i) g.lineTo(...P(l.x, l.y)); else g.moveTo(...P(l.x, l.y)); });
    g.stroke();
    g.setLineDash([]);
  }
  // Locations.
  for (const l of LOCATIONS) {
    if (!s.known[l.id]) continue;
    const [x, y] = P(l.x, l.y);
    const here = s.locationId === l.id;
    const sel = o.selected === l.id || o.hover === l.id;
    const visited = (s.visits[l.id] ?? 0) > 0;
    g.beginPath();
    g.arc(x, y, here ? 13 : 11, 0, Math.PI * 2);
    g.fillStyle = here ? '#c9a14a' : l.kind === 'candidate' ? markColour(s.marks[l.id]) : visited ? '#efe0bd' : '#e4cf9f';
    g.fill();
    g.lineWidth = sel ? 4 : 2;
    g.strokeStyle = sel ? '#9c2f1f' : '#2b1d10';
    g.stroke();
    g.fillStyle = '#2b1d10';
    g.font = 'bold 14px Georgia';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(l.kind === 'candidate' ? l.id.slice(-1).toUpperCase() : KIND_GLYPH[l.kind], x, y + 1);
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    const name = l.kind === 'candidate' ? `Canyon ${l.id.slice(-1).toUpperCase()}` : l.name;
    g.font = `${here ? 'bold ' : ''}13px Georgia`;
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(239,224,189,0.85)';
    g.strokeText(name, x + 14, y - 8);
    g.fillText(name, x + 14, y - 8);
    if (l.kind === 'candidate' && s.collected['page:1']) {
      const c = m.candidates.find((cc) => cc.id === l.id)!;
      g.font = 'italic 11px Georgia';
      const t = `${ROCK_TEXT[c.rock]}, ${PLANT_TEXT[c.plant]}`;
      g.strokeText(t, x + 14, y + 7);
      g.fillText(t, x + 14, y + 7);
      if (s.marks[l.id] === 'ruled_out') {
        g.strokeStyle = '#9c2f1f'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(x - 10, y - 10); g.lineTo(x + 10, y + 10); g.moveTo(x + 10, y - 10); g.lineTo(x - 10, y + 10); g.stroke();
      }
    }
  }
  if (o.traveller) {
    const [x, y] = P(o.traveller.x, o.traveller.y);
    g.beginPath(); g.arc(x, y, 7, 0, Math.PI * 2); g.fillStyle = '#9c2f1f'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
  }
  // Compass rose and scale.
  const cx = cv.width - 60, cy = cv.height - 70;
  g.strokeStyle = '#2b1d10'; g.fillStyle = '#2b1d10'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(cx, cy - 34); g.lineTo(cx + 8, cy); g.lineTo(cx, cy + 34); g.lineTo(cx - 8, cy); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(cx, cy - 34); g.lineTo(cx + 8, cy); g.lineTo(cx - 8, cy); g.closePath(); g.fill();
  g.font = 'bold 16px Georgia'; g.textAlign = 'center'; g.fillText('N', cx, cy - 40); g.textAlign = 'left';
  g.fillRect(30, cv.height - 34, 5 * SCALE, 3);
  g.font = '12px Georgia'; g.fillText('5 miles', 30, cv.height - 40);
  g.font = 'bold 22px Georgia';
  g.fillText('TINAJA DISTRICT', 30, 44);
  g.font = 'italic 13px Georgia';
  g.fillText('Arizona Territory · compiled from the 1889 survey and your own notes', 30, 62);
}

function markColour(mk: string | undefined) {
  return mk === 'suspect' ? '#e8b830' : mk === 'ruled_out' ? '#b9a88a' : '#f3e3c3';
}

/** Find the known location under a canvas point. */
export function hitTest(s: GameState, px: number, py: number): string | null {
  let best: string | null = null, bd = 18;
  for (const l of LOCATIONS) {
    if (!s.known[l.id]) continue;
    const d = Math.hypot(l.x * SCALE - px, l.y * SCALE - py);
    if (d < bd) { bd = d; best = l.id; }
  }
  return best;
}
