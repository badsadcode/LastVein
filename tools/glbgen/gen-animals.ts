/**
 * The Lost Vein: animal GLBs from BadZoo (run from a BadZoo checkout with `npx tsx gen-animals.ts <outDir>`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateAnimal } from './src/core/animal';
import { presetRecipe, blendRecipes } from './src/core/species';
import { mergeRecipe, type AnimalRecipe } from './src/core/recipe';
import { exportGlb } from './src/export/gltf';

const out = process.argv[2] ?? 'out';
const TEX = Number(process.env.TEX ?? 512);
mkdirSync(out, { recursive: true });

type Job = { file: string; make: () => AnimalRecipe; tris: number };
const preset = (sp: string, seed: number) => () => presetRecipe(sp, seed);
const JOBS: Job[] = [
  {
    // a mule is a donkey x horse: blend 35% horse into the donkey, add bridle + blanket (no saddle)
    file: 'mule', tris: 1200,
    make: () => {
      const rc = blendRecipes(presetRecipe('donkey', 7), presetRecipe('horse', 7), 0.35);
      return mergeRecipe(rc, {
        name: 'Jenny', species: 'mule', seed: 7,
        coat: { base: '#6e5a48', belly: '#cfc2b0', mane: '#2e2620', earTip: '#2e2620' },
        tack: { saddle: false, bridle: true, blanket: true, barding: 'none', cloth: '#8a4a2a', leather: '#4a3020' },
      } as any);
    },
  },
  { file: 'horse', tris: 1200, make: () => mergeRecipe(presetRecipe('ridinghorse', 3), { tack: { cloth: '#7a3a26', leather: '#4a2e1c' } } as any) },
  { file: 'coyote', tris: 900, make: preset('coyote', 1) },
  { file: 'cougar', tris: 1000, make: preset('cougar', 1) },
  { file: 'bighorn', tris: 1100, make: preset('bighorn', 1) },
  { file: 'pronghorn', tris: 1000, make: preset('pronghorn', 1) },
  { file: 'hare', tris: 600, make: preset('hare', 1) },
  { file: 'black_bear', tris: 1100, make: preset('blackbear', 1) },
];

const only = process.argv.slice(3);
const report: any[] = [];
for (const j of JOBS) {
  if (only.length && !only.includes(j.file)) continue;
  const rc = j.make();
  rc.mesh = { ...rc.mesh, tris: j.tris, texture: TEX };
  const an = generateAnimal(rc);
  const glb = exportGlb(an);
  writeFileSync(join(out, `${j.file}.glb`), glb);
  writeFileSync(join(out, `${j.file}.badzoo.json`), JSON.stringify(rc, null, 2));
  const s = an.stats;
  const clips = (an as any).clips?.map((c: any) => c.name) ?? [];
  report.push({ file: `${j.file}.glb`, species: rc.species, seed: rc.seed, tris: s.tris, height: +s.height.toFixed(2), kb: Math.round(glb.length / 1024), clips });
  console.log(`${j.file.padEnd(11)} ${rc.species} seed ${rc.seed}: ${s.tris} tris h=${s.height.toFixed(2)}m ${(glb.length / 1024).toFixed(0)} KB  [${clips.join(', ')}]`);
}
writeFileSync(join(out, 'animals.report.json'), JSON.stringify(report, null, 2));
