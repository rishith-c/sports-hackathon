/** A film of one jump, in memory only. */
export interface JumpFilm {
  blob: Blob;
  /** Always an MP4: Astra's side takes nothing else. */
  type: string;
  /** Film time 0, on the clock of the tracked frames. A moment t sits at (t - startMs) / 1000 seconds in the film. */
  startMs: number;
}

interface Take {
  recorder: MediaRecorder;
  parts: Blob[];
  /** When start() was called. That is film time 0, to within 3 ms; the recorder's own start event comes up to 660 ms later. */
  begun: number;
  ended: Promise<void>;
}

const TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4'];
/** One take always reaches back at least this far. A whole jump, from standing still to standing again, takes 3 to 4 seconds. */
const REACH_MS = 5000;
const BITS = 6_000_000;
/** A recorder that is stopped loses the pictures it was still working on, up to 120 ms of them. */
const CUT_MS = 200;

/**
 * Keeps the last few seconds of the camera, so that a jump is on film although nobody knew it was coming. A recording cannot
 * be cut afterwards, so two of them overlap and the older one is thrown away. Nothing here throws into the frame loop.
 */
export class FilmKeeper {
  private takes: Take[] = [];
  private stream: MediaStream | null = null;
  private type: string | undefined;
  private beat: ReturnType<typeof setInterval> | undefined;
  private last = -Infinity;

  /** Again after a reconnect or a camera change. False when this browser cannot record MP4: the app then works without a film. */
  start(camera: MediaStream): boolean {
    this.stop();
    this.type = typeof MediaRecorder === 'undefined' ? undefined : TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const track = camera.getVideoTracks()[0];
    if (!this.type || !track) return false;
    this.stream = new MediaStream([track]);
    this.turn();
    // A timer and not the frames: a hidden page gets no frames, but the recorders go on and would grow.
    this.beat = setInterval(() => this.turn(), 500);
    return this.takes.length > 0;
  }

  /** Every camera frame, with the time the tracker gets for it. */
  saw(t: number) { this.last = t; }

  /** The film that holds everything from `from` to `to`. Null when there is none. Never rejects. */
  async clip(from: number, to: number): Promise<JumpFilm | null> {
    try {
      const until = performance.now() + 2000;
      while (this.last < to + CUT_MS && this.stream && performance.now() < until) await new Promise((r) => setTimeout(r, 30));
      const take = this.takes.filter((x) => x.begun <= from).pop();
      if (!take || this.last < to) return null;
      this.takes = this.takes.filter((x) => x !== take);
      end(take);
      this.turn();
      await Promise.race([take.ended, new Promise((r) => setTimeout(r, 3000))]);
      const blob = new Blob(take.parts, { type: 'video/mp4' });
      return blob.size ? { blob, type: blob.type, startMs: take.begun } : null;
    } catch { return null; }
  }

  stop() {
    clearInterval(this.beat);
    this.takes.forEach(end);
    this.takes = [];
    this.stream = null;
    this.last = -Infinity;
  }

  private turn() {
    if (!this.stream) return;
    const now = performance.now(), old = (x?: Take) => !!x && now - x.begun >= REACH_MS;
    this.takes = this.takes.filter((x) => x.recorder.state !== 'inactive');
    while (old(this.takes[1])) end(this.takes.shift()!);
    if (!this.takes.length || old(this.takes[this.takes.length - 1])) this.begin();
  }

  private begin() {
    try {
      const recorder = new MediaRecorder(this.stream!, { mimeType: this.type, videoBitsPerSecond: BITS });
      const take: Take = { recorder, parts: [], begun: 0, ended: new Promise((r) => { recorder.onstop = () => r(); }) };
      recorder.ondataavailable = (e) => { if (e.data.size) take.parts.push(e.data); };
      take.begun = performance.now();
      recorder.start();
      this.takes.push(take);
    } catch { /* The camera has just gone. start() is called again when it is back. */ }
  }
}

function end(take: Take) {
  try { if (take.recorder.state !== 'inactive') take.recorder.stop(); } catch { /* It has already ended by itself. */ }
}
