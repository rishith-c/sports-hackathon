/**
 * The camera: an iPhone first (Apple's Continuity Camera shows it as a normal webcam), then the Mac's own.
 * Every frame gets a time on the performance.now() clock, the same one the AirPods, the game and the film use.
 */

export interface CameraInfo { id: string; label: string }

/**
 * Why there is no good picture. asking: the browser's question is open, and nobody has answered it. system: macOS itself blocks the
 * browser. dismissed: the question was closed without an answer.
 */
export type CameraTrouble = 'asking' | 'refused' | 'dismissed' | 'system' | 'insecure' | 'none' | 'busy' | 'black' | 'frozen';

export interface CameraState {
  /** lost: it was working and stopped. It keeps trying, also with the other cameras. blocked: the player or the browser said no. */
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
  why?: CameraTrouble | null;
  /** One quiet line for a few seconds after a change of camera. */
  note?: string | null;
  /** The camera the player picked, or null: the iPhone first, by itself. */
  chosen?: string | null;
  /** It looks back at the player, as a laptop does. People expect to see themselves as in a mirror. */
  mirror?: boolean;
}

const SAVED = 'somatic.camera';
const WANT = { width: { ideal: 1280 }, height: { ideal: 720 } };
/** How long no picture may come: from a camera that says it is muted, one that works, and one that is only starting. */
// A real loss mostly ends the track, and that is seen at once. A page that stands still for a second while a replay loads is none.
const MUTED_MS = 1500, SILENT_MS = 2500, START_MS = 4000;
const BEAT_MS = 250, BLACK_MS = 900, FROZEN_MS = 1900, OPEN_MS = 6000, NOTE_MS = 4000;
/** A camera has to be there this long before the picture moves to it, and a failed one waits longer each time. */
const STEADY_MS = 700, AGAIN_MS = 2000, AGAIN_MAX_MS = 60_000;
/** A question of the browser that nobody has answered for this long gets a word on the page. A camera alone starts sooner. */
const ASK_MS = 2000;
/** Firefox asks before it opens another camera. The one that just stopped gets this long to come back without a question. */
const BACK_MS = 8000;

/** The iPhone also offers a "Desk View" of the table in front of it. It cannot see a player. */
const usable = (c: CameraInfo) => !/desk ?view/i.test(c.label);
const FRONT = /facetime|macbook|built-?in|integrated|imac|studio display|front|user/i;
const rank = (c: CameraInfo) => (/iphone|continuity/i.test(c.label) ? 0 : /virtual|obs|infrared|\bir\b/i.test(c.label) ? 4 : FRONT.test(c.label) ? 1 : /back|rear|environment/i.test(c.label) ? 3 : 2);
/** How a person calls it. */
export const cameraName = (c: CameraInfo | null) => (!c ? 'the camera' : rank(c) === 0 ? 'your iPhone' : /macbook|facetime|imac/i.test(c.label) ? 'the Mac\'s own camera' : /front/i.test(c.label) ? 'the front camera' : c.label.replace(/ \([0-9a-f]{4}:[0-9a-f]{4}\)$/i, '') || 'the camera');
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

/** The camera the player picked before, if it is here. Otherwise the iPhone, then the Mac's own, then any other. */
export function pickCamera(cameras: CameraInfo[], saved: CameraInfo | null): CameraInfo | null {
  const good = cameras.filter(usable);
  const before = saved && (good.find((c) => c.id === saved.id) ?? good.find((c) => c.label && c.label === saved.label));
  return before || [...good].sort((a, b) => rank(a) - rank(b))[0] || null;
}

/** Cameras that failed. They stay in the browser's list while they are locked or taken, so without this it would try them again and again. */
export class Failures {
  private of = new Map<string, { times: number; until: number }>();
  add(id: string, now: number) {
    const times = (this.of.get(id)?.times ?? 0) + 1;
    this.of.set(id, { times, until: now + Math.min(AGAIN_MAX_MS, AGAIN_MS * 2 ** (times - 1)) });
  }
  /** It works, or it was unplugged and is back. */
  forget(id: string) { this.of.delete(id); }
  clear() { this.of.clear(); }
  waits(id: string, now: number) { return (this.of.get(id)?.until ?? -Infinity) > now; }
}

/**
 * The camera to use now. While `current` works, only a better one takes over, and not during a game (`hold`).
 * Without a working one it is the best of those that did not just fail, or null.
 */
