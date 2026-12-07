# glbgen: regenerate public/games/lost-vein/assets/models

Builds the animal and townsfolk GLBs in `public/games/lost-vein/assets/models/` from two procedural generators,
run headless in Node (no browser needed), then optimises them with glTF-Transform and writes
`MANIFEST.md` (triangles, sizes, exact clip names).

| File | What |
|---|---|
| `gen-animals.ts` | BadZoo jobs: species preset, seed, triangle budget, tack (mule = donkey×horse blend) |
| `gen-characters.ts` | BadCharacters jobs: per-character outfit, body, seed and the clip list to export |
| `build.mjs` | runs both, optimises (dedup, resample, prune, `KHR_mesh_quantization`), verifies, writes `MANIFEST.md` |
| `recipes/` | the full recipes the current models were made from (`.badzoo.json` / `.badchar.json`) |
| `verify/` | optional: load every GLB in Babylon in headless Chromium, screenshot it, list its AnimationGroups |

Generator versions used: BadZoo `fc88423`, BadCharacters `820d7d9`, BadGun `f36a707`
(BadCharacters' `vendor/BadGun` submodule; needed even though no gun is embedded), glTF-Transform 4.5.1.

## Rerun

```bash
W=/tmp/glbgen && mkdir -p $W && cd $W
git clone https://github.com/badsadcode/BadZoo.git
git clone https://github.com/badsadcode/BadCharacters.git
git -C BadCharacters submodule update --init      # or: git clone https://github.com/badsadcode/BadGun BadCharacters/vendor/BadGun
(cd BadZoo && npm install) && (cd BadCharacters && npm install)

LV=/path/to/LastVein
cp $LV/tools/glbgen/gen-animals.ts BadZoo/
cp $LV/tools/glbgen/gen-characters.ts BadCharacters/
cp $LV/tools/glbgen/build.mjs .
npm init -y >/dev/null && npm install @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions

node build.mjs --zoo BadZoo --chars BadCharacters --out $LV/public/games/lost-vein/assets/models
```

Takes about a minute. Raw (unoptimised) GLBs and the recipes land in `out/raw/`
(copy the recipes to `recipes/` if you change anything). Env knobs: `TEX=512` (animal atlas size),
`STYLE=stylized` (BadCharacters body style, e.g. `boxy`, `realistic`, `ps1`), `EMBED_WEAPON=1`
(embed a BadGun rifle in the sheriff/bandit/prospector; adds ~260 KB each).
`node build.mjs --skip-gen ...` re-optimises the existing `out/raw` files only.

One file: `npx tsx gen-animals.ts out/raw mule` / `npx tsx gen-characters.ts out/raw bandit`
(the trailing names filter the job list), then `node build.mjs --skip-gen` (note: it rebuilds from
whatever `*.report.json` is in `out/raw`, so run the full generators before a final build).

## Verify in Babylon (optional)

```bash
cd $W && mkdir viewer && cp $LV/tools/glbgen/verify/* viewer/
NODE_PATH=$LV/node_modules BadCharacters/node_modules/.bin/esbuild viewer/entry.js --bundle --format=iife --outfile=viewer/bundle.js
node viewer/shoot.cjs $LV/public/games/lost-vein/assets/models out/shots             # Idle of every file
node viewer/shoot.cjs $LV/public/games/lost-vein/assets/models out/shots bandit.glb:RifleAim:0.5
```

(needs `playwright` resolvable from `viewer/`; writes PNGs and `babylon.json` with the clip names Babylon sees.)

## Changing things

- Clip lists per character are at the top of `gen-characters.ts` (`CORE`, `TALK`, `SIT`, `CLIPS`);
  `npx tsx -e` with `generateCharacter(rc).clips.map(c => c.name)` lists all ~230 available clips.
  Each extra clip costs ~8–12 KB. Rifle clips (`RifleRun`, `RifleCrouchAim`, …) only exist when the recipe has a
  `weapon` (`rifle: true` in a job).
- Garment ids (hats: `slouch`, `bowler`, `flatcap`, `pith`; tops: `longsleeve`, `coat`, `duster`; `armor: waistcoat`,
  `bandolier`; `mask: bandanamask` …) are listed in BadCharacters `src/core/recipe.ts` (`GARMENTS`).
- Animal budgets: `tris` per job in `gen-animals.ts` (tack adds triangles on top of the body budget).
