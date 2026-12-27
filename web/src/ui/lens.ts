import './tokens.css';
import './lens.css';
import { FrameClock } from '../camera';
import type { JumpClip } from '../contract';
import { J, type PoseFrame } from '../types';

/**
 * The camera view: the real picture, and thin lines that lock on to the body in it.
 * The page only calls draw() for every picture it tracked. The lens keeps the last few pictures and always shows a picture
 * together with the points that were measured in that same picture, so the lines never slide behind a fast leg.
 */
export type LensState = 'off' | 'looking' | 'found' | 'locked' | 'lost';
export type LensSize = 'big' | 'small' | 'hidden';
export type Part = 'knee' | 'hip' | 'feet' | 'arms' | 'head';
/** A tracked point in the picture: 0 to 1 from the left and from the top, as MediaPipe gives it. */
export interface Spot { x: number; y: number; z?: number; visibility?: number }

const WHITE = '#f4f1ec', TITANIUM = '#cebfad', ORANGE = '#ff7a1f', DARK = '10 11 13';
const FONT = '-apple-system, "SF Pro Display", system-ui, sans-serif';
/** The picture is shown this much late, so the points can be evened out with what came after them. */
const LOOK_MS = 25;
const KEEP_MS = 12_000, LOST_MS = 500, FORGET_MS = 5000, RUN_MS = 590, LET_GO_MS = 320;
const DEG = 180 / Math.PI;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const out = (k: number) => 1 - (1 - clamp(k)) ** 3;
/** Goes a little too far and comes back, like a part that clicks into its seat. */
const seat = (k: number) => { const x = clamp(k) - 1; return 1 + 2.7 * x ** 3 + 1.7 * x ** 2; };

/** Left side of the body. The right side is always the next number. */
const L = { ear: J.leftEar, shoulder: J.leftShoulder, elbow: J.leftElbow, wrist: J.leftWrist, hip: J.leftHip, knee: J.leftKnee, ankle: J.leftAnkle, heel: J.leftHeel, toe: J.leftFoot };
/** From, to, and when the line starts to run, in milliseconds after the body was found. From the feet up. */
const LIMBS: [number, number, number][] = [
  [L.toe, L.heel, 0], [L.heel, L.ankle, 60], [L.ankle, L.knee, 110], [L.knee, L.hip, 190], [L.hip, L.shoulder, 270], [L.shoulder, L.elbow, 350], [L.shoulder, L.ear, 370], [L.elbow, L.wrist, 420],
];
const LIMB_MS = 170;
/** Joint, its size, and when it settles. */
const JOINTS: [number, number, number][] = [
  [L.toe, 0.55, 0], [L.ankle, 0.85, 110], [L.knee, 1, 240], [L.hip, 1.1, 320], [L.shoulder, 1, 400], [L.elbow, 0.8, 470], [L.ear, 0.55, 490], [L.wrist, 0.7, 540],
];

// Where a point is

const KNEE = 99, HIP = 101, SIZE = 103;

/** One tracked picture as numbers: x, y and how well it was seen for 33 points, then knee and hip angles, left and right. */
export function pack(f: PoseFrame, image: Spot[]): Float32Array {
  const v = new Float32Array(SIZE);
  image.forEach((p, i) => {
    const inside = p.x > -0.005 && p.x < 1.005 && p.y > -0.005 && p.y < 1.005;
    v[i * 3] = p.x; v[i * 3 + 1] = p.y; v[i * 3 + 2] = inside ? (p.visibility ?? 1) : 0;
  });
  for (const s of [0, 1]) {
    v[KNEE + s] = angle(f.joints, L.hip + s, L.knee + s, L.ankle + s);
    v[HIP + s] = angle(f.joints, L.shoulder + s, L.hip + s, L.knee + s);
  }
  return v;
}

/** The angle at the middle joint, in degrees, from the joints in metres: the same way the jump is measured. */
function angle(j: number[], a: number, m: number, b: number) {
  const p = [0, 1, 2].map((k) => j[a * 3 + k] - j[m * 3 + k]), q = [0, 1, 2].map((k) => j[b * 3 + k] - j[m * 3 + k]);
  const size = Math.hypot(...p) * Math.hypot(...q);
  return size < 1e-9 ? 0 : Math.acos(clamp((p[0] * q[0] + p[1] * q[1] + p[2] * q[2]) / size, -1, 1)) * DEG;
}

/** The last seconds of points. A point that stands still is evened out a lot, a fast one hardly. */
export class Track {
  private list: { t: number; v: Float32Array }[] = [];
  get last() { return this.list.at(-1)?.t ?? -Infinity; }
  get first() { return this.list[0]?.t ?? Infinity; }

  push(t: number, v: Float32Array) {
    if (t <= this.last) return;
    this.list.push({ t, v });
    while (this.list[0].t < t - KEEP_MS) this.list.shift();
  }

