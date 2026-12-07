import { describe, expect, it } from 'vitest';
import { RiverCourse } from '../src/river/course';
import { MEETING_HOUSE, judge } from '../src/sim/commission';
import { LogBody, type LogEnv, type Skid, stepLogs } from '../src/sim/logs';
import { RaftSim, lashSpot, lashSpots, raftGroups, raftStats, type Lashing } from '../src/sim/raft';
import { FallAnim, Felling, SPECIES, angleDiff, swingQuality, type StandTree } from '../src/sim/timber';
import { Valley } from '../src/sim/valley';
import type { WaterEnv } from '../src/sim/canoe';

const tree: StandTree = { id: 0, species: 'mahogany', x: 0, z: 0, height: 24, r: 0.45, bole: 14 };

/** A tilted plane of land (slope gz per metre, rising toward +z), dry everywhere. */
function slopeEnv(gx: number, gz: number, friction = 0.12): LogEnv {
  return {
    groundAt: (x, z) => 5 + gx * x + gz * z,
    depthAt: () => -1,
    flowAt: () => ({ x: 0, z: 0 }),
    frictionAt: () => friction,
    bay: { x: 1e4, z: 1e4, r: 1 },
    posts: [],
  };
}

function run(logs: LogBody[], env: LogEnv, secs: number, skids: Skid[] = []) {
  for (let t = 0; t < secs; t += 1 / 60) stepLogs(logs, 1 / 60, env, skids);
}

describe('felling', () => {
  it('scores strokes by timing, with an assist for relaxed play', () => {
    expect(swingQuality(0.5)).toBe(1);
    expect(swingQuality(0.62)).toBeCloseTo(0.65);
    expect(swingQuality(0.05)).toBeCloseTo(0.35);
    expect(swingQuality(0.05, true)).toBeCloseTo(0.65);
  });

  it('falls toward the notch when the back cut is made from directly opposite', () => {
    const f = new Felling(tree);
    let r;
    let strokes = 0;
    do { r = f.chop(1.0, 1); strokes++; } while (r !== 'notchDone');
    expect(strokes).toBe(3);
    do { r = f.chop(1.0 + Math.PI, 1); strokes++; } while (r !== 'fall');
    expect(strokes).toBe(8);
    expect(Math.abs(angleDiff(f.fallAngle!, 1.0))).toBeLessThan(0.01);
  });

  it('insists on finishing the notch, ignores cuts from the sides, and skews a crooked back cut', () => {
    const f = new Felling(tree);
    f.chop(0, 1);
    expect(f.chop(Math.PI, 1)).toBe('finishNotch');
    f.chop(0, 1); f.chop(0, 1);
    expect(f.notchDone).toBe(true);
    expect(f.chop(Math.PI / 2 - 0.4, 1)).toBe('wrongSide');
    while (f.fallAngle === null) f.chop(Math.PI + 1.0, 1); // a back cut 57° off
    expect(Math.abs(angleDiff(f.fallAngle, 0))).toBeGreaterThan(0.3);
  });

  it('topples slowly, then fast', () => {
    const a = new FallAnim(24);
    let t = 0;
    while (!a.step(1 / 60)) t += 1 / 60;
    expect(t).toBeGreaterThan(2);
    expect(t).toBeLessThan(6);
  });
});