export function nextCamera(cameras: CameraInfo[], o: { saved: CameraInfo | null; current: CameraInfo | null; hold: boolean; failed: Failures; now: number }): CameraInfo | null {
  if (o.current && o.hold) return o.current;
  const free = cameras.filter((c) => c.id !== o.current?.id && !o.failed.waits(c.id, o.now));
  return pickCamera(o.current ? [o.current, ...free] : free, o.saved);
}

type Browser = 'Firefox' | 'Safari' | 'Chrome' | 'this app';
export const browser = (ua = navigator.userAgent): Browser => (/firefox|fxios/i.test(ua) ? 'Firefox' : /chrome|chromium|crios|edg/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'this app');

/** What the player can do about it, in the words of this browser. */
export function cameraHelp(why: CameraTrouble, b: Browser = browser(), where = 'this page'): string {
  if (b === 'this app' && (why === 'asking' || why === 'refused' || why === 'system')) {
    return 'Choose Allow when asked. If there is no prompt, open System Settings, Privacy & Security, Camera and allow this app. Then try again.';
  }
  if (why === 'asking') return `${b} asks for the camera${b === 'Safari' ? '' : ', at the top left of the window'}. Press Allow there. If the question is gone, press Try again.`;
  if (why === 'refused') return b === 'Chrome' ? 'Click the icon left of the address, switch Camera on, then try again.'
    : b === 'Firefox' ? 'Click the crossed-out camera left of the address, take the block away, then try again.'
    : `Open the Safari menu, choose Settings for ${where}, set Camera to Allow, then try again.`;
  if (why === 'dismissed') return 'The question about the camera was closed. Try again and choose Allow.';
  if (why === 'system') return `The Mac blocks the camera for ${b}. Open System Settings, Privacy & Security, Camera, and switch ${b} on.`;
  if (why === 'insecure') return 'Browsers only give a camera to a safe address. Open this page with https, or as localhost on the computer it runs on.';
  if (why === 'busy') return 'Another app is using it. Close that app, or connect another camera.';
  if (why === 'black') return 'The picture is black. Is something covering the lens?';
  if (why === 'frozen') return 'The picture does not move. Unlock the phone, or connect the camera again.';
  return 'Connect a camera, or bring your iPhone close with Wi-Fi and Bluetooth on. It starts by itself.';
}

function trouble(e: unknown): CameraTrouble | null {
  const { name = '', message = '' } = (e ?? {}) as DOMException;
  if (name === 'NotAllowedError' || name === 'SecurityError') return /system/i.test(message) ? 'system' : /dismiss/i.test(message) ? 'dismissed' : 'refused';
  return name === 'NotFoundError' ? 'none' : name === 'NotReadableError' || name === 'AbortError' ? 'busy' : null;
}

/** Older Firefox does not tell about each picture. Then this looks for a new one before every redraw. It is put on the video itself, so every part of the page has it. */
if (typeof HTMLVideoElement !== 'undefined' && !HTMLVideoElement.prototype.requestVideoFrameCallback) {
  const P = HTMLVideoElement.prototype;
  const count = (v: HTMLVideoElement) => (v as { mozPaintedFrames?: number }).mozPaintedFrames || v.getVideoPlaybackQuality?.().totalVideoFrames || 0;
  const waiting = new Map<number, number>();
  let ids = 0;
  P.requestVideoFrameCallback = function (run) {
    const id = ++ids, n = count(this), at = this.currentTime;
    const look = (now: number) => {
      const shown = count(this);
      if (this.readyState >= 2 && (n || shown ? shown !== n : this.currentTime !== at)) {
        waiting.delete(id);
        run(now, { presentationTime: now, expectedDisplayTime: now, width: this.videoWidth, height: this.videoHeight, mediaTime: this.currentTime, presentedFrames: shown || Math.round(this.currentTime * 60) });
      } else waiting.set(id, requestAnimationFrame(look));
    };
    waiting.set(id, requestAnimationFrame(look));
    return id;
  };
  P.cancelVideoFrameCallback = (id) => { cancelAnimationFrame(waiting.get(id) ?? 0); waiting.delete(id); };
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

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const end = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());

