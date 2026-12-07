/**
 * The Lost Vein: townsfolk + player GLBs from BadCharacters.
 * Run from a BadCharacters checkout (with vendor/BadGun populated): `npx tsx gen-characters.ts <outDir> [names…]`
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateCharacter } from './src/core/character';
import { factionMember } from './src/core/factions';
import type { CharacterRecipe, SlotId, StyleId } from './src/core/recipe';
import { exportGlb } from './src/export/gltf';

const out = process.argv[2] ?? 'out';
const only = process.argv.slice(3);
const STYLE = (process.env.STYLE ?? 'stylized') as StyleId;
mkdirSync(out, { recursive: true });

// ── clip sets ──────────────────────────────────────────────────────────
const CORE = ['Idle', 'Walk', 'Run', 'TurnLeft90', 'TurnRight90', 'HitTorsoFront', 'HitHeadFront', 'DeathBackward', 'DeathForward'];
const TALK = ['Talk', 'Listen', 'Wave', 'Point', 'Shrug', 'CrossArms', 'ScratchHead', 'HandsInPockets', 'LeanWall'];
const SIT = ['SitDown', 'SitIdle', 'StandUp'];
const CLIPS: Record<string, string[]> = {
  player: [
    ...CORE, 'Jump', 'JumpForward', 'Sprint', 'WalkBackward', 'StrafeLeft', 'StrafeRight', 'Crouch', 'CrouchWalk', 'Fall', 'FallLand',
    'ShovelDig', 'AxeChop', 'Hammer', 'SearchLow', 'Craft', 'FillBottle', 'FishCast', 'FishIdle', 'FishReel',
    ...TALK, ...SIT, 'SitGround', 'SitEat', 'SitDrink', 'Eat', 'Drink', 'Sleep', 'WarmHands', 'CatchBreath', 'WalkTired', 'IdleTired', 'StirPot', 'BandageArm', 'Read',
    'CarryBagIdle', 'CarryBagWalk', 'CarryLantern', 'CarryLanternWalk', 'OpenDoor', 'KnockDoor', 'PushCart', 'DriveCart',
    'RideIdle', 'RideWalk', 'RideTrot', 'RideGallop', 'LadderUp', 'LadderDown', 'ClimbUp', 'Swim', 'Float',
    'RifleReady', 'RifleAim', 'RifleReadyWalk', 'Surrender', 'GetUpFromBack',
  ],
  townsfolk: [...CORE, ...TALK, ...SIT, 'SitDrink', 'Drink', 'Clap', 'CheckWatch', 'Read', 'IdleConfident', 'WalkConfident'],
};
const extra = (...names: string[]) => [...CLIPS.townsfolk, ...names];

// garment helper: g(id, colour, accent, pattern?)
const g = (id: string, color: string, color2 = '#2a2018', pattern?: string) => ({ id, color, color2, ...(pattern ? { pattern } : {}) });
const NONE = g('none', '#000000', '#000000');

interface Who {
  file: string; name: string; seed: number; faction: string; role: string;
  height: number; gender: number; fat?: number; muscle?: number; skin?: string; hairColor: string;
  outfit: Partial<Record<SlotId, ReturnType<typeof g>>>; clips: string[];
  /** a BadGun rifle: unlocks the rifle clips; embedded only if EMBED_WEAPON=1 */
  rifle?: boolean;
}
const PEOPLE: Who[] = [
  {
    file: 'prospector', rifle: true, name: 'Prospector', seed: 1896, faction: 'expedition_1890', role: 'porter', height: 1.78, gender: 0.05, muscle: 0.45, fat: 0.1, hairColor: '#6a5038',
    outfit: {
      hair: g('short', '#6a5038', '#6a5038'), beard: g('full', '#6a5038', '#6a5038'),
      head: g('slouch', '#6a5a44', '#3b2818'), top: g('longsleeve', '#8a4a32', '#2a2018'), armor: g('waistcoat', '#3e3428', '#8a6a3a'),
      bottom: g('pants', '#4a5060', '#2a2018'), feet: g('boots', '#4a3020', '#2a1a10'), belt: g('belt', '#3a2716', '#b08a3a'),
      neck: g('scarf', '#8a2a20', '#8a2a20'), back: NONE, legs: NONE, prop: NONE, mask: NONE, hands: NONE,
    },
    clips: CLIPS.player,
  },
  {
    file: 'storekeeper', name: 'Storekeeper', seed: 1101, faction: 'river_folk_1890', role: 'ferryman', height: 1.72, gender: 0.1, fat: 0.55, muscle: 0.1, hairColor: '#8c8c8c',
    outfit: {
      hair: g('short', '#8c8c8c', '#8c8c8c'), beard: g('mustache', '#8c8c8c', '#8c8c8c'),
      head: g('bowler', '#2a2622', '#1a1612'), top: g('longsleeve', '#e0d6c0', '#2a2018'), armor: g('waistcoat', '#2f3f2f', '#c8a040'),
      bottom: g('pants', '#4a4038', '#2a2018'), feet: g('boots', '#2a1a10', '#1a100a'), belt: NONE, neck: NONE, back: NONE, legs: NONE, prop: NONE, mask: NONE, hands: NONE,
    },
    clips: extra('CarryBoxIdle', 'CarryBoxWalk', 'SearchHigh', 'SearchLow'),
  },
  {
    file: 'bartender', name: 'Bartender', seed: 1202, faction: 'river_folk_1890', role: 'raftsman', height: 1.8, gender: 0.08, fat: 0.25, muscle: 0.35, hairColor: '#1e1611',
    outfit: {
      hair: g('short', '#1e1611', '#1e1611'), beard: g('mustache', '#1e1611', '#1e1611'),
      head: NONE, top: g('longsleeve', '#ece6d6', '#2a2018'), armor: g('waistcoat', '#5a1e1e', '#c8a040'),
      bottom: g('pants', '#24211f', '#1a1612'), feet: g('boots', '#1a1410', '#0e0a08'), belt: NONE, neck: NONE, back: NONE, legs: NONE, prop: NONE, mask: NONE, hands: NONE,
    },
    clips: extra('StirPot', 'Craft', 'Eat'),
  },
  {
    file: 'assayer', name: 'Assayer', seed: 1303, faction: 'expedition_1890', role: 'surveyor', height: 1.7, gender: 0.12, fat: 0.2, muscle: 0.05, hairColor: '#b07a3a',
    outfit: {
      hair: g('short', '#b07a3a', '#b07a3a'), beard: g('goatee', '#b07a3a', '#b07a3a'),
      head: g('flatcap', '#5a5248', '#3a3430'), top: g('longsleeve', '#c8d0d8', '#2a2018'), armor: g('waistcoat', '#4a4a50', '#c0c0c0'),
      bottom: g('pants', '#3a3a40', '#2a2018'), feet: g('boots', '#2a1a10', '#1a100a'), belt: NONE, neck: NONE, back: NONE, legs: NONE, prop: NONE, mask: NONE, hands: NONE,
    },
    clips: extra('Craft', 'Hammer', 'PourCan', 'SearchLow'),
  },
  {
    file: 'stablehand', name: 'Stablehand', seed: 1404, faction: 'river_folk_1890', role: 'boatman', height: 1.74, gender: 0.15, fat: 0.05, muscle: 0.5, hairColor: '#d8b46a',
    outfit: {
      hair: g('messy', '#d8b46a', '#d8b46a'), beard: g('stubble', '#d8b46a', '#d8b46a'),
      head: g('slouch', '#b9a77a', '#5a3d26'), top: g('longsleeve', '#7a8a6a', '#2a2018', 'plaid'), armor: NONE,
      bottom: g('pants', '#5a4a3a', '#2a2018'), feet: g('tallboots', '#4a3020', '#2a1a10'), hands: g('gloves', '#8a6a44', '#5a4028'), belt: g('belt', '#3a2716', '#8a8a8a'),
      neck: g('scarf', '#3a4a6a', '#3a4a6a'), back: NONE, legs: NONE, prop: NONE, mask: NONE,
    },
    clips: extra('ShovelDig', 'PushCart', 'CarryBagIdle', 'CarryBagWalk', 'RideIdle', 'RideWalk', 'Eat'),
  },
  {
    file: 'sheriff', rifle: true, name: 'Sheriff', seed: 1505, faction: 'expedition_1890', role: 'leader', height: 1.84, gender: 0.03, fat: 0.15, muscle: 0.55, hairColor: '#4a2f1b',
    outfit: {
      hair: g('short', '#4a2f1b', '#4a2f1b'), beard: g('mustache', '#4a2f1b', '#4a2f1b'),
      head: g('slouch', '#2a2420', '#1a1410'), top: g('coat', '#3a2e24', '#c8a040'), armor: g('waistcoat', '#6a5a44', '#c8a040'),
      bottom: g('pants', '#4a4438', '#2a2018'), feet: g('tallboots', '#2a1a10', '#1a100a'), belt: g('belt', '#3a2716', '#c8a040'),
      neck: NONE, back: NONE, legs: NONE, prop: NONE, mask: NONE, hands: NONE,
    },
    clips: extra('RifleReady', 'RifleAim', 'RifleReadyWalk', 'RideIdle', 'RideWalk', 'RideTrot', 'RideGallop', 'Sprint'),
  },
  {
    file: 'traveler', name: 'Traveler', seed: 1606, faction: 'river_folk_1890', role: 'raftsman', height: 1.66, gender: 0.9, fat: 0.15, muscle: 0.1, hairColor: '#5a3a22',
    outfit: {
      hair: g('bun', '#5a3a22', '#5a3a22'), beard: NONE,
      head: g('slouch', '#d8ccaa', '#6a2a2a'), top: g('coat', '#4a5a6a', '#2a2018'), armor: NONE,
      bottom: g('skirt', '#3a3430', '#2a2018'), feet: g('boots', '#2a1a10', '#1a100a'), neck: g('scarf', '#8a6a2a', '#8a6a2a'),
      belt: NONE, back: NONE, legs: NONE, prop: NONE, mask: NONE, hands: g('gloves', '#3a2a20', '#2a1a10'),
    },
    clips: extra('WalkTired', 'IdleTired', 'CarryDuffleIdle', 'CarryDuffleWalk', 'RideIdle', 'RideWalk', 'DriveCart', 'CatchBreath', 'Eat'),
  },
  {
    file: 'bandit', rifle: true, name: 'Bandit', seed: 1707, faction: 'expedition_1890', role: 'hunter', height: 1.79, gender: 0.04, fat: 0.05, muscle: 0.6, hairColor: '#1e1611',
    outfit: {
      hair: g('messy', '#1e1611', '#1e1611'), beard: g('stubble', '#1e1611', '#1e1611'),
      head: g('slouch', '#1e1a18', '#4a3a2a'), mask: g('bandanamask', '#8a1e1a', '#e0d6c0'), top: g('duster', '#6a5440', '#3a2a1a'),
      armor: g('bandolier', '#4a3020', '#b08a3a'), bottom: g('pants', '#3a3028', '#2a2018'), feet: g('tallboots', '#2a1a10', '#1a100a'),
      belt: g('belt', '#2a1a10', '#8a8a8a'), hands: g('gloves', '#3a2a20', '#2a1a10'), neck: NONE, back: NONE, legs: NONE, prop: NONE,
    },
    clips: [...CORE, 'Sprint', 'Jump', 'Crouch', 'CrouchWalk', 'Talk', 'Point', 'Shrug', 'CrossArms', 'IdleConfident', 'WalkConfident', 'WalkSneak',
      'RifleReady', 'RifleAim', 'RifleReadyWalk', 'RifleRun', 'RifleCrouchReady', 'RifleCrouchAim', 'Surrender', 'SurrenderIdle', 'SurrenderKneel', 'SurrenderKneelIdle',
      'RideIdle', 'RideWalk', 'RideTrot', 'RideGallop', 'HitTorsoBack', 'DeathLeft', 'DeathRight', 'DeathCrumple', 'CorpseOnBack', 'SitGround', 'SitIdle', 'SitDown', 'StandUp'],
  },
];

