// Packs Tom's "Riverborn Rainforest Vegetation" GLBs into the single file the game loads:
// public/games/riverborn/assets/vegetation.glb. Each model becomes a node named after its file;
// the atlas texture (embedded in every source file) is kept once, as WebP; meshes are quantized.
// Full-detail trees are kept only for the landing's stand (see KEEP); the banks use LOD1.
//
// Not part of the build (it needs packages the game does not). To run it:
//   mkdir /tmp/pack && cd /tmp/pack && npm init -y && npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions sharp
//   node <repo>/games/riverborn/tools/pack-vegetation.mjs <unzipped pack folder> <repo>/public/games/riverborn/assets/vegetation.glb
// (run node from /tmp/pack so the packages resolve: e.g. cp the script there first).
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { mergeDocuments, dedup, prune, quantize, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';
const SRC = process.argv[2], OUT = process.argv[3];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ sharp });
const files = [];
const KEEP = ['African_Mahogany_C.glb', 'Kapok_B.glb', 'Kapok_C.glb'];
for (const dir of ['Trees', 'Understory', 'Vines', 'LOD1/Trees'])
  for (const f of fs.readdirSync(path.join(SRC, dir)).sort()) {
    if (dir === 'Trees' && !KEEP.includes(f)) continue;
    files.push(path.join(dir, f));
  }
const doc = new Document();
const info = {};
for (const f of files) {
  const src = await io.read(path.join(SRC, f));
  const name = path.basename(f, '.glb');
  // Measure: overall bounds, and the bark radius in the lowest 1.5–3 m (the trunk).
  let min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9], trunk = 0, n = 0;
  for (const m of src.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION'), bark = p.getMaterial()?.getName() === 'Bark';
    const v = [];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); }
      if (bark && v[1] > 1.5 && v[1] < 3) { trunk += Math.hypot(v[0], v[2]); n++; }
    }
  }
  info[name] = { min: min.map((x) => +x.toFixed(2)), max: max.map((x) => +x.toFixed(2)), trunkR: n ? +(trunk / n).toFixed(2) : null };
  const scenesBefore = new Set(doc.getRoot().listScenes());
  mergeDocuments(doc, src);
  // Name the new scene's root nodes after the file, then move them into one scene.
  for (const s of doc.getRoot().listScenes()) if (!scenesBefore.has(s)) {
    const holder = doc.createNode(name);
    for (const c of s.listChildren()) holder.addChild(c);
    s.addChild(holder);
  }
}
const main = doc.getRoot().listScenes()[0];
for (const s of doc.getRoot().listScenes().slice(1)) { for (const c of s.listChildren()) main.addChild(c); s.dispose(); }
doc.getRoot().setDefaultScene(main);
await doc.transform(unpartition(), dedup(), weld(), prune(), quantize(), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 82 }), dedup(), prune());
console.log('textures', doc.getRoot().listTextures().length, 'materials', doc.getRoot().listMaterials().map((m) => m.getName()));
await io.write(OUT, doc);
console.table(info); // height, extents and trunk radius per model, for tuning placement
console.log(`${OUT}: ${fs.statSync(OUT).size} bytes`);
