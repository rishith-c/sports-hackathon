import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { FromStage, ToStage } from '../../../mobile/src/link';
import type { Exercise, JumpClip } from '../contract';
import { FAKE_JUMPS } from '../fixtures';
import { COLD, type Heat } from '../stage';
import { J, type PoseFrame } from '../types';
import { readAvatar, type Avatar } from './avatar';
import { Contact, Ground } from './ground';
import { Figure } from './figure';
import { ready } from './gym-ready';
import { gym, mood, type Mood, Strip } from './gym';
import { madeUpJump, move } from './moves';
import { LiveBody } from '../live';
import { covered, Pace as TrackerPace } from '../pace';
import { Pace } from './pace';

/** The bright studio, or the dark gym with ?dark. index.html decides before anything is drawn. */
const WHITE = globalThis.document?.documentElement.dataset.look !== 'dark';

/** How far the camera can go in Mario's gym, in metres. His walls are at about 8.5 and 7.5. */
const WALL = { x: 7.8, z: 7 };
const FOV = 30;
type SceneName = Extract<ToStage, { k: 'scene' }>['name'];
const LIGHT: Record<SceneName, Mood> = { home: 'home', plan: 'play', ready: 'play', play: 'play', replay: 'replay', result: 'win' };
type Moment = Extract<FromStage, { k: 'moment' }>['at'];

/** Where the camera wants to be. yaw 0 is side on to a jump, a quarter turn looks back at it from the landing. */
export interface Shot { at: THREE.Vector3; yaw: number; rise: number; tall: number; wide: number }

/** What a view may use: the gym, the player's athlete and, when the camera sees one, the player's own body. */
export interface Cast { scene: THREE.Scene; camera: THREE.PerspectiveCamera; hero: Figure; host: HTMLElement; live: PoseFrame | null; pose(f: PoseFrame): void; renderer: THREE.WebGLRenderer; composer: EffectComposer; /** A small lamp for the view to place and dim. Dark when the view leaves. */ lamp: THREE.PointLight }
/** A part of the app that takes over the athlete and the camera, like the lesson path or the locker. */
export interface View { /** The light of the gym while this view is on. */ mood?: Mood; enter?(c: Cast): void; frame(dt: number, c: Cast): Shot; leave?(c: Cast): void }

const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };

/** A clip ready to play: start line at 0, always running toward +x, and the tracker's trembling taken out. */
interface Ready { clip: JumpClip; frames: PoseFrame[]; start: THREE.Vector3; back: boolean; heel: number; stills: number[]; stop: number }

function prepare(clip: JumpClip): Ready {
  const src = clip.frames, n = src.length;
  const frames = src.map((f, i) => {
    const sum = new Array<number>(f.joints.length).fill(0);
    let foot = 0, all = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(n - 1, i + 6); k++) {
      const w = Math.exp(-(((src[k].t - f.t) / 14) ** 2));
      all += w; foot += src[k].footHeight * w;
      for (let j = 0; j < sum.length; j++) sum[j] += src[k].joints[j] * w;
    }
    return { t: f.t, joints: sum.map((v) => v / all), footHeight: foot / all };
  });
  const near = (t: number) => frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  const x = (f: PoseFrame, i: number) => f.joints[i * 3], off = near(clip.takeoff - 120), down = near(clip.land + 60);
  const back = x(down, J.leftAnkle) + x(down, J.rightAnkle) < x(off, J.leftAnkle) + x(off, J.rightAnkle) && clip.exercise === 'broadjump';
  const s = back ? -1 : 1, toe = Math.max(s * x(off, J.leftFoot), s * x(off, J.rightFoot));
  const z = (off.joints[J.leftAnkle * 3 + 2] + off.joints[J.rightAnkle * 3 + 2]) / 2;
  const heel = Math.min(s * x(down, J.leftHeel), s * x(down, J.rightHeel)) - toe;
  const T = clip.land - clip.takeoff, last = frames[n - 1].t;
  const dip = frames.filter((f) => f.t < clip.takeoff - 60).reduce((a, b) => (b.joints[J.leftHip * 3 + 1] < a.joints[J.leftHip * 3 + 1] ? b : a), frames[0]).t;
  const stills = clip.exercise === 'broadjump' ? [dip, clip.takeoff, clip.takeoff + T * 0.3, clip.takeoff + T * 0.56, clip.takeoff + T * 0.8] : [];
  return { clip, frames, start: new THREE.Vector3(-toe * s, 0, -z * s), back, heel, stills, stop: Math.min(last, clip.exercise === 'broadjump' ? clip.land + 190 : last) };
}

