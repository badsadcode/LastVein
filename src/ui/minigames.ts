// Canvas minigames: gold panning, fishing, chuck-a-luck dice. Each resolves with a result.

import { sound } from '../audio/sound';
import { h, openModal } from './dom';

// ---------- Gold panning ----------

interface Grain { x: number; y: number; d: number; s: number; vx: number; vy: number; gone: boolean; kind: 'sand' | 'black' | 'gold' }

/**
 * Swirl (move the mouse side to side, or A/D) to let heavy grains settle, then hold the button
 * (or Space) to tilt the pan and wash the light sand over the lip. Tilt too hard and gold goes too.
 * Resolves with technique 0..1.15, or null if abandoned.
 */
export function panMinigame(opts: { dry: boolean; hint: string }): Promise<number | null> {
  return new Promise((resolve) => {
    const W = 560, H = 380;
    const cv = h('canvas', { width: W, height: H, 'aria-label': 'Gold pan' });
    const status = h('div', { class: 'small-text muted' }, 'Swirl to settle the heavy grains, then tilt to wash off the sand.');
    let result: number | null = null;
    const done = h('button', { onclick: () => finish() }, 'Done');
    const content = h('div', { class: 'minigame' },
      h('h2', null, opts.dry ? 'Dry washing' : 'Panning'),
      h('div', { class: 'small-text' }, opts.hint),
      cv,
      h('div', { class: 'keys small-text' },
        h('span', null, h('kbd', null, 'Mouse ↔'), ' or ', h('kbd', null, 'A'), h('kbd', null, 'D')), h('span', null, 'Swirl the pan'),
        h('span', null, h('kbd', null, 'Hold click'), ' or ', h('kbd', null, 'Space')), h('span', null, 'Tilt toward the lip (right) and wash'),
      ),
      status,
      h('div', { class: 'row' }, done),
    );
    const modal = openModal(content, { title: 'Panning', onClose: () => { stop(); resolve(result); } });
    const g = cv.getContext('2d')!;
    const cx = W / 2 - 20, cy = H / 2, R = 150;
    const grains: Grain[] = [];
    const add = (n: number, kind: Grain['kind'], d: number) => {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * R * 0.8;
        grains.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr, d, s: Math.random(), vx: 0, vy: 0, gone: false, kind });
      }
    };
    add(260, 'sand', 0.15);
    add(60, 'black', 0.6);
    add(14, 'gold', 1);
    const totalSand = 260, totalGold = 14;
    let tilt = 0, swirl = 0, lastMX = 0, holding = false, elapsed = 0, raf = 0, last = performance.now();
    const keys = new Set<string>();
    const onKey = (e: KeyboardEvent) => { if (e.type === 'keydown') keys.add(e.code); else keys.delete(e.code); if (e.code === 'Space') e.preventDefault(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    cv.addEventListener('pointerdown', () => (holding = true));
    window.addEventListener('pointerup', () => (holding = false));
    cv.addEventListener('pointermove', (e) => {
      const dx = Math.abs(e.clientX - lastMX);
      lastMX = e.clientX;
      swirl = Math.min(1.5, swirl + dx * 0.004);
    });
    let swish = 0;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;
      if (keys.has('KeyA') || keys.has('KeyD') || keys.has('ArrowLeft') || keys.has('ArrowRight')) swirl = Math.min(1.5, swirl + dt * 2.2);
      const tilting = holding || keys.has('Space');
      tilt = Math.max(0, Math.min(1.25, tilt + (tilting ? dt * 0.9 : -dt * 1.6)));
      swirl = Math.max(0, swirl - dt * 1.2);
      swish -= dt;
      if (swirl > 0.5 && swish <= 0) { sound.play('swish', 0.25); swish = 0.5; }
      const lipX = cx + R * 0.82;
      for (const p of grains) {
        if (p.gone) continue;
        // Swirling stratifies: heavy grains sink (s -> 0), light grains rise (s -> 1).
        const target = 1 - p.d;
        p.s += (target - p.s) * Math.min(1, swirl * dt * 2.4);
        const ang = Math.atan2(p.y - cy, p.x - cx);
        p.vx += -Math.sin(ang) * swirl * 40 * dt + (Math.random() - 0.5) * swirl * 30 * dt;
        p.vy += Math.cos(ang) * swirl * 40 * dt + (Math.random() - 0.5) * swirl * 30 * dt;
        // Tilt: grains on top flow toward the lip, more so if light; heavy ones stay unless tilt is extreme.
        const flow = tilt * (p.s * (1.2 - p.d) + Math.max(0, tilt - 0.95) * 1.6) * 120;
        p.vx += flow * dt;
        // Gravity toward the low side when not tilted: drift back to centre.
        p.vx += (cx - p.x) * (0.4 - tilt * 0.4) * dt * (0.5 + p.d);
        p.vy += (cy - p.y) * 0.3 * dt;
        p.vx *= 0.9; p.vy *= 0.9;
        p.x += p.vx * dt * 3; p.y += p.vy * dt * 3;
        const rr = Math.hypot(p.x - cx, p.y - cy);
        if (p.x > lipX && tilt > 0.25) {
          const washChance = (tilt - 0.2) * (p.s + 0.1) * (1.15 - p.d) * dt * 6 + (tilt > 1.05 ? (tilt - 1.05) * dt * 4 : 0);
          if (Math.random() < washChance) { p.gone = true; continue; }
        }
        if (rr > R * 0.93) { p.x = cx + ((p.x - cx) / rr) * R * 0.93; p.y = cy + ((p.y - cy) / rr) * R * 0.93; }
      }
      draw();
      const sandLeft = grains.filter((p) => !p.gone && p.kind === 'sand').length;
      const goldLeft = grains.filter((p) => !p.gone && p.kind === 'gold').length;
      status.textContent = `Sand left: ${Math.round((sandLeft / totalSand) * 100)}%  ·  Tilt: ${tilt > 1.05 ? 'TOO STEEP!' : Math.round(tilt * 100) + '%'}  ·  ${goldLeft < totalGold ? 'Careful: you are losing colour!' : 'Colour holding'}`;
      if (sandLeft / totalSand < 0.06 || elapsed > 60) { finish(); return; }
      raf = requestAnimationFrame(step);
    };
    const draw = () => {
      g.fillStyle = '#3d5a5e';
      g.fillRect(0, 0, W, H);
      // Stream background ripples.
      g.strokeStyle = 'rgba(255,255,255,0.06)';
      for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(0, (i * H) / 12 + ((elapsed * 30) % 30)); g.lineTo(W, (i * H) / 12 + ((elapsed * 30) % 30) - 20); g.stroke(); }
      g.save();
      g.translate(cx, cy);
      g.rotate(tilt * 0.12);
      g.translate(-cx, -cy);
      // Pan.
      const grad = g.createRadialGradient(cx - 30, cy - 30, 20, cx, cy, R + 14);
      grad.addColorStop(0, '#6a6a68'); grad.addColorStop(0.85, '#3e3e3c'); grad.addColorStop(1, '#222');
      g.fillStyle = grad;
      g.beginPath(); g.arc(cx, cy, R + 14, 0, Math.PI * 2); g.fill();
      g.fillStyle = opts.dry ? 'rgba(170,140,100,0.25)' : 'rgba(80,120,130,0.45)';
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
      // Lip marker.
      g.strokeStyle = '#c9a14a'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, R + 8, -0.5, 0.5); g.stroke();
      // Grains: draw light on top of heavy (by s).
      const vis = grains.filter((p) => !p.gone).sort((a, b) => a.s - b.s);
      for (const p of vis) {
        const hidden = p.kind === 'gold' && p.s > 0.45 ? 0.35 : 1; // buried gold is hard to see
        g.globalAlpha = hidden;
        g.fillStyle = p.kind === 'sand' ? '#b89a72' : p.kind === 'black' ? '#1d1d1f' : '#ffd23a';
        const sz = p.kind === 'gold' ? 3.6 : p.kind === 'black' ? 2.6 : 3;
        g.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
        if (p.kind === 'gold' && hidden === 1) { g.fillStyle = 'rgba(255,240,170,0.8)'; g.fillRect(p.x - 1, p.y - 1, 1.5, 1.5); }
      }
      g.globalAlpha = 1;
      g.restore();
      // Tilt meter.
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(W - 40, 30, 16, H - 60);
      const mh = (H - 60) * Math.min(1, tilt / 1.25);
      g.fillStyle = tilt > 1.05 ? '#c0461f' : '#c9a14a';
      g.fillRect(W - 40, H - 30 - mh, 16, mh);
      g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(W - 44, H - 30 - (H - 60) * (1.05 / 1.25)); g.lineTo(W - 20, H - 30 - (H - 60) * (1.05 / 1.25)); g.stroke();
      g.fillStyle = '#efe0bd'; g.font = '12px Georgia'; g.fillText('tilt', W - 44, H - 12);
    };
    const finish = () => {
      if (result !== null) return;
      const sandLeft = grains.filter((p) => !p.gone && p.kind === 'sand').length;
      const goldLeft = grains.filter((p) => !p.gone && p.kind === 'gold').length;
      const kept = goldLeft / totalGold;
      const clean = 1 - sandLeft / totalSand;
      result = Math.max(0, Math.min(1.15, kept * (0.55 + 0.6 * clean)));
      modal.close();
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
    };
    raf = requestAnimationFrame(step);
  });
}

