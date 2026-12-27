/**
 * One voice, one line at a time. No Expo in here, so the rules can be tested with a made-up clock.
 *
 * A line that is being said is never cut off or talked over. One line may wait behind it. A waiting line gives up its
 * place to one that matters as much or more, and is dropped if it would come too late to mean anything.
 */
export const RANK = { number: 1, note: 2, cue: 3, moment: 4 } as const;

export interface Line<Clip> {
  clip: Clip;
  rank: number;
  /** Longest it may wait for its turn, in milliseconds. A number said late is a wrong number. */
  patience: number;
  /** Said straight after this one. */
  then?: Line<Clip>;
}

export interface Mouth<Clip> {
  now(): number;
  /** Runs fn later. Returns a function that cancels it. */
  after(ms: number, fn: () => void): () => void;
  length(clip: Clip): number;
  /** Get a clip ready to start at once. */
  load(clip: Clip): void;
  play(clip: Clip): void;
  hush(): void;
  /** True from just before the first word of a line that lowers the music, false once it is quiet again. */
  talking(on: boolean): void;
}

/** A hit lands first, then the word. It also gives a cue time to take the place of a number asked for in the same moment. */
export const LEAD = 120;
const GAP = 140;
/** The music stays low this long after the last word, so it does not jump up between two lines. */
export const LINGER = 700;

export class Lane<Clip> {
  private busyUntil = -Infinity;
  private waiting: { line: Line<Clip>; cancel: () => void } | null = null;
  private quiet: (() => void) | null = null;

  constructor(private mouth: Mouth<Clip>) {}

  say(line: Line<Clip>) {
    if (this.waiting && this.waiting.line.rank > line.rank) return;
    const now = this.mouth.now();
    const start = Math.max(now + LEAD, this.busyUntil + GAP);
    if (start - now > line.patience) return;
    this.waiting?.cancel();
    this.waiting = { line, cancel: this.mouth.after(start - now, () => this.start(line)) };
    this.mouth.load(line.clip);
    this.lower(line);
  }

  /** Says it this instant, whatever else is going on. For the countdown, where the word has to land on the beat. */
  cutIn(line: Line<Clip>) {
    this.waiting?.cancel();
    if (this.busyUntil > this.mouth.now()) this.mouth.hush();
    this.lower(line);
    this.start(line);
  }

  stop() {
    this.waiting?.cancel();
    this.waiting = null;
    this.busyUntil = -Infinity;
    this.mouth.hush();
    if (this.quiet) {
      this.quiet();
      this.quiet = null;
      this.mouth.talking(false);
    }
  }

  private start(line: Line<Clip>) {
    this.waiting = null;
    this.busyUntil = this.mouth.now() + this.mouth.length(line.clip);
    this.mouth.play(line.clip);
    this.lower(line);
    // Its wait starts when this line ends, so it cannot run out of patience while this one is being said.
    if (line.then) this.say({ ...line.then, patience: Infinity });
  }

  /** Counting does not lower the music: a dip on every rep would make it pump. */
  private lower(line: Line<Clip>) {
    if (line.rank === RANK.number) return;
    if (this.quiet) this.quiet();
    else this.mouth.talking(true);
    const left = Math.max(this.busyUntil - this.mouth.now(), 0) + this.mouth.length(line.clip) + LEAD + GAP + LINGER;
    this.quiet = this.mouth.after(left, () => {
      this.quiet = null;
      this.mouth.talking(false);
    });
  }
}
