import { Engine, Scene, ArcRotateCamera, HemisphericLight, DirectionalLight, Vector3, SceneLoader, Color4 } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';
window.loadGlb = async (url, clip, t) => {
  const canvas = document.getElementById('c');
  const engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.82, 0.74, 0.6, 1);
  new HemisphericLight('h', new Vector3(0, 1, 0), scene).intensity = 0.8;
  const d = new DirectionalLight('d', new Vector3(-0.5, -1, -0.8), scene); d.intensity = 1.2;
  const res = await SceneLoader.ImportMeshAsync('', '', url, scene);
  const names = res.animationGroups.map((g) => g.name);
  res.animationGroups.forEach((g) => g.stop());
  let tris = 0; for (const m of res.meshes) if (m.getTotalIndices) tris += (m.getTotalIndices() || 0) / 3;
  const root = res.meshes[0];
  const bb = root.getHierarchyBoundingVectors(true);
  const g = res.animationGroups.find((a) => a.name === clip);
  if (g) { g.start(false, 1, g.from, g.to); g.goToFrame(g.from + (g.to - g.from) * t); g.pause(); }
  const tmp = new ArcRotateCamera('tmp', 0, 1, 5, Vector3.Zero(), scene); scene.render();
  const b2 = root.getHierarchyBoundingVectors(true);
  const h = b2.max.y - b2.min.y, cy = (b2.max.y + b2.min.y) / 2;
  const cam = new ArcRotateCamera('cam', Math.PI / 2 - 0.5, 1.35, Math.max(h, b2.max.z - b2.min.z) * 1.5, new Vector3((b2.max.x + b2.min.x) / 2, cy, (b2.max.z + b2.min.z) / 2), scene);
  cam.minZ = 0.01; scene.activeCamera = cam;
  await scene.whenReadyAsync();
  for (let i = 0; i < 3; i++) scene.render();
  return { names, tris, min: bb.min.asArray(), max: bb.max.asArray() };
};
