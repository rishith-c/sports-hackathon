/**
 * The camera: an iPhone first (Apple's Continuity Camera shows it as a normal webcam), then the Mac's own.
 * Every frame gets a time on the performance.now() clock, the same one the AirPods, the game and the film use.
 */

export interface CameraInfo { id: string; label: string }

export interface CameraState {
  /** lost: it was working and stopped. It keeps trying. blocked: the player or the browser said no. */
  phase: 'off' | 'starting' | 'live' | 'lost' | 'blocked' | 'none';
  cameras: CameraInfo[];
  current: CameraInfo | null;
  width: number;
  height: number;
  /** Frames a second that really arrive, and how many of them the page had time to read. null until measured. */
  arriving: number | null;
  read: number | null;
  /** Milliseconds from filming to arriving here. */
  delay: number | null;
  /** One plain line for the screen. */
  text: string;
}

const SAVED = 'somatic.camera', BEST = 'somatic.camera.size';
const SIZES = [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }];
/** Slower than this and the smaller picture gets a try. */
const FAST = 50;
const MEASURE_MS = 2500, SILENT_MS = 1000, RETRY_MS = 1500, REOPEN_MS = 4000;

/** The iPhone also offers a "Desk View" of the table in front of it. It cannot see a player. */
const usable = (c: CameraInfo) => !/desk ?view/i.test(c.label);
const rank = (c: CameraInfo) => (/iphone|continuity/i.test(c.label) ? 0 : /facetime|macbook|built-?in|imac|studio display/i.test(c.label) ? 1 : 2);

/** The camera the player picked before, if it is here. Otherwise the iPhone, then the Mac's own, then any other. */
export function pickCamera(cameras: CameraInfo[], saved: CameraInfo | null): CameraInfo | null {
  const good = cameras.filter(usable);
  const before = saved && (good.find((c) => c.id === saved.id) ?? good.find((c) => c.label === saved.label));
  return before || [...good].sort((a, b) => rank(a) - rank(b))[0] || null;
}

/** Puts frame times on the page clock. The browser's own filming time is best; the film's steady clock is next. */
export class FrameClock {
  delay = 0;
  private byCapture: boolean | null = null;
  private offset: number | null = null;
  private last = -Infinity;

  /** null when this frame is not newer than the one before. */
  at(now: number, meta: { captureTime?: number; mediaTime: number }): number | null {
    const c = meta.captureTime, ok = c !== undefined && now - c > -5 && now - c < 1500;
    this.byCapture ??= ok;
    let t: number;
    if (this.byCapture) t = ok ? c : now - this.delay;
    else {
      const own = meta.mediaTime * 1000, late = now - own;
      // The quickest arrival seen gives the shift. It starts again when a film loops.
      this.offset = this.offset === null || Math.abs(late - this.offset) > 1000 ? late : Math.min(this.offset + 0.01, late);
      t = own + this.offset;
    }
    if (t <= this.last) return null;
    this.last = t;
    this.delay = now - t;
    return t;
  }
}

/** Counts real frames over the last second or two. The browser says how many it showed, also those we were too busy for. */
export class FrameRate {
  private seen: { now: number; shown: number }[] = [];

  add(now: number, shown: number) {
    if (this.seen.length && shown < this.seen[this.seen.length - 1].shown) this.seen = [];
    this.seen.push({ now, shown });
    while (this.seen[0].now < now - 2000) this.seen.shift();
  }

  get(): { arriving: number; read: number } | null {
    const a = this.seen[0], b = this.seen[this.seen.length - 1], s = b && (b.now - a.now) / 1000;
    return s >= 0.8 ? { arriving: Math.round((b.shown - a.shown) / s), read: Math.round((this.seen.length - 1) / s) } : null;
  }
}

function saved(): CameraInfo | null {
  try { return JSON.parse(localStorage.getItem(SAVED) ?? 'null'); } catch { return null; }
}

