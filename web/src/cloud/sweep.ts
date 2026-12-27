import * as THREE from 'three';
import type { Pass } from 'three/addons/postprocessing/Pass.js';
import type { JumpClip } from '../contract';
import { J, type PoseFrame } from '../types';
import type { Cast, Shot, View } from './scene';
import { axes, calm, fitEye, moment, onto, project, steady, type Eye, type V } from './sweep-camera';
import { clay, Film, isFilm, isFlat, LinePass, Marks, SweepPass, type Crop, type Look } from './sweep-looks';

/** One picture of the film. t is on the clock of the tracked frames, in milliseconds. */
export interface Picture { t: number; image: ImageBitmap | HTMLCanvasElement | HTMLImageElement }
/** One filmed jump. The frames must carry `picture`, the tracked points in the film. Pictures stay in this Mac's memory. */
export interface SweepClip extends Pick<JumpClip, 'exercise' | 'takeoff' | 'top' | 'land' | 'frames'> {
  pictures: Picture[];
  /** Width of the film by its height. */
  aspect: number;
  /** The measured jump in centimetres, or null when it was not measured. */
  cm: number | null;
  /** A made-up jump has no film. It starts as its points, seen from a camera that is made up too, and its words say so. */
  madeUp?: boolean;
}
/** 'line' is the start of a sweep, for a sound. */
export type SweepMoment = 'line' | 'takeoff' | 'top' | 'land' | 'end';
export interface SweepOptions { /** The one with every step in between. Without it: film, athlete, measured jump. */ long?: boolean; /** Lets go of the pictures afterwards: it cannot be shown again. */ once?: boolean }

/** When each line starts and what it brings, in seconds. */
interface Plan { first: Look; lines: { at: number; to: Look }[]; line: number; end: number; /** Seconds over which the camera leaves the phone's place, and when it goes on to the last one. */ leave: number; last: [number, number] }
export const SHORT: Plan = { first: 'film', line: 0.5, end: 3.5, leave: 1.5, last: [1.6, 1.5], lines: [{ at: 0.5, to: 'metal' }, { at: 2.1, to: 'mark' }] };
export const LONG: Plan = { first: 'film', line: 0.5, end: 7.6, leave: 2.4, last: [3.8, 2.6], lines: [{ at: 0.8, to: 'points' }, { at: 2.4, to: 'clay' }, { at: 4, to: 'metal' }, { at: 5.6, to: 'mark' }] };

/** What is on the screen at this second: the look, the one before it, and how far the line has come from left to right. */
export function looks(p: Plan, s: number): { now: Look; before: Look; line: number | null; n: number } {
  let n = -1; while (n + 1 < p.lines.length && s >= p.lines[n + 1].at) n++;
  const now = n < 0 ? p.first : p.lines[n].to, before = n < 1 ? p.first : p.lines[n - 1].to, u = n < 0 ? 1 : (s - p.lines[n].at) / p.line;
  return { now, before, line: u < 1 ? Math.sin((Math.PI / 2) * u) : null, n };
}

/** Seconds of the sweep to milliseconds of the jump. It slows down and picks up again, and never stands still or goes back. */
export function clock(clip: Pick<SweepClip, 'takeoff' | 'top' | 'land' | 'frames'>, long: boolean) {
  const { takeoff, top, land } = clip, a = clip.frames[0].t, b = clip.frames[clip.frames.length - 1].t;
  // In the long one take-off and landing come 0.1 s after a line has started, when its hit is loudest.
  const first = Math.max(a, takeoff - 1250), pre = takeoff - first, keys = long
    ? [[0, first], [0.8, takeoff - 0.68 * pre], [2.4, takeoff - 0.344 * pre], [4.1, takeoff], [4.9, top], [5.7, land], [LONG.end, Math.min(b, land + 700)]]
    : [[0, Math.max(a, takeoff - 700)], [0.5, takeoff - 300], [1.1, takeoff], [2.2, land], [SHORT.end, Math.min(b, land + 600)]];
  const v = keys.map(([s, t], i) => { const before = i ? (t - keys[i - 1][1]) / (s - keys[i - 1][0]) : 0, after = i < keys.length - 1 ? (keys[i + 1][1] - t) / (keys[i + 1][0] - s) : 0; return !i ? after * 1.45 : i === keys.length - 1 ? before * 0.12 : (2 * before * after) / (before + after || 1); });
  return (s: number) => {
    let i = 0; while (i < keys.length - 2 && s > keys[i + 1][0]) i++;
    const [s0, t0] = keys[i], [s1, t1] = keys[i + 1], h = s1 - s0, u = Math.max(0, (s - s0) / h);
    if (u > 1) return t1 + (s - s1) * v[i + 1];
    return t0 * (1 + 2 * u) * (1 - u) ** 2 + h * v[i] * u * (1 - u) ** 2 + t1 * u * u * (3 - 2 * u) + h * v[i + 1] * u * u * (u - 1);
  };
}

