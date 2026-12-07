# Riverborn — M0 prototype

The first milestone of [the brief](Riverborn.md): one river, one canoe, and the question
*is paddling against the current fun?*

Play: from the village, paddle upstream to the forest landing (red cloth on a pole), then ride home.

| Input | Action |
| --- | --- |
| `A` / `D`, left / right mouse | Stroke on that side. Alternate in an easy rhythm (the pips fill and a kalimba answers); hold to sweep-turn |
| `S` | Back stroke |
| `Q` | Pole off the bottom (shallows only) |
| `E` | Hold the bank, a rock or a snag to rest |
| `Tab` (hold) | Drift faster when not paddling |
| `M` / `F3` / `H` / `Esc` | Map / current arrows / help / pause |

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
- `src/audio.ts` — all sound is synthesized (no files).

Ideas borrowed from Tom's Godot river project: flow-mapped two-phase ripples, one wave function shared
by the shader and the buoyancy, per-point hull forces, and Kinoshita meanders.
