// Travel encounters. Most can be avoided or resolved peacefully; a rifle helps but is never required.

import { clamp } from '../core/events';
import type { Rng } from '../../../../shared/rng';
import { LOCATION_BY_ID, LOCATIONS } from '../content/locations';
import { addItem, count, discover, has, isDaylight, note, removeItem, type GameState } from './state';
import { passTime, type Leg } from './sim';

export interface EncounterChoice {
  label: string;
  hint?: string;
  available?: (s: GameState) => boolean;
  resolve: (s: GameState, rng: Rng) => string;
}

export interface EncounterDef {
  id: string;
  title: string;
  art: 'snake' | 'bandits' | 'storm' | 'dust' | 'traveler' | 'wagon' | 'mule' | 'prospector' | 'heat' | 'cougar';
  text: (s: GameState) => string;
  weight: (s: GameState, leg: Leg) => number;
  choices: EncounterChoice[];
}

const goldValue = (s: GameState) =>
  count(s, 'dust') * 0.95 + count(s, 'nugget') * 14 + count(s, 'ore') * 0.6 + count(s, 'richore') * 2.5 + count(s, 'specimen') * 45;

function loseFraction(s: GameState, frac: number): string[] {
  const lost: string[] = [];
  for (const id of ['dust', 'nugget', 'richore', 'specimen']) {
    const n = count(s, id);
    if (n <= 0) continue;
    const take = id === 'dust' ? Math.round(n * frac * 10) / 10 : Math.ceil(n * frac);
    if (take > 0) { removeItem(s, id, take); lost.push(id); }
  }
  const m = Math.round(s.money * frac * 100) / 100;
  s.money = Math.round((s.money - m) * 100) / 100;
  return lost;
}

function hurt(s: GameState, n: number) {
  s.health = clamp(s.health - n, 0, 100);
}