/** From when to when the film is on the screen. Only these pictures are needed. */
export function filmed(clip: Pick<SweepClip, 'takeoff' | 'top' | 'land' | 'frames'>, long: boolean): [number, number] {
  const p = long ? LONG : SHORT, t = clock(clip, long);
  return [t(0) - 40, t(p.lines.find((l) => !isFlat(l.to))!.at + p.line) + 40];
}

/** Where a phone would stand to film this made-up jump, and what it would see. */
const standIn = ({ frames, aspect, takeoff, land }: SweepClip): Eye => { const x = (t: number) => { const j = moment(frames, t).joints; return (j[69] + j[72]) / 2; }; return { at: [(x(takeoff) + x(land)) / 2 - 0.1, 1, 4.6], yaw: 0, pitch: 0, roll: 0, lens: 1.4, aspect }; };
const seen = (c: SweepClip) => { const e = standIn(c), a = axes(e); return c.frames.map((f) => ({ ...f, picture: Array.from({ length: 33 }, (_, i) => [...project(e, [f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]], a).slice(0, 2), 1]).flat() })); };

const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
const mix = THREE.MathUtils.lerp;

/** The words for each look, for the page's own caption. The page says the number itself. A made-up jump says that it is one, all the time. */
export function words(l: Look, madeUp = false): string | null {
  return madeUp ? 'A made-up jump' : { film: 'Your film', points: '33 points on your body', drawn: null, clay: 'Your shape', metal: 'Your athlete', mark: null }[l];
}

/**
 * The player's jump turns from film into the 3D athlete. It is one jump, once, in slow motion; a line runs over the picture
 * and behind it the same instant is one step more real. Show it with stage.show(sweep). The clock starts when everything
 * has been drawn once, so nothing has to be built on the way.
 */
export class Sweep implements View {
  /** Seconds since the start. Set `held` to look at one instant. */
  time = 0; held: number | null = null;
  ready = false; over = false;
  /** The room's own light, the same as in the normal replay. */
  readonly mood = 'replay' as const;
  /** How well the camera fits, in picture heights. Null when there is no film to fit. */
  readonly fit: { miss: number; worst: number } | null;
  private readonly plan: Plan; private readonly shots: Picture[]; private readonly when: (s: number) => number;
  private readonly eye: Eye; private readonly frames: PoseFrame[]; private readonly run: 1 | -1;
  private readonly shift = new THREE.Vector3(); private far = 0; private readonly mids: { t: number; x: number; y: number; X: number; Y: number }[]; private readonly high: number;
  private readonly camera = new THREE.PerspectiveCamera();
  private film!: Film; private marks!: Marks; private pass!: SweepPass; private last!: LinePass;
  private textures: THREE.Texture[] = []; private warm = 0; private undo: (() => void)[] = []; private told = new Set<string>(); private view = 1.6;
  private cast: Cast | null = null; private said: string | null = null; private wear: (l: Look) => () => void = () => () => {};

