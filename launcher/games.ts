// The games on the shelf. Add an entry here (and a page in vite.config.ts) to publish a new game.

export interface GameEntry {
  id: string;
  title: string;
  tagline: string;
  blurb: string;
  /** Page to open, relative to the launcher. Omit while the game is not playable yet. */
  href?: string;
  /** Status badge, e.g. "In development". */
  status?: string;
  /** Secondary link (e.g. the design brief). */
  extra?: { label: string; href: string };
  /** Card art: a background image and an optional transparent logo, relative to the launcher. */
  art?: { background: string; logo?: string };
  /** Fallback card painting when there is no art yet. */
  paint?: 'jungle-river';
}

export const GAMES: GameEntry[] = [
  {
    id: 'lost-vein',
    title: 'The Lost Vein',
    tagline: 'Somewhere beneath the Arizona dust, a fortune awaits.',
    blurb: 'Arizona Territory, 1896. Prospect the rivers and old mines of the Tinaja District, keep yourself and your mule alive, and follow a dead man\'s journal to a legendary gold vein. Every new game is a different mystery.',
    href: './games/lost-vein/',
    art: { background: './games/lost-vein/assets/title/background.webp', logo: './games/lost-vein/assets/title/logo.webp' },
  },
  {
    id: 'riverborn',
    title: 'Riverborn',
    tagline: 'The river is the only road.',
    blurb: 'A relaxing river-and-timber journey in a lush African valley around 1900. Paddle upriver, fell and haul great hardwoods, lash your own raft, then ride the long golden river home.',
    href: './games/riverborn/',
    status: 'Prototype (M0)',
    extra: { label: 'Read the design brief', href: 'https://github.com/badsadcode/LastVein/blob/main/games/riverborn/Riverborn.md' },
    paint: 'jungle-river',
  },
];