/** Dots of the picture for one dot of the page. Smoothed four times as well, so more is not seen, only slower. */
const PACE = 'somatic.pace';

/** Begin at one rendered pixel per CSS pixel, then raise quality after sustained smooth frames. */
function kept(): number { try { return Number(localStorage.getItem(PACE) ?? 2); } catch { return 2; } }

export class CourtStage {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
  // The gym's own light is baked. These light only the athlete and throw the shadows.
  private sun = new THREE.DirectionalLight('#fff1de', 2.0);
  private edge = new THREE.DirectionalLight('#ffd2a1', 1.5);
  /** Sits by the camera, so the face is never in the dark. */
  private fill = new THREE.DirectionalLight('#dfe6ff', 0.7);
  /** Always in the scene, also when it is dark: one lamp more or less would make every surface build its shader again. */
  private lamp = new THREE.PointLight('#fff', 0, 1.6, 1.6);
  private strip!: Strip;
  private hero!: Figure;
  private stills: Figure[] = [];
  private preparingCopies = false;
  private feet = new Map<Figure, Ground>();
  private contact = new Contact();
  /** What is on the floor in this picture, for the soft shadows under it. */
  private standing: [PoseFrame, Figure][] = [];
  private name: SceneName = 'home';
  private sample: Exercise | null = null;
  private live = new LiveBody();
  private seenAt = -Infinity;
  private play: { r: Ready; t: number; said: Set<Moment>; done: number; shown: number } | null = null;
  private inset = { top: 0, bottom: 0, left: 0, right: 0 };
  /** The same, on its way there, so that a change of page does not push the picture sideways. */
  private free = { top: 0, bottom: 0, left: 0, right: 0 };
  private shot: Shot = { at: new THREE.Vector3(0.2, 0.9, 0), yaw: 0.5, rise: 0.14, tall: 2.5, wide: 1.5 };
  private cut = true;
  private heat: Heat = { ...COLD };
  private last = 0;
  private hidden = false; private looked = -Infinity; private began = 0; private lastPaint = -Infinity;
  // Tracking can spend fewer pixels or frames without saving the temporary
  // camera budget as the quality of the studio and the character editor.
  private tracking: TrackerPace | null = null;
  private drawn = 0; private since = 0; private pace = new Pace(kept()); private ratio = Math.min(devicePixelRatio, this.pace.look.ratio);
  private glow: UnrealBloomPass; private floor: THREE.Object3D | null = null;
  private clock = 0;
  /** For looking at one instant: ?t= in the address stops time there. */
  private frozen: number | null = null;
  private fixed: Partial<Shot> = {};
  private pole: THREE.Group;
  private view: View | null = null;