  /** Every value at this moment, with neighbours in time before and after it. null when nothing was tracked near it. */
  at(t: number, aspect = 16 / 9): Float32Array | null {
    const { list } = this;
    let lo = list.length;
    while (lo > 0 && list[lo - 1].t >= t - 200) lo--;
    let hi = lo;
    while (hi < list.length && list[hi].t <= t + 200) hi++;
    const near = list.slice(lo, hi);
    if (!near.some((s) => Math.abs(s.t - t) < 90)) return null;
    const a = near.find((s) => s.t >= t - 75) ?? near[0], b = [...near].reverse().find((s) => s.t <= t + 75) ?? near[near.length - 1], span = Math.max(30, b.t - a.t) / 1000;
    const v = new Float32Array(SIZE);
    const even = (sigma: number, from: number, to: number) => {
      let w = 0, wx = 0, wxx = 0;
      const k = near.map((s) => { const x = s.t - t, g = Math.exp(-0.5 * (x / sigma) ** 2); w += g; wx += g * x; wxx += g * x * x; return g; });
      const d = w * wxx - wx * wx, line = d > w * w * sigma * sigma * 0.05;
      for (let c = from; c < to; c++) {
        let y = 0, xy = 0;
        near.forEach((s, i) => { y += k[i] * s.v[c]; xy += k[i] * (s.t - t) * s.v[c]; });
        v[c] = line ? (wxx * y - wx * xy) / d : y / w;
      }
    };
    for (let i = 0; i < 33; i++) {
      const speed = Math.hypot((b.v[i * 3] - a.v[i * 3]) * aspect, b.v[i * 3 + 1] - a.v[i * 3 + 1]) / span;
      even(mix(70, 17, clamp((speed - 0.05) / 0.5)), i * 3, i * 3 + 3);
    }
    for (let c = KNEE; c < SIZE; c++) even(mix(70, 20, clamp((Math.abs(b.v[c] - a.v[c]) / span - 15) / 120)), c, c + 1);
    return v;
  }
}

/**
 * What the picture shows: `seen` when there is enough of a body to draw, and the one thing the player should change.
 * light is the average brightness of the picture, 0 to 1.
 */
export function look(image: Spot[] | null, aspect: number, light: number | null, sideOn = true): { seen: boolean; word: string | null } {
  const dark = light !== null && light < 0.13;
  const sure = (i: number) => image![i].visibility ?? 1;
  const best = (i: number) => Math.max(sure(i), sure(i + 1));
  if (!image || image.length < 33 || (best(L.hip) < 0.5 && best(L.shoulder) < 0.5)) return { seen: false, word: dark ? 'More light' : 'Step into view' };
  const p = (i: number) => [((image[i].x + image[i + 1].x) / 2) * aspect, (image[i].y + image[i + 1].y) / 2];
  const [sx, sy] = p(L.shoulder), [hx, hy] = p(L.hip), torso = Math.hypot(sx - hx, sy - hy), low = Math.max(...[L.heel, L.toe].flatMap((i) => [image[i].y, image[i + 1].y]));
  const high = Math.min(image[J.nose].y, image[L.ear].y, image[L.ear + 1].y), x = hx / aspect;
  const seen = [L.shoulder, L.hip, L.knee].every((i) => best(i) > 0.5);
  if (low > 0.995 || high < 0.005) return { seen: seen && torso > 0.05, word: 'Step back' };
  if (x < 0.03 || x > 0.97) return { seen: false, word: 'Step into view' };
  if (best(L.ankle) < 0.4) return { seen, word: dark ? 'More light' : 'Show your feet' };
  if (torso < 0.07) return { seen, word: 'Come closer' };
  if (sideOn && Math.abs(image[L.shoulder].x - image[L.shoulder + 1].x) * aspect > torso * 0.55) return { seen, word: 'Turn side on' };
  return { seen, word: null };
}

export interface Rect { x: number; y: number; w: number; h: number }
/** Where the view goes in a window of this size, for a picture of any shape. */
export function layout(size: LensSize, W: number, H: number, aspect: number, closer = false): Rect {
  const edge = clamp(W * 0.036, 28, 60), corner = size !== 'big';
  const w = corner ? (closer ? Math.min(W * 0.46, H * 0.62 * aspect) : Math.min(W * 0.26, H * 0.36 * aspect)) : Math.min(W * 0.72, H * 0.7 * aspect), h = w / aspect;
  return corner ? { x: W - edge - w, y: edge * 0.7, w, h } : { x: (W - w) / 2, y: (H - h) * 0.42, w, h };
}