/** A locked phone can leave the browser waiting for ever. A stream that comes too late is closed again. */
function within(stream: Promise<MediaStream>, ms: number): Promise<MediaStream> {
  return new Promise((ok, no) => {
    let late = false;
    const timer = setTimeout(() => { late = true; no(new DOMException('It did not start in time.', 'AbortError')); }, ms);
    stream.then((s) => { clearTimeout(timer); if (late) end(s); else ok(s); }, (e) => { clearTimeout(timer); no(e); });
  });
}

/** Asks for 60 pictures a second at 1280 wide, then 30, then whatever the camera has. */
async function ask(c: CameraInfo | null, like?: string): Promise<MediaStream> {
  const who: MediaTrackConstraints = c?.id ? { deviceId: { exact: c.id } } : like ? { deviceId: { ideal: like } } : { facingMode: { ideal: 'user' } };
  let last: unknown;
  for (const video of [{ ...who, ...WANT, frameRate: { ideal: 60 } }, { ...who, ...WANT, frameRate: { ideal: 30 } }, c?.id ? who : true]) {
    try { return await navigator.mediaDevices.getUserMedia({ video, audio: false }); } catch (e) {
      last = e;
      if (!['OverconstrainedError', 'NotReadableError', 'AbortError', 'TypeError'].includes((e as Error)?.name)) break;
    }
  }
  throw last;
}

/** Looks at a tiny copy of the picture: is it black, and has anything changed? A real camera always has some noise. */
export class Eye {
  private g: CanvasRenderingContext2D | null = null;
  private before: Uint8ClampedArray | null = null;
  look(video: HTMLVideoElement): { black: boolean; same: boolean } {
    if (!this.g) { const c = document.createElement('canvas'); c.width = 32; c.height = 18; this.g = c.getContext('2d', { willReadFrequently: true })!; }
    this.g.drawImage(video, 0, 0, 32, 18);
    const now = this.g.getImageData(0, 0, 32, 18).data, r = judge(now, this.before);
    this.before = now;
    return r;
  }
  forget() { this.before = null; }
}
export function judge(now: ArrayLike<number>, before: ArrayLike<number> | null) {
  let top = 0, same = !!before;
  for (let i = 0; i < now.length; i++) if (i % 4 !== 3) { top = Math.max(top, now[i]); same &&= now[i] === before![i]; }
  return { black: top < 14, same };
}

export class Camera {
  state: CameraState = { phase: 'off', cameras: [], current: null, width: 0, height: 0, arriving: null, read: null, delay: null, text: 'Camera off', why: null, note: null, chosen: saved()?.id ?? null, mirror: false };
  stream: MediaStream | null = null;
  /** A game is running: stay with this camera while it works. A dead one is always replaced. */
  hold = false;
  /** Goes up with every new start, so an old one that finishes late does nothing. */
  private run = 0;
  private lastFrame = 0;
  private clock = new FrameClock();
  private rate = new FrameRate();
  private eye = new Eye();
  private failed = new Failures();
  private frames = 0;
  private timer = 0;
  /** A camera is being opened. */
  private working = false;
  private seen = new Map<string, number>();
  private names = new Map<string, string>();
  private shown: MediaStream[] = [];
  private showing = 0;
  private last = -Infinity;
  private at = { beat: 0, drawn: 0, listed: 0, looked: 0, tried: -Infinity, live: 0, black: 0, same: 0, note: 0, lost: -Infinity };
  /** What the player was looking at before a change, for the quiet line. */
  private was: CameraInfo | null = null;
  private mayOpen = true;
  /** The better camera that the player was told about, because the browser would ask before opening it. */
  private offered = '';

  /** onFrame gets the time the frame was filmed. onChange is called when anything in `state` changes. */
  constructor(private video: HTMLVideoElement, private onFrame: (t: number) => void, private onChange: (s: CameraState) => void) {}

  private listeners: AbortController | null = null;
  private frameHandle: number | null = null;
  private listen() {
    this.listeners?.abort();
    const { signal } = this.listeners = new AbortController();
    navigator.mediaDevices?.addEventListener?.('devicechange', () => {
      if (this.timer) void this.list().catch(() => {});
    }, { signal });
    document.addEventListener('visibilitychange', () => { this.lastFrame = performance.now(); }, { signal });
    // A permission query can finish after the player has left the lesson.
    void this.permission().then((p) => {
      if (!p || signal.aborted) return;
      p.addEventListener('change', () => {
        if (p.state === 'granted' && this.state.phase === 'blocked') void this.start();
      }, { signal });
    });
  }

