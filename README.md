# Bad Ideas Works · Games

*Where bad ideas receive suspiciously serious engineering.*

Original games that run in the browser: no install, no account, no server. One repository and one
site, with a launcher page that links to each game.

**Play:** https://badsadcode.github.io/LastVein/

| Game | Status | Folder |
|---|---|---|
| **The Lost Vein**: a frontier prospecting adventure, Arizona 1896 | Playable | [`games/lost-vein`](games/lost-vein/README.md) |
| **Riverborn**: a relaxing river-and-timber journey, Africa c. 1900 | Prototype (M1): the full loop: upriver, timber, raft, home | [`games/riverborn`](games/riverborn/Riverborn.md) |

## Layout

```
index.html, launcher/        the game shelf (a small page with no 3D engine)
games/<id>/index.html        each game's page
games/<id>/src, tests, docs  each game's code, tests and art guides
public/games/<id>/assets/    each game's models and images, served next to its page
tools/                       asset generators
```

Every page uses relative URLs, so the site works from any sub-path, and a renamed repository
keeps working. Each game keeps its saves and settings under its own browser storage keys.

## Development

Requires Node 20+.

```bash
npm install
```

```bash
npm run dev
```

The launcher is at `http://localhost:5173/`, and each game at `/games/<id>/`.

```bash
npm test
```

```bash
npm run build
```

`npm run build` type-checks everything and writes the whole site to `dist/`. Preview it with `npm run preview`.

### Adding a game

1. Create `games/<id>/index.html` and its `src/`, and put its assets in `public/games/<id>/assets/`.
2. Add the page to `build.rollupOptions.input` in `vite.config.ts`.
3. Add a card to `launcher/games.ts`.

All games share one `package.json`, so they share the same Babylon.js, Vite and TypeScript versions.

### Deploying

`.github/workflows/deploy.yml` tests, builds and publishes `dist/` to GitHub Pages on every push to
`main`, or on demand from the Actions tab.

## Credits

Design: Tom, Bad Ideas Works. Engineering: Sage. Art: Bad Ideas Works. All writing, models, textures
and audio are original or procedurally generated.
