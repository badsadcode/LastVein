import { describe, expect, it } from 'vitest';
import { JOURNEY, RiverCourse, SAMPLE_STEP } from '../src/river/course';
import { CanoeSim, type WaterEnv } from '../src/sim/canoe';

const SEEDS = [1, 7, 42, 1900, 31337];

/** Run the canoe for `secs` at 60 Hz, calling `input(t)` each step. */
function run(c: CanoeSim, env: WaterEnv, secs: number, input?: (t: number, c: CanoeSim) => void) {
  const dt = 1 / 60;
  for (let t = 0; t < secs; t += dt) {
    input?.(t, c);
    c.step(dt, env);
  }
}

/** Alternate left/right strokes every `period` seconds. */
const rhythm = (period: number) => {
  let next = 0, left = true;
  return (t: number, c: CanoeSim) => {
    if (t >= next) { c.paddle(left ? 'left' : 'right'); c.release(left ? 'left' : 'right'); left = !left; next += period; }
  };
};

const still: WaterEnv = { flowAt: () => ({ x: 0, z: 0 }), depthAt: () => 3, obstacles: [] };

describe('river course', () => {
  it('has an evenly sampled, connected centreline', () => {
    for (const seed of SEEDS) {
      const r = new RiverCourse(seed);
      for (let i = 1; i < r.samples.length; i++) {
        const a = r.samples[i - 1], b = r.samples[i];
        expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(SAMPLE_STEP, 3);
      }
    }
  });

  it('never folds back onto itself', () => {
    for (const seed of SEEDS) {
      const r = new RiverCourse(seed);
      const S = r.samples;
      for (let i = 0; i < S.length; i += 5)
        for (let j = i + 100; j < S.length; j += 5) // more than 200 m apart along the river
          expect(Math.hypot(S[i].x - S[j].x, S[i].z - S[j].z)).toBeGreaterThan((S[i].width + S[j].width) * 0.75);
    }
  });

  it('projects points back to where they came from', () => {
    for (const seed of SEEDS) {
      const r = new RiverCourse(seed);
      for (let s = 20; s < r.length - 20; s += 37) {
        const w = r.at(s).width;
        for (const f of [-0.45, 0, 0.3]) {
          const p = r.pointAt(s, f * w);
          const q = r.project(p.x, p.z);
          // Inside a bend, lengths along the river are compressed, so allow a little slack along it.
          expect(Math.abs(q.s - s)).toBeLessThan(2.5);
          expect(Math.abs(q.n - f * w)).toBeLessThan(0.6);
        }
      }
    }
  });

  it('is deep and fast outside bends, shallow and slow inside, dry beyond the banks', () => {
    for (const seed of SEEDS) {
      const r = new RiverCourse(seed);
      // The sharpest bend with no rock or snag nearby (those make their own shallows and eddies).
      const clear = (x: { s: number; width: number }) => [-0.3, 0.3].every((f) => {
        const p = r.pointAt(x.s, f * x.width);
        return r.obstacles.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > 12);
      });
      const c = r.samples.filter(clear).reduce((m, x) => (Math.abs(x.kappa) > Math.abs(m.kappa) ? x : m));
      const inner = Math.sign(c.kappa); // the +n bank is inner when kappa > 0
      const pIn = r.pointAt(c.s, inner * c.width * 0.3), pOut = r.pointAt(c.s, -inner * c.width * 0.3);
      expect(r.depthAt(pOut.x, pOut.z)).toBeGreaterThan(r.depthAt(pIn.x, pIn.z) + 1);
      const fIn = r.flowAt(pIn.x, pIn.z), fOut = r.flowAt(pOut.x, pOut.z);
      expect(Math.hypot(fOut.x, fOut.z)).toBeGreaterThan(Math.hypot(fIn.x, fIn.z) * 1.4);
      const land = r.pointAt(c.s, c.width * 0.5 + 8);
      expect(r.depthAt(land.x, land.z)).toBeLessThan(0);
    }
  });

  it('flows downstream in the open channel', () => {
    const r = new RiverCourse(7);
    for (let s = 30; s < r.length - 30; s += 50) {
      const c = r.at(s);
      const p = r.pointAt(s, 0);
      const f = r.flowAt(p.x, p.z);
      expect(f.x * Math.sin(c.theta) + f.z * Math.cos(c.theta)).toBeGreaterThan(0.5);
    }
  });

  it('has slack or back-flowing eddies behind rocks and snags', () => {
    const r = new RiverCourse(42);
    expect(r.obstacles.length).toBeGreaterThan(5);
    for (const o of r.obstacles) {
      const behind = { x: o.x + o.dx * o.r * 2.2, z: o.z + o.dz * o.r * 2.2 };
      const f = r.flowAt(behind.x, behind.z);
      const along = f.x * o.dx + f.z * o.dz;
      const free = r.at(r.project(o.x, o.z).s).speed;
      expect(along).toBeLessThan(free * 0.45);
    }
  });

  it('puts the village downstream and the forest landing upstream', () => {
    const r = new RiverCourse(3);
    const v = r.landmarks.find((l) => l.id === 'village')!, f = r.landmarks.find((l) => l.id === 'forest')!;
    expect(v.s - f.s).toBe(JOURNEY);
  });
});