  private async permission(): Promise<PermissionStatus | null> {
    try { return await navigator.permissions.query({ name: 'camera' as PermissionName }); } catch { return null; }
  }

  private set(s: Partial<CameraState>) {
    const n = { ...this.state, ...s };
    const name = upper(cameraName(n.current));
    n.text = s.text ?? (n.phase === 'starting' ? (n.why === 'asking' ? 'Press Allow in the browser’s question' : n.current ? `Starting ${cameraName(n.current)}` : 'Allow the camera to start')
      : n.phase === 'lost' ? `${name} stopped. Looking for a picture.`
      : n.phase === 'blocked' || n.phase === 'none' ? `${n.phase === 'blocked' ? 'Camera blocked' : 'No camera'}. ${cameraHelp(n.why ?? (n.phase === 'blocked' ? 'refused' : 'none'))}`
      : n.phase === 'live' ? (n.why ? cameraHelp(n.why) : `${n.current?.label || 'Camera'}, ${n.arriving === null ? 'measuring the frame rate' : `${n.arriving} frames a second${n.read !== null && n.read < n.arriving * 0.85 ? `, ${n.read} used` : ''}`}, ${n.width} × ${n.height}`)
      : 'Camera off');
    this.state = n;
    this.onChange(n);
  }

  /** Names are secret until the player allows a camera, and Firefox can hide them again: a name once seen is kept. */
  private async list(): Promise<CameraInfo[]> {
    const run = this.run, now = performance.now(), all = await navigator.mediaDevices.enumerateDevices();
    if (run !== this.run) return [];
    this.at.listed = now;
    const cameras = all.filter((d) => d.kind === 'videoinput').map((d) => {
      if (d.label) this.names.set(d.deviceId, d.label);
      return { id: d.deviceId, label: d.label || (this.names.get(d.deviceId) ?? '') };
    }).filter(usable);
    for (const id of this.seen.keys()) if (!cameras.some((c) => c.id === id)) this.seen.delete(id);
    let back = false;
    for (const c of cameras) if (!this.seen.has(c.id)) { this.seen.set(c.id, now); this.failed.forget(c.id); back ||= c.id === this.was?.id; if (c.id === this.offered) this.offered = ''; }
    if (JSON.stringify(cameras) !== JSON.stringify(this.state.cameras)) this.set({ cameras });
    // The camera that stopped is here again while the browser still asks about another one: no answer is needed any more.
    if (back && this.state.why === 'asking') { this.run++; this.working = false; this.set({ why: null }); void this.find(); }
    return cameras;
  }

  /** The player's own choice, remembered for next time. null: by itself again, the iPhone first. */
  async choose(id: string | null) {
    const c = id === null ? null : this.state.cameras.find((x) => x.id === id);
    if (c === undefined) return;
    try { if (c) localStorage.setItem(SAVED, JSON.stringify(c)); else localStorage.removeItem(SAVED); } catch { /* Then it is only for now. */ }
    this.mine = c;
    this.endPreviews();
    this.set({ chosen: c?.id ?? null });
    this.failed.clear();
    if (this.state.phase !== 'live') { await this.start(); return; }
    const to = pickCamera(this.state.cameras, c);
    if (to && to.id !== this.state.current?.id) await this.move(to, { asked: true });
  }
  private mine = saved();

  /** Reuse a stream opened by the player's click, including during a permission prompt. */
  async start(initial?: MediaStream, fromClick = false) {
    this.run++;
    this.close();
    this.listen();
    this.stream = initial ?? null;
    this.failed.clear();
    this.working = false;
    this.was = null;
    this.set({ phase: 'starting', current: null, arriving: null, read: null, delay: null, why: null, note: null });
    clearInterval(this.timer);
    if (!navigator.mediaDevices?.getUserMedia) { this.close(); this.set({ phase: 'none', why: 'insecure' }); return; }
    this.at.beat = this.at.drawn = this.lastFrame = performance.now();
    this.timer = window.setInterval(() => this.watch(), BEAT_MS);
    const mine = this.timer, draw = () => { if (mine !== this.timer) return; this.at.drawn = performance.now(); requestAnimationFrame(draw); };
    draw();
    if (fromClick && !initial) {
      // WebKit can lose user activation during enumerateDevices(). Ask on the
      // actual button press, then hand that stream to the normal chooser.
      const run = this.run;
      this.working = true;
      try {
        const got = await within(ask(null, this.mine?.id), 30_000);
        if (run !== this.run) { end(got); return; }
        this.stream = initial = got;
      } catch (e) {
        if (run !== this.run) return;
        const why = trouble(e);
        if (why === 'refused' || why === 'dismissed' || why === 'system') {
          this.set({ phase: 'blocked', why });
          return;
        }
        // A selected phone may have gone away. Let find try the laptop.
      } finally { if (run === this.run) this.working = false; }
    }
    await this.find(initial);
  }

