// Tiny DOM helpers: no framework, just functions that return elements.

type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, any>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') (el as any)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: Node, children: Child[]) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
}

export const uiRoot = () => document.getElementById('ui')!;

export function clear(el: HTMLElement) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

// ---------- Modals ----------

export interface Modal {
  el: HTMLElement;
  close: () => void;
  onClose?: () => void;
}

const stack: Modal[] = [];

export function modalOpen(): boolean {
  return stack.length > 0;
}

/** Open a panel in a dimmed overlay. Esc or the close button closes it (unless locked). */
export function openModal(content: HTMLElement, opts: { wide?: boolean; locked?: boolean; onClose?: () => void; title?: string } = {}): Modal {
  const panel = h('div', { class: `panel${opts.wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title ?? 'Dialog' });
  const overlay = h('div', { class: 'overlay' }, panel);
  const modal: Modal = {
    el: panel,
    close: () => {
      const i = stack.indexOf(modal);
      if (i >= 0) stack.splice(i, 1);
      overlay.remove();
      modal.onClose?.();
    },
    onClose: opts.onClose,
  };
  if (!opts.locked) panel.appendChild(h('button', { class: 'close small ghost', onclick: () => modal.close(), 'aria-label': 'Close' }, '✕'));
  panel.appendChild(content);
  (overlay as any)._modal = modal;
  (modal as any).locked = !!opts.locked;
  uiRoot().appendChild(overlay);
  stack.push(modal);
  setTimeout(() => (panel.querySelector('button:not(.close), input, select') as HTMLElement | null)?.focus(), 30);
  return modal;
}

/** Close the top-most modal if allowed. Returns true if one was closed. */
export function closeTopModal(): boolean {
  const top = stack[stack.length - 1];
  if (!top || (top as any).locked) return false;
  top.close();
  return true;
}

export function closeAllModals() {
  while (stack.length) stack[stack.length - 1].close();
}

/** Simple message box with buttons. Resolves with the index of the chosen button. */
export function messageBox(title: string, body: string | Node, buttons: string[] = ['OK'], opts: { locked?: boolean } = {}): Promise<number> {
  return new Promise((resolve) => {
    let chosen = -1;
    const content = h('div', null,
      h('h2', null, title),
      typeof body === 'string' ? body.split('\n\n').map((p) => h('p', null, p)) : body,
      h('div', { class: 'row end' }, buttons.map((b, i) => h('button', { onclick: () => { chosen = i; m.close(); } }, b))),
    );
    const m = openModal(content, { locked: opts.locked, title, onClose: () => resolve(chosen < 0 ? buttons.length - 1 : chosen) });
  });
}

// ---------- Toasts ----------

let toastBox: HTMLElement | null = null;

export function toast(text: string, kind: '' | 'warn' | 'good' = '', ms = 5000) {
  if (!toastBox || !toastBox.isConnected) {
    toastBox = h('div', { class: 'toasts', 'aria-live': 'polite' });
    uiRoot().appendChild(toastBox);
  }
  const t = h('div', { class: `toast ${kind}` }, text);
  toastBox.appendChild(t);
  while (toastBox.children.length > 5) toastBox.firstChild!.remove();
  setTimeout(() => t.remove(), ms + text.length * 25);
}

export const money = (n: number) => `$${n.toFixed(2)}`;

// ---------- Item icons (painted on canvas, cached as data URLs) ----------

const iconCache = new Map<string, string>();

export function icon(name: string, size = 32): HTMLImageElement {
  const img = h('img', { class: 'icon', alt: '', width: size, height: size, draggable: false });
  img.src = iconURL(name);
  return img;
}

export function iconURL(name: string): string {
  const hit = iconCache.get(name);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  paintIcon(g, name);
  const url = c.toDataURL();
  iconCache.set(name, url);
  return url;
}

function circle(g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke?: string) {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 3; g.stroke(); }
}

function poly(g: CanvasRenderingContext2D, pts: number[], fill: string, stroke = '#2b1d10') {
  g.beginPath(); g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.lineWidth = 3; g.stroke();
}

function line(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, w = 5) {
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.strokeStyle = color; g.lineWidth = w; g.stroke();
}

function paintIcon(g: CanvasRenderingContext2D, name: string) {
  const ink = '#2b1d10';
  switch (name) {
    case 'ration': poly(g, [14, 24, 50, 24, 46, 54, 18, 54], '#a86a3a'); line(g, 14, 32, 50, 32, '#e8d29a', 4); circle(g, 32, 18, 8, '#c9a14a', ink); break;
    case 'water': case 'canteen': circle(g, 32, 36, 20, '#7d8a6a', ink); poly(g, [28, 8, 36, 8, 36, 18, 28, 18], '#b9b9b9'); line(g, 18, 30, 46, 30, '#4a2e1a', 4); break;
    case 'barrel': poly(g, [16, 12, 48, 12, 52, 32, 48, 52, 16, 52, 12, 32], '#8a5a2e'); line(g, 13, 24, 51, 24, '#555', 4); line(g, 13, 42, 51, 42, '#555', 4); break;
    case 'feed': poly(g, [16, 18, 48, 18, 52, 56, 12, 56], '#d8c08a'); line(g, 22, 18, 42, 18, '#a8823a', 6); g.fillStyle = ink; g.font = 'bold 16px serif'; g.fillText('OATS', 14, 44); break;
    case 'oil': poly(g, [20, 22, 44, 22, 44, 56, 20, 56], '#5a7a3a'); poly(g, [28, 10, 36, 10, 36, 22, 28, 22], '#999'); break;
    case 'cartridge': for (let i = 0; i < 3; i++) { poly(g, [14 + i * 13, 22, 24 + i * 13, 22, 24 + i * 13, 54, 14 + i * 13, 54], '#c9a14a'); circle(g, 19 + i * 13, 18, 5, '#8a6a4a'); } break;
    case 'bandage': poly(g, [12, 20, 52, 20, 52, 50, 12, 50], '#f4f0e6'); poly(g, [28, 24, 36, 24, 36, 46, 28, 46], '#b52a1a', '#b52a1a'); poly(g, [20, 31, 44, 31, 44, 39, 20, 39], '#b52a1a', '#b52a1a'); break;
    case 'bait': circle(g, 24, 34, 9, '#d9a0a0', ink); circle(g, 40, 34, 9, '#d9a0a0', ink); break;
    case 'pan': g.beginPath(); g.ellipse(32, 36, 26, 16, 0, 0, Math.PI * 2); g.fillStyle = '#5a5a5a'; g.fill(); g.strokeStyle = ink; g.lineWidth = 3; g.stroke(); g.beginPath(); g.ellipse(32, 36, 16, 9, 0, 0, Math.PI * 2); g.fillStyle = '#3a3a3a'; g.fill(); circle(g, 30, 37, 2.5, '#f0d27a'); circle(g, 35, 35, 2, '#f0d27a'); break;
    case 'pick': line(g, 18, 54, 42, 18, '#8a5a2e', 6); g.beginPath(); g.moveTo(12, 22); g.quadraticCurveTo(40, 4, 56, 26); g.strokeStyle = '#777'; g.lineWidth = 7; g.stroke(); break;
    case 'hammer': line(g, 20, 54, 38, 22, '#8a5a2e', 6); poly(g, [26, 12, 52, 20, 48, 28, 24, 20], '#777'); break;
    case 'lantern': poly(g, [20, 18, 44, 18, 46, 52, 18, 52], '#c9a14a'); poly(g, [24, 24, 40, 24, 40, 46, 24, 46], '#ffd76a'); g.beginPath(); g.arc(32, 14, 8, Math.PI, 0); g.strokeStyle = ink; g.lineWidth = 3; g.stroke(); break;
    case 'rocker': poly(g, [10, 24, 54, 18, 54, 42, 10, 46], '#a87a4a'); g.beginPath(); g.arc(32, 50, 20, Math.PI * 0.15, Math.PI * 0.85); g.strokeStyle = '#6b4226'; g.lineWidth = 5; g.stroke(); break;
    case 'loupe': circle(g, 28, 28, 15, '#bfe3ef', ink); line(g, 39, 39, 54, 54, '#2b1d10', 7); break;
    case 'rifle': line(g, 6, 40, 58, 20, '#555', 5); poly(g, [6, 36, 22, 34, 24, 46, 8, 50], '#8a5a2e'); break;
    case 'rod': line(g, 10, 56, 54, 8, '#a87a4a', 4); g.beginPath(); g.moveTo(54, 8); g.quadraticCurveTo(60, 30, 50, 46); g.strokeStyle = '#ddd'; g.lineWidth = 1.5; g.stroke(); break;
    case 'bedroll': g.beginPath(); g.ellipse(32, 36, 24, 14, 0, 0, Math.PI * 2); g.fillStyle = '#6b8a5a'; g.fill(); g.strokeStyle = ink; g.lineWidth = 3; g.stroke(); line(g, 22, 22, 22, 50, '#4a2e1a', 4); line(g, 42, 22, 42, 50, '#4a2e1a', 4); break;
    case 'map': poly(g, [8, 14, 24, 10, 40, 14, 56, 10, 56, 50, 40, 54, 24, 50, 8, 54], '#efe0bd'); line(g, 16, 40, 30, 26, '#9c2f1f', 3); line(g, 30, 26, 46, 32, '#9c2f1f', 3); break;
    case 'dust': for (let i = 0; i < 14; i++) circle(g, 16 + ((i * 37) % 34), 20 + ((i * 23) % 28), 2.5, '#f0d27a'); break;
    case 'nugget': poly(g, [14, 34, 24, 18, 42, 16, 52, 30, 44, 48, 24, 50], '#e8b830'); circle(g, 30, 28, 4, '#fff3b0'); break;
    case 'ore': poly(g, [12, 40, 20, 18, 44, 14, 54, 36, 40, 52, 18, 52], '#ddd8cc'); circle(g, 28, 30, 3, '#e8b830'); circle(g, 40, 38, 2.5, '#e8b830'); line(g, 22, 44, 40, 22, '#b06a3a', 2); break;
    case 'richore': poly(g, [12, 40, 20, 18, 44, 14, 54, 36, 40, 52, 18, 52], '#eee4d4'); line(g, 18, 40, 46, 22, '#e8b830', 4); line(g, 24, 48, 50, 32, '#e8b830', 3); break;
    case 'specimen': poly(g, [32, 6, 46, 26, 40, 56, 24, 56, 18, 26], '#f6efe0'); line(g, 26, 22, 38, 44, '#e8b830', 4); line(g, 36, 18, 28, 48, '#f0d27a', 3); break;
    case 'silver': poly(g, [12, 40, 20, 18, 44, 14, 54, 36, 40, 52, 18, 52], '#6f747a'); circle(g, 32, 32, 6, '#b9c0c8'); break;
    case 'fish': g.beginPath(); g.ellipse(30, 32, 20, 10, 0, 0, Math.PI * 2); g.fillStyle = '#7a8a6a'; g.fill(); g.strokeStyle = ink; g.lineWidth = 3; g.stroke(); poly(g, [48, 32, 60, 22, 60, 42], '#7a8a6a'); circle(g, 20, 30, 2.5, ink); break;
    case 'meat': g.beginPath(); g.ellipse(30, 34, 18, 14, -0.4, 0, Math.PI * 2); g.fillStyle = '#b5523a'; g.fill(); g.strokeStyle = ink; g.lineWidth = 3; g.stroke(); line(g, 42, 24, 54, 12, '#eee', 6); break;
    case 'hide': poly(g, [14, 14, 50, 14, 56, 30, 50, 54, 14, 54, 8, 30], '#b08a5a'); break;
    case 'relic': circle(g, 32, 32, 18, '#b08a3a', ink); line(g, 32, 32, 32, 18, ink, 3); line(g, 32, 32, 42, 38, ink, 3); break;
    case 'heart': poly(g, [32, 4, 50, 22, 44, 58, 20, 58, 14, 22], '#e8b4b0'); line(g, 22, 22, 42, 46, '#e8b830', 4); line(g, 40, 16, 26, 50, '#f0d27a', 3); line(g, 18, 36, 46, 32, '#e8b830', 2); break;
    // UI glyphs
    case 'drink': circle(g, 32, 36, 18, '#7d8a6a', ink); break;
    case 'eat': poly(g, [14, 24, 50, 24, 46, 54, 18, 54], '#a86a3a'); break;
    case 'camp': poly(g, [8, 54, 32, 12, 56, 54], '#d8c08a'); poly(g, [28, 54, 32, 34, 36, 54], '#4a2e1a'); break;
    case 'heal': poly(g, [26, 10, 38, 10, 38, 26, 54, 26, 54, 38, 38, 38, 38, 54, 26, 54, 26, 38, 10, 38, 10, 26, 26, 26], '#b52a1a'); break;
    default: circle(g, 32, 32, 18, '#999', ink);
  }
}

// ---------- Portraits ----------

/** Optional art formats tried in order. */
const ART_EXTS = ['webp', 'png', 'jpg'];
/** Resolved URL per asset path (null = no file), so each optional image is probed once per session. */
const artCache = new Map<string, Promise<string | null>>();

/**
 * Find an optional image under assets/, given its path without extension (e.g. 'portraits/ned').
 * Resolves to its URL, or null if no file exists in any supported format.
 */
export function findArt(path: string, exts = ART_EXTS): Promise<string | null> {
  let p = artCache.get(path);
  if (!p) {
    p = (async () => {
      for (const ext of exts) {
        const url = `${import.meta.env.BASE_URL}assets/${path}.${ext}`;
        const ok = await new Promise<boolean>((res) => {
          const img = new Image();
          img.onload = () => res(true);
          img.onerror = () => res(false);
          img.src = url;
        });
        if (ok) return url;
      }
      return null;
    })();
    artCache.set(path, p);
  }
  return p;
}

/**
 * A portrait frame for a character. Shows `fallback` (a painted placeholder) until an image file
 * for `id` is found in assets/portraits; with no fallback the frame stays hidden unless a file exists.
 */
export function portrait(id: string, fallback: HTMLElement | null, cls = 'portrait'): HTMLElement {
  const box = h('div', { class: cls });
  if (fallback) box.appendChild(fallback);
  else box.style.display = 'none';
  void findArt(`portraits/${id}`).then((url) => {
    if (!url) return;
    box.innerHTML = '';
    box.appendChild(h('img', { src: url, alt: '', draggable: false }));
    box.style.display = '';
  });
  return box;
}