  constructor(private readonly clip: SweepClip, private readonly cb: { moment?(m: SweepMoment): void; words?(text: string | null): void } = {}, private readonly options: SweepOptions = {}) {
    const plan = options.long ? LONG : SHORT; this.plan = clip.madeUp ? { ...plan, first: 'drawn', lines: plan.lines.filter((l) => l.to !== 'points') } : plan; this.when = clock(clip, !!options.long);
    const [from, to] = filmed(clip, !!options.long); this.shots = clip.pictures.filter((p) => p.t >= from && p.t <= to);
    const given = clip.madeUp ? seen(clip) : clip.frames, used = calm(given.filter((f) => f.picture && f.t > clip.takeoff - 1300 && f.t < clip.land + 700)), even = steady(used.map((f) => moment(used, f.t))), fit = clip.madeUp ? { eye: standIn(clip), miss: 0, worst: 0 } : fitEye(even, clip.aspect);
    if (!fit) throw new Error('The film has no tracked points to fit');
    this.fit = { miss: fit.miss, worst: fit.worst }; this.eye = fit.eye;
    this.frames = even.map((f, i) => onto(fit.eye, { ...f, picture: used[i].picture }));
    const up = moment(this.frames, clip.takeoff), down = moment(this.frames, clip.land + 40), foot = (f: PoseFrame, ids: number[]) => ids.map((i) => f.joints[i * 3]);
    this.run = foot(down, [J.leftAnkle, J.rightAnkle]).reduce((a, b) => a + b) < foot(up, [J.leftAnkle, J.rightAnkle]).reduce((a, b) => a + b) && clip.exercise === 'broadjump' ? -1 : 1;
    const s = this.run, toe = Math.max(...foot(up, [J.leftFoot, J.rightFoot]).map((x) => x * s)), heel = Math.min(...foot(down, [J.leftHeel, J.rightHeel]).map((x) => x * s));
    this.far = clip.exercise === 'broadjump' ? Math.max(0, heel - toe) : 0;
    // The jump lies from 0 to its length on the gym's floor, whichever way the player ran.
    const z = (up.joints[J.leftAnkle * 3 + 2] + up.joints[J.rightAnkle * 3 + 2]) / 2;
    this.shift.set(this.far ? (s > 0 ? -toe : this.far + toe) : -(up.joints[J.leftAnkle * 3] + up.joints[J.rightAnkle * 3]) / 2, 0, -z);
    this.high = Math.max(1.9, ...this.frames.filter((f) => f.t > clip.takeoff - 150 && f.t < clip.land).map((f) => Math.max(...f.joints.filter((_, i) => i % 3 === 1))));
    // The way of the middle of the body, calm enough for a camera to follow it.
    const mid = this.frames.map((f) => { const m = (o: number, n: number, w: number, a: number[]) => (a[o * w + n] + a[(o + 1) * w + n]) / 2, q = f.picture!, j = f.joints; return { t: f.t, x: (m(23, 0, 3, q) + m(11, 0, 3, q)) / 2, y: (m(23, 1, 3, q) + m(11, 1, 3, q)) / 2, X: (m(23, 0, 3, j) + m(11, 0, 3, j)) / 2, Y: (m(23, 1, 3, j) + m(11, 1, 3, j)) / 2 }; });
    this.mids = mid.map(({ t }) => { let w = 0; const o = { t, x: 0, y: 0, X: 0, Y: 0 }; for (const p of mid) { const k = Math.exp(-0.5 * ((p.t - t) / 130) ** 2); w += k; o.x += k * p.x; o.y += k * p.y; o.X += k * p.X; o.Y += k * p.Y; } o.x /= w; o.y /= w; o.X /= w; o.Y /= w; return o; });
  }

