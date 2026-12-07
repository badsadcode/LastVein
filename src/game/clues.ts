// Applying mystery progress to the game state.

import { CANDIDATE_IDS, LOCATION_BY_ID } from '../content/locations';
import { addItem, discover, has, note, type GameState } from './state';
import { assayNoteText, consistentCandidates, pageText, type Mystery } from './mystery';

export function learnClue(s: GameState, m: Mystery, clueId: string): boolean {
  if (s.clues.includes(clueId)) return false;
  s.clues.push(clueId);
  const c = m.clues.find((cc) => cc.id === clueId)!;
  note(s, c.summary, 'clue');
  return true;
}

/** Collect journal page N (found in a scene). Returns the page text. */
export function collectPage(s: GameState, m: Mystery, page: number): string {
  const p = m.pages.find((pp) => pp.page === page)!;
  s.collected[`page:${page}`] = true;
  const text = pageText(m, page);
  note(s, `Thorne's journal, page ${page}: ${text}`, 'journal');
  learnClue(s, m, p.clueId);
  if (page === 1) {
    for (const id of CANDIDATE_IDS) discover(s, id);
    note(s, 'Thorne sketched six unnamed side canyons. They are now on my map, marked A to F, with his notes on their rock and plants.', 'event');
  }
  if (p.nextLocId) discover(s, p.nextLocId);
  return text;
}

/** Which journal page (if any) lies uncollected at this location. */
export function pageAt(s: GameState, m: Mystery, locId: string): number | null {
  const p = m.pages.find((pp) => pp.locId === locId);
  if (!p || s.collected[`page:${p.page}`]) return null;
  // Pages 2 and 3 only make sense once you know to look (the previous page pointed here),
  // but a lucky searcher may still stumble on them.
  return p.page;
}

export function buyAssayNotes(s: GameState, m: Mystery): string {
  s.flags.assayNotes = true;
  learnClue(s, m, 'clue:rock');
  const t = assayNoteText(m);
  note(s, t, 'journal');
  return t;
}

export function hearLegend(s: GameState, m: Mystery): string[] {
  const lines: string[] = [];
  const nedClue = Object.entries(m.sources).find(([, src]) => src.type === 'npc')![0];
  if (!s.flags.heardLegend) {
    s.flags.heardLegend = true;
    discover(s, 'thorne_camp');
    discover(s, 'lucky_seven');
    note(s, 'Old Ned told me the story of Elias Thorne, who walked into town in 1871 with rose quartz full of gold and died before he could file. Thorne\'s last camp is up past the Lucky Seven Mine.', 'rumor');
  }
  learnClue(s, m, nedClue);
  const c = m.clues.find((cc) => cc.id === nedClue)!;
  lines.push(
    '"Elias Thorne. Spring of seventy-one. Walked into this town with a sack of rose quartz so full of gold you could bend it. Drank for three days, bought a new mule, and went back out."',
    '"Came back in May coughing blood. Died upstairs in this very saloon before he could file a claim. Never told a soul where."',
    `"He did say one thing, near the end. I was sitting with him. He said: '${c.text}'"`,
    '"His last camp was up in the high country past the Lucky Seven. Folk have picked it over, but nobody ever found his books. He kept books, Thorne did. Wrote everything down."',
  );
  return lines;
}

/** True when the player's clues narrow the candidates to exactly one. */
export function deduced(s: GameState, m: Mystery): string | null {
  const c = consistentCandidates(m, s.clues);
  return c.length === 1 ? c[0] : null;
}

export function verifyClaim(s: GameState): boolean {
  if (!has(s, 'heartstone') || s.won) return false;
  s.won = true;
  s.wonDay = s.day;
  s.inventory.heartstone = 0;
  s.money += 500;
  addItem(s, 'specimen', 0);
  note(s, 'Ambrose Kettle weighed the rose quartz twice, then a third time. The claim is verified and filed in my name: the Thorne Lode. Five hundred dollars advance from the Phoenix syndicate, and every newspaper in the Territory wants the story.', 'find');
  return true;
}

export function candidateLabel(id: string): string {
  return LOCATION_BY_ID[id].name.replace('Unnamed Canyon ', 'Canyon ');
}