// ---------- Fishing ----------

/** Click to cast, click when the bobber dips, then hold to reel while keeping tension in the green. */
export function fishMinigame(): Promise<number | null> {
  return new Promise((resolve) => {
    const W = 560, H = 320;
    const cv = h('canvas', { width: W, height: H, 'aria-label': 'Fishing' });
    const status = h('div', { class: 'small-text' }, 'Click to cast.');
    let result: number | null = null;
    const content = h('div', { class: 'minigame' }, h('h2', null, 'Fishing'), cv, status,
      h('div', { class: 'small-text muted' }, 'Click (or Space) to cast. Strike when the bobber dips. Hold to reel, release to ease the line.'),
      h('div', { class: 'row' }, h('button', { onclick: () => { result = result ?? 0; modal.close(); } }, 'Stop fishing')));
    const modal = openModal(content, { title: 'Fishing', onClose: () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', key); window.removeEventListener('keyup', key); resolve(result); } });
    const g = cv.getContext('2d')!;
    let phase: 'ready' | 'wait' | 'bite' | 'reel' | 'done' = 'ready';
    let t = 0, biteAt = 0, tension = 0.4, progress = 0, slack = 0, pull = 0, holding = false, raf = 0, last = performance.now();
    const bobber = { x: 380, y: 170 };
    const press = () => {
      if (phase === 'ready') { phase = 'wait'; t = 0; biteAt = 2 + Math.random() * 6; status.textContent = 'Waiting for a bite...'; sound.play('swish', 0.5); }
      else if (phase === 'wait') { status.textContent = 'Too early! The fish is spooked. Cast again.'; phase = 'ready'; }
      else if (phase === 'bite') { phase = 'reel'; status.textContent = 'Hooked! Hold to reel; keep the needle in the green.'; }
      holding = true;
    };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (e.type === 'keydown' && !e.repeat) press();
      if (e.type === 'keyup') holding = false;
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    cv.addEventListener('pointerdown', press);
    window.addEventListener('pointerup', () => (holding = false));
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      t += dt;
      if (phase === 'wait' && t > biteAt) { phase = 'bite'; t = 0; sound.play('splash', 0.4); status.textContent = 'A bite! Strike now!'; }
      if (phase === 'bite' && t > 0.9) { phase = 'ready'; status.textContent = 'Too slow: it stole the bait. Click to cast again.'; }
      if (phase === 'reel') {
        pull = Math.max(0, Math.sin(t * 2.3) * 0.5 + Math.sin(t * 5.1) * 0.3 + 0.3);
        tension += (holding ? 0.55 : -0.5) * dt + pull * 0.35 * dt;
        tension = Math.max(0, tension);
        if (holding && tension < 0.8) progress += dt * (0.18 + (0.8 - Math.abs(tension - 0.5)) * 0.1);
        if (Math.random() < dt * 6 && holding) sound.play('reel', 0.15);
        if (tension > 1) { phase = 'done'; status.textContent = 'Snap! The line broke.'; result = 0; setTimeout(() => modal.close(), 1100); }
        if (tension < 0.08) slack += dt; else slack = 0;
        if (slack > 1.6) { phase = 'done'; status.textContent = 'Too much slack: it threw the hook.'; result = 0; setTimeout(() => modal.close(), 1100); }
        if (progress >= 1) { phase = 'done'; result = Math.max(0.5, 1 - t / 40); status.textContent = 'Got it!'; sound.play('splash', 0.6); setTimeout(() => modal.close(), 700); }
      }
      // Draw.
      const sky = g.createLinearGradient(0, 0, 0, 120);
      sky.addColorStop(0, '#d9a35a'); sky.addColorStop(1, '#efd29a');
      g.fillStyle = sky; g.fillRect(0, 0, W, 120);
      g.fillStyle = '#6b5a40'; g.beginPath(); g.moveTo(0, 120); for (let x = 0; x <= W; x += 40) g.lineTo(x, 100 + Math.sin(x * 0.03) * 12); g.lineTo(W, 120); g.fill();
      g.fillStyle = '#35575c'; g.fillRect(0, 120, W, H - 120);
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      for (let i = 0; i < 9; i++) { const y = 135 + i * 20; g.beginPath(); g.moveTo(((t * 25 + i * 60) % (W + 80)) - 80, y); g.lineTo(((t * 25 + i * 60) % (W + 80)) - 30, y); g.stroke(); }
      // Rod and line.
      g.strokeStyle = '#8a5a2e'; g.lineWidth = 4; g.beginPath(); g.moveTo(40, H - 10); g.lineTo(170, 70); g.stroke();
      if (phase !== 'ready') {
        const by = bobber.y + (phase === 'bite' ? Math.sin(t * 30) * 6 + 6 : Math.sin(t * 2) * 2) + (phase === 'reel' ? 8 : 0);
        const bx = phase === 'reel' ? bobber.x - progress * 200 + Math.sin(t * 3) * 10 : bobber.x;
        g.strokeStyle = 'rgba(240,240,240,0.7)'; g.lineWidth = 1; g.beginPath(); g.moveTo(170, 70); g.quadraticCurveTo(300, 90 + (1 - tension) * 70, bx, by); g.stroke();
        g.fillStyle = '#c0461f'; g.beginPath(); g.arc(bx, by, 6, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(bx, by - 4, 3, 0, Math.PI * 2); g.fill();
      }
      if (phase === 'reel') {
        // Tension gauge.
        const gx = 360, gy = 30, gw = 170;
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(gx, gy, gw, 16);
        g.fillStyle = '#4d6b2a'; g.fillRect(gx + gw * 0.2, gy, gw * 0.6, 16);
        g.fillStyle = '#c0461f'; g.fillRect(gx + gw * 0.85, gy, gw * 0.15, 16);
        g.fillStyle = '#fff'; g.fillRect(gx + Math.min(1, tension) * gw - 2, gy - 3, 4, 22);
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(gx, gy + 24, gw, 8);
        g.fillStyle = '#c9a14a'; g.fillRect(gx, gy + 24, gw * progress, 8);
        g.fillStyle = '#2b1d10'; g.font = '12px Georgia'; g.fillText('tension', gx, gy - 6);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  });
}

// ---------- Chuck-a-luck ----------

/** Bet on a number; three dice are rolled from a cage. Pays 1:1 per matching die. */
export function diceGame(getMoney: () => number, settle: (delta: number) => void): void {
  let bet = 0.25;
  let pick = 3;
  const faces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const diceRow = h('div', { style: { fontSize: '3.4rem', letterSpacing: '0.2em', textAlign: 'center', minHeight: '1.2em' } }, '⚂ ⚂ ⚂');
  const msg = h('p', { class: 'small-text' }, 'Pick a number and a stake. Three dice tumble in the cage; you are paid even money for each die showing your number.');
  const purse = h('div', { class: 'muted' });
  const numBtns = faces.map((f, i) => h('button', { class: 'small', onclick: () => { pick = i + 1; refresh(); } }, f));
  const betLabel = h('span', null);
  const refresh = () => {
    numBtns.forEach((b, i) => b.classList.toggle('ghost', pick !== i + 1));
    betLabel.textContent = `Stake: $${bet.toFixed(2)}`;
    purse.textContent = `Your purse: $${getMoney().toFixed(2)}`;
  };
  const roll = () => {
    if (getMoney() < bet) { msg.textContent = 'Gus raises an eyebrow. "You\'re a little short, friend."'; return; }
    sound.play('dice', 0.8);
    let spins = 0;
    const iv = setInterval(() => {
      diceRow.textContent = Array.from({ length: 3 }, () => faces[Math.floor(Math.random() * 6)]).join(' ');
      if (++spins > 8) {
        clearInterval(iv);
        const res = Array.from({ length: 3 }, () => 1 + Math.floor(Math.random() * 6));
        diceRow.textContent = res.map((r) => faces[r - 1]).join(' ');
        const matches = res.filter((r) => r === pick).length;
        const delta = matches ? bet * matches : -bet;
        settle(delta);
        if (matches) sound.play('coin', 0.6);
        msg.textContent = matches ? `${matches} × ${faces[pick - 1]}! You win $${(bet * matches).toFixed(2)}.` : `No ${faces[pick - 1]}. The house takes your $${bet.toFixed(2)}.`;
        refresh();
      }
    }, 70);
  };
  openModal(h('div', { style: { minWidth: 'min(86vw, 460px)' } },
    h('h2', null, 'Chuck-a-luck'),
    msg, diceRow,
    h('div', { class: 'row' }, ...numBtns),
    h('div', { class: 'row', style: { marginTop: '0.6em' } },
      h('button', { class: 'small', onclick: () => { bet = Math.max(0.25, bet - 0.25); refresh(); } }, '−'), betLabel,
      h('button', { class: 'small', onclick: () => { bet = Math.min(5, bet + 0.25); refresh(); } }, '+'),
      h('span', { class: 'spacer' }), h('button', { onclick: roll }, 'Roll the cage')),
    purse,
    h('p', { class: 'small-text muted' }, 'Play money only: Copper Hollow dollars exist nowhere but here.'),
  ), { title: 'Dice' });
  refresh();
}