describe('canoe', () => {
  it('reaches a brisk cruising speed with a steady rhythm, and stays on course', () => {
    const c = new CanoeSim(0, 0, 0);
    run(c, still, 30, rhythm(0.75));
    expect(c.forwardSpeed).toBeGreaterThan(1.9);
    expect(c.forwardSpeed).toBeLessThan(3.2);
    expect(Math.abs(c.psi)).toBeLessThan(0.35);
  });

  it('rewards rhythm: mashing is no faster and much more tiring', () => {
    const good = new CanoeSim(), mash = new CanoeSim();
    run(good, still, 20, rhythm(0.75));
    run(mash, still, 20, rhythm(0.22));
    expect(mash.z).toBeLessThan(good.z * 1.05);
    expect(mash.stamina).toBeLessThan(good.stamina - 0.2);
  });

  it('turns right when paddling only on the left, and sweeps turn harder', () => {
    const c = new CanoeSim();
    run(c, still, 6, (t, k) => { if (!k.stroke) { k.paddle('left'); k.release('left'); } });
    expect(c.psi).toBeGreaterThan(0.3);
    const sweep = new CanoeSim();
    run(sweep, still, 6, (t, k) => { if (!k.stroke) k.paddle('left'); }); // key held: sweep
    expect(sweep.psi).toBeGreaterThan(c.psi);
  });

  it('drifts downstream with the current when nobody paddles', () => {
    const r = new RiverCourse(7);
    const start = r.pointAt(400, 0);
    const c = new CanoeSim(start.x, start.z, r.at(400).theta);
    const env: WaterEnv = { flowAt: (x, z) => r.flowAt(x, z), depthAt: (x, z) => r.depthAt(x, z), obstacles: r.obstacles };
    run(c, env, 30);
    expect(r.project(c.x, c.z).s).toBeGreaterThan(420);
  });

  it('can make headway upstream, and gets tired doing it', () => {
    const r = new RiverCourse(7);
    const env: WaterEnv = { flowAt: (x, z) => r.flowAt(x, z), depthAt: (x, z) => r.depthAt(x, z), obstacles: r.obstacles };
    const s0 = 600;
    const p = r.pointAt(s0, 0);
    const c = new CanoeSim(p.x, p.z, r.at(s0).theta + Math.PI);
    // Paddle upstream, steering back toward the centreline heading with the stroke side.
    run(c, env, 40, (t, k) => {
      if (k.stroke && k.stroke.t < k.stroke.dur * 0.94) return;
      const q = r.project(k.x, k.z);
      const want = r.at(q.s).theta + Math.PI;
      let err = want - k.psi;
      while (err > Math.PI) err -= Math.PI * 2;
      while (err < -Math.PI) err += Math.PI * 2;
      const side = err > 0.08 ? 'left' : err < -0.08 ? 'right' : k.lastSide === 'left' ? 'right' : 'left';
      k.paddle(side); k.release(side);
    });
    expect(r.project(c.x, c.z).s).toBeLessThan(s0 - 10);
    expect(c.stamina).toBeLessThan(0.98);
  });

  it('rewards reading the water: the inside of the bends is the fast way upstream', () => {
    for (const seed of [7, 42]) {
      const r = new RiverCourse(seed);
      const env: WaterEnv = { flowAt: (x, z) => r.flowAt(x, z), depthAt: (x, z) => r.depthAt(x, z), obstacles: r.obstacles };
      const made = (lane: number) => {
        const s0 = 900;
        const p = r.pointAt(s0, 0);
        const c = new CanoeSim(p.x, p.z, r.at(s0).theta + Math.PI);
        run(c, env, 120, (t, k) => {
          if (k.stroke && k.stroke.t < k.stroke.dur * 0.94) return;
          // Steer for a point 12 m upstream, on the inside (lane > 0) or outside (lane < 0) of the bend.
          const ahead = r.at(r.project(k.x, k.z).s - 12);
          const tgt = r.pointAt(ahead.s, (lane * Math.sign(ahead.kappa || 1) * ahead.width) / 2);
          let err = Math.atan2(tgt.x - k.x, tgt.z - k.z) - k.psi;
          while (err > Math.PI) err -= Math.PI * 2;
          while (err < -Math.PI) err += Math.PI * 2;
          const side = err > 0.06 ? 'left' : err < -0.06 ? 'right' : k.lastSide === 'left' ? 'right' : 'left';
          k.paddle(side); k.release(side);
        });
        return s0 - r.project(c.x, c.z).s;
      };
      expect(made(0.55)).toBeGreaterThan(made(-0.55) * 1.6);
    }
  });

  it('can grab the bank to rest only where something is within reach', () => {
    const r = new RiverCourse(7);
    const env: WaterEnv = { flowAt: (x, z) => r.flowAt(x, z), depthAt: (x, z) => r.depthAt(x, z), obstacles: [] };
    const mid = r.pointAt(500, 0);
    const c = new CanoeSim(mid.x, mid.z, r.at(500).theta);
    c.toggleHold(env);
    expect(c.holding).toBe(false);
    const edge = r.pointAt(500, r.at(500).width * 0.5 - 0.8);
    const d = new CanoeSim(edge.x, edge.z, r.at(500).theta);
    d.toggleHold(env);
    expect(d.holding).toBe(true);
    d.stamina = 0.3;
    run(d, env, 5);
    expect(d.speed).toBeLessThan(0.05);
    expect(d.stamina).toBeGreaterThan(0.75);
  });
});