describe('logs', () => {
  it('stick in the mud on gentle ground, and roll far further over skids', () => {
    const env = slopeEnv(0, 0);
    const mud = new LogBody('mahogany', 0, 0, 0, 5, 0.45); // axis along z: rolls along x
    mud.push(0, 0, 1500, 0);
    run([mud], env, 6);
    const skid = new LogBody('mahogany', 0, 0, 0, 5, 0.45);
    const skids: Skid[] = [{ x1: -1, z1: 0, x2: 8, z2: 0 }];
    skid.push(0, 0, 1500, 0);
    run([skid], env, 6, skids);
    expect(mud.x).toBeGreaterThan(0.05);
    expect(mud.x).toBeLessThan(0.5);
    expect(skid.x).toBeGreaterThan(mud.x * 3);
    expect(mud.speed + skid.speed).toBe(0); // both come to rest
  });

  it('rolls down a steep bank on its own, but only across its axis', () => {
    // Ground falling toward -x at 20 %.
    const env = slopeEnv(0.2, 0);
    const across = new LogBody('iroko', 0, 0, 0, 5, 0.45); // axis along z
    const downhill = new LogBody('iroko', 0, 20, Math.PI / 2, 5, 0.45); // axis along x: points downhill
    run([across, downhill], env, 3);
    expect(across.x).toBeLessThan(-2);
    expect(Math.abs(downhill.x)).toBeLessThan(0.1);
  });

  it('rolls when pushed in the middle and swings round when pushed at an end', () => {
    const env = slopeEnv(0, 0);
    const mid = new LogBody('obeche', 0, 0, 0, 6, 0.4);
    mid.push(0, 0, 900, 0);
    const end = new LogBody('obeche', 0, 0, 0, 6, 0.4);
    end.push(0, 2.8, 900, 0);
    run([mid], env, 1);
    run([end], env, 1);
    expect(Math.abs(mid.yaw)).toBeLessThan(1e-6);
    expect(Math.abs(end.yaw)).toBeGreaterThan(0.05);
  });

  it('splits into two logs of the same total length', () => {
    const l = new LogBody('mahogany', 3, 4, 0.7, 14, 0.45);
    const [a, b] = l.split(5);
    expect(a.len).toBe(5);
    expect(b.len).toBe(9);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(7, 5);
  });
});

describe('the forest landing', () => {
  const course = new RiverCourse(1900);
  const valley = new Valley(course);
  const L = valley.landing;
  const env: LogEnv = {
    groundAt: (x, z) => valley.groundAt(x, z),
    depthAt: (x, z) => course.depthAt(x, z),
    flowAt: (x, z) => course.flowAt(x, z),
    frictionAt: (x, z) => valley.frictionAt(x, z),
    bay: L.bay,
    posts: L.trees.map((t) => ({ x: t.x, z: t.z, r: t.r })),
  };

  it('has a stand of all four species on dry ground, clear of the chute', () => {
    expect(new Set(L.trees.map((t) => t.species)).size).toBe(4);
    for (const t of L.trees) {
      expect(valley.groundAt(t.x, t.z)).toBeGreaterThan(0.5);
      const { u, v } = valley.local(t.x, t.z);
      expect(Math.abs(v) >= 7 || u >= 26).toBe(true);
    }
  });

  it('has a mud chute that runs steadily down into the water', () => {
    let prev = Infinity;
    for (let u = L.chute.length; u >= -3; u -= 1) {
      const p = valley.world(u, 0);
      const h = valley.groundAt(p.x, p.z);
      expect(h).toBeLessThan(prev + 0.05);
      prev = h;
    }
    const mouth = valley.world(-3, 0);
    expect(course.depthAt(mouth.x, mouth.z)).toBeGreaterThan(0.6);
  });

  it('sends a log laid across the top of the chute down into the bay, where it stays', () => {
    const top = valley.world(L.chute.length - 2, 0);
    const yaw = Math.atan2(L.along.x, L.along.z); // lying along the bank
    const log = new LogBody('mahogany', top.x, top.z, yaw, 5, 0.42);
    log.push(top.x, top.z, -L.inland.x * 1500, -L.inland.z * 1500); // a shove toward the water
    const splashes: string[] = [];
    for (let t = 0; t < 40; t += 1 / 60) for (const e of stepLogs([log], 1 / 60, env, [])) splashes.push(e.kind);
    expect(log.state).toBe('float');
    expect(splashes).toContain('splash');
    expect(Math.hypot(log.x - L.bay.x, log.z - L.bay.z)).toBeLessThan(L.bay.r + 8);
  });

  it('lets ebony sink', () => {
    const top = valley.world(L.chute.length - 2, 0);
    const log = new LogBody('ebony', top.x, top.z, Math.atan2(L.along.x, L.along.z), 4, 0.3);
    log.push(top.x, top.z, -L.inland.x * 2500, -L.inland.z * 2500);
    run([log], env, 30);
    expect(log.state).toBe('sunk');
  });
});

