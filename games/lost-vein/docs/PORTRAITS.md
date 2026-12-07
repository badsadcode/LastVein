# Character portraits

The game shows a portrait when it finds an image file for a character. Until then it shows a
painted placeholder (dialogue characters), or no frame at all (the others). Portraits can be added
one at a time, in any order, and none of them is required.

## File format

| | |
|---|---|
| **Folder** | `public/games/lost-vein/assets/portraits/` |
| **File name** | the character's ID from the table below, in lowercase: `ned.webp`, `bandit_leader.webp` |
| **Format** | WebP preferred (quality 80–85). PNG and JPEG also work. If several exist, the game uses the first it finds in this order: `.webp`, `.png`, `.jpg`. |
| **Aspect ratio** | **4:5 portrait** (width:height) |
| **Size** | **800 × 1000 px** recommended. The minimum is 480 × 600. Anything larger only adds download time. |
| **File size** | aim for under 200 KB each |
| **Colour** | sRGB, opaque. Transparency isn't needed because the frame has no background of its own. |
| **Framing** | Head and shoulders, with the face centred in the upper two-thirds. Keep important detail out of the outer ~5%: the leather frame and the crop can cover it. |

The game displays portraits at 120 × 150 (dialogue) or 96 × 120 (encounters, notebook, stable),
using `object-fit: cover`. An image that is not quite 4:5 is cropped to fill the frame rather
than stretched.

To publish them, add the files to `public/games/lost-vein/assets/portraits/` and push to `main`. The site rebuilds
by itself.

## Art direction (all portraits)

Keep these the same across every portrait so the set looks like one game:

- **Setting:** Arizona Territory, 1896. Hot, dusty and sun-bleached. Clothing of the 1880s–90s American West.
- **Style:** painterly, like an oil sketch or an illustrated western novel. Not photographic
  (except Thorne, below), and not cartoonish or anime.
- **Light:** warm late-afternoon light from one side.
- **Background:** plain, soft and warm: ochre, terracotta or dark umber. No detailed scenery.
- **Palette:** earthy browns, rust, faded indigo and brass. Avoid saturated modern colours.
- **Mood:** characterful and a little weathered. Everyone here has squinted at the sun for years.
- **No text, logos, frames or watermarks in the image.** The game draws its own frame.

Clothing notes marked *(matches 3D model)* describe what that character's 3D model wears in
town. Keep those details so players recognise who they're talking to.

## The characters

### Dialogue characters (always shown: a placeholder until an image is added)

These appear beside the conversation whenever you talk to someone.

| ID | Name | Where you meet them |
|---|---|---|
| `hattie` | Hattie Bloom | General store, Copper Hollow |
| `gus` | Gus Abernathy | The Thirsty Lizard saloon |
| `ned` | Old Ned Pryor | Sitting in the saloon |
| `ambrose` | Ambrose Kettle | Kettle Assay Office |
| `mateo` | Mateo Reyes | Reyes Livery & Feed (stable) |
| `silas` | Silas the Hermit | Hermit Canyon, out in the hills |

#### `hattie`: Hattie Bloom, storekeeper
A brisk, sharp-witted woman in her mid-forties who runs Bloom's General Store and has outlasted
every greenhorn who ever came through. She's kind underneath, but she sells the advice with the
beans: *"Water first, gold second."* She has a dry half-smile, as if she's already guessed what
you can't afford.
- **Look:** dark brown hair pinned up in a practical bun, a few loose strands. *(matches 3D model)*
- **Clothes:** a cream slouch hat with a dark red band, a blue-grey wool coat, and a mustard-yellow
  scarf at the throat. *(matches 3D model)* She might have a pencil tucked behind one ear.
- **Expression:** amused and appraising, one eyebrow slightly raised.

#### `gus`: Gus Abernathy, saloon keeper
He owns the Thirsty Lizard and is a big, steady man in his late thirties. He hears every rumour
in the district and passes them on for the price of a meal. He's friendly but sizes up every
newcomer, and he runs the chuck-a-luck dice table in the corner.
- **Look:** tall and broad-shouldered, with short black hair, a thick black moustache and a clean jaw. *(matches 3D model)*
- **Clothes:** a white shirt with rolled sleeves and a deep red waistcoat with brass buttons. *(matches 3D model)*
  A bar towel over one shoulder is optional.
- **Expression:** an easy welcoming grin. His eyes stay watchful.

#### `ned`: Old Ned Pryor, the old-timer
He's past seventy and has sat in the same saloon corner since before Copper Hollow was a town.
He knew Elias Thorne and watched him die upstairs in 1871. He tells the legend to anyone who buys
him a drink, and he enjoys being the keeper of the story a little too much.
- **Look:** a lined, leathery face and twinkling pale eyes. Grey hair and a big grey moustache. *(matches 3D model)*
- **Clothes:** a battered black bowler hat, a cream collarless shirt and a dark green waistcoat with
  tarnished gold buttons. *(matches 3D model)*
- **Expression:** a conspiratorial grin, leaning in as if about to tell you a secret. A glass of whiskey at the edge of the frame would suit him.

#### `ambrose`: Ambrose Kettle, assayer
He's a precise, bookish man around fifty who runs the assay office his father founded. His father
weighed Thorne's ore in 1871, and the old ledger is still in a back drawer. He is scrupulously
honest, rather dry, and secretly longs for something exciting to happen. He is the one who
verifies your claim at the end.
- **Look:** slim, with reddish-ginger hair and a neat ginger goatee. *(matches 3D model)* Wire spectacles
  pushed down his nose would be a nice touch.