  private middle(t: number) {
    const m = this.mids; let i = 0; while (i < m.length - 2 && m[i + 1].t < t) i++;
    const a = m[i], b = m[i + 1], u = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t || 1)));
    return { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), X: mix(a.X, b.X, u) + this.shift.x, Y: mix(a.Y, b.Y, u) };
  }

  enter(c: Cast) {
    this.cast = c;
    const keep = <T extends object, K extends keyof T>(o: T, k: K) => { const v = o[k]; this.undo.push(() => { o[k] = v; }); };
    const { composer, renderer, scene, hero } = c, passes = composer.passes as Pass[];
    keep(composer, 'passes'); keep(renderer.shadowMap, 'autoUpdate');
    const white = renderer.toneMapping === THREE.NeutralToneMapping, ink = white ? '#1d1c1a' : undefined;
    this.film = new Film(this.clip.aspect, white); this.pass = new SweepPass((r, into) => this.draw(r, into)); this.last = new LinePass((e) => this.broke(e)); this.last.u.white.value = +white;
    if (this.clip.cm === null) this.marks = new Marks(); // not measured: nothing to mark
    else this.marks = this.far ? new Marks(ink).far(this.run > 0 ? 0 : this.far, this.run > 0 ? this.far : 0, 0) : new Marks(ink).high(0.7, 0.1, this.clip.cm / 100);
    const marks = this.marks.group; scene.add(marks); this.undo.push(() => scene.remove(marks));
    // The room stays the stage's own from the first picture to the last. Only the body changes what it is made of. As points it is not seen, but its shadow is.
    const plain = [clay(false), clay(true)], unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    this.undo.push(() => { for (const p of [...plain, unseen]) p.dispose(); });
    // Only while it is drawn: in between, others may load and dress him, and they have to find his own materials.
    this.wear = (l) => {
      marks.visible = l === 'mark'; if (l !== 'clay' && l !== 'drawn') return () => {};
      const own: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
      hero.group.traverse((o) => { if (o instanceof THREE.Mesh) { own.push([o, o.material]); o.material = l === 'drawn' ? unseen : plain[+!!o.geometry.attributes.ao]; } });
      return () => { for (const [m, was] of own) m.material = was; };
    };

    composer.passes = [this.pass, ...passes.slice(1, -1), this.last];
    this.last.setSize(c.host.clientWidth, c.host.clientHeight);
    hero.group.position.copy(this.shift); hero.group.quaternion.identity();
    this.time = 0; this.warm = 0; this.ready = this.over = false; this.told.clear(); this.said = null;
    const f = this.body(this.when(0)); for (let i = 0; i < 40; i++) hero.pose(f, { knee: 0, hip: 0, elbow: 0, hand: 0 }); // the body eases into the player's size
  }

  leave() { this.back(); }
  /** Puts everything of the stage back. Safe to call twice, and after a failure in the middle. */
  private back() {
    for (const f of this.undo.splice(0).reverse()) try { f(); } catch (e) { console.error(e); }
    for (const t of this.textures.splice(0)) t.dispose();
    for (const o of [this.film, this.marks, this.last]) o?.dispose();
    if (this.cast) this.cast.hero.group.position.set(0, 0, 0);
    this.cast = null;
    // The stage may leave and come back at once, when it changes the athlete.
    if (this.options.once) setTimeout(() => { if (!this.cast) this.free(); }, 50);
  }
  /** Lets go of the film. */
  free() { for (const { image } of this.clip.pictures) if ('close' in image) image.close(); }
  private broke(e: unknown) { console.error('The sweep stopped', e); this.back(); this.over = true; this.tell('end'); }
  private tell(m: SweepMoment, id: string = m) { if (!this.told.has(id)) { this.told.add(id); this.cb.moment?.(m); } }

  /** 0 while the film is there and the body has to lie on it, 1 when only the floor counts. */
  private lands(s: number) { return smooth((s - this.plan.lines.find((l) => !isFlat(l.to))!.at - this.plan.line * 0.62) / 0.8); }
  /** The body at this moment of the jump, on the floor. */
  private body(t: number): PoseFrame {
    const f = moment(this.frames, t), low = Math.min(...[J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot].map((i) => f.joints[i * 3 + 1])), k = this.lands(this.time) * (f.footHeight - low);
    return { ...f, joints: f.joints.map((v, i) => (i % 3 === 1 ? v + k : v)) };
  }
  frame(dt: number, c: Cast): Shot {
    const rest: Shot = { at: new THREE.Vector3(this.far / 2, 0.95, 0), yaw: 0.4 * this.run, rise: 0.1, tall: 2.7, wide: 1.6 };
    if (!this.cast) return rest;
    try {
      if (this.held !== null) this.time = this.held; else if (this.ready) this.time += dt;
      const s = this.time, t = this.when(s), f = this.body(t);
      c.hero.group.position.copy(this.shift);
      c.pose(f);
      const shot = this.aim(s, t, c.host);
      if (this.textures.length || !this.shots.length) this.picture(t, f);
      if (this.ready) {
        const { n, now } = looks(this.plan, s), text = words(now, this.clip.madeUp); if (text !== this.said) this.cb.words?.(this.said = text);
        if (n >= 0) this.tell('line', `line${n}`);
        if (t >= this.clip.takeoff) this.tell('takeoff'); if (t >= this.clip.top) this.tell('top'); if (t >= this.clip.land) this.tell('land');
        if (s >= this.plan.end) { this.over = true; this.tell('end'); }
      }
      return shot;
    } catch (e) { this.broke(e); return rest; }
  }

  private picture(t: number, f: PoseFrame) {
    const p = this.shots; if (!p.length) return this.film.show(null, null, 0, f.picture!, f.picture!, f.picture!);
    let i = 0; while (i < p.length - 2 && p[i + 1].t <= t) i++;
    const k = Math.min(i + 1, p.length - 1), u = Math.min(1, Math.max(0, (t - p[i].t) / (p[k].t - p[i].t || 1)));
    const at = (n: number) => this.textures[Math.min(n, this.textures.length - 1)];
    this.film.show(at(i), at(k), u, moment(this.frames, p[i].t).picture!, moment(this.frames, p[k].t).picture!, f.picture!);
  }

  /** The part of the film on the screen. It moves in on the player, stays with them, and never shows an edge of the film. */
  private crop(s: number, t: number): Crop {
    const a = this.clip.aspect, most = Math.min(1, a / this.view), [from, to] = filmed(this.clip, this.plan === LONG), ys = this.frames.filter((f) => f.t >= from && f.t <= to).map((f) => f.picture!);
    const top = Math.min(...ys.map((q) => Math.min(q[1], q[J.leftIndex * 3 + 1], q[J.rightIndex * 3 + 1]))), low = Math.max(...ys.map((q) => Math.max(q[J.leftFoot * 3 + 1], q[J.rightFoot * 3 + 1])));
    const k = smooth((s + 1.2) / 4), h = mix(most, Math.min(most, Math.max(0.36, (low - top) * 1.3)), k), w = h * this.view;
    const hold = (v: number, size: number, all: number) => Math.min(all - size, Math.max(0, v - size / 2));
    return { x: hold(mix(a / 2, this.middle(t).x + this.run * 0.06, k), w, a), y: hold(mix(0.5, (low + top) / 2 + h * 0.05, k), h, 1), w, h };
  }

  /** From the phone's place to a place in the gym, round the athlete, in one movement that never stops. */
  private aim(s: number, t: number, host: HTMLElement): Shot {
    const e = this.eye, { run, camera: cam, plan } = this, broad = this.far > 0, last = smooth((s - plan.last[0]) / plan.last[1]);
    this.view = host.clientWidth / Math.max(1, host.clientHeight);
    // The camera leaves when the line has passed the player. Then only empty film is left on the other side.
    const out = plan.lines.find((l) => !isFlat(l.to))!.at + plan.line * 0.62, u = smooth((s - out) / plan.leave), open = smooth((s - out) / 0.75);
    const crop = this.crop(s, t), m = this.middle(t); this.film.crop.value.set(crop.x, crop.y, crop.w, crop.h);
    // What has to be in the picture: in the air the body with its arms up, at the end the whole jump.
    const whole = broad ? Math.max(2.6, (this.far + 2.8) / this.view) : this.high * 1.22, size = mix(this.high * 1.3, whole, last);
    const focus = new THREE.Vector3(mix(m.X + 0.1 * run, broad ? this.far / 2 + 0.16 * run : 0, last), mix(this.high * 0.52, broad ? 0.76 : this.high * 0.48, last), 0);
    const from = new THREE.Vector3(...e.at).add(this.shift), way = from.clone().sub(focus), far0 = way.length(), yaw0 = Math.atan2(way.x, way.z), rise0 = Math.asin(way.y / far0);
    const yaw = mix(yaw0, (mix(0.22, 0.17, last) + 0.14 * (1 - Math.exp(-Math.max(0, s - out) / 12))) * run, u), rise = mix(rise0, mix(0.03, 0.12, last), u), away = far0 ** (1 - u) * (size / 2 / Math.tan((15 * Math.PI) / 180)) ** u;
    const place = (y: number, r: number, d: number) => new THREE.Vector3(Math.sin(y) * Math.cos(r) * d, Math.sin(r) * d, Math.cos(y) * Math.cos(r) * d).add(focus);
    const look = (at: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(at, focus, new THREE.Vector3(0, 1, 0)));
    const [ax, ay, az] = axes(e).map((v: V) => new THREE.Vector3(...v)), own = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax, ay, az));
    cam.position.copy(place(yaw, rise, away)); cam.quaternion.copy(look(cam.position)).multiply(look(from).invert().multiply(own).slerp(new THREE.Quaternion(), u)); cam.updateMatrixWorld();
    // The picture is a window in front of the lens: first the film's crop, then one round what has to be in it.
    const p = cam.worldToLocal(focus.clone()), d = -p.z, tall = mix(crop.h / e.lens, size / d, open), wide = tall * this.view, n = 0.05, f = 60;
    const cx = mix((crop.x + crop.w / 2 - e.aspect / 2) / e.lens, p.x / d, open), cy = mix((0.5 - crop.y - crop.h / 2) / e.lens, p.y / d, open);
    cam.near = n; cam.far = f; cam.projectionMatrix.makePerspective((cx - wide / 2) * n, (cx + wide / 2) * n, (cy + tall / 2) * n, (cy - tall / 2) * n, n, f); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    return { at: focus, yaw, rise, tall: size, wide: size * 0.6 };
  }

  private draw(r: THREE.WebGLRenderer, into: THREE.WebGLRenderTarget) {
    if (!this.cast) return;
    try {
      const one = (l: Look, x: number, w: number) => {
        if (w <= 0) return;
        into.scissor.set(x, 0, w, into.height); into.scissorTest = w < into.width;
        r.setRenderTarget(into); r.clear();
        if (!isFilm(l)) {
          const off = this.wear(l);
          if (fresh) { r.shadowMap.needsUpdate = true; fresh = false; }
          try { r.render(this.cast!.scene, this.camera); } finally { off(); }
        }
        if (isFlat(l)) { this.film.wear(l); r.render(this.film.scene, this.film.camera); }
      };
      let fresh = true; r.shadowMap.autoUpdate = false;
      const { now, before, line } = looks(this.plan, this.time), W = into.width, X = line === null ? W : Math.round(line * W);
      if (!this.ready) this.prepare(r, one, W);
      one(now, 0, X); one(before, X, W - X);
      const u = this.last.u; u.line.value = line ?? -1; u.film.value.set(+isFilm(now), +isFilm(line === null ? now : before)); u.wide.value = this.cast.host.clientWidth;
    } catch (e) { this.broke(e); }
  }

  /** Behind the first picture, which stands still: every picture goes to the graphics chip and every look is drawn once. */
  private prepare(r: THREE.WebGLRenderer, one: (l: Look, x: number, w: number) => void, W: number) {
    const p = this.shots, until = performance.now() + 7;
    do {
      const n = this.textures.length; if (n === p.length) break;
      const t = new THREE.Texture(p[n].image as HTMLImageElement); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.flipY = false; t.needsUpdate = true;
      r.initTexture(t); this.textures.push(t);
    } while (performance.now() < until);
    if (this.textures.length === 1) this.picture(this.when(0), this.body(this.when(0)));
    if (this.textures.length < p.length) return;
    const all: Look[] = [this.plan.first, ...this.plan.lines.map((l) => l.to)];
    if (this.warm < all.length) one(all[this.warm++], 0, W); else this.ready = true;
  }
}
