import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { poseAt } from '../analysis';
import { move } from '../cloud/moves';
import { EXERCISES, type Exercise } from '../contract';
import type { Attempt, CourtView, Inset, Showing, View } from '../form/types';
import { Athlete, type Look } from '../game/athlete';
import { END, SHOOTERS, shotFrame, START, through, type ShooterId } from '../game/shot';
import { COLD } from '../stage';
import { J, type PoseFrame } from '../types';
import { gym, hoop } from './gym';

const V3 = THREE.Vector3;
const LOOKS: Record<'klay' | 'ray' | 'you', Look> = {
  klay: { shirt: '#1d4fa8', shorts: '#1d4fa8', trim: '#f2b632', shoe: '#a9a8a4', sole: '#b9b7b0', lace: '#e9e6df', skin: '#b98a66', hair: '#1a120d' },
  ray: { shirt: '#0e6b43', shorts: '#0e6b43', trim: '#f1efe8', shoe: '#17181a', sole: '#a9a7a0', lace: '#e9e6df', skin: '#7b4d33', hair: '#120c09' },
  you: { shirt: '#e9e6df', shorts: '#1c1d21', trim: '#ff8a34', shoe: '#e9e6df', sole: '#ff8a34', lace: '#1c1d21', skin: '#a67552', hair: '#1a120d' },
};
/** Where the camera stands and what it looks at. The shooter stands at 0 and faces the hoop along +z. */
const VIEWS: Record<View | 'score' | 'film', [THREE.Vector3, THREE.Vector3]> = {
  follow: [new V3(-3.5, 1.35, 2.7), new V3(0, 1.2, 0.1)], side: [new V3(-4.6, 1.45, 0.4), new V3(0, 1.3, 0.2)],
  front: [new V3(-1.5, 1.5, 4.5), new V3(0, 1.3, 0)], back: [new V3(-1.5, 1.9, -4.1), new V3(0, 1.75, 1.6)],
  score: [new V3(-2.3, 2.1, -3.6), new V3(0, 2.2, 3)], film: [new V3(0.9, 1.35, 4.6), new V3(0, 0.95, 0)],
};

/** One thing on the time bar: a body at any moment. Milliseconds. */
interface Track { from: number; to: number; moments: { label: string; t: number }[]; pose(t: number): PoseFrame }

const proTrack = (id: ShooterId): Track => ({
  from: START * 1000, to: END * 1000, pose: (t) => shotFrame(id, t / 1000).pose,
  moments: [{ label: 'Dip', t: 0 }, { label: 'Set', t: SHOOTERS[id].at.set * 1000 }, { label: 'Release', t: SHOOTERS[id].at.release * 1000 }, { label: 'Rim', t: through(id) * 1000 }],
});
const attemptTrack = (a: Attempt): Track => ({ from: a.frames[0].t, to: a.frames[a.frames.length - 1].t, moments: a.moments, pose: (t) => poseAt(a.frames, t) });
const demoTrack = (id: string): Track => {
  const known = EXERCISES.includes(id as Exercise) ? (id as Exercise) : null;
  return { from: 0, to: 60_000, moments: [], pose: (t) => (known ? move(known, t) : shotFrame('klay', START).pose) };
};

/** How far to turn a filmed body so it faces the hoop, from the line between its shoulders and hips. */
function turnToHoop(frames: PoseFrame[]) {
  let x = 0, z = 0;
  for (const f of frames) for (const [l, r] of [[J.leftShoulder, J.rightShoulder], [J.leftHip, J.rightHip]]) {
    x -= f.joints[l * 3 + 2] - f.joints[r * 3 + 2]; z += f.joints[l * 3] - f.joints[r * 3];
  }
  return -Math.atan2(x, z);
}

/** The gym behind the panels, with a pro, the player, or both. */
export class Court implements CourtView {
  playing = true;
  moments: { label: string; t: number }[] = [];
  private renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
  private controls: OrbitControls;
  private composer: EffectComposer;
  private cast!: Record<'klay' | 'ray' | 'you', Athlete>;
  private prop!: Awaited<ReturnType<typeof hoop>>;
  private track: Track = proTrack('klay');
  /** The pro on the court, and how much later his clock is than the one on the bar. */
  private pro: { id: ShooterId; late: number } | null = { id: 'klay', late: 0 };
  private you: 'attempt' | 'live' | 'demo' | null = null;
  private toHoop = true;
  private now: PoseFrame | null = null;
  private t = START * 1000;
  private rate = 0.25;
  private from: View = 'follow';
  private pad: Inset = { top: 0, bottom: 0, left: 0, right: 0 };
  private mine = false;
  private last = performance.now();
  private tell = new Set<(t: number, from: number, to: number) => void>();
  private watch: ResizeObserver;

