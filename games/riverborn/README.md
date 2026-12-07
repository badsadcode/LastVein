# Riverborn — M1 prototype (the full loop)

The second milestone of [the brief](Riverborn.md), a vertical slice that asks *does work-then-reward feel good?*

**The trip:** Elder Nkasa of Bosambe needs three hardwood roof beams (mahogany or iroko, 5 m or longer).
Paddle Kito upriver to the forest landing (red cloth on a pole) and go ashore (`E`). Fell the trees,
trim the crowns, cut the trunks into logs and get them down the mud chute into the bay. Lash a raft,
launch it and ride the current home. There's no way to fail: a short delivery is still welcome.

**Paddling**

| Input | Action |
| --- | --- |
| `A` / `D`, left / right mouse | Stroke on that side. Alternate in an easy rhythm (the pips fill and a kalimba answers); hold to sweep-turn |
| `S` / `Q` / `E` | Back stroke / pole off the bottom (shallows) / hold the bank to rest (or go ashore at the landing) |

**In the forest**

| Input | Action |
| --- | --- |
| `W A S D`, `Shift`, mouse | Walk, run, look |
| Hold and release the mouse (or `Space`) | Swing the axe; release at the top of the swing for a clean stroke. With the lever, heave |
| `Q` (or `1` / `2`) | Axe / lever |
| `F` | Take skids from the pile, lay them as rails, pick them up |
| `B` | Raft bay: drag logs side by side (`R` / wheel turns them), hold on a gold ring to lash, `L` to launch |

Felling works like the real thing: cut a notch on the side you want the tree to fall, then the back
cut opposite it. Logs only roll sideways, so push near one end to swing one round. Mud is sticky,
skids and the chute are slippery, and ebony sinks.

**On the raft:** `A` / `D` or the mouse buttons swing the stern oar, `Space` poles toward where you
look, and `Tab` lets the river hurry. Snags and rocks loosen the lashings, and a log can break free.

**Everywhere:** `M` map · `J` journal · `F3` current arrows · `H` help · `Esc` pause (with a *timing
assist* option that makes every stroke and lashing count as at least good).

## How it works

- `src/river/course.ts` — a meandering river (Kinoshita curve) with a cross-section model: deep, fast
  water on the outside of bends, a slack point bar (and sandbars) inside, eddies behind rocks and snags.
- `src/sim/canoe.ts` — the canoe as a rigid body with two-point drag against the local current, stroke
  timing (rushed strokes are weak and tiring, a steady alternating rhythm earns a small bonus), grounding,
  poling and holding on. Tested in `tests/riverborn.test.ts`, including "the inside of the bends is the
  fast way upstream".
- `src/render/water.ts` — the water shader, written in both WGSL and GLSL: flow-mapped ripples that
  move with the current, murky depth colour, and an analytic reflection of the jungle walls.
- `src/render/world.ts` — terrain carved around the channel, thin-instanced jungle on the banks and a
  cheap canopy surface for the forest beyond, mountains, the village and the landing.
- `src/sim/valley.ts` — the forest landing: the clearing, the chute, the bay and the stand of trees.
- `src/sim/timber.ts`, `src/sim/logs.ts` — species, felling (notch and back cut), the fall, and logs as
  rolling and floating rigid bodies (rolling resistance by ground, collisions, the bay's boom).
- `src/sim/raft.ts`, `src/sim/commission.ts` — lashing spots, raft groups and stats, the raft's ride
  (stern oar as sweep and rudder, poling, knocks wearing lashings loose) and the elder's verdict.
  Tested in `tests/timber.test.ts`.
- `src/modes/` — each act of the trip (canoe, forest, raft) is a Mode; `src/game.ts` owns the scene,
  the clock, input, camera, HUD, map, journal and pause.
- `src/render/vegetation.ts` — Tom's rainforest model pack (kapok, mahogany, fig, raffia palm, shrubs,
  arrowleaf, lianas, vine curtains): the front rows of the banks, vines hanging over the water, and the
  crowns of the landing's great trees. The pack is squeezed into one 3.6 MB file,
  `public/games/riverborn/assets/vegetation.glb`, by `tools/pack-vegetation.mjs` (one shared atlas
  texture, quantized meshes, full-detail trees only for the landing).
- `src/audio.ts` — all sound is synthesized (no files).

Ideas borrowed from Tom's Godot river project: flow-mapped two-phase ripples, one wave function shared
by the shader and the buoyancy, per-point hull forces, and Kinoshita meanders.
