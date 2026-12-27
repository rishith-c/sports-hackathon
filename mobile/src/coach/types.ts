import type { CoachNote } from '../../../web/src/contract';

/** Why there is no note. `text` in the state below already says it in plain words. */
export type NoReason =
  | 'not-paired'
  | 'no-film'
  | 'too-big'
  | 'no-server'
  | 'wrong-code'
  | 'busy'
  | 'too-slow'
  | 'astra-off'
  | 'failed';

/** Where one clip is. It only moves forward, and always ends in note, none or cancelled. */
export type CoachState =
  /** The film is on its way to the Mac. part is 0 to 1. */
  | { k: 'sending'; part: number }
  /** Astra is watching. Usually 6 to 12 seconds, longer when other films are waiting. */
  | { k: 'watching' }
  /**
   * Done. Look at note.clear first. When it is false the film could not be judged:
   * `why` says what was wrong with the film, `fix` says how to film the next one, and good, cue and moments are empty.
   * Moments count from the first frame of the film, in milliseconds.
   */
  | { k: 'note'; note: CoachNote }
  /** No note. Show `text`. `again` is true when trying the same clip again can work. */
  | { k: 'none'; why: NoReason; text: string; again: boolean }
  /** The player stopped it. */
  | { k: 'cancelled' };

export type PairResult = { ok: true } | { ok: false; why: 'bad-address' | 'bad-code' | 'no-server' | 'wrong-code' | 'too-many' | 'astra-off'; text: string };