  constructor(private host: HTMLElement) {
    const { renderer, scene, camera } = this;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.shadowMap.enabled = true;
    host.append(renderer.domElement);
    scene.background = new THREE.Color('#0d0e10');
    this.controls = new OrbitControls(camera, renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, minDistance: 1, maxDistance: 9, maxPolarAngle: 1.62 });
    this.controls.addEventListener('start', () => { this.mine = true; });
    const sun = new THREE.DirectionalLight('#fff1de', 2.3), edge = new THREE.DirectionalLight('#ffd2a1', 2.2);
    sun.position.set(-2.2, 5, 2.6); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
    Object.assign(sun.shadow.camera, { left: -2.8, right: 2.8, top: 2.8, bottom: -2.4, near: 1, far: 10 });
    edge.position.set(3, 3.2, -3.5);
    scene.add(sun, sun.target, edge);
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.22, 0.5, 1.1));
    this.composer.addPass(new OutputPass());
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(host);
  }

  async load() {
    const [klay, ray, you, prop] = await Promise.all([Athlete.load(LOOKS.klay), Athlete.load(LOOKS.ray), Athlete.load(LOOKS.you), hoop(this.scene), gym(this.renderer, this.scene)]);
    this.cast = { klay, ray, you }; this.prop = prop;
    for (const a of [klay, ray, you]) this.scene.add(a.group);
    this.place(); this.aim(true);
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  dispose() {
    this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.controls.dispose(); this.tell.clear();
    for (const a of Object.values(this.cast ?? {})) a.dispose();
    this.renderer.dispose(); this.renderer.domElement.remove();
  }

  show(what: Showing): void {
    this.mine = false; this.playing = true; this.now = null;
    if ('pro' in what) { this.track = proTrack(what.pro); this.pro = { id: what.pro, late: 0 }; this.you = null; }
    else if ('demo' in what) {
      if (what.demo === 'shot') return this.show({ pro: 'klay' });
      this.track = demoTrack(what.demo); this.pro = null; this.you = 'demo';
    } else if ('attempt' in what) {
      const mine = what.attempt.moments.find((m) => m.label === 'Release')?.t;
      this.track = attemptTrack(what.attempt); this.you = 'attempt';
      const who = what.beside === 'klay' || what.beside === 'ray' ? what.beside : null;
      this.pro = who && mine !== undefined ? { id: who, late: SHOOTERS[who].at.release * 1000 - mine } : null;
    } else { this.track = { from: 0, to: 0, moments: [], pose: () => this.now! }; this.pro = null; this.you = 'live'; }
    this.toHoop = 'pro' in what || ('attempt' in what && ['shot', 'throw'].includes(what.attempt.skill));
    this.t = this.track.from; this.moments = this.track.moments;
    if (this.cast) { this.place('attempt' in what ? what.attempt.frames : undefined); this.aim(true); }
  }

  live(frame: PoseFrame | null) { this.now = frame; }
  play() { if (this.t >= this.track.to - 1) this.t = this.track.from; this.playing = true; }
  pause() { this.playing = false; }
  speed(rate: number) { this.rate = rate; }
  seek(t: number) { this.playing = false; this.t = THREE.MathUtils.clamp(t, this.track.from, this.track.to); }
  view(v: View) { this.from = v; this.mine = false; }
  inset(px: Inset) { this.pad = px; this.fit(); }
  onTime(tell: (t: number, from: number, to: number) => void) { this.tell.add(tell); return () => { this.tell.delete(tell); }; }

  /** Stands everybody in the right place: the pro where his ball goes in, the player beside him. */
  private place(frames?: PoseFrame[]) {
    const { you } = this.cast;
    this.cast.klay.group.visible = this.pro?.id === 'klay'; this.cast.ray.group.visible = this.pro?.id === 'ray';
    you.group.visible = !!this.you; this.prop.ball.visible = !!this.pro;
    you.group.rotation.y = 0; you.group.position.set(0, 0, 0);
    if (!frames) return;
    if (this.toHoop) you.group.rotation.y = turnToHoop(frames);
    const f = frames[0].joints, mid = new V3((f[J.leftHip * 3] + f[J.rightHip * 3]) / 2, 0, (f[J.leftHip * 3 + 2] + f[J.rightHip * 3 + 2]) / 2).applyEuler(you.group.rotation);
    you.group.position.sub(mid);
    if (this.pro) you.group.position.add(this.right().multiplyScalar(-1.25));
  }

  private right() {
    const [from, to] = VIEWS[this.from];
    return to.clone().sub(from).setY(0).normalize().cross(new V3(0, 1, 0));
  }

  private aim(snap = false) {
    if (this.mine) return;
    const at = this.pro ? SHOOTERS[this.pro.id].at.release * 1000 - this.pro.late : Infinity;
    const scoring = this.from === 'follow' && !this.you && this.t > at + 80 && this.t < this.track.to - 250;
    const [from, to] = VIEWS[scoring ? 'score' : !this.toHoop && this.from === 'follow' ? 'film' : this.from], k = snap ? 1 : 0.045;
    const between = this.pro && this.you ? this.right().multiplyScalar(-0.62) : new V3();
    this.camera.position.lerp(from.clone().add(between), k); this.controls.target.lerp(to.clone().add(between), k);
  }

  /** Moves the picture so the athlete stands in the middle of the space the panels leave free. */
  private fit() {
    const { clientWidth: w, clientHeight: h } = this.host, p = this.pad;
    if (!w || !h) return;
    const freeW = Math.max(120, w - p.left - p.right), freeH = Math.max(120, h - p.top - p.bottom);
    this.camera.aspect = w / h; this.camera.fov = 38;
    this.camera.zoom = Math.min(1, freeH / h * 1.12, freeW / (h * 0.62));
    this.camera.setViewOffset(w, h, -(p.left - p.right) / 2, -(p.top - p.bottom) / 2, w, h);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h);
  }

  private frame(now: number) {
    const dt = Math.min(50, now - this.last), { track } = this; this.last = now;
    if (this.playing && track.to > track.from) {
      const first = track.moments[0]?.t ?? -Infinity, end = track.moments.find((m) => m.label === 'Release')?.t ?? track.moments.at(-1)?.t ?? Infinity;
      const busy = this.you === 'demo' || (this.t > first - 150 && this.t < end + 150);
      this.t += dt * (this.you === 'demo' ? 1 : busy ? this.rate : Math.max(this.rate, 0.7));
      if (this.t > track.to) this.t = track.from;
    }
    if (this.you && (this.you !== 'live' || this.now)) this.cast.you.pose(track.pose(this.t), COLD);
    if (this.pro) {
      const s = THREE.MathUtils.clamp((this.t + this.pro.late) / 1000, START, END), f = shotFrame(this.pro.id, s);
      this.cast[this.pro.id].pose(f.pose, COLD);
      this.prop.ball.position.set(...f.ball); this.prop.ball.quaternion.setFromAxisAngle(new V3(...f.axis), f.spin);
      this.prop.swish(f.scored, f.ball[1]);
    }
    for (const tell of this.tell) tell(this.t, track.from, track.to);
    const a = performance.now();
    this.aim(); this.controls.update(); this.composer.render();
    if (import.meta.env.DEV && location.search.includes('stats')) this.meter(now, a);
  }
  private seen = { n: 0, from: 0, pose: 0, draw: 0, worst: 0, last: 0 };
  private meter(now: number, a: number) {
    const s = this.seen, end = performance.now();
    s.n++; s.pose += a - now; s.draw += end - a; s.worst = Math.max(s.worst, now - s.last); s.last = now;
    if (now - s.from < 3000) return;
    console.log(`fps ${(s.n * 1000 / (now - s.from)).toFixed(0)} pose ${(s.pose / s.n).toFixed(1)} draw ${(s.draw / s.n).toFixed(1)} worst ${s.worst.toFixed(0)} calls ${this.renderer.info.render.calls} tri ${this.renderer.info.render.triangles} size ${this.renderer.domElement.width}x${this.renderer.domElement.height}`);
    Object.assign(s, { n: 0, from: now, pose: 0, draw: 0, worst: 0 });
  }
}
