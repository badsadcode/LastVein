// GLB model loading and instancing. Containers are loaded once per scene and cloned per use.

import { LoadAssetContainerAsync, type AnimationGroup, type AssetContainer, type Scene, TransformNode, type AbstractMesh } from '@babylonjs/core';
import '@babylonjs/loaders/glTF';

const BASE = `${import.meta.env.BASE_URL}assets/models/`;

export class ModelLibrary {
  private containers = new Map<string, Promise<AssetContainer>>();
  constructor(private scene: Scene) {}

  load(file: string): Promise<AssetContainer> {
    let p = this.containers.get(file);
    if (!p) {
      p = LoadAssetContainerAsync(BASE + file, this.scene, { pluginExtension: '.glb' });
      this.containers.set(file, p);
      p.catch((e) => console.warn(`[LostVein] could not load ${file}`, e));
    }
    return p;
  }

  preload(files: string[]) {
    for (const f of files) this.load(f).catch(() => undefined);
  }

  async instance(file: string, parent: TransformNode | null): Promise<Actor | null> {
    try {
      const c = await this.load(file);
      const inst = c.instantiateModelsToScene((n) => n, false, { doNotInstantiate: true });
      const root = new TransformNode(`actor:${file}`, this.scene);
      for (const n of inst.rootNodes) n.parent = root;
      if (parent) root.parent = parent;
      return new Actor(root, inst.animationGroups, inst.rootNodes);
    } catch {
      return null;
    }
  }
}

/** An animated character or animal instance. */
export class Actor {
  current: AnimationGroup | null = null;
  currentName = '';
  private groups = new Map<string, AnimationGroup>();
  meshes: AbstractMesh[] = [];

  constructor(public root: TransformNode, groups: AnimationGroup[], rootNodes: any[]) {
    for (const g of groups) {
      g.stop();
      this.groups.set(g.name, g);
    }
    for (const n of rootNodes) {
      if ((n as AbstractMesh).getTotalVertices) this.meshes.push(n as AbstractMesh);
      for (const m of n.getChildMeshes?.(false) ?? []) this.meshes.push(m);
    }
  }

  has(name: string) {
    return this.groups.has(name);
  }

  /** Cross-fade to a clip. Falls back through alternatives if a clip is missing. */
  play(names: string | string[], loop = true, speed = 1): AnimationGroup | null {
    const list = Array.isArray(names) ? names : [names];
    const name = list.find((n) => this.groups.has(n));
    if (!name) return null;
    const g = this.groups.get(name)!;
    if (this.currentName === name && g.isPlaying) {
      g.speedRatio = speed;
      return g;
    }
    const prev = this.current;
    g.start(loop, speed, g.from, g.to, false);
    g.setWeightForAllAnimatables(prev ? 0 : 1);
    this.current = g;
    this.currentName = name;
    if (prev && prev !== g) {
      let w = 0;
      const step = () => {
        w = Math.min(1, w + 0.12);
        g.setWeightForAllAnimatables(w);
        prev.setWeightForAllAnimatables(1 - w);
        if (w < 1) requestAnimationFrame(step);
        else prev.stop();
      };
      requestAnimationFrame(step);
    }
    return g;
  }

  setSpeed(s: number) {
    if (this.current) this.current.speedRatio = s;
  }

  castShadows(gen: { addShadowCaster: (m: AbstractMesh, children?: boolean) => void } | null) {
    if (!gen) return;
    for (const m of this.meshes) gen.addShadowCaster(m, false);
  }

  dispose() {
    for (const g of this.groups.values()) g.dispose();
    this.root.dispose(false, false); // materials are shared with the container
  }
}
