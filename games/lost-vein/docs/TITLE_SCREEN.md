# Title screen art

The main menu can show a painted background and a logo. Both are optional and independent. Without
them, the menu uses its built-in sunset with mesa silhouettes and the text title.

| File | Required format | Replaces |
|---|---|---|
| `public/games/lost-vein/assets/title/background.webp` (or `.png` / `.jpg`) | opaque image | the built-in sunset and mesas |
| `public/games/lost-vein/assets/title/logo.webp` (or `.png`) | **transparent** image | the text title "THE LOST VEIN" |

The tagline ("Somewhere beneath the Arizona dust, a fortune awaits."), the buttons, the seed box
and the footer are always drawn by the game, so leave them out of the artwork.

To publish, add the files and push to `main`.

## Background: `background.webp`

| | |
|---|---|
| **Aspect ratio** | 16:9 landscape |
| **Size** | **1920 × 1080 px** (2560 × 1440 is fine if it stays under the file-size limit) |
| **Format** | WebP preferred (quality ~85). PNG and JPEG also work. |
| **File size** | aim for under 500 KB. It's the first thing anyone downloads. |
| **Colour** | sRGB, opaque |
| **Text** | none: no title, logo, signature or watermark |

### Composition and safe areas

The image is scaled to cover the whole window, so different screen shapes crop it:

- **4:3 and narrow windows** lose the left and right edges. Keep anything important inside the
  middle **1440 px** of the width.
- **Ultrawide (21:9)** screens lose the top and bottom. Keep anything important inside the middle
  **810 px** of the height.

The menu sits in the **centre**: the title in the upper-middle, then a column of four buttons about
**300 px wide**. The game darkens a soft oval behind it. So:

- **Keep the centre calm.** Use sky, distant desert or soft dust there, and avoid faces or key
  details. A focal point there would sit behind the buttons.
- **Put the interest at the sides and the horizon.** Good spots are a lone prospector and mule in
  the lower-left or lower-right third, or a mine entrance, saguaros or a mesa at the edges.
- **Don't make the upper-middle too bright.** The logo or title sits there and needs contrast.
  Dusk or late golden hour works best.

### Art direction

Match the character portraits so the game feels like one piece:

- **Style:** the same detailed pixel-art painting as the portraits, with the same chunky texture.
- **Scene idea:** the Tinaja District at sunset, 1896. Red mesas and a needle-like rock spire against
  a burning orange-to-violet sky. Long shadows, a dusty trail winding toward the mountains, and
  saguaros silhouetted along it. Somewhere small at one side: a prospector leading a pack mule, or
  the dark mouth of an old timbered mine. If you want a hint of the mystery, add a faint glint of
  gold or rose quartz in the rocks.
- **Palette:** burnt orange, terracotta, dusty violet and deep umber, with brass-gold highlights.
- **Mood:** vast, quiet and a little lonely. It should feel like the start of a long walk.

## Logo: `logo.webp`

| | |
|---|---|
| **Content** | the words **THE LOST VEIN**, lettered |
| **Size** | about **1200 × 400 px** (wide). It is shown up to 640 px wide, or 80% of the screen on small screens. |
| **Format** | WebP or PNG **with transparency**. JPEG is ignored because it can't be transparent. |
| **Background** | fully transparent, trimmed close to the lettering with roughly 20 px of padding |
| **File size** | under 150 KB |

### Logo direction

- **Feel:** a western wood-type or wanted-poster face, slab serif or Tuscan style, in **brass or gold**
  with a dark brown outline or bevel. It must stay readable over a bright sunset and a dark sky.
- **Optional touches:** a pick and pan crossed behind the words, a thin vein of gold running through
  "VEIN", or a rose-quartz gem dotting a letter.
- The game adds a soft drop shadow, so the logo doesn't need its own large shadow.