- **Clothes:** a grey flat cap, a pale blue-grey shirt, and a charcoal waistcoat with silver buttons. *(matches 3D model)*
  He might have sleeve garters, or a jeweller's loupe on a cord.
- **Expression:** a sceptical, measuring look over his spectacles.

#### `mateo`: Mateo Reyes, livery stable
He's a lean, capable young man in his late twenties who runs the stable. He likes animals more than
people, and he is very fond of Biscuit, your mule. He's practical and patient. He gives road
advice and, when the mule bolts, fetches her home.
- **Look:** wiry and strong, with sun-bleached sandy hair that's messy from work, and light stubble. *(matches 3D model)*
- **Clothes:** a work shirt, worn leather work gloves, tall boots and a plain belt. *(matches 3D model)* Bits of hay on him are fine.
- **Expression:** a calm, friendly half-smile, the look of someone who's good with nervous animals.

#### `silas`: Silas the Hermit
He's a gaunt man in his sixties who has lived alone in Hermit Canyon for thirty years. He knew
Thorne and watched him hide his journal pages. He's suspicious and gruff, and he answers nothing
on an empty stomach. Bring him food and he becomes a grudging ally.
- **Look:** a long weathered face, deep-set wary eyes, brown hair going grey, and a heavy drooping moustache
  (*matches 3D model*). He's unkempt: shaggy hair and a few days of stubble.
- **Clothes:** a dark, sweat-stained slouch hat and a long worn dark-brown coat over a faded waistcoat. *(matches 3D model)*
  A rifle strap over one shoulder is optional. He's patched and dusty all over.
- **Expression:** arms crossed and a narrow-eyed, distrustful stare.

### Trail encounter characters (frame hidden until an image exists)

These appear beside the encounter text while travelling. The scene banner above them stays as it is.

| ID | Name | Encounter |
|---|---|---|
| `bandit_leader` | The bandit leader | "Riders on the trail" |
| `stranded_traveller` | The stranded traveller | "A stranded traveller" |
| `old_prospector` | The old prospector | "A fellow prospector" |

#### `bandit_leader`: the bandit leader
He leads three riders who block the trail and demand a "toll". He's polite in a way that's worse
than shouting. The encounter can usually be talked out of, paid off, or outrun.
- **Look:** hard and lean, with black messy hair under the hat and dark stubble. *(matches 3D model)*
- **Clothes:** a black slouch hat and a **dark red bandana pulled up over his nose**. Add a long tan duster coat and a
  cartridge bandolier across his chest. *(matches 3D model)*
- **Expression:** only his eyes show, and they're cool and amused. A rifle across the saddle may just show at the bottom edge.

#### `stranded_traveller`: the stranded traveller
A city man, perhaps a drummer (a travelling salesman), whose horse died under him in the heat. He's
found sitting in the thin shade of a palo verde, near the end of his strength. If you give him water,
he tells you about a place worth prospecting.
- **Look:** around forty. Sunburnt, with cracked lips and a dusty, sweat-streaked face.
- **Clothes:** a once-smart brown town suit, now filthy. A collar hangs loose, his tie is undone, and a crushed derby hat sits askew.
- **Expression:** exhausted and pleading, close to tears from relief or despair.

#### `old_prospector`: the old prospector
He's a cheerful desert rat camped by the trail with his burro and a coffee pot on the fire. He's
been looking for gold for forty years and has found just enough to keep looking. He trades a tip
for company.
- **Look:** sixties, wiry and brown as a saddle. He has a big tangled white beard and bright eyes in deep crow's feet.
- **Clothes:** a shapeless, sun-faded hat; a red flannel shirt with suspenders. His tin coffee cup is optional.
- **Expression:** a broad, gap-toothed grin, glad of the company.

### Others

| ID | Name | Where it appears |
|---|---|---|
| `thorne` | Elias Thorne | Notebook, "Thorne's trail" tab |
| `biscuit` | Biscuit the mule | The livery stable panel |

#### `thorne`: Elias Thorne (1871)
He's the prospector at the heart of the mystery. In 1871 he walked into town with a sack of
rose-quartz ore full of gold. Three days later he walked back out. He returned that May coughing
blood and died before filing a claim. He hid his journal in pieces and cut his mark, a T with a bar
under it, by the diggings. Players never meet him. They only follow him.
- **Special style:** make this one look like an **old 1870s photograph** (a tintype or albumen print),
  so it reads as a keepsake rather than a living character. Use sepia or warm grey tones, a
  slightly vignetted and scratched surface, and a stiff, formal studio pose.
- **Look:** around forty-five. Gaunt and stubborn, with hollow cheeks, a dark full beard and intense pale eyes that look straight into the camera.
- **Clothes:** a prospector in his best: a slouch hat held in his hands or worn, a dark wool coat over a collarless shirt. There may be a piece of quartz on the table beside him.
- **Expression:** unsmiling and determined, like a man who knows something.

#### `biscuit`: Biscuit the mule
She's your pack mule. She's patient, opinionated and occasionally immovable, and she bolts for
home if neglected. Portraits of animals work best close up.
- **Look:** a dark brown mule with long expressive ears, a pale muzzle and pale rings around her eyes.
- **Tack:** a simple leather bridle and a red saddle blanket. *(matches 3D model)*
- **Framing:** the head and neck, with her ears filling the top of the frame.
- **Expression:** her ears are half back, and she gives you a look of deep scepticism.

## Not in the portrait slots

These characters exist in the game but have no portrait slot. Say the word if you want one added:

- **The player** (the prospector you play): full brown beard, slouch hat, rust-red shirt, dark
  waistcoat. They could appear on the end-of-game summary screen.
- **Unnamed rumour-mongers and bandits** in Gus's rumours and the encounter text.
