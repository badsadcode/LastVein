// Original NPCs of Copper Hollow and the back country, with their talk topics.
// Topics are small functions of the game state; services are handled by the UI.

import { subRng } from '../../../../shared/rng';
import { LOCATION_BY_ID } from './locations';
import type { GameState } from '../game/state';
import { discover, has, note, count } from '../game/state';
import type { Mystery } from '../game/mystery';
import { hotPlacer } from '../game/world';
import { hearLegend, learnClue, verifyClaim } from '../game/clues';

export interface Ctx {
  s: GameState;
  m: Mystery;
}

export interface Topic {
  id: string;
  label: string;
  when?: (c: Ctx) => boolean;
  say: (c: Ctx) => string[];
}

export type Service = 'store' | 'assay' | 'stable' | 'saloon' | 'dice' | 'notices';

export interface NpcDef {
  id: string;
  name: string;
  role: string;
  model: string; // GLB file name in assets/models
  idleClip: string;
  greet: (c: Ctx) => string;
  services: Service[];
  topics: Topic[];
}

/** Seeded rumours heard in the saloon. Some are useful, some are just talk. */
export function rumours(c: Ctx): { text: string; reveal?: string }[] {
  const r = subRng(c.s.seed, 'rumours');
  const hot = LOCATION_BY_ID[hotPlacer(c.s.seed)].name;
  const list: { text: string; reveal?: string }[] = [
    { text: `A kid came in last week with a poke of coarse gold from ${hot}. Wouldn't say which bar, but he was grinning like a fool.` },
    { text: 'The Lucky Seven brothers hit a pocket of high-grade in the back drifts just before the accident. Nobody has had the nerve to go back in.', reveal: 'lucky_seven' },
    { text: 'There\'s a cave out past Twin Buttes with water in it, cold as January. Somebody drove a drift off it years ago. Silver, they say.', reveal: 'coldwater_cave' },
    { text: 'Old Silas the hermit lives up a canyon east of Needle Rock. Shoots at strangers, but they say he\'ll talk for a good meal.', reveal: 'hermit_canyon' },
    { text: 'Chuckwalla Canyon\'s got dry gravels nobody bothers with. Too far from water. Which is exactly why nobody\'s worked them.', reveal: 'chuckwalla_canyon' },
    { text: 'Stage driver says riders have been stopping folk on the roads after dark. Travel by day if you\'re carrying.' },
    { text: 'Widowmaker isn\'t worked out, it\'s just badly run. Company men never looked past the first drift.' },
    { text: 'Water at Raven Spring never fails, not even in July. Last sure water before the mountains.' },
    { text: 'If the sky goes black over the mountains, get out of the washes. Lost two freighters that way in \'92.' },
    { text: 'Hattie\'s got a rocker box in the back. Washes three pans of gravel in the time it takes to do one. Pricey, though.' },
  ];
  // Keep the first two (the useful ones) in front; shuffle the rest by seed.
  return [list[0], list[1], ...r.shuffle(list.slice(2))];
}

