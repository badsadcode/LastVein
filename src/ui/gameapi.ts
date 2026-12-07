// The surface of the game controller that panels are allowed to use.

import type { GameState } from '../game/state';
import type { Mystery } from '../game/mystery';
import type { Settings } from '../game/save';

export interface GameApi {
  s: GameState;
  m: Mystery;
  settings: Settings;
  backend: string;
  refresh(): void;
  save(silent: boolean): void;
  hasSave(): boolean;
  exportSave(): void;
  importSave(): void;
  travel(to: string): Promise<void>;
  sleepInTown(): void;
  applySettings(): void;
  quitToMenu(): void;
  newGame(seed?: number): void;
}