/** A value on a spring. It can get a new goal at any moment and keeps its speed. */
export class Spring {
  v = 0;
  to: number;
  constructor(public x: number, private seconds = 0.5, private damping = 0.86) { this.to = x; }
  set(x: number) { this.x = this.to = x; this.v = 0; }
  step(dt: number) {
    const w = (2 * Math.PI) / this.seconds;
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 0.004) {
      const h = Math.min(left, 0.004);
      this.v += (w * w * (this.to - this.x) - 2 * this.damping * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

interface Shot { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: number }
type V = [number, number];
interface Measured { exercise: JumpClip['exercise']; from: V; to: V; path: V[]; top: V; cm: number | null; off: number | null; at: number; gone: number }

export class Lens {
  /** Show the picture like a mirror. */
  mirror = false;
  /** The joint to fix now. The only thing that is ever orange. */
  fix: Part | null = null;
  /** Grow, and move in on this part of the body. */
  closer: Part | null = null;
  /** Ask the player to stand side on. Turn it off for a movement that is filmed from the front. */
  sideOn = true;
  /** Where to stand, in the picture, while nobody is there. */
  place = { x: 0.5, y: 0.86 };
  /** The lens works out its own state from what it is given. Set this to false to do it yourself. */
  auto = true;
  /** Called when the state changes, for a sound. */
  onState: ((s: LensState) => void) | null = null;

  private s: LensState = 'off';
  private z: LensSize = 'hidden';
  private since = 0;
  private foundAt = 0;
  private goneAt = 0;
  private lockedAt = 0;
  private said = '';
  private readonly root = document.createElement('div');
  private readonly view = document.createElement('div');
  private readonly words = document.createElement('div');
  private readonly c = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private shots: Shot[] = [];
  private shown: Shot | null = null;
  private clock = new FrameClock();
  private track = new Track();
  private p: Float32Array | null = null;
  private seen: boolean[] = new Array(33).fill(false);
  private aspect = 16 / 9;
  private W = 0; private H = 0; private dpr = 1;
  private box = { x: new Spring(0, 0.62, 0.84), y: new Spring(0, 0.62, 0.84), w: new Spring(0, 0.62, 0.84), h: new Spring(0, 0.62, 0.84) };
  private crop = { x: new Spring(0.5, 0.7, 1), y: new Spring(0.5, 0.7, 1), zoom: new Spring(1, 0.7, 0.95) };
  private alpha = new Spring(0, 0.4, 1);
  private ring = { x: new Spring(0.5, 0.45, 0.9), y: new Spring(0.86, 0.45, 0.9), r: new Spring(0.1, 0.45, 0.9), open: new Spring(1, 0.4, 0.8), a: new Spring(1, 0.4, 1) };
  /** 1 when the left side is the near one. */
  private near = new Spring(1, 0.35, 1);
  /** 1 when the body faces the camera, 0 side on. */
  private front = new Spring(0, 0.4, 1);
  private facing = 1;
  private tall = 0;
  private floor: { x: number; y: number } | null = null;
  private quiet = 0;
  private jumpDone: Measured | null = null;
  private good = 0;
  private bad = 0;
  private light: number | null = null;
  private lightAt = 0;
  private word: string | null = null;
  private digits: Record<string, { v: number; at: number }> = {};
  private before = 0;
  private placed = false;

  constructor(host: HTMLElement, private video: HTMLVideoElement) {
    this.root.className = 'lens so';
    this.view.className = 'lens-view';
    this.words.className = 'lens-word';
    this.words.setAttribute('role', 'status');
    this.g = this.c.getContext('2d', { alpha: false })!;
    this.view.append(this.c);
    this.root.append(this.view, this.words);
    host.append(this.root);
    const fit = () => { this.W = host.clientWidth; this.H = host.clientHeight; this.dpr = Math.min(3, devicePixelRatio || 1); this.placed = false; };
    new ResizeObserver(fit).observe(host);
    fit();
    const next = () => video.requestVideoFrameCallback((now, meta) => { next(); this.take(now, meta); });
    next();
    const loop = (now: number) => { requestAnimationFrame(loop); if (this.s !== 'off' || this.alpha.x > 0.01) this.paint(now); };
    requestAnimationFrame(loop);
  }

  get state() { return this.s; }
  set state(s: LensState) {
    if (s === this.s) return;
    const now = performance.now(), had = this.s === 'found' || this.s === 'locked';
    if (s === 'found' || (s === 'locked' && !had)) this.foundAt = now;
    if (s === 'locked') this.lockedAt = now;
    if (had && s !== 'found' && s !== 'locked') this.goneAt = now;
    this.s = s;
    this.since = now;
    this.good = this.bad = 0;
    this.onState?.(s);
  }

  get size() { return this.z; }
  set size(z: LensSize) { this.z = z; }

  /** One plain line instead of the lens's own, or null to let the lens choose. */
  say(word: string | null) { this.word = word; }

  /** Call this for every picture that was tracked: with the body and its 33 points in the picture, or null when nobody was found. */
  draw(f: PoseFrame | null, image: Spot[] | null, now: number) {
    if (this.s === 'off') return;
    if (f && image && image.length >= 33) this.track.push(f.t, pack(f, image));
    if (!this.auto) return;
    const { seen, word } = look(f && image, this.aspect, this.light, this.sideOn), had = this.s === 'found' || this.s === 'locked';
    if (seen) { this.good++; this.bad = 0; } else { this.good = 0; this.bad ||= now; }
    if (!had) {
      if (this.good >= 3) this.state = 'found';
      else if (word && this.s === 'lost') this.advice = word;
      if (this.s === 'lost' && now - this.since > FORGET_MS) this.state = 'looking';
    } else if (this.bad && now - this.bad > LOST_MS) { this.advice = word; this.state = 'lost'; }
    else if (this.s === 'found') { this.advice = word; if (!word && now - this.foundAt > RUN_MS) this.state = 'locked'; }
  }
  private advice: string | null = null;

  /** A measured jump. Marks where the feet were, the path of the hips, and the measured length with its error. */
  jump(clip: JumpClip, distanceError: number | null = null) {
    const at = (t: number) => this.track.at(t, this.aspect), a = at(clip.takeoff - 15), b = at(clip.land + 50), top = at(clip.top);
    if (!a || !b || !top) return;
    const mid = (v: Float32Array): V => [(v[L.hip * 3] + v[L.hip * 3 + 3]) / 2, (v[L.hip * 3 + 1] + v[L.hip * 3 + 4]) / 2];
    const way = Math.sign(mid(b)[0] - mid(a)[0]) || 1, s = this.near.to > 0.5 ? 0 : 1;
    const spot = (v: Float32Array, i: number): V => [v[(i + s) * 3], v[(i + s) * 3 + 1]];
    const path: V[] = [];
    for (let t = clip.rep.start; t <= Math.min(clip.rep.end, this.track.last); t += 16) { const v = at(t); if (v) path.push(mid(v)); }
    const far = clip.exercise === 'broadjump';
    // From the toes at take-off to the heels at landing, the way a broad jump is measured.
    const feet = (v: Float32Array, i: number): V => { const [x, y] = spot(v, i), [, other] = spot(v, i === L.toe ? L.heel : L.toe); return [x, Math.max(y, other)]; };
    void way;
    this.jumpDone = { exercise: clip.exercise, from: far ? feet(a, L.toe) : mid(a), to: far ? feet(b, L.heel) : mid(top), path, top: mid(top), cm: (far ? clip.rep.distanceCm : clip.rep.heightCm) ?? null, off: far ? distanceError : clip.heightError, at: performance.now(), gone: 0 };
  }

  /** Takes the marks of the last jump away. */
  clear() { if (this.jumpDone && !this.jumpDone.gone) this.jumpDone.gone = performance.now(); }

  // Pictures

  /** Keeps a copy of every new picture with its time, on the same clock as the tracked bodies. */
  private take(now: number, meta: VideoFrameCallbackMetadata) {
    const t = this.clock.at(now, meta);
    if (t === null || this.s === 'off' || !meta.width) return;
    this.aspect = meta.width / meta.height;
    const w = Math.min(1920, meta.width), h = Math.round(w / this.aspect);
    let s = this.shots.length < 6 ? null : this.shots.reduce((a, b) => (b !== this.shown && (a === this.shown || b.t < a.t) ? b : a));
    if (!s) {
      const c = document.createElement('canvas');
      this.shots.push(s = { c, g: c.getContext('2d', { alpha: false })!, t: 0 });
    }
    if (s.c.width !== w || s.c.height !== h) { s.c.width = w; s.c.height = h; }
    s.g.drawImage(this.video, 0, 0, w, h);
    s.t = t;
    if (this.s !== 'locked' && now - this.lightAt > 700) { this.lightAt = now; this.light = brightness(s.c); }
  }

  /** The picture to show now: a little late while a body is tracked, the newest one when not. */
  private pick(): Shot | null {
    let newest: Shot | null = null, best: Shot | null = null;
    const to = this.track.last - LOOK_MS;
    for (const s of this.shots) {
      if (!newest || s.t > newest.t) newest = s;
      if (s.t <= to && (!best || s.t > best.t)) best = s;
    }
    if (!newest || newest.t - this.track.last > 250 || !best) return newest;
    return this.shown && best.t < this.shown.t && this.shown.t - best.t < 250 ? this.shown : best;
  }

  // Drawing

  private paint(now: number) {
    const dt = clamp((now - this.before) / 1000, 0, 0.1), { calm } = this;
    this.before = now;
    const shot = this.pick();
    if (shot && shot !== this.shown) this.points(shot.t, now);
    else if (shot && this.pt !== shot.t) this.points(shot.t, now);
    this.shown = shot;
    this.aim(dt, calm.matches);
    if (this.alpha.x < 0.01) return;

    const w = this.box.w.x, h = this.box.h.x, { g, dpr } = this;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (shot) {
      const zoom = Math.max(1, this.crop.zoom.x), sw = shot.c.width / zoom, sh = shot.c.height / zoom;
      const cx = clamp(this.crop.x.x, 0.5 / zoom, 1 - 0.5 / zoom), cy = clamp(this.crop.y.x, 0.5 / zoom, 1 - 0.5 / zoom);
      this.map = (x, y) => { const u = (x - cx) * zoom + 0.5; return [(this.mirror ? 1 - u : u) * w, ((y - cy) * zoom + 0.5) * h]; };
      g.save();
      if (this.mirror) { g.translate(w, 0); g.scale(-1, 1); }
      g.drawImage(shot.c, cx * shot.c.width - sw / 2, cy * shot.c.height - sh / 2, sw, sh, 0, 0, w, h);
      g.restore();
      const shade = g.createLinearGradient(0, 0, 0, h);
      shade.addColorStop(0, `rgb(${DARK} / .3)`); shade.addColorStop(0.3, `rgb(${DARK} / .12)`); shade.addColorStop(0.7, `rgb(${DARK} / .12)`); shade.addColorStop(1, `rgb(${DARK} / .34)`);
      g.fillStyle = shade;
    } else g.fillStyle = '#101113';
    g.fillRect(0, 0, w, h);

    this.unit = clamp((this.tall * h * this.crop.zoom.x) / 400, 0.42, 1.5);
    this.ground(now, w, h);
    this.trail(now);
    this.body(now);
    this.angles(now);
    this.measure(now, w, h);
    this.caption();
  }
  private pt = 0;
  private map: (x: number, y: number) => V = () => [0, 0];
  private unit = 1;

  /** The points that belong to this picture, and what follows from them slowly: near side, size, floor. */
  private points(t: number, now: number) {
    this.pt = t;
    const p = this.s === 'found' || this.s === 'locked' ? this.track.at(t, this.aspect) : null;
    if (!p) return;
    this.p = p;
    const X = (i: number) => p[i * 3] * this.aspect, Y = (i: number) => p[i * 3 + 1], sure = (i: number) => p[i * 3 + 2];
    for (let i = 0; i < 33; i++) this.seen[i] = sure(i) > (this.seen[i] ? 0.45 : 0.62);
    const torso = Math.hypot((X(11) + X(12) - X(23) - X(24)) / 2, (Y(11) + Y(12) - Y(23) - Y(24)) / 2), tall = torso * 3.4;
    this.tall = this.tall ? mix(this.tall, tall, 0.08) : tall;
    const side = [L.shoulder, L.elbow, L.hip, L.knee, L.ankle].reduce((s, i) => s + sure(i) - sure(i + 1), 0);
    if (Math.abs(side) > 0.25) this.near.to = side > 0 ? 1 : 0;
    this.front.to = clamp((Math.abs(X(11) - X(12)) / Math.max(0.01, torso) - 0.38) / 0.2);
    const s = this.near.to > 0.5 ? 0 : 1, toe = X(L.toe + s) - X(L.heel + s);
    if (Math.abs(toe) > this.tall * 0.05) this.facing = Math.sign(toe);
    // The floor is where the feet rest. In the air it stays where it was.
    const old = this.track.at(t - 100, this.aspect), feet = [L.heel, L.heel + 1, L.toe, L.toe + 1], low = (v: Float32Array) => Math.max(...feet.map((i) => v[i * 3 + 1]));
    const still = old && Math.abs(low(old) - low(p)) < this.tall * 0.02;
    if (!still) this.quiet = now;
    if (now - this.quiet > 90 || !this.floor) {
      const x = feet.reduce((a, i) => a + p[i * 3], 0) / 4, y = low(p);
      this.floor = this.floor ? { x: mix(this.floor.x, x, 0.3), y: mix(this.floor.y, y, 0.3) } : { x, y };
    } else if (this.floor.y - low(p) > this.tall * 0.05 && this.jumpDone && now - this.jumpDone.at > 1500) this.clear();
  }

  /** Moves the view, the part of the picture it shows, and the outline on the floor. */
  private aim(dt: number, calm: boolean) {
    const { box, crop, ring } = this, on = this.s !== 'off' && this.z !== 'hidden';
    if (this.z !== 'hidden') {
      const r = layout(this.z, this.W, this.H, this.aspect, !!this.closer);
      box.x.to = r.x; box.y.to = r.y; box.w.to = r.w; box.h.to = r.h;
    }
    if (!this.placed || calm || this.alpha.x < 0.02) {
      for (const s of Object.values(box)) s.set(s.to);
      const most = [layout('big', this.W, this.H, this.aspect), layout('small', this.W, this.H, this.aspect, true)];
      // Room for the biggest view and the little it goes too far. The canvas never changes size while it moves.
      const w = Math.ceil(Math.max(...most.map((r) => r.w)) * 1.06), h = Math.ceil(Math.max(...most.map((r) => r.h)) * 1.06);
      if (this.c.width !== Math.round(w * this.dpr) || this.c.height !== Math.round(h * this.dpr)) { this.c.width = Math.round(w * this.dpr); this.c.height = Math.round(h * this.dpr); this.c.style.width = `${w}px`; this.c.style.height = `${h}px`; }
      this.placed = true;
    }
    const spot = this.p && this.closer && this.partSpot(this.closer);
    crop.zoom.to = spot ? clamp(0.62 / Math.max(0.05, this.tall), 1.5, 3.2) : 1;
    crop.x.to = spot ? spot[0] : 0.5; crop.y.to = spot ? spot[1] : 0.5;
    const has = this.s === 'found' || this.s === 'locked', at = has && this.floor ? this.floor : this.place;
    ring.x.to = at.x; ring.y.to = at.y; ring.r.to = has && this.tall ? this.tall * 0.2 : 0.13;
    ring.open.to = this.s === 'locked' ? 0 : 1;
    ring.a.to = this.z === 'big' && !this.closer ? 1 : 0;
    this.alpha.to = on ? 1 : 0;
    for (const s of [...Object.values(box), ...Object.values(crop), ...Object.values(ring), this.near, this.front, this.alpha]) if (calm) s.set(s.to); else s.step(dt);
    const { style } = this.view, k = clamp(this.alpha.x);
    style.width = `${box.w.x.toFixed(2)}px`; style.height = `${box.h.x.toFixed(2)}px`;
    style.transform = `translate(${box.x.x.toFixed(2)}px, ${box.y.x.toFixed(2)}px) scale(${(0.97 + 0.03 * k).toFixed(4)})`;
    style.borderRadius = `${clamp(box.w.x * 0.036, 16, 34).toFixed(1)}px`;
    style.opacity = k.toFixed(3);
  }

  private partSpot(part: Part): V {
    const p = this.p!, s = this.near.to > 0.5 ? 0 : 1, at = (i: number): V => [p[(i + s) * 3], p[(i + s) * 3 + 1]], half = (a: V, b: V): V => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return part === 'knee' ? at(L.knee) : part === 'hip' ? at(L.hip) : part === 'feet' ? half(at(L.heel), at(L.toe)) : part === 'arms' ? half(at(L.shoulder), at(L.wrist)) : at(L.ear);
  }

  /** Light line with a soft dark edge, so it reads on a white wall and in a dark gym. */
  private stroke(path: Path2D, color: string, width: number, a = 1) {
    if (a < 0.01) return;
    const { g } = this;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = `rgb(${DARK})`;
    g.globalAlpha = 0.13 * a; g.lineWidth = width + 6; g.stroke(path);
    g.globalAlpha = 0.34 * a; g.lineWidth = width + 2.4; g.stroke(path);
    g.globalAlpha = a; g.strokeStyle = color; g.lineWidth = width; g.stroke(path);
    g.globalAlpha = 1;
  }

  /** How much of the body is drawn: running up after it was found, letting go after it was lost. */
  private reach(now: number, start: number) {
    const has = this.s === 'found' || this.s === 'locked';
    if (this.calm.matches) return has ? 1 : 0;
    if (has) return clamp((now - this.foundAt - start) / LIMB_MS);
    // From the head down.
    return this.goneAt ? 1 - clamp((now - this.goneAt - (420 - start) * 0.35) / (LET_GO_MS * 0.55)) : 0;
  }

  private body(now: number) {
    const { p, g, map, unit } = this;
    if (!p || (this.s !== 'found' && this.s !== 'locked' && now - this.goneAt > LET_GO_MS + 50)) return;
    const front = this.front.x, at = (i: number) => map(p[i * 3], p[i * 3 + 1]), r = 7.5 * unit, thin = 2.4 * Math.max(0.62, unit);
    const far = this.near.x > 0.5 ? 1 : 0, flip = Math.abs(this.near.x - 0.5) * 2;
    for (const s of [far, 1 - far]) {
      const a = s === far ? mix(0.42, 1, front) : mix(0.6, 1, flip), wide = s === far ? mix(0.7, 1, front) : 1;
      const good = new Path2D(), poor = new Path2D();
      for (const [i, j, start] of LIMBS) {
        const k = out(this.reach(now, start));
        if (k <= 0) continue;
        const [ax, ay] = at(i + s), [bx, by] = at(j + s), long = Math.hypot(bx - ax, by - ay) || 1, gap = Math.min(long * 0.3, r * wide * 1.35), ux = (bx - ax) / long, uy = (by - ay) / long;
        const path = this.seen[i + s] && this.seen[j + s] ? good : poor, end = gap + (long - 2 * gap) * k;
        path.moveTo(ax + ux * gap, ay + uy * gap); path.lineTo(ax + ux * end, ay + uy * end);
      }
      if (s !== far && front > 0.02) for (const i of [L.shoulder, L.hip]) {
        const k = out(this.reach(now, 300)), [ax, ay] = at(i), [bx, by] = at(i + 1), gap = Math.min(0.3, (r * 1.35) / (Math.hypot(bx - ax, by - ay) || 1));
        if (k > 0) { good.moveTo(mix(ax, bx, gap), mix(ay, by, gap)); good.lineTo(mix(ax, bx, gap + (1 - 2 * gap) * k), mix(ay, by, gap + (1 - 2 * gap) * k)); }
      }
      this.stroke(good, s === far && front < 0.5 ? TITANIUM : WHITE, thin * wide, a);
      g.setLineDash([thin * 0.1, thin * 2.6]);
      this.stroke(poor, TITANIUM, thin * wide, a * 0.6);
      g.setLineDash([]);
      for (const [i, big, start] of JOINTS) {
        const k = this.reach(now, start);
        if (k > 0) this.joint(at(i + s), r * big * wide * mix(1.7, 1, seat(k)), a * out(k), this.seen[i + s]);
      }
    }
  }

  /** A small turned part: a bright rim, a dark recess and a pin. A joint that is not really seen is only an open, faint ring. */
  private joint([x, y]: V, r: number, a: number, seen: boolean) {
    const { g } = this;
    if (!seen) { const o = new Path2D(); o.arc(x, y, r * 0.8, 0, 7); this.stroke(o, TITANIUM, 1, a * 0.5); return; }
    g.globalAlpha = a;
    g.fillStyle = `rgb(${DARK} / .28)`; g.beginPath(); g.arc(x, y, r + 2.2, 0, 7); g.fill();
    const rim = g.createLinearGradient(x - r * 0.7, y - r * 0.7, x + r * 0.7, y + r * 0.7);
    rim.addColorStop(0, '#fffdf9'); rim.addColorStop(0.45, TITANIUM); rim.addColorStop(1, '#7d7266');
    g.fillStyle = rim; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    if (r > 3) {
      g.fillStyle = '#1a1b1e'; g.beginPath(); g.arc(x, y, r * 0.66, 0, 7); g.fill();
      g.fillStyle = WHITE; g.beginPath(); g.arc(x, y, r * 0.26, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  }

  /** The outline of where to stand, open until the player stands right, and the floor under the feet. */
  private ground(now: number, w: number, h: number) {
    const { ring, map } = this, [x, y] = map(ring.x.x, ring.y.x), rx = ring.r.x * h * this.crop.zoom.x, ry = rx * 0.2, open = clamp(ring.open.x, 0, 1), a = clamp(ring.a.x);
    if (a > 0.01) {
      const gap = open * 0.62, turn = open > 0.02 && !this.calm.matches && this.s === 'looking' ? Math.sin(now / 1400) * 0.35 : 0, path = new Path2D();
      for (const half of [0, Math.PI]) path.ellipse(x, y, rx, ry, 0, half + gap + turn, half + Math.PI - gap + turn), half || path.moveTo(x + rx * Math.cos(Math.PI + gap + turn), y + ry * Math.sin(Math.PI + gap + turn));
      this.stroke(path, open > 0.5 ? TITANIUM : WHITE, mix(2.6, 2, open), a * mix(0.95, 0.8, open));
    }
    const k = this.floor ? out(this.reach(now, 0)) : 0;
    if (k <= 0 || !this.floor) return;
    const [fx, fy] = map(this.floor.x, this.floor.y), long = this.tall * h * this.crop.zoom.x * 0.75 * k, from = rx * a;
    const { g } = this, fade = g.createLinearGradient(fx - long, 0, fx + long, 0), dark = g.createLinearGradient(fx - long, 0, fx + long, 0);
    for (const [grad, c] of [[fade, '244 241 236'], [dark, DARK]] as const) { grad.addColorStop(0, `rgb(${c} / 0)`); grad.addColorStop(0.3, `rgb(${c} / .9)`); grad.addColorStop(0.7, `rgb(${c} / .9)`); grad.addColorStop(1, `rgb(${c} / 0)`); }
    g.lineCap = 'butt';
    for (const [style, wide, al] of [[dark, 5, 0.3], [fade, 1.6, 1]] as const) {
      g.strokeStyle = style; g.lineWidth = wide; g.globalAlpha = al;
      g.beginPath(); g.moveTo(fx - long, fy); g.lineTo(fx - Math.min(long, from), fy); g.moveTo(fx + Math.min(long, from), fy); g.lineTo(fx + long, fy); g.stroke();
    }
    g.globalAlpha = 1;
    void w;
  }

  /** The path of the hips over the last moments. */
  private trail(now: number) {
    if (this.s !== 'locked' || !this.p || now - this.lockedAt < 200) return;
    const { g, map } = this, N = 26;
    let last: V | null = null;
    for (let n = N; n >= 0; n--) {
      const v = this.track.at(this.pt - n * 34, this.aspect);
      if (!v) { last = null; continue; }
      const q = map((v[69] + v[72]) / 2, (v[70] + v[73]) / 2);
      if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) > 0.4) {
        const path = new Path2D(); path.moveTo(...last); path.lineTo(...q);
        g.globalAlpha = 1; this.stroke(path, TITANIUM, 1.6, 0.8 * (1 - n / N));
      }
      last = q;
    }
  }

  /** The knee and the hip: the angle itself, drawn between the two bones, with its number. */
  private angles(now: number) {
    const { p, map } = this;
    if (!p || this.s !== 'locked' || this.front.x > 0.6) return;
    const s = this.near.to > 0.5 ? 0 : 1, a = out((now - this.lockedAt) / 300) * (1 - this.front.x), way = this.facing * (this.mirror ? -1 : 1), tiny = this.box.w.x < 460;
    for (const [part, from, mid, to, value] of [['knee', L.hip, L.knee, L.ankle, p[KNEE + s]], ['hip', L.shoulder, L.hip, L.knee, p[HIP + s]]] as const) {
      if (![from, mid, to].every((i) => this.seen[i + s])) continue;
      const at = (i: number) => map(p[(i + s) * 3], p[(i + s) * 3 + 1]), [x, y] = at(mid), one = at(from), two = at(to);
      const bad = this.fix === part, r = Math.min(34 * this.unit, Math.hypot(one[0] - x, one[1] - y) * 0.5, Math.hypot(two[0] - x, two[1] - y) * 0.5) * (bad ? 1.15 : 1);
      // The knee closes behind the leg, the hip closes in front of the body.
      const a1 = Math.atan2(one[1] - y, one[0] - x), a2 = Math.atan2(two[1] - y, two[0] - x), back = part === 'knee' ? -way : way, anti = back > 0 ? false : true;
      const path = new Path2D();
      path.arc(x, y, r, a1, a2, anti);
      this.stroke(path, bad ? ORANGE : WHITE, bad ? 3 : 1.8, a);
      if (tiny && part === 'hip' && !bad) continue;
      let sweep = anti ? a1 - a2 : a2 - a1; sweep = ((sweep % 6.2832) + 6.2832) % 6.2832;
      const m = a1 + (anti ? -1 : 1) * sweep / 2, px = tiny ? 17 : 25, d = r + px * 1.05;
      this.text(`${this.steady(part, value, now)}°`, x + Math.cos(m) * d + Math.sign(Math.cos(m)) * px * 0.45, y + Math.sin(m) * d, px, bad ? ORANGE : WHITE, a);
    }
  }

  /** A whole number that does not flicker between two values. */
  private steady(name: string, v: number, now: number) {
    const d = (this.digits[name] ??= { v: Math.round(v), at: 0 });
    if (Math.abs(v - d.v) > 0.8 && now - d.at > 66) { d.v = Math.round(v); d.at = now; }
    return d.v;
  }

  /** Text with a soft dark edge. Every digit is equally wide, so a running number stands still. */
  private text(s: string, x: number, y: number, px: number, color: string, a: number, weight = 600) {
    const { g } = this;
    g.font = `${weight} ${px}px ${FONT}`;
    g.textBaseline = 'middle'; g.textAlign = 'center'; g.lineJoin = 'round';
    const zero = g.measureText('0').width, wide = [...s].map((c) => (/\d/.test(c) ? zero : g.measureText(c).width)), all = wide.reduce((p, q) => p + q, 0);
    for (const edge of [true, false]) {
      let at = x - all / 2;
      [...s].forEach((c, i) => {
        if (edge) { g.strokeStyle = `rgb(${DARK})`; g.globalAlpha = a * 0.5; g.lineWidth = px * 0.2; g.strokeText(c, at + wide[i] / 2, y); }
        else { g.fillStyle = color; g.globalAlpha = a; g.fillText(c, at + wide[i] / 2, y); }
        at += wide[i];
      });
    }
    g.globalAlpha = 1;
    return all;
  }

  /** The last jump: a mark where the foot left the floor, one where it came down, and the length between them. */
  private measure(now: number, w: number, h: number) {
    const m = this.jumpDone;
    if (!m) return;
    const gone = m.gone ? 1 - (now - m.gone) / 400 : 1, t = this.calm.matches ? 9999 : now - m.at;
    if (gone <= 0) { this.jumpDone = null; return; }
    const { map, g } = this, path = new Path2D(), upto = Math.ceil(m.path.length * out((t - 120) / 620)), tiny = this.box.w.x < 460, px = tiny ? 21 : 34;
    m.path.slice(0, upto).forEach((q, i) => { const [x, y] = map(...q); if (i) path.lineTo(x, y); else path.moveTo(x, y); });
    this.stroke(path, WHITE, 1.8, 0.9 * gone);
    const A = map(...m.from), B = map(...m.to), far = m.exercise === 'broadjump';
    const number = (x: number, y: number, a: number) => {
      if (m.cm === null || a <= 0) return;
      const main = `${Math.round(m.cm)} cm`, off = m.off === null ? '' : `± ${Math.ceil(m.off)}`;
      g.font = `650 ${px}px ${FONT}`;
      const one = g.measureText(main).width, two = off ? (g.font = `500 ${px * 0.62}px ${FONT}`, g.measureText(off).width + px * 0.35) : 0, left = clamp(x - (one + two) / 2, 14, w - 14 - one - two);
      this.text(main, left + one / 2, y, px, WHITE, a, 650);
      if (off) this.text(off, left + one + px * 0.35 + (two - px * 0.35) / 2, y + px * 0.1, px * 0.62, TITANIUM, a, 500);
    };
    if (far) {
      const base = Math.min(h - (tiny ? 14 : 22), Math.max(A[1], B[1]) + (tiny ? 20 : 40)), line = out((t - 560) / 320);
      for (const [[x, y], start] of [[A, 0], [B, 300]] as [V, number][]) {
        const k = out((t - start) / 260);
        if (k <= 0) continue;
        const pin = new Path2D(), drop = (1 - k) * 46;
        pin.moveTo(x, y - drop - (tiny ? 10 : 18)); pin.lineTo(x, Math.min(base + 6, y - drop + (base + 6 - y) * k));
        this.stroke(pin, WHITE, 1.8, k * gone);
        this.joint([x, y - drop], tiny ? 3.4 : 5.5, k * gone, true);
        const hit = (t - start - 200) / 420;
        if (hit > 0 && hit < 1) { const o = new Path2D(); o.ellipse(x, y, 30 * out(hit), 7 * out(hit), 0, 0, 7); this.stroke(o, WHITE, 1.4, (1 - hit) * gone); }
      }
      if (line > 0) { const o = new Path2D(); o.moveTo(A[0], base); o.lineTo(mix(A[0], B[0], line), base); this.stroke(o, WHITE, 1.8, gone); }
      number((A[0] + B[0]) / 2, base - px * 0.72, clamp((t - 760) / 200) * gone);
    } else {
      // Straight up: how far the hips rose after the feet left the floor.
      const x = A[0] + (A[0] > w * 0.62 ? -1 : 1) * this.tall * h * this.crop.zoom.x * 0.42, k = out((t - 200) / 420), o = new Path2D();
      if (k > 0) {
        o.moveTo(x - 9, A[1]); o.lineTo(x + 9, A[1]); o.moveTo(x, A[1]); o.lineTo(x, mix(A[1], B[1], k)); o.moveTo(x - 9, mix(A[1], B[1], k)); o.lineTo(x + 9, mix(A[1], B[1], k));
        this.stroke(o, WHITE, 1.8, gone);
      }
      number(x + (x > A[0] ? 1 : -1) * px * 2.4, (A[1] + B[1]) / 2, clamp((t - 620) / 200) * gone);
    }
  }

  /** The one word under the view. */
  private caption() {
    const small = this.z !== 'big', { box, words } = this;
    const word = this.word ?? (this.s === 'locked' ? (small ? '' : 'Locked on') : this.s === 'lost' ? (this.advice ?? 'Step into view') : this.s === 'found' ? (this.advice ?? '') : this.s === 'looking' && !small ? 'Step into view' : '');
    if (word !== this.said) { this.said = word; words.style.opacity = '0'; setTimeout(() => { words.textContent = this.said; words.classList.toggle('small', this.z !== 'big'); words.style.opacity = '1'; }, words.textContent ? 180 : 0); }
    words.style.transform = `translate(${(box.x.x + box.w.x / 2).toFixed(1)}px, ${(box.y.x + box.h.x + (small ? 14 : 26)).toFixed(1)}px) translateX(-50%)`;
  }
}

let small: CanvasRenderingContext2D | null = null;
/** Average brightness of a picture, 0 to 1. */
function brightness(c: HTMLCanvasElement) {
  if (!small) { const s = document.createElement('canvas'); s.width = 16; s.height = 9; small = s.getContext('2d', { willReadFrequently: true })!; }
  small.drawImage(c, 0, 0, 16, 9);
  const { data } = small.getImageData(0, 0, 16, 9);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.21 + data[i + 1] * 0.72 + data[i + 2] * 0.07;
  return sum / (data.length / 4) / 255;
}
