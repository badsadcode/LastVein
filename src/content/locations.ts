// Static world geography for the Tinaja District (fictional).
// Coordinates are in miles on the regional map (0..42 x 0..32, y grows southward).

export type LocationKind =
  | 'town' | 'river' | 'wash' | 'spring' | 'canyon' | 'landmark' | 'mesa'
  | 'ruin' | 'camp' | 'mine' | 'cave' | 'flats' | 'candidate';

export type Visibility = 'known' | 'nearby' | 'map' | 'secret';

export interface LocationDef {
  id: string;
  name: string;
  kind: LocationKind;
  x: number;
  y: number;
  desc: string;
  /** known: on the map from the start; nearby: revealed when you visit a neighbour;
   *  map: revealed by the survey map or by visiting a neighbour; secret: only by clues. */
  visibility: Visibility;
  water?: boolean; // reliable drinking water
  fish?: boolean;
  pan?: boolean; // placer gravels
  mine?: boolean; // has a mine interior
  game?: boolean; // huntable animals likely
  /** Exposure: how hot and dry the site is (0..1). Drives water use while exploring. */
  exposure: number;
}

export const LOCATIONS: LocationDef[] = [
  { id: 'copper_hollow', name: 'Copper Hollow', kind: 'town', x: 9, y: 21, visibility: 'known', water: true, exposure: 0.2,
    desc: 'A dusty settlement of false fronts and tin roofs. Store, saloon, assay office, stable and a noticeboard full of nonsense.' },
  { id: 'cinder_ford', name: 'Cinder River Ford', kind: 'river', x: 6, y: 9, visibility: 'known', water: true, fish: true, pan: true, exposure: 0.3,
    desc: 'Where the stage road crosses the Cinder River. Gravel bars with a little colour, catfish in the deep water.' },
  { id: 'willow_bend', name: 'Willow Bend', kind: 'river', x: 17, y: 5, visibility: 'known', water: true, fish: true, pan: true, game: true, exposure: 0.25,
    desc: 'A slow bend under cottonwoods and willows. Good water, decent fishing, black sand in the bars.' },
  { id: 'rattlesnake_wash', name: 'Rattlesnake Wash', kind: 'wash', x: 15, y: 24, visibility: 'known', pan: true, exposure: 0.85,
    desc: 'A broad dry wash. Old-timers dry-washed it for nuggets. Watch where you put your hands.' },
  { id: 'saguaro_flats', name: 'Saguaro Flats', kind: 'flats', x: 17, y: 15, visibility: 'known', game: true, exposure: 0.8,
    desc: 'Open desert bristling with saguaros. Jackrabbits and pronghorn, and quartz float on the slopes.' },
  { id: 'widow_maker', name: 'Widowmaker Mine', kind: 'mine', x: 11, y: 13, visibility: 'known', mine: true, exposure: 0.6,
    desc: 'An abandoned shaft on the hill above town. The company gave up on it. The rock may not have.' },
  { id: 'raven_spring', name: 'Raven Spring', kind: 'spring', x: 25, y: 19, visibility: 'known', water: true, game: true, exposure: 0.4,
    desc: 'A seep under a cliff, a pool and a stand of cottonwoods. The last sure water before the mountains.' },
  { id: 'needle_rock', name: 'Needle Rock', kind: 'landmark', x: 31, y: 14, visibility: 'known', exposure: 0.75,
    desc: 'A stone spire you can see from half the district. Prospectors use it to take bearings.' },

  { id: 'crooked_creek', name: 'Crooked Creek', kind: 'river', x: 24, y: 10, visibility: 'map', water: true, pan: true, fish: true, exposure: 0.35,
    desc: 'A seasonal creek draining the mountains. Its gravels carry gold from somewhere up the slopes.' },
  { id: 'lucky_seven', name: 'Lucky Seven Mine', kind: 'mine', x: 28, y: 7, visibility: 'map', mine: true, exposure: 0.55,
    desc: 'A small mine worked by two brothers until one of them was killed. Pockets of rich ore were reported.' },
  { id: 'black_mesa', name: 'Black Mesa', kind: 'mesa', x: 30, y: 25, visibility: 'map', game: true, exposure: 0.8,
    desc: 'A flat-topped mesa capped with dark basalt. Quartz veins show on its flanks.' },
  { id: 'adobe_ruins', name: 'Adobe Ruins', kind: 'ruin', x: 21, y: 28, visibility: 'map', exposure: 0.7,
    desc: 'The melted walls of an old adobe ranch and its chapel. Travellers shelter here.' },
  { id: 'twin_buttes', name: 'Twin Buttes', kind: 'landmark', x: 36, y: 21, visibility: 'map', exposure: 0.75,
    desc: 'Two matching buttes with a notch between them. A good landmark, and supposedly a sign in an old story.' },

  { id: 'coldwater_cave', name: 'Coldwater Cave', kind: 'cave', x: 38, y: 28, visibility: 'nearby', mine: true, water: true, exposure: 0.5,
    desc: 'A limestone cave with a cold pool. Someone has driven a short drift off one of its chambers.' },
  { id: 'hermit_canyon', name: 'Hermit Canyon', kind: 'canyon', x: 39, y: 11, visibility: 'nearby', water: true, game: true, exposure: 0.55,
    desc: 'A narrow canyon with a trickle of water and an old man who does not like visitors.' },
  { id: 'chuckwalla_canyon', name: 'Chuckwalla Canyon', kind: 'canyon', x: 27, y: 31, visibility: 'nearby', pan: true, exposure: 0.85,
    desc: 'A twisting red canyon full of lizards and dry gravels.' },
  { id: 'thorne_camp', name: 'Thorne\'s Last Camp', kind: 'camp', x: 34, y: 4, visibility: 'secret', exposure: 0.6,
    desc: 'A rock ring, a collapsed lean-to and rusted cans. Elias Thorne camped here in the spring of 1871.' },

  // Candidate side canyons for the legendary vein. Revealed when the first journal page is found.
  { id: 'cand_a', name: 'Unnamed Canyon A', kind: 'candidate', x: 37, y: 7, visibility: 'secret', exposure: 0.65, desc: 'A side canyon off the high country. Thorne\'s sketches show it.' },
  { id: 'cand_b', name: 'Unnamed Canyon B', kind: 'candidate', x: 40, y: 16, visibility: 'secret', exposure: 0.65, desc: 'A side canyon on the eastern edge of the district.' },
  { id: 'cand_c', name: 'Unnamed Canyon C', kind: 'candidate', x: 35, y: 29, visibility: 'secret', exposure: 0.7, desc: 'A side canyon cut into the southern foothills.' },
  { id: 'cand_d', name: 'Unnamed Canyon D', kind: 'candidate', x: 27, y: 17, visibility: 'secret', exposure: 0.65, desc: 'A side canyon in the broken country below Needle Rock.' },
  { id: 'cand_e', name: 'Unnamed Canyon E', kind: 'candidate', x: 30, y: 3, visibility: 'secret', exposure: 0.6, desc: 'A side canyon in the northern hills, near the river breaks.' },
  { id: 'cand_f', name: 'Unnamed Canyon F', kind: 'candidate', x: 25, y: 26, visibility: 'secret', exposure: 0.75, desc: 'A side canyon in the badlands between the ruins and the mesa.' },
];