export const ENCOUNTERS: EncounterDef[] = [
  {
    id: 'rattlesnake', title: 'Rattlesnake!', art: 'snake',
    text: () => 'A dry buzz from the rocks beside the trail. A diamondback is coiled a stride ahead, and the mule has seen it too.',
    weight: (s, l) => (isDaylight(s.hour) ? (l.route.kind === 'wash' || l.route.kind === 'rough' ? 3 : 1.5) : 0.5),
    choices: [
      { label: 'Back away slowly and go around', resolve: (s, r) => {
        passTime(s, 0.25, 'travel');
        if (r.chance(0.88)) return 'You ease back, lead the mule wide, and leave the snake to its rock.';
        hurt(s, 20); s.flags.poisoned = true; s.flags.poisonHours = 8;
        return 'It strikes as you step back. The fangs catch your boot top and your calf. You are bitten! Use a medical kit, or rest it out and hope.';
      } },
      { label: 'Shoot it', hint: 'Rifle, 1 cartridge', available: (s) => has(s, 'rifle') && count(s, 'cartridges') >= 1, resolve: (s) => {
        removeItem(s, 'cartridges', 1);
        return 'One shot and the buzzing stops. The mule complains about the noise.';
      } },
      { label: 'Toss a rock and wait', resolve: (s, r) => {
        passTime(s, 0.5, 'rest');
        return r.chance(0.7) ? 'After a while the snake uncoils and slides off into the brush.' : 'It does not budge. You lose half an hour and finally squeeze past, heart in your mouth.';
      } },
    ],
  },
  {
    id: 'bandits', title: 'Riders on the trail', art: 'bandits',
    text: (s) => `Three riders come out of an arroyo and spread across the trail. The one in front has a bandana over his face and a rifle across his saddle. "Evening, friend. ${goldValue(s) > 20 ? 'Heard you been doing well.' : 'Toll road.'}"`,
    weight: (s, l) => {
      const rich = goldValue(s) > 30 ? 2 : 0.6;
      return (l.route.kind === 'road' ? 1.2 : 0.7) * rich * (isDaylight(s.hour) ? 0.7 : 1.6) * (s.day < 3 ? 0.2 : 1);
    },
    choices: [
      { label: 'Pay the "toll"', hint: 'Lose about a quarter of your money and gold', resolve: (s) => {
        loseFraction(s, 0.25);
        return 'You hand over a share. They ride off laughing. You are lighter, but alive.';
      } },
      { label: 'Talk your way out', resolve: (s, r) => {
        const odds = goldValue(s) < 10 && s.money < 20 ? 0.8 : 0.35;
        if (r.chance(odds)) return 'You turn out your pockets and tell them about your mule\'s bad temper. They decide you are not worth the trouble.';
        loseFraction(s, 0.35);
        return 'They do not buy it. They take more than a toll this time.';
      } },
      { label: 'Make a run for it', resolve: (s, r) => {
        passTime(s, 0.5, 'travel');
        if (r.chance(s.energy > 40 ? 0.55 : 0.3)) return 'You scramble down into a wash and through the brush with the mule, and lose them in the rocks.';
        hurt(s, 15); loseFraction(s, 0.4);
        return 'They ride you down. A rifle butt to the shoulder, and they help themselves to your gold.';
      } },
      { label: 'Level your rifle', hint: 'Rifle and cartridges', available: (s) => has(s, 'rifle') && count(s, 'cartridges') >= 3, resolve: (s, r) => {
        removeItem(s, 'cartridges', 3);
        if (r.chance(0.6)) { s.flags.banditsBeaten = (Number(s.flags.banditsBeaten) || 0) + 1; return 'You fire first and close. A horse rears, a man yells, and the riders scatter back into the arroyo.'; }
        hurt(s, 25); loseFraction(s, 0.2);
        return 'Shots go both ways. You are winged before they break off with some of your gold.';
      } },
    ],
  },
  {
    id: 'storm', title: 'Thunderstorm', art: 'storm',
    text: () => 'The sky over the mountains has gone the colour of a bruise. Thunder rolls down the wash. When the rain comes up there, this channel will run.',
    weight: (s, l) => (l.route.kind === 'wash' ? 2 : 0.6) * (s.hour > 12 && s.hour < 20 ? 1.4 : 0.5),
    choices: [
      { label: 'Climb to high ground and wait it out', resolve: (s) => {
        passTime(s, 2, 'rest');
        if (count(s, 'water') < 3) addItem(s, 'water', 1);
        return 'You huddle under a ledge while a brown wall of water roars down the wash. Two hours lost, and you catch a little rainwater.';
      } },
      { label: 'Push on before it hits', resolve: (s, r) => {
        if (r.chance(0.55)) return 'You beat the flood by minutes. Behind you the wash fills bank to bank.';
        hurt(s, 12);
        const lost = ['ration', 'feed', 'oil'].filter((id) => count(s, id) > 0 && r.chance(0.5));
        for (const id of lost) removeItem(s, id, 1);
        passTime(s, 1, 'travel');
        return `The flood catches you at the knees. You drag the mule out, battered and soaked${lost.length ? ', and some supplies wash away' : ''}.`;
      } },
    ],
  },
  {
    id: 'dust', title: 'Dust storm', art: 'dust',
    text: () => 'A brown wall rises off the flats and swallows the sun. Sand stings your face and the mule turns its tail to the wind.',
    weight: (s, l) => (LOCATION_BY_ID[l.to].exposure > 0.7 ? 1.2 : 0.3) * (isDaylight(s.hour) ? 1 : 0.2),
    choices: [
      { label: 'Hunker down behind the mule', resolve: (s) => { passTime(s, 1.5, 'rest'); return 'You wait it out with your bandana over your face. It blows through in an hour and a half.'; } },
      { label: 'Keep walking', resolve: (s, r) => {
        s.thirst = clamp(s.thirst - 15, 0, 100);
        if (r.chance(0.3)) { passTime(s, 1.5, 'travel'); return 'You wander off the trail in the murk and lose time finding it again. Your throat is full of grit.'; }
        return 'You push through, half blind and parched.';
      } },
    ],
  },
  {
    id: 'traveler', title: 'A stranded traveller', art: 'traveler',
    text: () => 'A man sits in the thin shade of a palo verde beside a dead horse. His lips are cracked. "Water," he says. "For pity\'s sake."',
    weight: (s) => (isDaylight(s.hour) ? 1 : 0.1) * (s.flags.travelerHelped ? 0.3 : 1),
    choices: [
      { label: 'Share a gallon of water', hint: '1 gallon', available: (s) => count(s, 'water') >= 1, resolve: (s, r) => {
        removeItem(s, 'water', 1);
        s.flags.travelerHelped = true;
        passTime(s, 0.5, 'rest');
        const hidden = LOCATIONS.filter((l) => !s.known[l.id] && (l.visibility === 'nearby' || l.visibility === 'map'));
        if (hidden.length && r.chance(0.7)) {
          const l = r.pick(hidden);
          discover(s, l.id);
          note(s, `A grateful traveller told me about ${l.name}: ${l.desc}`, 'rumor');
          return `He drinks, coughs and drinks again. "Bless you. If you're prospecting, try ${l.name}. Saw it from the ridge." (Added to your map.)`;
        }
        const reward = r.int(3, 8);
        s.money += reward;
        return `He drinks and presses $${reward} into your hand. "It's all I can spare. You saved my life."`;
      } },
      { label: 'Point him toward town and move on', resolve: () => 'You point him toward Copper Hollow. It is a long walk. You try not to think about it.' },
    ],
  },
  {
    id: 'wagon', title: 'An abandoned wagon', art: 'wagon',
    text: () => 'A freight wagon lies on its side, one wheel gone. The canvas is torn and the crates are half buried in sand.',
    weight: () => 0.8,
    choices: [
      { label: 'Search it (1 hour)', resolve: (s, r) => {
        passTime(s, 1, 'work');
        if (r.chance(0.2)) { s.flags.poisoned = true; s.flags.poisonHours = 6; hurt(s, 15); return 'A sidewinder was sleeping in the crate you opened. Bitten!'; }
        const loot = r.pick([['ration', 2], ['oil', 2], ['cartridges', 10], ['bandage', 1], ['relic', 1], ['feed', 2]] as const);
        addItem(s, loot[0], loot[1]);
        return `Under the canvas you find something useful: ${loot[1]} × ${loot[0] === 'relic' ? 'an old brass compass (a relic)' : loot[0]}.`;
      } },
      { label: 'Leave it be', resolve: () => 'Somebody had bad luck here. You do not need to share it.' },
    ],
  },
  {
    id: 'mule', title: 'The mule balks', art: 'mule',
    text: (s) => `${s.mule.name} plants all four hooves and will not move another step. The ears go back.`,
    weight: (s) => (s.mule.present ? (s.mule.condition < 50 ? 2 : 0.6) : 0),
    choices: [
      { label: 'Let the mule rest and graze (1 hour)', resolve: (s) => { passTime(s, 1, 'rest'); s.mule.condition = clamp(s.mule.condition + 8, 0, 100); return 'After an hour of nibbling at bunchgrass, the mule decides to forgive you.'; } },
      { label: 'Give the mule some feed', hint: '1 feed', available: (s) => count(s, 'feed') >= 1, resolve: (s) => { removeItem(s, 'feed', 1); s.mule.fed = 100; return 'A handful of grain and you are friends again.'; } },
      { label: 'Haul on the lead rope', resolve: (s, r) => {
        if (r.chance(0.4)) return 'With a lot of swearing, you win this round.';
        hurt(s, 8); passTime(s, 0.75, 'travel');
        return 'The mule wins, and kicks you for good measure.';
      } },
    ],
  },
  {
    id: 'prospector', title: 'A fellow prospector', art: 'prospector',
    text: () => 'An old prospector with a burro is camped by the trail with coffee on the fire. He waves you over.',
    weight: (s) => (isDaylight(s.hour) ? 1 : 0.4),
    choices: [
      { label: 'Share coffee and swap stories (1 hour)', resolve: (s, r) => {
        passTime(s, 1, 'rest');
        s.energy = clamp(s.energy + 8, 0, 100);
        const tips = [
          'Gold is heavy. It sits on bedrock, in the black sand, on the inside of the bends. Pan where the river slows down.',
          'A rocker box beats a pan once you find good gravel. Hattie at the store sells them.',
          'Don\'t trust a mine without a lantern and spare oil. In the dark you\'ll walk right off a winze.',
          'If the roof drips dust, get out from under it. Loose ground gives you one warning.',
          'Thorne? Everybody looks around Needle Rock. Maybe that\'s why nobody\'s found it.',
        ];
        return `"${r.pick(tips)}"`;
      } },
      { label: 'Nod and keep moving', resolve: () => 'You tip your hat and walk on.' },
    ],
  },
  {
    id: 'heat', title: 'The heat', art: 'heat',
    text: () => 'The sun is a hammer. Your head swims and the trail shimmers like water.',
    weight: (s, l) => (s.hour > 11 && s.hour < 17 && LOCATION_BY_ID[l.to].exposure > 0.6 ? 1.5 : 0),
    choices: [
      { label: 'Rest in the shade for two hours', resolve: (s) => { passTime(s, 2, 'rest', 0.3); return 'You lie under a ledge until the worst is over.'; } },
      { label: 'Drink and push on', hint: '1 gallon', available: (s) => count(s, 'water') >= 1, resolve: (s) => { removeItem(s, 'water', 1); s.thirst = clamp(s.thirst + 30, 0, 100); return 'You drink deep and keep moving.'; } },
      { label: 'Grit your teeth', resolve: (s) => { hurt(s, 10); s.energy = clamp(s.energy - 15, 0, 100); return 'You stagger on. It costs you.'; } },
    ],
  },
  {
    id: 'cougar', title: 'Eyes in the rocks', art: 'cougar',
    text: () => 'The mule snorts and shies. Up on the ledge above the trail, a mountain lion watches you with flat yellow eyes.',
    weight: (s, l) => (l.route.kind === 'rough' ? 0.8 : 0.2) * (isDaylight(s.hour) ? 0.5 : 1.5),
    choices: [
      { label: 'Make yourself big and back off', resolve: (s, r) => {
        if (r.chance(0.85)) return 'You raise your arms and shout. The cat flicks its tail and melts away.';
        hurt(s, 22); return 'It comes down in one bound. You fight it off with the pick handle, bloodied.';
      } },
      { label: 'Fire a warning shot', hint: '1 cartridge', available: (s) => has(s, 'rifle') && count(s, 'cartridges') >= 1, resolve: (s) => { removeItem(s, 'cartridges', 1); return 'The shot cracks off the rocks. The lion is gone before the echo fades.'; } },
    ],
  },
];

/** Roll for an encounter on a leg. Probability scales with leg length. */
export function rollEncounter(s: GameState, leg: Leg, rng: Rng): EncounterDef | null {
  const p = clamp(0.06 + leg.hours * 0.07, 0, 0.45) * (s.day === 1 ? 0.5 : 1);
  if (!rng.chance(p)) return null;
  const options = ENCOUNTERS.map((e) => [e, e.weight(s, leg)] as const).filter(([, w]) => w > 0);
  if (!options.length) return null;
  const e = rng.weighted(options);
  s.stats.encounters++;
  return e;
}
