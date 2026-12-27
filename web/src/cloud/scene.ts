import * as THREE from 'three';
import type { FromStage, ToStage } from '../../../mobile/src/link';
import type { Exercise, JumpClip } from '../contract';
import { FAKE_JUMPS } from '../fixtures';
import type { Heat } from '../stage';
import { J, type PoseFrame } from '../types';
import { Athlete, loadFigure } from './athlete';
import { Court, FAR, SHADES, studio } from './court';
import { madeUpJump, move } from './moves';
import { SEG } from './skeleton';

const FOV = 26, COLD: Heat = { knee: 0, hip: 0, elbow: 0, hand: 0 };
type SceneName = Extract<ToStage, { k: 'scene' }>['name'];
type Moment = Extract<FromStage, { k: 'moment' }>['at'];

/** Where the camera wants to be. yaw 0 is side on to a jump, a quarter turn looks back at it from the landing. */
interface Shot { at: THREE.Vector3; yaw: number; rise: number; tall: number; wide: number }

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

export class CourtStage {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 80);
  private court = new Court();
  private key = new THREE.DirectionalLight('#fff6ea', 3.0);
  /** Sits by the camera, so the face is never in the dark. */
  private fill = new THREE.DirectionalLight('#fff3e6', 1.15);
  private hero!: Athlete;
  private stills: Athlete[] = [];
  private name: SceneName = 'home';
  private sample: Exercise | null = null;
  private live: { f: PoseFrame; at: number } | null = null;
  private play: { r: Ready; t: number; said: Set<Moment>; done: number; shown: number } | null = null;
  private inset = { top: 0, bottom: 0, left: 0, right: 0 };
  private shot: Shot = { at: new THREE.Vector3(0.2, 0.9, 0), yaw: 0.5, rise: 0.14, tall: 2.5, wide: 1.5 };
  private cut = true;
  private heat: Heat = { ...COLD };
  private last = 0;
  private drawn = 0; private since = 0; private ratio = Math.min(devicePixelRatio, 2);
  private clock = 0;
  /** For looking at one instant: ?t= in the address stops time there. */
  private frozen: number | null = null;
  private fixed: Partial<Shot> = {};
  private pole: THREE.Group;

  constructor(private host: HTMLElement, private say: (m: FromStage) => void) {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.02;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap;
    host.appendChild(r.domElement);
    this.scene.environment = studio(r);
    this.scene.environmentIntensity = 0.5;
    const k = this.key;
    k.castShadow = true; k.shadow.mapSize.set(1024, 1024); k.shadow.radius = 5; k.shadow.blurSamples = 12; k.shadow.bias = -0.0004; k.shadow.normalBias = 0.02;
    Object.assign(k.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 1, far: 16 });
    const rim = new THREE.DirectionalLight('#a9bcff', 1.5);
    rim.position.set(-3.5, 3.2, -4.5);
    this.pole = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 16).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#ffbc32', roughness: 0.4 }));
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.014, 0.34), post.material);
    this.pole.add(post, cap); this.pole.visible = false;
    this.scene.add(this.sky(), k, k.target, rim, this.fill, this.fill.target, this.court.mesh, this.pole);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  /** The air behind the court, painted with the floor's own far colour so no edge shows. */
  private sky() {
    const m = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: { far: { value: FAR }, high: { value: new THREE.Color('#0d1c5c') } },
      vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 p; uniform vec3 far, high;
        float hash(vec2 q) { q = fract(q * vec2(123.34, 456.21)); q += dot(q, q + 45.32); return fract(q.x * q.y); }
        void main(){ gl_FragColor = vec4(mix(far, high, smoothstep(0.02, 0.42, p.y)) + (hash(gl_FragCoord.xy) - 0.5) * 0.006, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    }));
    m.renderOrder = -1;
    return m;
  }

  async load(folder: string, name = 'friend') {
    const fig = await loadFigure(name, folder);
    await document.fonts.load('800 40px "Saira Variable"').catch(() => null);
    this.hero = new Athlete(fig);
    this.scene.add(this.hero.group);
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Color('#3557d8').lerp(new THREE.Color('#9db3ff'), i / 4);
      const g = new Athlete(fig, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, envMapIntensity: 0.9 }));
      g.group.visible = false; g.mesh.receiveShadow = false; g.mesh.layers.set(1);
      this.stills.push(g); this.scene.add(g.group);
    }
    this.camera.layers.enable(1); this.key.shadow.camera.layers.enable(1);
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  take(m: ToStage) {
    if (m.k === 'scene') { if (m.name !== this.name) { this.name = m.name; if (m.name === 'plan' || m.name === 'ready') this.clear(); } }
    else if (m.k === 'pose') this.live = { f: m.f, at: performance.now() };
    else if (m.k === 'move') { this.sample = m.name; this.clock = 0; this.clear(); }
    else if (m.k === 'replay') { this.clear(); this.name = 'replay'; this.play = { r: prepare(m.jump), t: m.jump.frames[0].t, said: new Set(), done: 0, shown: 0 }; this.cut = true; }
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
    this.play = null; this.court.tape.value = 0; this.pole.visible = false; this.cut = true;
    for (const s of this.stills) s.group.visible = false;
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.court.size(w * this.ratio, h * this.ratio);
    this.camera.aspect = w / h;
  }

  private frame(now: number) {
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now; this.clock += dt * 1000;
    const want = this.play ? this.replay(dt) : this.loop();
    // A blink now and then, sometimes two.
    const b = this.clock % 3900; this.hero.blink.value = this.frozen !== null ? 1 : Math.min(1, Math.abs(b - 3300) / 75, Math.abs(b - 3560) / (this.clock % 11700 < 3900 ? 75 : 1));
    this.aim({ ...want, ...this.fixed }, dt);
    this.shade();
    this.court.mirror(this.renderer, this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
    this.cut = false;
    this.drawn++;
    if (now - this.since > 1000) {
      const v = Math.round((this.drawn * 1000) / (now - this.since));
      if (this.since) { this.say({ k: 'fps', v }); if (v < 48 && this.ratio > 1.3) { this.ratio = Math.max(1.3, this.ratio * 0.85); this.resize(); } }
      this.drawn = 0; this.since = now;
    }
  }

  /** The made-up movement, or the player as they are tracked. */
  private loop(): Shot {
    const real = this.live && performance.now() - this.live.at < 700 ? this.live.f : null;
    const name = this.sample, f = real ?? (name && move(name, this.frozen !== null ? this.frozen * 1000 : this.clock));
    this.hero.group.visible = !!f;
    this.court.lane.value = name === 'squat' || name === 'pushup' ? 0 : 1;
    if (!f) return { at: new THREE.Vector3(1.1, 0.7, 0), yaw: 0.5, rise: 0.2, tall: 2.6, wide: 1.8 };
    this.hero.follow = real ? 0.4 : 1;
    this.hero.group.position.set(0, 0, 0); this.hero.group.quaternion.identity();
    this.hero.pose(f, real ? this.heat : COLD);
    const hip = this.hero.place(SEG.hips);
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

    const g = this.hero.group, set = (a: Athlete) => { a.group.position.copy(r.start); a.group.rotation.y = r.back ? Math.PI : 0; };
    g.visible = true; set(this.hero); this.hero.follow = 1;
    this.court.lane.value = 1;
    // Each instant stays behind as a still figure once the player has moved out of it.
    while (p.shown < r.stills.length && p.t > r.stills[p.shown] + 70) {
      this.hero.pose(sampleAt(r.frames, r.stills[p.shown]), COLD);
      const s = this.stills[p.shown]; this.hero.copyTo(s); s.group.visible = true; p.shown++;
    }
    const ended = p.t >= r.stop;
    if (ended) { p.done += this.frozen !== null ? 9 : dt; if (!p.said.has('end')) { p.said.add('end'); this.say({ k: 'moment', at: 'end' }); } }
    const hold = !broad && ended ? top : p.t;
    this.hero.pose(sampleAt(r.frames, hold), COLD);
    const hip = this.hero.place(SEG.hips);
    if (!broad) {
      if (ended) { this.pole.visible = true; const y = Math.max(0.02, sampleAt(r.frames, top).footHeight) * smooth(p.done / 0.7); this.pole.children[0].scale.y = y; this.pole.children[1].position.y = y; const a = this.hero.place(SEG.left.foot).lerp(this.hero.place(SEG.right.foot), 0.5); this.pole.position.set(a.x + 0.08, 0, a.z); }
      return { at: new THREE.Vector3(-0.02, 1.34, 0), yaw: 0.62 + 0.2 * smooth(p.done / 1.4), rise: 0.05, tall: 3.35, wide: 1.4 };
    }
    this.court.tape.value = r.heel * smooth(p.done / 0.8);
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
    const w = this.host.clientWidth, h = this.host.clientHeight, i = this.inset;
    const freeH = Math.max(0.25, (h - i.top - i.bottom) / h), freeW = Math.max(0.25, (w - i.left - i.right) / w), tan = Math.tan((FOV * Math.PI) / 360);
    const d = Math.max(s.tall / freeH / 2 / tan, s.wide / freeW / 2 / tan / (w / h));
    const flat = Math.cos(s.rise) * d;
    this.camera.position.set(s.at.x + Math.sin(s.yaw) * flat, Math.max(0.16, s.at.y + Math.sin(s.rise) * d), s.at.z + Math.cos(s.yaw) * flat);
    this.camera.lookAt(s.at);
    this.camera.setViewOffset(w, h, (i.right - i.left) / 2, (i.bottom - i.top) / 2, w, h);
    this.fill.position.copy(this.camera.position).add(new THREE.Vector3(0, 0.4, 0)); this.fill.target.position.copy(s.at);
    this.key.target.position.set(s.at.x, 0.6, 0); this.key.position.set(s.at.x + 2.2, 6.6, 4.2);
  }

  /** Tells the floor what is right above it. */
  private shade() {
    const b = this.court.shades.value, h = this.hero;
    const put = (i: number, seg: number, r: number) => { if (i < SHADES) { const p = h.place(seg); b[i].set(p.x, p.y, p.z, h.group.visible ? r : 0); } };
    const L = SEG.left, R = SEG.right;
    ([[L.foot, 0.085], [R.foot, 0.085], [L.shin, 0.07], [R.shin, 0.07], [SEG.hips, 0.15], [SEG.chest, 0.17], [L.hand, 0.055], [R.hand, 0.055], [SEG.head, 0.1]] as const).forEach(([s, r], i) => put(i, s, r));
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
