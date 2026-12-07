# THE LOST VEIN
*Somewhere beneath the Arizona dust, a fortune awaits.*

**Bad Ideas Works | Game design brief | December 2026**

## 1. Vision

An original, single-player frontier prospecting adventure inspired by the freedom, simplicity and atmosphere of the 1989 Amiga game Lost Dutchman Mine. The Lost Vein should be a complete, replayable game that runs directly from GitHub Pages, with modern 3D presentation but modest gameplay complexity.

The player arrives in a fictional Arizona mining settlement in 1896 with a mule, basic equipment, a little cash and rumors of a forgotten gold deposit. There are many ways to make a living, but the ultimate goal is to discover and recover the legendary vein.

This is not a remake of the original's assets, maps, characters or interface. Create an original world, writing, artwork and mechanics in the same spirit.

## 2. Design pillars

- Freedom: choose where to travel and how to earn money.
- Adventure: explore, discover landmarks and follow clues.
- Risk versus reward: decide when to leave town, enter a cave or return with your findings.
- Atmosphere: dusty trails, creaking saloons, wind through canyons and lantern-lit mines.
- Simplicity: handful of understandable systems, no elaborate crafting trees.
- Replayability: seeded prospecting opportunities and a different mystery each new game.

## 3. Technology and presentation

- TypeScript, Babylon.js and Vite; use WebGPU where supported, with a WebGL2 fallback.
- Deploy the static production build to GitHub Pages using GitHub Actions. No backend, login, API key or server-side simulation required.
- Use modern PBR materials, shadows, fog, terrain meshes, instancing and restrained post-processing. Prioritize modest office PCs and integrated graphics; offer low/high quality settings.
- Use original stylized low-poly 3D assets with convincing materials and lighting. Import GLB assets where useful from BadCharacters, BadGun, BadZoo and BadWorld without modifying those repositories.
- Mouse/keyboard controls. Save locally, with export/import of save files as JSON.
- Keep loading times short and let the player pause immediately.

## 4. World and travel

The game takes place in a fictional district inspired by the Sonoran Desert and Superstition Mountains. It is not a geographically accurate reconstruction.

Use a regional travel map with visible roads, trails, waterways, elevation and discoverable landmarks. Moving between map locations consumes time and supplies. Enter a location to explore a compact 3D scene on foot. Use third-person or an elevated perspective with an optional closer inspection camera. Avoid seamless terrain streaming and huge distances.

Locations:
- One main settlement, **Copper Hollow**, with a general store, saloon, assay office, stable and noticeboard.
- Desert trails, canyons, dry washes, riverbanks, springs and campsites.
- Abandoned shafts, caves, ruins and old mining camps.
- Hidden prospects and the legendary vein.

Each location has a recognizable layout and a few interesting interactions. Reuse modular terrain and environment assets, vary details through a seeded generator, and retain discoveries in the save.

## 5. Core loop

1. Visit town, buy provisions and equipment, speak with residents and inspect rumors.
2. Choose a destination, pack the mule and travel.
3. Explore a location, pan for gold, prospect, mine, fish or investigate a clue.
4. Decide whether to continue or return before supplies run low.
5. Sell findings, replenish supplies, repair equipment and upgrade tools.
6. Gradually narrow the search for the lost vein.

A short session should allow a complete trip or meaningful progress. There is no mandatory daily grind.

## 6. Mechanics

### Supplies and travel
Track food, water, health, daylight, money and pack capacity. Travel costs depend on route length and terrain. Water sources, camps and town services offer recovery. Use readable warnings rather than constant micromanagement. A mule increases carrying capacity; it needs basic care, not a separate animal simulator.

### Prospecting and panning
Prospecting tools reveal signs of mineralization, not precise deposit coordinates. Inspect river gravels, quartz outcrops and old workings. Use a short, skill-based panning interaction involving washing away sediment while retaining heavier particles. Results depend on the deposit and technique. Allow a faster automatic option.

### Mining
Enter small mine interiors equipped with a lantern and pick. Inspect promising seams, break ore, collect samples and manage light and carrying capacity. Hazards include loose rock, unstable passages and occasional wildlife. Recoverable gold and depleted seams persist across visits. Keep the loop satisfying without voxel excavation or industrial automation.

