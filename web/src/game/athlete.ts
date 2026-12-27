import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import { LOOKS } from './look';
import { Player } from './player';

/** Colours for one athlete. The last three are optional: a number on the jersey, a beard, and short or shaved hair. */
export interface Look { shirt: string; shorts: string; trim: string; shoe: string; sole: string; lace: string; skin: string; hair: string; number?: string; beard?: boolean; hairStyle?: 'short' | 'shaved' }

/** The realistic player under the name and colours the app already uses. New code can use `Player` with a look from look.ts. */
export class Athlete implements BodyView {
  readonly group: Player['group'];
  private constructor(private player: Player) { this.group = player.group; }

  static async load({ shirt, ...look }: Look) {
    return new Athlete(await Player.load({ ...LOOKS.klay, number: '', beard: false, ...look, jersey: shirt, accent: look.trim }));
  }

  pose(f: PoseFrame, heat: Heat) { this.player.pose(f, heat); }
  setForm() {}
  dispose() { this.player.dispose(); }
}