  constructor(private host: HTMLElement, private say: (m: FromStage) => void) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    // The white studio is paper: its colours are worked out for this curve. The gym is a film.
    r.toneMapping = WHITE ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping; r.toneMappingExposure = WHITE ? 1 : 1.05;
    r.shadowMap.enabled = true;
    host.appendChild(r.domElement); r.domElement.style.background = WHITE ? '#f6f6f5' : '#0d0e10';
    this.scene.background = new THREE.Color(WHITE ? '#f6f6f5' : '#0d0e10');
    const s = this.sun;
    s.castShadow = true; s.shadow.mapSize.set(2048, 2048); s.shadow.radius = 5; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.012;
    Object.assign(s.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.4, near: 1, far: 11 });
    this.pole = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1, 16).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#ff7a1f', roughness: 0.4 }));
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.012, 0.34), post.material);
    this.pole.add(post, cap); this.pole.visible = false;
    this.scene.add(s, s.target, this.edge, this.edge.target, this.fill, this.fill.target, this.lamp, this.pole);
    const c = this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    c.addPass(new RenderPass(this.scene, this.camera));
    c.addPass(this.glow = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.16, 0.55, 3.2));
    c.addPass(new OutputPass());
    if (location.search.includes('practice')) Object.assign(window, { stage: this });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  async load() {
    [this.hero] = await Promise.all([Figure.load(), WHITE ? import('./studio').then((m) => m.studio(this.renderer, this.scene)) : gym(this.renderer, this.scene)]);
    this.dress();
    this.feet.set(this.hero, new Ground(this.hero));
    this.strip = new Strip(this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.contact.mesh, this.strip.group, this.hero.group);
    await ready(this.renderer, this.scene, this.camera, this.composer);
    this.renderer.setAnimationLoop((t) => this.frame(t));
    // Five extra rigs belong to a replay. Keep them off the home and camera startup paths. The human gets ready in the background,
    // so the avatar maker can turn into him at once.
    setTimeout(() => { if (this.name === 'home') void this.hero.human.prepare(this.worn ?? readAvatar({})).catch(() => {}); }, 2500);
  }

  /** The still copies a replay leaves behind. Nobody needs them before the first jump, so they come after the first picture. */
  private async copies() {
    if (this.preparingCopies || this.stills.length) return;
    this.preparingCopies = true;
    const n = 5, made = await Promise.all(Array.from({ length: n }, (_, i) => Figure.load(1 - i / n)));
    for (const s of made) { s.group.visible = false; if (this.worn && this.view?.mood !== 'locker') s.wear(this.worn); this.feet.set(s, new Ground(s)); this.scene.add(s.group); }
    this.stills = made;
    // The second body gets ready while nobody plays, so that the avatar maker can turn one into the other at once.
    if (this.name === 'home') void this.hero.human.prepare(this.worn ?? readAvatar({}));
  }

  private cast(): Cast {
    const live = this.real();
    return { scene: this.scene, camera: this.camera, hero: this.hero, host: this.host, live, pose: (f) => this.pose(this.hero, f, COLD), renderer: this.renderer, composer: this.composer, lamp: this.lamp };
  }

  /** Hands the athlete and the camera to a view, or takes them back with null. Call it after load(). */
  show(v: View | null) {
    if (v === this.view) return;
    // The athlete stands somewhere else on the next page, so the camera cuts, and the last picture melts into the new one.
    const old = this.view;
    if (this.pace.level < 3 && old && v && old.mood !== 'replay' && v.mood !== 'replay') this.melt();
    old?.leave?.(this.cast());
    this.clear(); this.view = v; this.cut = true; this.strip.group.visible = !v;
    this.hero.group.position.set(0, 0, 0); this.hero.group.quaternion.identity(); this.hero.group.visible = true;
    mood(v ? v.mood ?? 'home' : LIGHT[this.name]);
    v?.enter?.(this.cast());
    // Keep the same rig throughout editing. A second async model can replace
    // the one being dressed and leave clothing bound to the outgoing skeleton.
    if ((old?.mood === 'locker') !== (v?.mood === 'locker')) {
      this.dress();
      if (v?.mood !== 'locker' && this.worn) for (const still of this.stills) still.wear(this.worn);
    }
  }

  /** Builds the shaders of these views before anybody opens them. Nothing of it is shown. It never holds the page up for long. */
  async warm(views: View[]) {
    const c = this.composer.renderTarget1, was = this.renderer.getRenderTarget(), built: Promise<unknown>[] = [], now = this.view;
    this.renderer.setRenderTarget(c);
    now?.leave?.(this.cast());
    for (const v of views) {
      try { v.enter?.(this.cast()); v.frame(0, this.cast()); built.push(this.renderer.compileAsync(this.scene, this.camera)); } catch (e) { console.warn('warm', e); }
      v.leave?.(this.cast()); this.hero.group.visible = true;
    }
    now?.enter?.(this.cast());
    this.renderer.setRenderTarget(was);
    await Promise.race([Promise.allSettled(built), new Promise((r) => setTimeout(r, 2500))]);
  }

  /** Keeps what is on the screen for a moment and fades it out over the next picture. */
  private melt() {
    const from = this.renderer.domElement, to = this.melted ??= Object.assign(document.createElement('canvas'), { ariaHidden: 'true' });
    if (from.width < 2 || from.height < 2 || this.renderer.getContext().isContextLost() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const copy = to.getContext('2d'); if (!copy) return;
    this.composer.render(); // The browser throws a finished picture away, so it is drawn once more to be copied.
    to.width = from.width >> 1; to.height = from.height >> 1; copy.drawImage(from, 0, 0, to.width, to.height);
    to.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none;';
    from.after(to); to.getAnimations().forEach((a) => a.cancel());
    to.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 380, easing: 'cubic-bezier(.3, 0, .3, 1)', fill: 'forwards' }).finished.then(() => to.remove(), () => {});
  }
  private melted: HTMLCanvasElement | null = null;

  /** Redress the invisible replay copies just once when the editor closes. */
  wear(a: Avatar) {
    this.worn = a;
    this.hero.wear(a);
    if (this.view?.mood !== 'locker') for (const still of this.stills) still.wear(a);
  }
  private worn: Avatar | null = null;

  take(m: ToStage) {
    if (m.k === 'scene') { if (m.name !== this.name) { this.name = m.name; if (!this.view) mood(LIGHT[m.name]); if (m.name === 'plan' || m.name === 'ready') this.clear(); } }
    else if (m.k === 'pose') { this.seenAt = performance.now(); this.live.see(m.f, this.seenAt); }
    else if (m.k === 'move') { this.sample = m.name; this.clock = 0; this.clear(); }
    else if (m.k === 'replay') { void this.copies().catch(() => { this.preparingCopies = false; }); this.clear(); this.name = 'replay'; mood('replay'); this.play = { r: prepare(m.jump), t: m.jump.frames[0].t, said: new Set(), done: 0, shown: 0 }; this.cut = true; }
    else if (m.k === 'form') { const h = (1 - m.v) * 0.9; this.heat = { knee: h, hip: h, elbow: 0, hand: 0 }; }
    else if (m.k === 'inset') this.inset = { top: m.top, bottom: m.bottom, left: m.left ?? 0, right: m.right ?? 0 };
  }

  /** In a browser, with no phone around it: ?do=broadjump, ?replay=broadjump, ?t=1.3 to stop time, ?yaw=0.9. */
  tryout(q: URLSearchParams) {
    const n = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined);
    this.frozen = n('t') ?? null;
    for (const k of ['yaw', 'rise', 'tall', 'wide'] as const) { const v = n(k); if (v !== undefined) this.fixed[k] = v; }
    if (q.has('inset')) { const [top, bottom] = q.get('inset')!.split(',').map(Number); this.inset = { top, bottom, left: 0, right: 0 }; }
    const replay = q.get('replay') as 'broadjump' | 'highjump' | null;
    if (replay) this.take({ k: 'replay', jump: madeUpJump(replay, FAKE_JUMPS[0]) });
    else { this.take({ k: 'move', name: (q.get('do') ?? 'broadjump') as Exercise }); this.take({ k: 'scene', name: 'plan' }); }
    Object.assign(window, { stage: this });
  }

  private clear() {
    this.play = null; this.strip?.roll(0); this.pole.visible = false; if (!this.view) this.cut = true;
    for (const s of this.stills) s.group.visible = false;
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio); this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    // A new size empties the canvas, and the browser would show that until the next picture.
    if (this.last) { this.camera.updateProjectionMatrix(); this.composer.render(); }
  }

  private frame(now: number) {
    if (document.hidden || this.renderer.getContext().isContextLost()) {
      this.last = now; this.drawn = this.since = 0; this.tracking?.rest(); return;
    }
    const live = now - this.seenAt < 700 && !this.play && this.view?.mood !== 'locker';
    if (live !== !!this.tracking) {
      this.tracking = live ? new TrackerPace(() => 1, () => this.dress()) : null;
      this.drawn = this.since = 0;
      this.dress();
    }
    if (this.tracking ? !this.tracking.due(now) : now - this.last < 12.5) return;
    // A covered stage should leave the GPU free for the camera. A replay
    // still advances so its moment and end events cannot get stuck.
    if (now - this.looked > 300) { this.looked = now; this.hidden = covered(this.renderer.domElement); }
    // Warm up the first picture, then refresh once a second while covered.
    this.began ||= now;
    if (this.hidden && now - this.began > 2000) {
      this.drawn = this.since = 0; this.tracking?.rest();
      if (now - this.lastPaint < 1000) {
        if (this.play && !this.view) this.replay(Math.min(0.05, (now - this.last) / 1000));
        this.last = now; return;
      }
    }
    this.lastPaint = now;
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now; this.clock += dt * 1000;
    this.grip(!this.view && this.sample === 'dink');
    const want = this.view ? this.view.frame(dt, this.cast()) : this.play ? this.replay(dt) : this.loop();
    this.aim({ ...want, ...this.fixed }, dt);
    this.contact.clear();
    for (const [f, a] of [...this.standing].reverse()) if (a.group.visible) this.contact.add(f, a.group);
    // Keep the same shader targets at every quality level, including the
    // locker's custom transition pass. Lower quality drops MSAA instead.
    this.composer.render();
    this.cut = false;
    if (this.hidden) return;
    if (this.tracking) {
      const v = this.tracking.drew(now);
      if (v !== null) this.say({ k: 'fps', v });
      return;
    }
    this.drawn++;
    if (now - this.since > 1000) {
      const v = Math.round((this.drawn * 1000) / (now - this.since));
      // A window that was covered draws nothing for a while. That says nothing about the computer.
      if (this.since && now - this.since < 2500) { this.say({ k: 'fps', v }); if (this.pace.second(v)) { this.dress(); try { localStorage.setItem(PACE, String(this.pace.level)); } catch { /* It finds it again next time. */ } } }
      this.drawn = 0; this.since = now;
    }
  }

  /** What this computer can draw smoothly, see pace.ts. */
  private dress() {
    const l = this.pace.look; this.floor ??= this.scene.children.find((o) => (o as { isReflector?: boolean }).isReflector) ?? null;
    const plain = !l.glow || !!this.tracking?.plain;
    if (this.floor) this.floor.visible = l.mirror && !plain;
    const samples = plain ? 0 : 4;
    for (const t of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (t.samples !== samples) { t.samples = samples; t.dispose(); }
    }
    const shadow = this.sun.shadow, size = l.mirror && !plain ? 2048 : 1024;
    if (shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size); shadow.map?.dispose(); shadow.map = null;
    }
    this.glow.enabled = !plain && !WHITE; document.documentElement.classList.toggle('so-light', !l.glass || plain);
    const ratio = Math.min(devicePixelRatio, l.ratio, this.tracking?.ratio ?? Infinity, this.view?.mood === 'locker' ? 1 : Infinity);
    if (ratio !== this.ratio) { this.ratio = ratio; this.resize(); }
  }

  /** The paddle is in the athlete's hand only while pickleball is on, and only then its files are loaded. */
  private grip(on: boolean) {
    if (on && !this.held) {
      if (this.pickle) this.held = this.pickle.holdPaddle(this.hero);
      else if (!this.fetching) { this.fetching = true; void import('./pickle').then((p) => { this.pickle = p; }, (e) => console.warn('paddle', e)); }
    } else if (!on && this.held) { this.held.dispose(); this.held = null; }
  }
  private pickle: typeof import('./pickle') | null = null; private held: ReturnType<typeof import('./pickle').holdPaddle> | null = null; private fetching = false;

  /** The made-up movement, or the player as they are tracked. */
  private loop(): Shot {
    const real = this.real();
    const name = this.sample, at = this.frozen !== null ? this.frozen * 1000 : this.clock, dink = name === 'dink' && this.pickle?.PICKLEBALL.dink;
    const f = real ?? (dink ? dink.pose(at) : name && move(name, at));
    this.hero.group.visible = !!f;
    this.strip.group.visible = name !== 'squat' && name !== 'pushup';
    if (!f) return { at: new THREE.Vector3(1.1, 0.7, 0), yaw: 0.5, rise: 0.2, tall: 2.6, wide: 1.8 };
    this.hero.group.position.set(0, 0, 0); this.hero.group.quaternion.identity();
    this.pose(this.hero, f, real ? this.heat : COLD);
    if (dink) this.held?.set(real ? null : dink.ball(at));
    const hip = this.hips(f);
    if (name === 'pushup') return { at: new THREE.Vector3(-0.15, 0.3, 0), yaw: 0.72, rise: 0.2, tall: 1.2, wide: 1.95 };
    if (name === 'broadjump') return { at: new THREE.Vector3(hip.x + 0.16, 0.92, 0), yaw: 0.78, rise: 0.12, tall: 2.5, wide: 1.5 };
    if (name === 'squat') return { at: new THREE.Vector3(0.02, 0.86, 0), yaw: 0.85, rise: 0.1, tall: 2.2, wide: 1.45 };
    return { at: new THREE.Vector3(name ? -0.02 : hip.x, 1.34, 0), yaw: 0.85, rise: 0.05, tall: 3.35, wide: 1.4 };
  }

  private replay(dt: number): Shot {
    const p = this.play!, { r } = p, { takeoff, top, land } = r.clip, broad = r.clip.exercise === 'broadjump';
    const slow = smooth((p.t - takeoff + 160) / 160) * (1 - smooth((p.t - land + 30) / 160));
    if (this.frozen !== null) p.t = Math.min(r.stop, r.frames[0].t + this.frozen * 1000); else p.t = Math.min(r.stop, p.t + dt * 1000 * (1 - 0.76 * slow));
    const say = (at: Moment, when: number) => { if (p.t >= when && !p.said.has(at)) { p.said.add(at); this.say({ k: 'moment', at }); } };
    say('dip', r.stills[0] ?? takeoff - 320); say('takeoff', takeoff); say('top', top); say('land', land);

    const g = this.hero.group, set = (a: Figure) => { a.group.position.copy(r.start); a.group.rotation.y = r.back ? Math.PI : 0; };
    g.visible = true; set(this.hero); 
    this.strip.group.visible = true;
    // Each instant stays behind as a still figure once the player has moved out of it.
    while (p.shown < Math.min(r.stills.length, this.stills.length) && p.t > r.stills[p.shown] + 70) {
      const s = this.stills[p.shown]; set(s); this.pose(s, sampleAt(r.frames, r.stills[p.shown]), COLD); s.group.visible = true; p.shown++;
    }
    const ended = p.t >= r.stop;
    if (ended) { p.done += this.frozen !== null ? 9 : dt; if (!p.said.has('end')) { p.said.add('end'); this.say({ k: 'moment', at: 'end' }); } }
    const hold = !broad && ended ? top : p.t;
    const now = sampleAt(r.frames, hold);
    this.pose(this.hero, now, COLD);
    const hip = this.hips(now);
    if (!broad) {
      if (ended) { this.pole.visible = true; const y = Math.max(0.02, sampleAt(r.frames, top).footHeight) * smooth(p.done / 0.7); this.pole.children[0].scale.y = y; this.pole.children[1].position.y = y; const a = this.at(now, J.leftFoot, J.rightFoot); this.pole.position.set(a.x + 0.08, 0, a.z); }
      return { at: new THREE.Vector3(-0.02, 1.34, 0), yaw: 0.62 + 0.2 * smooth(p.done / 1.4), rise: 0.05, tall: 3.35, wide: 1.4 };
    }
    this.strip.roll(r.heel * smooth(p.done / 0.8));
    const u = smooth(p.done / 1.6), follow = new THREE.Vector3(hip.x + 0.16, 0.86, 0);
    // On a laptop there is room to see the whole jump side on, one instant after the other. A tall phone looks back along it.
    const i = this.inset, side = smooth(((this.host.clientWidth - i.left - i.right) / Math.max(1, this.host.clientHeight - i.top - i.bottom) - 0.85) / 0.5);
    const mix = THREE.MathUtils.lerp;
    follow.y += 0.24 * side;
    return {
      at: follow.lerp(new THREE.Vector3(r.heel * 0.52, mix(0.78, 0.96, side), 0), u),
      yaw: 0.55 + mix(0.6, -0.27, side) * u, rise: 0.1 + mix(0.12, 0.07, side) * u, tall: 2.5 + 0.55 * side + mix(0.15, 0.1, side) * u, wide: 1.5 + mix(0.75, 2.6, side) * u,
    };
  }

  private aim(want: Shot, dt: number) {
    const s = this.shot, k = this.cut || this.frozen !== null ? 1 : 1 - Math.exp(-dt * 7);
    s.at.lerp(want.at, k);
    for (const key of ['yaw', 'rise', 'tall', 'wide'] as const) s[key] += (want[key] - s[key]) * k;
    const w = this.host.clientWidth, h = this.host.clientHeight, i = this.free;
    for (const e of ['top', 'bottom', 'left', 'right'] as const) i[e] += (this.inset[e] - i[e]) * k;
    const freeH = Math.max(0.25, (h - i.top - i.bottom) / h), freeW = Math.max(0.25, (w - i.left - i.right) / w), tan = Math.tan((FOV * Math.PI) / 360);
    const far = Math.max(s.tall / freeH / 2 / tan, s.wide / freeW / 2 / tan / (w / h));
    // Behind the gym's walls the picture is black. The camera stays inside, and the lens opens up instead.
    const d = Math.min(far, (WALL.x - s.at.x) / Math.max(0.01, Math.sin(s.yaw)), WALL.z / Math.max(0.01, Math.cos(s.yaw)));
    this.camera.fov = (Math.atan((tan * far) / d) * 360) / Math.PI;
    const flat = Math.cos(s.rise) * d;
    this.camera.position.set(s.at.x + Math.sin(s.yaw) * flat, Math.max(0.16, s.at.y + Math.sin(s.rise) * d), s.at.z + Math.cos(s.yaw) * flat);
    this.camera.lookAt(s.at);
    this.camera.setViewOffset(w, h, (i.right - i.left) / 2, (i.bottom - i.top) / 2, w, h);
    this.fill.position.copy(this.camera.position).add(new THREE.Vector3(0, 0.4, 0)); this.fill.target.position.copy(s.at);
    this.sun.target.position.set(s.at.x, 0.8, 0);
    this.edge.target.position.set(s.at.x, 0.9, 0);
  }

  private pose(a: Figure, f: PoseFrame, heat: Heat) {
    this.feet.get(a)!.pose(f, heat);
    this.standing = [...this.standing.filter(([, b]) => b !== a), [f, a]];
  }

  /** The middle of two joints, where it is in the gym. */
  private at(f: PoseFrame, a: number, b: number) {
    const v = (i: number) => (f.joints[a * 3 + i] + f.joints[b * 3 + i]) / 2, g = this.hero.group;
    return new THREE.Vector3(v(0), v(1), v(2)).applyQuaternion(g.quaternion).add(g.position);
  }
  private hips(f: PoseFrame) { return this.at(f, J.leftHip, J.rightHip); }

  /** The player as they are tracked, at this very moment. null when nobody is in the picture. */
  private real(): PoseFrame | null {
    if (this.seenAt === -Infinity) return null;
    const now = performance.now();
    if (now - this.seenAt < 700) return this.live.at(now);
    this.live.forget();
    this.seenAt = -Infinity;
    return null;
  }
}

function sampleAt(frames: PoseFrame[], t: number): PoseFrame {
  let a = 0, b = frames.length - 1;
  if (t <= frames[0].t) return frames[0];
  if (t >= frames[b].t) return frames[b];
  while (b - a > 1) { const m = (a + b) >> 1; if (frames[m].t <= t) a = m; else b = m; }
  const p = frames[a], q = frames[b], u = (t - p.t) / (q.t - p.t || 1);
  return { t, joints: p.joints.map((v, i) => v + (q.joints[i] - v) * u), footHeight: p.footHeight + (q.footHeight - p.footHeight) * u };
}