### Fishing and hunting
Fishing is a simple optional timing activity at suitable waterways. Hunting is an optional source of food and trade goods, using an original animal AI and basic firearm handling. Neither is necessary to finish the game.

### Encounters
Occasional wildlife, rattlesnakes, weather events, stranded travelers and bandits add uncertainty. Most trouble can be avoided by choosing routes, retreating or resolving encounters peacefully. Combat is secondary, with straightforward aiming, limited ammunition and clear feedback.

### Economy and equipment
Sell gold and ore at the assay office. Buy provisions, lantern fuel, ammunition, fishing gear, maps and better tools. Distinguish gold dust, nuggets and valuable specimens. Prices can vary modestly, but do not build a full economic simulation. Saloon dice or card games use only fictional in-game currency and offer optional diversions.

### Mystery
Rumors, old journals, survey notes and landmarks provide complementary clues. The player records discoveries in a notebook and marks candidates on the map. Generate a coherent chain of clues leading to a viable hidden site, not arbitrary riddles or a random pixel hunt. Every seed must have a solvable route to the legendary deposit.

## 7. Progression and ending

Start with enough resources for a small expedition. Ordinary gold discoveries finance better equipment and longer trips. Information is as important as wealth.

The win condition is discovering the legendary vein, recovering a meaningful sample and returning to have the claim verified. Show a summary of time spent, wealth, discoveries and adventures. Let players continue prospecting afterward or begin a new seeded adventure.

If the player is defeated, offer recovery at town with a meaningful loss or reload the last save. Optional harder mode can be added later, not required for the first release.

## 8. Interface and atmosphere

- Main menu: New Adventure, Continue, Settings.
- Travel map: routes, landmarks, destination costs, weather and notes.
- Exploration HUD: compact health/provisions indicators, contextual actions and compass.
- Inventory: clear item icons, quantities, weights and quick-use slots.
- Notebook: discoveries, rumors and clues.
- Town: approachable NPC dialogue and transaction panels.
- Warm parchment, worn leather and brass visual accents; readable typography, restrained ornamentation.

Use original environmental audio: desert wind, footsteps on gravel, birds, mule tack, water, pick strikes, lantern hiss and distant thunder. Sparse instrumental Western music; quiet exploration should be allowed to breathe. Do not reuse original game music or assets.

## 9. Complete first-release scope

Build a complete playable loop, not a technology demo:
- One functioning town and approximately 12–18 explorable locations, including several mines and river sites.
- Travel map, supplies, time, inventory, local saves and settings.
- Gold panning, prospecting, mining, selling and purchasing.
- Fishing, camping and a small variety of meaningful encounters.
- Original NPC dialogue and a coherent, seed-dependent mystery with a reachable ending.
- Accessible controls, quality presets, sound and polished menus.
- Static GitHub Pages deployment and a README covering controls, build and deployment.

Prioritize these features over additional content. Hunting, richer combat, more locations and elaborate animations may be expanded once the core is fun.

## 10. Explicitly out of scope

No enormous seamless open world, multiplayer, real-time faction simulation, base construction, complex crafting, procedural continents, soft-body physics, realistic geology simulator, elaborate RPG skill trees or compulsory combat. No new engine or generator required.

## 11. Implementation handoff

Build the game as an original, complete browser adventure. Keep gameplay systems separate from scene rendering and content definitions. Use deterministic seeded random generation for deposits and clue placement; separate changing state from static content. Save stable IDs rather than transient scene objects. Verify that a fresh save supports a complete round trip from buying supplies to finding/selling gold and that a full clue chain leads to the ending. Test the production build with relative asset URLs under a GitHub Pages repository subpath, including reload and save persistence. Handle WebGPU initialization failure gracefully.

Make sensible creative decisions where this document leaves details open. Use existing assets if available, otherwise create original lightweight placeholders and polish them in context. Focus on a satisfying, atmospheric finished game rather than an extended series of pre-alpha slices.

**The guiding question:** Is it enjoyable to spend fifteen minutes exploring the desert, and tempting to return for one more expedition?