export const LOCATION_BY_ID: Record<string, LocationDef> = Object.fromEntries(LOCATIONS.map((l) => [l.id, l]));

export type RouteKind = 'road' | 'trail' | 'wash' | 'rough';

export interface RouteDef {
  a: string;
  b: string;
  kind: RouteKind;
}

/** Travel speed in miles per hour, walking a loaded mule. */
export const ROUTE_SPEED: Record<RouteKind, number> = { road: 3, trail: 2.3, wash: 1.9, rough: 1.4 };

export const ROUTES: RouteDef[] = [
  { a: 'copper_hollow', b: 'cinder_ford', kind: 'road' },
  { a: 'copper_hollow', b: 'widow_maker', kind: 'trail' },
  { a: 'copper_hollow', b: 'rattlesnake_wash', kind: 'trail' },
  { a: 'copper_hollow', b: 'saguaro_flats', kind: 'road' },
  { a: 'cinder_ford', b: 'willow_bend', kind: 'trail' },
  { a: 'cinder_ford', b: 'widow_maker', kind: 'rough' },
  { a: 'widow_maker', b: 'saguaro_flats', kind: 'trail' },
  { a: 'willow_bend', b: 'crooked_creek', kind: 'trail' },
  { a: 'willow_bend', b: 'saguaro_flats', kind: 'trail' },
  { a: 'saguaro_flats', b: 'raven_spring', kind: 'road' },
  { a: 'saguaro_flats', b: 'crooked_creek', kind: 'wash' },
  { a: 'rattlesnake_wash', b: 'adobe_ruins', kind: 'wash' },
  { a: 'rattlesnake_wash', b: 'raven_spring', kind: 'trail' },
  { a: 'crooked_creek', b: 'lucky_seven', kind: 'trail' },
  { a: 'crooked_creek', b: 'needle_rock', kind: 'rough' },
  { a: 'raven_spring', b: 'needle_rock', kind: 'trail' },
  { a: 'raven_spring', b: 'black_mesa', kind: 'trail' },
  { a: 'raven_spring', b: 'adobe_ruins', kind: 'trail' },
  { a: 'lucky_seven', b: 'thorne_camp', kind: 'rough' },
  { a: 'lucky_seven', b: 'needle_rock', kind: 'rough' },
  { a: 'needle_rock', b: 'hermit_canyon', kind: 'rough' },
  { a: 'needle_rock', b: 'twin_buttes', kind: 'trail' },
  { a: 'twin_buttes', b: 'black_mesa', kind: 'trail' },
  { a: 'twin_buttes', b: 'coldwater_cave', kind: 'wash' },
  { a: 'black_mesa', b: 'chuckwalla_canyon', kind: 'wash' },
  { a: 'black_mesa', b: 'coldwater_cave', kind: 'rough' },
  { a: 'adobe_ruins', b: 'chuckwalla_canyon', kind: 'wash' },
  { a: 'hermit_canyon', b: 'thorne_camp', kind: 'rough' },
  // Candidate canyons
  { a: 'hermit_canyon', b: 'cand_a', kind: 'rough' },
  { a: 'thorne_camp', b: 'cand_a', kind: 'rough' },
  { a: 'hermit_canyon', b: 'cand_b', kind: 'rough' },
  { a: 'twin_buttes', b: 'cand_b', kind: 'rough' },
  { a: 'coldwater_cave', b: 'cand_c', kind: 'rough' },
  { a: 'chuckwalla_canyon', b: 'cand_c', kind: 'rough' },
  { a: 'needle_rock', b: 'cand_d', kind: 'rough' },
  { a: 'raven_spring', b: 'cand_d', kind: 'rough' },
  { a: 'thorne_camp', b: 'cand_e', kind: 'rough' },
  { a: 'lucky_seven', b: 'cand_e', kind: 'rough' },
  { a: 'adobe_ruins', b: 'cand_f', kind: 'rough' },
  { a: 'black_mesa', b: 'cand_f', kind: 'rough' },
];