  /** Opens the best camera that did not just fail. Called again and again until there is a picture. */
  private async find(initial?: MediaStream) {
    if (this.working) return;
    this.working = true;
    const run = this.run;
    let c: CameraInfo | null = null;
    try {
      const cameras = await this.list(), now = performance.now(), named = cameras.some((x) => x.label);
      if (run !== this.run) return;
      const track = initial?.getVideoTracks()[0];
      const available = track && track.readyState !== 'ended' && usable({ id: '', label: track.label });
      const opened = available ? { id: track.getSettings?.().deviceId ?? '', label: track.label } : null;
      // The device list can lag the permission response, especially on Safari.
      if (initial && opened && !cameras.length) return await this.show(initial, opened);
      if (!cameras.length) { this.set({ phase: 'none', why: 'none', current: null }); return; }
      c = nextCamera(cameras, { saved: this.mine, current: null, hold: false, failed: this.failed, now });
      if (!c) {
        // The only camera: open it again at once, and then every two seconds.
        if (now - this.at.tried < AGAIN_MS) return;
        c = pickCamera(cameras, this.mine);
      }
      const { was } = this, again = !this.mayOpen && !!was && now - this.at.lost < BACK_MS;
      if (again && c?.id !== was.id) {
        c = cameras.find((x) => x.id === was.id) ?? null;
        if (this.state.why !== 'frozen') this.set({ phase: 'lost', why: 'frozen' });
        if (!c || now - this.at.tried < AGAIN_MS) return;
      }
      this.at.tried = now;
      const asks = !named || !(this.mayOpen = await this.quietly());
      if (run !== this.run) return;
      // A usable permission stream is already the chosen camera in the usual case.
      if (initial && opened) {
        const same = opened.id && c?.id ? opened.id === c.id : opened.label === c?.label;
        if (same || asks || !c) return await this.show(initial, same && c ? c : opened);
        // Only open another camera if a preferred device (e.g. iPhone) really differs.
        let better: MediaStream;
        try { better = await within(ask(c), OPEN_MS); }
        catch {
          if (run !== this.run) return;
          this.failed.add(c.id, performance.now());
          return await this.show(initial, opened);
        }
        if (run !== this.run) { end(better); return; }
        return await this.show(better, c);
      }
      if (initial) this.close();
      // A late picture of the old camera must not count for the new one.
      this.frames++;
      if (named) this.set({ phase: 'starting', current: c, arriving: null, read: null, delay: null });
      // First let go of the old one: while a dead stream is open, Chrome hands out the same dead camera again.
      end(this.stream);
      this.stream = null;
      // Before the first yes the browser decides, or the player in Firefox's own list. That picture stays.
      const open = asks && !again;
      let waits = open;
      if (open) void Promise.all([this.permission(), wait(ASK_MS)]).then(([p]) => { if (waits && run === this.run && p?.state !== 'granted') this.set({ phase: 'starting', why: 'asking' }); });
      const stream = await (open ? ask(named ? c : null, this.mine?.id) : within(ask(c), OPEN_MS)).finally(() => { waits = false; });
      if (run !== this.run) { end(stream); return; }
      if (asks) this.mayOpen = await this.quietly();
      if (run !== this.run) { end(stream); return; }
      await this.show(stream, asks ? null : c);
    } catch (e) {
      if (run !== this.run) return;
      if (initial && this.stream === initial) this.close();
      const why = trouble(e);
      if (c) this.failed.add(c.id, performance.now());
      if (why === 'refused' || why === 'dismissed' || why === 'system') this.set({ phase: 'blocked', why });
      else this.set({ phase: this.was || this.state.current ? 'lost' : 'none', why: why ?? 'busy' });
    } finally { if (run === this.run) this.working = false; }
  }

  /** Firefox asks again for every other camera, unless the player let it remember. */
  private async quietly() { return browser() !== 'Firefox' || (await this.permission())?.state === 'granted'; }

