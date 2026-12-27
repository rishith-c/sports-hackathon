/**
 * One voice, one line at a time. No audio in here, so the rules can be tested with a made-up clock.
 *
 * A line that is being said is never cut off or talked over. One line may wait behind it. A waiting line gives up its
 * place to one that matters as much or more, and is dropped if it would come too late to mean anything.
 */
export const RANK = { number: 1, note: 2, cue: 3, moment: 4 } as const;

export interface Line {
  clip: string;
  rank: number;
  /** Longest it may wait for its turn, in milliseconds. A number said late is a wrong number. */
  patience: number;
  /** Quiet before it, so the hit that comes with it is heard first. */
  lead?: number;
  /** Said straight after this one. */
  then?: Line;
}

export interface Mouth {
  now(): number;
  /** Runs fn later. Returns a function that cancels it. */
  after(ms: number, fn: () => void): () => void;
  length(clip: string): number;
  play(clip: string): void;
  hush(): void;
}

/** A hit lands first, then the word. It also gives a cue time to take the place of a number asked for in the same moment. */
export const LEAD = 160;
export const GAP = 140;

export class Lane {
  private busyUntil = -Infinity;
  private waiting: { line: Line; ends: number; cancel: () => void } | null = null;

  constructor(private mouth: Mouth) {}

  /** The line being said ends then, or the one that waits for its turn. */
  get until() {
    return this.waiting?.ends ?? this.busyUntil;
  }

  say(line: Line) {
    if (this.waiting && this.waiting.line.rank > line.rank) return;
    const now = this.mouth.now();
    const start = Math.max(now + (line.lead ?? LEAD), this.busyUntil + GAP);
    if (start - now > line.patience) return;
    this.waiting?.cancel();
    this.waiting = { line, ends: start + this.mouth.length(line.clip), cancel: this.mouth.after(start - now, () => this.start(line)) };
  }

  /** Says it this instant, whatever else is going on. For the countdown, where the word has to land on the beat. */
  cutIn(line: Line) {
    this.waiting?.cancel();
    if (this.busyUntil > this.mouth.now()) this.mouth.hush();
    this.start(line);
  }

  stop() {
    this.waiting?.cancel();
    this.waiting = null;
    this.busyUntil = -Infinity;
    this.mouth.hush();
  }

  private start(line: Line) {
    this.waiting = null;
    this.busyUntil = this.mouth.now() + this.mouth.length(line.clip);
    this.mouth.play(line.clip);
    // Its wait starts when this line ends, so it cannot run out of patience while this one is being said.
    if (line.then) this.say({ ...line.then, patience: Infinity });
  }
}