/** River polyline (for map drawing and "near running water" facts). */
export const RIVERS: { name: string; points: [number, number][]; label?: number }[] = [
  { name: 'Cinder River', points: [[0, 12], [4, 10], [6, 9], [10, 7], [14, 6], [17, 5], [21, 4], [26, 3], [31, 1.5], [36, 1], [42, 2]], label: 8 },
  { name: 'Crooked Creek', points: [[17, 5], [20, 7], [24, 10], [27, 12], [30, 11], [34, 9], [37, 7], [39, 11]] },
];

/** Major landmarks used by mystery clues (stable references). */
/** The two great landmarks Thorne steered by. Each candidate canyon's nearest one is a clue fact. */
export const CLUE_LANDMARKS = ['needle_rock', 'black_mesa'] as const;

export const CANDIDATE_IDS = LOCATIONS.filter((l) => l.kind === 'candidate').map((l) => l.id);

export function routeLength(r: RouteDef): number {
  const a = LOCATION_BY_ID[r.a];
  const b = LOCATION_BY_ID[r.b];
  const straight = Math.hypot(a.x - b.x, a.y - b.y);
  const wind = r.kind === 'road' ? 1.1 : r.kind === 'trail' ? 1.2 : r.kind === 'wash' ? 1.25 : 1.35;
  return straight * wind;
}

export function neighbours(id: string): { to: string; route: RouteDef }[] {
  const out: { to: string; route: RouteDef }[] = [];
  for (const r of ROUTES) {
    if (r.a === id) out.push({ to: r.b, route: r });
    else if (r.b === id) out.push({ to: r.a, route: r });
  }
  return out;
}