  /** Moves to another camera while this one goes on. The picture changes only when the new one really has a picture. bad: this one shows nothing useful. */
  private async move(to: CameraInfo, { asked = false, bad = null }: { asked?: boolean; bad?: CameraTrouble | null } = {}) {
    if (this.working) return;
    this.working = true;
    const run = this.run;
    try {
      const stream = await (this.mayOpen ? within(ask(to), OPEN_MS) : ask(to)), good = run === this.run && await hasPicture(stream, asked);
      if (run !== this.run || !good || (this.hold && !asked && !bad)) {
        end(stream);
        if (run === this.run && !good) throw new Error('no picture');
        return;
      }
      if (bad && this.state.current) { this.failed.add(this.state.current.id, performance.now()); this.set({ phase: 'lost', why: bad }); }
      await this.show(stream, to);
    } catch {
      this.failed.add(to.id, performance.now());
      if (asked) this.tell(`${upper(cameraName(to))} gives no picture`);
    } finally { if (run === this.run) this.working = false; }
  }

  private async show(stream: MediaStream, c: CameraInfo | null) {
    const run = this.run, old = this.stream, track = stream.getVideoTracks()[0], id = track.getSettings?.().deviceId;
    this.stream = stream;
    if (track.label && id) this.names.set(id, track.label);
    track.addEventListener('ended', () => { if (this.stream === stream) this.lose(); });
    this.eye.forget();
    this.at.black = this.at.same = this.at.live = 0;
    this.lastFrame = performance.now();
    this.video.srcObject = stream;
    if (old !== stream) end(old);
    const cameras = c ? this.state.cameras : await this.list();
    if (run !== this.run) return;
    // Not always the one that was asked for: Firefox lets the player pick.
    const current = c ?? cameras.find((x) => x.id === id) ?? cameras.find((x) => x.label && x.label === track.label) ?? { id: id ?? '', label: track.label };
    this.set({ phase: 'starting', current, why: null, arriving: null, read: null, delay: null, mirror: rank(current) !== 0 && FRONT.test(current.label) });
    this.follow();
    // Not awaited: without a picture it would wait for ever. The next picture tells whether it works.
    void this.video.play().catch(() => {});
  }

  /** Reads a film instead of a camera, for testing. */
  async film(src: string) {
    this.run++;
    clearInterval(this.timer);
    this.timer = 0;
    this.close();
    this.video.src = src;
    this.video.loop = true;
    this.set({ phase: 'starting', current: { id: 'film', label: 'Film from a file' } });
    try { this.follow(); await this.video.play(); } catch (e) { this.set({ phase: 'none', text: `The film did not start: ${e instanceof Error ? e.message : e}` }); }
  }

  private follow() {
    const mine = ++this.frames;
    this.clock = new FrameClock();
    this.rate = new FrameRate();
    let told = 0;
    const next = () => this.frameHandle = this.video.requestVideoFrameCallback((now, meta) => {
      if (mine !== this.frames) return;
      next();
      if (document.hidden) return;
      this.lastFrame = performance.now();
      this.rate.add(now, meta.presentedFrames);
      const t = this.clock.at(now, meta), { phase } = this.state;
      if (phase !== 'live' || now - told > 1000) {
        told = now;
        const r = this.rate.get(), { current } = this.state;
        if (phase !== 'live') {
          this.at.live = this.lastFrame;
          if (this.was && current && this.was.id !== current.id) this.tell(`Now using ${cameraName(current)}`);
          this.was = current;
        }
        this.set({ phase: 'live', width: meta.width, height: meta.height, arriving: r?.arriving ?? null, read: r?.read ?? null, delay: Math.round(this.clock.delay) });
      }
      // Another camera can be quicker than the one before: its first pictures would be older than the last.
      if (t !== null && t > this.last) { this.last = t; this.onFrame(t); }
    });
    next();
  }

  private tell(note: string) { this.at.note = performance.now(); this.set({ note }); }