/** The size that was fastest for this camera last time, so it is only looked for once. */
function bestSize(c: CameraInfo): number | null {
  try { const b = JSON.parse(localStorage.getItem(BEST) ?? 'null'); return b?.id === c.id && SIZES[b.size] ? b.size : null; } catch { return null; }
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export class Camera {
  state: CameraState = { phase: 'off', cameras: [], current: null, width: 0, height: 0, arriving: null, read: null, delay: null, text: 'Camera off' };
  stream: MediaStream | null = null;
  /** A game is running: do not try another size now, because the picture is gone while the camera opens again. */
  hold = false;
  /** Goes up with every new start, so an old one that finishes late does nothing. */
  private run = 0;
  private lastFrame = 0;
  private clock = new FrameClock();
  private rate = new FrameRate();
  private frames = 0;
  private timer = 0;
  private reopening = false;

  /** onFrame gets the time the frame was filmed. onChange is called when anything in `state` changes. */
  constructor(private video: HTMLVideoElement, private onFrame: (t: number) => void, private onChange: (s: CameraState) => void) {
    navigator.mediaDevices?.addEventListener('devicechange', () => { if (this.state.phase !== 'off') void this.list().then((cameras) => this.set({ cameras })); });
    document.addEventListener('visibilitychange', () => { this.lastFrame = performance.now(); });
  }

  private set(s: Partial<CameraState>) {
    const n = { ...this.state, ...s };
    const name = n.current?.label ?? 'The camera';
    n.text = s.text ?? (n.phase === 'starting' ? (n.current ? `Starting ${name}` : 'Allow the camera to start')
      : n.phase === 'lost' ? `${name} dropped out. Trying to get it back.`
      : n.phase === 'blocked' ? 'Camera blocked. Allow it in the address bar, then reload.'
      : n.phase === 'none' ? 'No camera found. Bring the iPhone close, with Wi-Fi and Bluetooth on.'
      : n.phase === 'live' ? `${name}, ${n.arriving === null ? 'measuring the frame rate' : `${n.arriving} frames a second${n.read !== null && n.read < n.arriving * 0.85 ? `, ${n.read} used` : ''}`}, ${n.width} × ${n.height}`
      : 'Camera off');
    this.state = n;
    this.onChange(n);
  }

  private async list(): Promise<CameraInfo[]> {
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.filter((d) => d.kind === 'videoinput').map((d) => ({ id: d.deviceId, label: d.label })).filter(usable);
  }

  /** The player's own choice. Remembered for next time. */
  async choose(id: string) {
    const c = this.state.cameras.find((x) => x.id === id);
    if (!c) return;
    try { localStorage.setItem(SAVED, JSON.stringify(c)); localStorage.removeItem(BEST); } catch { /* Then it is only for now. */ }
    await this.start();
  }

  async start() {
    const run = ++this.run;
    this.close();
    this.set({ phase: 'starting', current: null, arriving: null, read: null, delay: null });
    clearInterval(this.timer);
    this.timer = window.setInterval(() => this.watch(), 500);
    try {
      if (!navigator.mediaDevices) throw new DOMException('This page needs localhost or https.', 'NotFoundError');
      let cameras = await this.list();
      if (!cameras.some((c) => c.label)) {
        // Names are secret until the player allows a camera. Any camera will do for the question.
        const ask = await navigator.mediaDevices.getUserMedia({ video: true });
        ask.getTracks().forEach((t) => t.stop());
        cameras = await this.list();
      }
      if (run !== this.run) return;
      const current = pickCamera(cameras, saved());
      this.set({ cameras, current });
      if (!current) { this.set({ phase: 'none' }); return; }
      const known = bestSize(current);
      if (known !== null) { await this.open(run, current, known, false); return; }
      const first = await this.open(run, current, 0);
      let size = 0;
      if (first < FAST) {
        if (run !== this.run || this.hold) return;
        if (await this.open(run, current, 1) > first + 4) size = 1;
        else if (run === this.run && !this.hold) await this.open(run, current, 0, false);
      }
      if (run === this.run) try { localStorage.setItem(BEST, JSON.stringify({ id: current.id, size })); } catch { /* Then it looks again next time. */ }
    } catch (e) { if (run === this.run) this.failed(e); }
  }

  /** Opens one size and, if asked, watches how many frames a second really come. */
  private async open(run: number, c: CameraInfo, size: number, measure = true): Promise<number> {
    const { width, height } = SIZES[size];
    this.close();
    const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: c.id }, width: { ideal: width }, height: { ideal: height }, frameRate: { ideal: 60 } }, audio: false });
    if (run !== this.run) { stream.getTracks().forEach((t) => t.stop()); return 0; }
    this.stream = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (this.stream === stream) this.lose(); });
    this.video.srcObject = stream;
    await this.video.play();
    this.follow();
    if (!measure) return 0;
    await wait(MEASURE_MS);
    return this.rate.get()?.arriving ?? 0;
  }

  /** Reads a film instead of a camera, for testing. */
  async film(src: string) {
    this.run++;
    this.close();
    this.video.src = src;
    this.video.loop = true;
    this.set({ phase: 'starting', current: { id: 'film', label: 'Film from a file' } });
    try { await this.video.play(); this.follow(); } catch (e) { this.failed(e); }
  }

  private follow() {
    const mine = ++this.frames;
    this.clock = new FrameClock();
    this.rate = new FrameRate();
    this.lastFrame = performance.now();
    let told = 0;
    const next = () => this.video.requestVideoFrameCallback((now, meta) => {
      if (mine !== this.frames) return;
      next();
      this.lastFrame = performance.now();
      this.rate.add(now, meta.presentedFrames);
      const t = this.clock.at(now, meta);
      if (this.state.phase !== 'live' || now - told > 1000) {
        told = now;
        const r = this.rate.get();
        this.set({ phase: 'live', width: meta.width, height: meta.height, arriving: r?.arriving ?? null, read: r?.read ?? null, delay: Math.round(this.clock.delay) });
      }
      if (t !== null) this.onFrame(t);
    });
    next();
  }

  private watch() {
    if (document.hidden) return;
    const quiet = performance.now() - this.lastFrame, { phase } = this.state;
    if (phase === 'live' && quiet > SILENT_MS) this.lose();
    // A phone that was picked up comes back by itself. If not, open it again.
    else if (phase === 'lost' && !this.reopening && (!this.stream?.active || quiet > REOPEN_MS)) void this.reopen();
  }

  private lose() { this.set({ phase: 'lost', arriving: null, read: null, delay: null }); }

  private async reopen() {
    const c = this.state.current;
    if (!c) return;
    this.reopening = true;
    try {
      const cameras = await this.list(), here = cameras.find((x) => x.id === c.id) ?? cameras.find((x) => x.label === c.label);
      this.set({ cameras });
      if (here && this.state.phase === 'lost') await this.open(this.run, here, this.state.width > 1280 ? 0 : 1, false);
    } catch { /* Not back yet. */ }
    await wait(RETRY_MS);
    this.reopening = false;
  }

  private failed(e: unknown) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError') this.set({ phase: 'blocked' });
    else if (name === 'NotFoundError') this.set({ phase: 'none' });
    else this.set({ phase: this.state.current ? 'lost' : 'none', text: `${this.state.current?.label ?? 'The camera'} did not start: ${e instanceof Error ? e.message : e}` });
  }

  private close() {
    this.frames++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  stop() {
    this.run++;
    clearInterval(this.timer);
    this.close();
    this.set({ phase: 'off' });
  }
}