export const NPCS: Record<string, NpcDef> = {
  hattie: {
    id: 'hattie', name: 'Hattie Bloom', role: 'General store', model: 'traveler.glb', idleClip: 'Idle',
    services: ['store'],
    greet: ({ s }) => (s.visits.copper_hollow > 1 ? '"Back again! Let me guess: beans, oil and something you can\'t afford."' : '"Welcome to Bloom\'s. If it isn\'t on the shelf, you don\'t need it in the desert."'),
    topics: [
      { id: 'advice', label: 'Any advice for a greenhorn?', say: () => [
        '"Water first, gold second. Every fool who dies out there had gold in his pocket and an empty canteen."',
        '"Get a lantern and oil before you go poking in old mines. A prospector\'s hammer will save you from packing out worthless rock. And if you mean to go far, mule barrels."',
      ] },
      { id: 'map', label: 'Tell me about the survey map.', say: ({ s }) => [has(s, 'map')
        ? '"You\'ve got it already. Those lines are from the \'89 survey: decent, if you don\'t mind the surveyor drinking."'
        : '"The 1889 district survey. Shows the Lucky Seven, Black Mesa, the creek and the old ruins. Eight dollars, and worth every cent."'] },
      { id: 'sell', label: 'What do you buy?', say: () => ['"Fish, game, hides and curiosities. Gold goes to Ambrose at the assay office: I can\'t weigh it honest, and he can."'] },
    ],
  },
  gus: {
    id: 'gus', name: 'Gus Abernathy', role: 'The Thirsty Lizard saloon', model: 'bartender.glb', idleClip: 'Idle',
    services: ['saloon', 'dice'],
    greet: () => '"What\'ll it be? Hot meal, a room, or the dice table in the corner?"',
    topics: [
      { id: 'rumor', label: 'Heard any rumours?', say: (c) => {
        const list = rumours(c);
        const idx = Number(c.s.flags.rumorIdx ?? 0);
        const rr = list[idx % list.length];
        c.s.flags.rumorIdx = idx + 1;
        if (rr.reveal && discover(c.s, rr.reveal)) note(c.s, `Rumour: ${rr.text} (${LOCATION_BY_ID[rr.reveal].name} is now on my map.)`, 'rumor');
        else note(c.s, `Rumour: ${rr.text}`, 'rumor');
        return [`"${rr.text}"`];
      } },
      { id: 'ned', label: 'Who\'s the old-timer in the corner?', say: () => ['"That\'s Ned Pryor. Been here since before there was a here. Buy him a drink and he\'ll tell you about Elias Thorne until your ears fall off."'] },
    ],
  },
  ned: {
    id: 'ned', name: 'Old Ned Pryor', role: 'Old-timer', model: 'storekeeper.glb', idleClip: 'SitIdle',
    services: [],
    greet: ({ s }) => (s.flags.heardLegend ? '"You again. Found Thorne\'s canyon yet? Ha!"' : '"Pull up a chair, young\'un. You look like a prospector. They all look like that at first."'),
    topics: [
      { id: 'legend', label: 'Tell me about the lost vein.', say: (c) => hearLegend(c.s, c.m) },
      { id: 'books', label: 'I found one of Thorne\'s journal pages.', when: ({ s }) => !!s.collected['page:1'], say: ({ s }) => [
        s.collected['page:3'] ? '"All three? Then you know more than any man living. Go on, then. Go and look!"'
          : '"Well, I\'ll be. He kept them hidden, the old fox. If there\'s one page there\'ll be others: he never did anything once."',
      ] },
      { id: 'drink', label: 'Buy Ned a drink ($0.25)', when: ({ s }) => s.money >= 0.25, say: ({ s }) => {
        s.money = Math.round((s.money - 0.25) * 100) / 100;
        const lines = [
          '"Thorne never trusted the assay office, but he had his ore weighed there anyway. Ambrose\'s father kept the ledger. Probably still in a drawer."',
          '"Thorne talked about his mark. Cut it in the rock by his diggings so he\'d know it was his. A T with a bar under it, I think."',
          '"He always walked out of town north-east. Means nothing. Everyone walks north-east, that\'s where the mountains are."',
          '"Silas, the hermit, knew Thorne. Lived up in those canyons even then. Bring him food: he can\'t resist a cooked fish."',
        ];
        const i = Number(s.flags.nedDrinks ?? 0);
        s.flags.nedDrinks = i + 1;
        if (i === 3) discover(s, 'hermit_canyon');
        return [lines[i % lines.length]];
      } },
    ],
  },
  ambrose: {
    id: 'ambrose', name: 'Ambrose Kettle', role: 'Assay office', model: 'assayer.glb', idleClip: 'Idle',
    services: ['assay'],
    greet: ({ s }) => (has(s, 'heartstone') ? '"Is that... sit down. Sit down and let me see that."' : '"Kettle Assay. Honest weights, posted prices. What have you brought me?"'),
    topics: [
      { id: 'verify', label: 'I found Thorne\'s vein. Verify my claim.', when: ({ s }) => has(s, 'heartstone') && !s.won, say: ({ s }) => {
        verifyClaim(s);
        return [
          '"Rose quartz with wire gold. Two thousand nine hundred ounces to the ton, my father wrote, and I always thought he\'d been drinking."',
          '"This is it. This is Thorne\'s ore. I\'ll file the claim in your name myself: the Thorne Lode. The syndicate men in Phoenix will fall over themselves."',
        ];
      } },
      { id: 'ledger', label: 'Did your father assay Thorne\'s ore?', when: ({ s }) => !!s.flags.heardLegend && !s.flags.assayNotes, say: () => [
        '"Ned\'s been talking, has he? Yes. The 1871 ledger is in the back. I\'ll let you copy the entry for ten dollars. A man\'s got to eat."',
      ] },
      { id: 'grade', label: 'How do you grade ore?', say: () => [
        '"Dust and nuggets I weigh and pay at the posted rate. Ore I pay by the pound and grade: plain quartz with specks, high-grade with wire gold, or the odd crystal specimen. Collectors pay a premium for those."',
        '"Silver ore I\'ll take too, but it\'s cheap. The railroad\'s got to haul it."',
      ] },
    ],
  },
  mateo: {
    id: 'mateo', name: 'Mateo Reyes', role: 'Livery stable', model: 'stablehand.glb', idleClip: 'Idle',
    services: ['stable'],
    greet: ({ s }) => (!s.mule.present ? `"${s.mule.name} came home alone, lather and all. She's in the back. Three dollars for the feed and my trouble."` : `"How's ${s.mule.name}? Let me see those hooves."`),
    topics: [
      { id: 'mule', label: 'Any tips on mule care?', say: ({ s }) => [
        `"${s.mule.name} needs grain every day you're out, and water more than you do. A spring or a river and she drinks her fill. Run her dry and she'll walk home without you."`,
        `"Board her here for a night and she'll come back like new."`,
      ] },
      { id: 'roads', label: 'What are the roads like?', say: () => ['"Stage road\'s good to the ford and the flats. Past Raven Spring it\'s trails and washes, and after that it\'s goat paths. Double your time in the high country."'] },
    ],
  },
  silas: {
    id: 'silas', name: 'Silas the Hermit', role: 'Hermit Canyon', model: 'sheriff.glb', idleClip: 'CrossArms',
    services: [],
    greet: ({ s }) => (s.flags.silasFed ? '"You again. Sit. Don\'t touch anything."' : '"That\'s close enough. State your business or get gone."'),
    topics: [
      { id: 'thorne', label: 'Did you know Elias Thorne?', say: ({ s }) => [s.flags.silasFed
        ? '"I knew him. Stubborn as a mule and twice as smart. He hid his books in pieces, knowing someone would come looking."'
        : '"Maybe I did, maybe I didn\'t. My memory works better on a full stomach."'] },
      { id: 'feed', label: 'Share some food with him', when: ({ s }) => !s.flags.silasFed && (has(s, 'fish') || has(s, 'meat') || has(s, 'ration')), say: (c) => {
        const { s, m } = c;
        const id = has(s, 'fish') ? 'fish' : has(s, 'meat') ? 'meat' : 'ration';
        s.inventory[id] = count(s, id) - 1;
        s.flags.silasFed = true;
        // Silas points to the first journal page the player hasn't found, keeping the chain solvable.
        const next = m.pages.find((p) => !s.collected[`page:${p.page}`]);
        const lines = [`He takes the ${id === 'ration' ? 'beans' : id} without a word and eats like a wolf.`];
        if (next) {
          discover(s, next.locId);
          note(s, `Silas the hermit saw Thorne hide something at ${LOCATION_BY_ID[next.locId].name}.`, 'rumor');
          lines.push(`"Thorne. Saw him in seventy-one, sneaking around ${LOCATION_BY_ID[next.locId].name} with a tin box under his arm. Came out without it."`);
        } else {
          const unknown = m.clues.find((cl) => !s.clues.includes(cl.id));
          if (unknown) { learnClue(s, m, unknown.id); lines.push(`"He told me something once, by the fire: '${unknown.text}'"`); }
          else lines.push('"You know everything I know. More, maybe. Go find it before you\'re as old as me."');
        }
        return lines;
      } },
    ],
  },
};

export const TOWN_NPCS = ['hattie', 'gus', 'ned', 'ambrose', 'mateo'];

/** Noticeboard text (flavour, plus pointers). */
export function notices(c: Ctx): string[] {
  const d = c.s.day;
  return [
    'NOTICE: The Assay Office pays posted rates for dust and nuggets. Ore graded on request. A. Kettle, Prop.',
    'LOST: Brown mule, answers to "Dumpling". Bites. Reward if returned to the livery. (Mateo says this one never comes back on purpose.)',
    'WARNING from the Sheriff: Persons travelling the stage road after dark do so at their own risk.',
    `WEATHER: Mr. Fenn's barometer says ${subRng(c.s.seed, `wx:${d}`).pick(['fair and hot', 'storms over the mountains by afternoon', 'wind and dust on the flats', 'fair, cooler nights'])}.`,
    'FOR SALE: 1889 District Survey Map, at Bloom\'s General Store. Shows trails, mines and the old ruins.',
    'REWARD $500 to any man or woman who brings proof of the Thorne lode to the Assay Office. The Phoenix Mining Syndicate.',
  ];
}