const report: any[] = [];
for (const p of PEOPLE) {
  if (only.length && !only.includes(p.file)) continue;
  const rc: CharacterRecipe = factionMember(p.seed, p.faction, STYLE, 'human', p.role);
  rc.name = p.name;
  delete rc.weapon;
  if (p.rifle) rc.weapon = { archetype: 'rifle', style: 'ww1', seed: p.seed, embed: process.env.EMBED_WEAPON === '1' };
  Object.assign(rc.body, { height: p.height, gender: p.gender, ...(p.fat !== undefined ? { fat: p.fat } : {}), ...(p.muscle !== undefined ? { muscle: p.muscle } : {}), ...(p.skin ? { skin: p.skin } : {}) });
  rc.face = { ...rc.face, brows: 'thick', browColor: p.hairColor, blush: false, nose: true, ears: true };
  for (const [slot, gm] of Object.entries(p.outfit)) (rc.outfit as any)[slot] = gm;
  rc.mesh = { ...rc.mesh, detail: 'low', morphs: false, upperLayers: false, splitGarments: false, lods: false, exportProps: false };
  const ch = generateCharacter(rc);
  const have = new Set(ch.clips.map((c) => c.name));
  const missing = p.clips.filter((n) => !have.has(n));
  if (missing.length) console.warn(`  ! ${p.file}: no such clip(s) ${missing.join(', ')}`);
  rc.mesh.clips = [...new Set(p.clips.filter((n) => have.has(n)))];
  const glb = exportGlb(ch, { animations: true });
  writeFileSync(join(out, `${p.file}.glb`), glb);
  writeFileSync(join(out, `${p.file}.badchar.json`), JSON.stringify(rc, null, 2));
  report.push({ file: `${p.file}.glb`, name: rc.name, seed: p.seed, style: STYLE, faction: p.faction, role: p.role, height: p.height, tris: ch.stats.triangles, clips: rc.mesh.clips,
    outfit: Object.entries(rc.outfit).filter(([, v]) => v.id !== 'none').map(([k, v]) => `${k} ${v.id}${v.pattern ? ` (${v.pattern})` : ''} ${v.color}`).join(', ') + (p.rifle ? '; rifle clips enabled (no rifle mesh)' : ''), kb: Math.round(glb.length / 1024) });
  console.log(`${p.file.padEnd(12)} ${ch.stats.triangles} tris ${(glb.length / 1024).toFixed(0)} KB ${rc.mesh.clips.length} clips`);
}
writeFileSync(join(out, 'characters.report.json'), JSON.stringify(report, null, 2));