  /** Four times a second: does the picture still come, is it a real one, and is there a better camera now? */
  private watch() {
    const now = performance.now(), { at } = this;
    // While the page itself was busy, hidden or not drawing, a missing picture says nothing about the camera.
    if (document.hidden || now - at.drawn > 400) this.lastFrame = now;
    else this.lastFrame = Math.min(now, this.lastFrame + Math.max(0, now - at.beat - BEAT_MS));
    at.beat = now;
    if (document.hidden) return;
    if (this.state.note && now - at.note > NOTE_MS) this.set({ note: null });
    // Safari does not always tell when a camera comes or goes.
    if (now - at.listed > 1000) { at.listed = now; void this.list().catch(() => {}); }
    const { phase, current, cameras } = this.state, track = this.stream?.getVideoTracks()[0], quiet = now - this.lastFrame;
    if (phase === 'lost' || (phase === 'none' && this.state.why !== 'insecure')) { void this.find(); return; }
    if (!track || (phase !== 'live' && phase !== 'starting')) return;
    if (track.readyState === 'ended' || quiet > (phase === 'starting' ? START_MS : track.muted ? MUTED_MS : SILENT_MS)) { this.lose(); return; }
    if (phase !== 'live' || !current) return;
    if (now - at.live > 10_000) this.failed.forget(current.id);
    if (now - at.looked > 500) {
      at.looked = now;
      const { black, same } = this.eye.look(this.video);
      at.black = black ? at.black || now : 0;
      at.same = same && !black ? at.same || now : 0;
      const why = at.black && now - at.black > BLACK_MS ? 'black' : at.same && now - at.same > FROZEN_MS ? 'frozen' : null;
      const other = nextCamera(cameras.filter((c) => c.id !== current.id), { saved: this.mine, current: null, hold: false, failed: this.failed, now });
      if (why !== (this.state.why ?? null)) this.set({ why });
      if (why && other && this.mayOpen) { void this.move(other, { bad: why }); return; }
    }
    if (this.working) return;
    const best = nextCamera(cameras.filter((c) => now - (this.seen.get(c.id) ?? now) > STEADY_MS), { saved: this.mine, current, hold: this.hold, failed: this.failed, now });
    if (!best || best.id === current.id) return;
    if (this.mayOpen) void this.move(best);
    else if (best.id !== this.offered) { this.offered = best.id; this.tell(`${upper(cameraName(best))} is here. Open Camera to use it.`); }
  }

  private lose() {
    const { current, phase } = this.state;
    // The next camera is being opened already: the old one may stop now.
    if (phase === 'lost' || (this.working && phase !== 'live')) return;
    if (current) this.failed.add(current.id, performance.now());
    this.was ??= current;
    this.at.lost = performance.now();
    this.set({ phase: 'lost', arriving: null, read: null, delay: null, why: null });
    void this.find();
  }

  /** A small live picture of one camera for the picker. null when opening it would ask a question or stop the picture in use. */
  async preview(id: string): Promise<MediaStream | null> {
    if (id === this.state.current?.id && this.stream) return this.stream;
    if (this.hold || !this.mayOpen || !id || /iphone|ipad|android/i.test(navigator.userAgent)) return null;
    const mine = this.showing;
    try {
      const s = await within(navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id }, width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 15 } }, audio: false }), OPEN_MS);
      if (mine !== this.showing) { end(s); return null; }
      this.shown.push(s);
      return s;
    } catch { return null; }
  }
  endPreviews() { this.showing++; this.shown.forEach(end); this.shown = []; }

  private close() {
    this.frames++;
    if (this.frameHandle !== null) this.video.cancelVideoFrameCallback?.(this.frameHandle);
    this.frameHandle = null;
    end(this.stream);
    this.stream = null;
    this.video.srcObject = null;
  }

  stop() {
    this.run++;
    this.listeners?.abort();
    this.listeners = null;
    clearInterval(this.timer);
    this.timer = 0;
    this.working = false;
    this.endPreviews();
    this.close();
    this.set({ phase: 'off', note: null, why: null });
  }
}

/** Waits for a picture that is not black and, unless the player asked for this camera, moves. An iPhone sends black ones first. */
async function hasPicture(stream: MediaStream, still: boolean): Promise<boolean> {
  const v = document.createElement('video'), eye = new Eye(), until = performance.now() + 3000;
  v.muted = v.playsInline = true;
  v.srcObject = stream;
  void v.play().catch(() => {});
  // Counted in looks too: on a very busy computer three seconds can pass without one.
  let good = 0, looks = 0;
  try {
    while (performance.now() < until || looks++ < 15) {
      if (v.readyState >= 2 && v.videoWidth) {
        const { black, same } = eye.look(v);
        if (!black && !same && ++good >= (still ? 1 : 2)) return true;
      }
      await wait(60);
    }
    return false;
  } finally { v.srcObject = null; }
}