describe('rafts', () => {
  const floating = (x: number, len = 6, r = 0.4, sp: 'mahogany' | 'obeche' | 'iroko' = 'mahogany') => {
    const l = new LogBody(sp, x, 0, 0, len, r);
    l.state = 'float';
    return l;
  };

  it('lashes parallel logs lying side by side, and nothing else', () => {
    const a = floating(0), b = floating(0.82), c = floating(1.64);
    expect(lashSpot(a, b)).not.toBeNull();
    expect(lashSpot(a, c)).toBeNull(); // too far apart
    const crooked = floating(0.82);
    crooked.yaw = 0.6;
    expect(lashSpot(a, crooked)).toBeNull();
    expect(lashSpots([a, b, c], []).length).toBe(2);
  });

  it('groups lashed logs and counts beams for the commission', () => {
    const logs = [floating(0, 6), floating(0.82, 5.5), floating(1.64, 4), floating(2.46, 6, 0.4, 'obeche')];
    const lash = (i: number, j: number): Lashing => ({ a: logs[i], b: logs[j], x: 0, z: 0, quality: 1, strength: 1 });
    const groups = raftGroups(logs, [lash(0, 1), lash(1, 2)]);
    expect(groups[0].length).toBe(3);
    const st = raftStats(logs);
    expect(st.beams).toBe(2); // the 4 m log is too short and obeche is no hardwood
    expect(st.load).toBeLessThan(1);
    expect(judge(MEETING_HOUSE, logs).complete).toBe(false);
    const more = [...logs, floating(3.3, 6, 0.42, 'iroko')];
    expect(judge(MEETING_HOUSE, more).complete).toBe(true);
  });

  const river = new RiverCourse(7);
  const env: WaterEnv = { flowAt: (x, z) => river.flowAt(x, z), depthAt: (x, z) => river.depthAt(x, z), obstacles: [] };
  const raftAt = (s: number) => {
    const c = river.at(s);
    const logs = [-1, 0, 1].map((k) => {
      const p = river.pointAt(s, k * 0.85);
      const l = new LogBody('mahogany', p.x, p.z, c.theta, 6, 0.42);
      l.state = 'float';
      return l;
    });
    const lashings: Lashing[] = [{ a: logs[0], b: logs[1], x: 0, z: 0, quality: 0.8, strength: 1 }, { a: logs[1], b: logs[2], x: 0, z: 0, quality: 0.8, strength: 1 }];
    return new RaftSim(logs, lashings);
  };

  it('floats downstream with the current', () => {
    const r = raftAt(300);
    for (let t = 0; t < 40; t += 1 / 60) r.step(1 / 60, env);
    expect(river.project(r.x, r.z).s).toBeGreaterThan(330);
  });

  it('turns with the stern oar', () => {
    const left = raftAt(300), right = raftAt(300);
    left.oarInput = -1;
    right.oarInput = 1;
    for (let t = 0; t < 8; t += 1 / 60) { left.step(1 / 60, env); right.step(1 / 60, env); }
    expect(angleDiff(right.psi, left.psi)).toBeGreaterThan(0.15);
  });

  it('loosens lashings on hard knocks and loses a log when one gives way', () => {
    const r = raftAt(300);
    for (let k = 0; k < 20 && !r.lost.length; k++) r.strain(1.2);
    expect(r.lost.length).toBe(1);
    expect(r.parts.length).toBe(2);
  });
});

it('every species has the data the game needs', () => {
  for (const s of Object.values(SPECIES)) {
    expect(s.density).toBeGreaterThan(0);
    expect(s.note.length).toBeGreaterThan(10);
  }
});
