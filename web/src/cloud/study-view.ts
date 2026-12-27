import * as THREE from 'three';
import type { JumpClip } from '../contract';
import { COLD } from '../stage';
import { J, type PoseFrame } from '../types';
import type { Avatar } from './avatar';
import { Figure } from './figure';
import { Contact, Ground } from './ground';
import { joint, sample, steady } from './marks-body';
import type { Cast, Shot, View } from './scene';
import { standing } from './trail-body';

/** All jumps of one film on one runway: the same athlete once for each, off the same line at the same moment. The best one is solid, the others are white like plaster. */

/** One jump on the runway. `far` is where the heels land, in metres, and `off` how much that can be wrong. `words` stand on the floor there. */
export interface Lane { clip: JumpClip; far: number | null; off: number; words: string; small: string }

const V = THREE.Vector3;
export const MOST = 6;
/** The lanes lie closer together when there are many. */
const gapOf = (n: number) => (n > 4 ? 0.78 : 0.95);
const FROM = -1.25, INK = '#141414';
const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
const FONT = '-apple-system, "SF Pro Display", system-ui, sans-serif';

/** Where the show starts and ends, in milliseconds from take-off. */
const START = -950, SETTLE = 620;
/** How fast the jumps run at `t` ms from take-off: nearly real speed in the dip, slow in the air, `air` is the longest flight. */
export const pace = (t: number, air: number) => 0.62 - 0.44 * smooth((t + 190) / 170) * (1 - smooth((t - air - 20) / 180));

/** The frames of one jump on the runway: take-off toe at 0, running to +x, heels down exactly where it was measured. */
export function onRunway(clip: JumpClip, far: number | null): PoseFrame[] {
  const { frames, seen } = steady(clip, null), more = far === null ? 0 : far - seen, long = clip.land - clip.takeoff;
  for (const f of frames) { const by = more * Math.min(1, Math.max(0, (f.t - clip.takeoff) / long)); for (let i = 0; i < f.joints.length; i += 3) f.joints[i] += by; }
  return frames;
}

/** Goes over to standing where he landed. The film often ends while he is still low, and lengths of the body are the figure's own, so this cannot stretch him. */
function rise(f: PoseFrame, u: number): PoseFrame {
  if (u <= 0) return f;
  const s = standing(), heel = (j: number[], k: number) => (j[J.leftHeel * 3 + k] + j[J.rightHeel * 3 + k]) / 2, dx = heel(f.joints, 0) - heel(s, 0), dz = heel(f.joints, 2) - heel(s, 2);
  return { t: f.t, footHeight: f.footHeight * (1 - u), joints: f.joints.map((v, i) => v + (s[i] + (i % 3 === 0 ? dx : i % 3 === 2 ? dz : 0) - v) * u) };
}

/** White like plaster. One material for every pale body. */
let plaster: THREE.MeshPhysicalMaterial | null = null;
const white = () => (plaster ??= new THREE.MeshPhysicalMaterial({ color: '#e9e9e7', roughness: 0.78, metalness: 0, envMapIntensity: 0.55 }));

interface Body { figure: Figure; feet: Ground; own: Map<THREE.SkinnedMesh, THREE.Material>; pale: boolean }
const bodies: Promise<Body>[] = [];
/** Made once and kept, because each one takes a moment to make. */
function body(i: number): Promise<Body> {
  return (bodies[i] ??= Figure.load(0).then((figure) => {
    const own = new Map((figure.group.children.filter((m) => m instanceof THREE.SkinnedMesh) as THREE.SkinnedMesh[]).map((m) => [m, m.material as THREE.Material]));
    return { figure, feet: new Ground(figure), own, pale: false };
  }));
}
function paint(b: Body, pale: boolean) {
  if (b.pale === pale) return;
  b.pale = pale;
  for (const [m, own] of b.own) m.material = pale ? white() : own;
}

/** Words or lines in black ink on a piece of floor. */
function ink(wide: number, deep: number, dots: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = Math.round(wide * dots); c.height = Math.round(deep * dots);
  g.fillStyle = g.strokeStyle = INK; draw(g, c.width, c.height);
  const map = new THREE.CanvasTexture(c); map.anisotropy = 16; map.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(wide, deep).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  m.position.y = 0.008; m.renderOrder = 1; m.frustumCulled = false;
  return m;
}
const flat = (wide: number, deep: number, color: string, opacity = 1, high = 0.0085) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(wide, deep).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); m.position.y = high; m.renderOrder = 2; m.frustumCulled = false; return m; };

interface Run extends Lane { frames: PoseFrame[]; z: number; body: Body | null; mark: THREE.Mesh; error: THREE.Mesh; text: THREE.Mesh; name: THREE.Mesh; path: THREE.Mesh; front?: boolean }

export class StudyView implements View {
  readonly mood = 'home' as const;
  /** Which lanes are solid: the best one, or those that went equally far. */
  solid = new Set<number>();
  /** One jump by itself, or null for all. */
  alone: number | null = null;
  /** Milliseconds on the clock of the film, while one jump is alone. */
  now = 0;
  /** While one jump is alone, the film can be the clock. */
  clock: (() => number) | null = null;
  /** Milliseconds from take-off, while all jump together. */
  t = START;
  paused = false;
  /** While the film covers the middle, nothing of the runway looks out from under it. */
  empty = false;
  private runs: Run[] = [];
  private root = new THREE.Group();
  private floor = new THREE.Group();
  private shade = new Contact();
  private c: Cast | null = null;
  /** The runway for all, and for one jump from the front and from behind. */
  private ways: THREE.Group[] = [];
  private still: PoseFrame | null = null;
  private ended = 0; private hold = 0; private cold = 0; private waits = true; private built = 0;

  constructor(private on: { /** All have landed and stand. */ landed?(): void } = {}) { this.root.add(this.floor, this.shade.mesh); }

  /** Makes the bodies while the film is still being read, so that nobody waits for them. */
  static warm(n = 4) { for (let i = 0; i < Math.min(n, MOST); i++) void body(i); }

  get count() { return this.runs.length; }
  /** The longest time in the air, in milliseconds. */
  private get air() { return Math.max(300, ...this.runs.map((r) => r.clip.land - r.clip.takeoff)); }
  private get far() { return Math.max(1.4, ...this.runs.map((r) => r.far ?? 0)); }

  /** Puts these jumps on the runway. The first one lies furthest away, so the last one, the newest, is in front. */
  set(lanes: Lane[], avatar: Avatar | null = null, metres = true) {
    const mine = ++this.built, n = Math.min(lanes.length, MOST), gap = gapOf(n);
    for (const r of this.runs) r.body?.figure.group.removeFromParent();
    this.floor.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const m = o.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose(); } });
    this.floor.clear();
    const column = Math.max(1.4, ...lanes.map((l) => (l.far ?? 0) + l.off)) + 0.42;
    this.runs = lanes.slice(0, n).map((l, i) => {
      const z = (i - (n - 1) / 2) * gap, far = l.far ?? 0;
      const mark = flat(0.016, gap * 0.8, INK), error = flat(Math.max(0.02, l.off * 2), gap * 0.8, INK, 0.075, 0.0082);
      mark.position.set(far, mark.position.y, z); error.position.set(far, error.position.y, z);
      // Longer than wide, as on a road: the floor is seen from low down.
      const text = ink(1.5, 0.52, 420, (g, w, h) => {
        g.textBaseline = 'middle'; g.setTransform(1, 0, 0, 1.75, 0, 0);
        g.font = `560 ${h * 0.4}px ${FONT}`; const a = g.measureText(l.words).width; g.fillText(l.words, 0, h * 0.3);
        g.globalAlpha = 0.62; g.font = `450 ${h * 0.21}px ${FONT}`; g.fillText(l.small, Math.min(a + w * 0.03, w - g.measureText(l.small).width), h * 0.335);
      });
      // All in one column, clear of everybody who stands in front.
      text.position.set(column + 0.75, text.position.y, z);
      // A thin line from the take-off to the heels, which grows while he flies.
      const path = flat(1, 0.01, INK, 0.5, 0.0083); path.position.z = z; path.geometry.translate(0.5, 0, 0);
      const name = ink(0.3, 0.5, 420, (g, w, h) => { g.textAlign = 'center'; g.textBaseline = 'middle'; g.setTransform(1, 0, 0, 1.75, 0, 0); g.font = `560 ${h * 0.42}px ${FONT}`; g.fillText(String(i + 1), w / 2, h * 0.3); });
      name.position.set(-0.98, name.position.y, z);
      this.floor.add(error, mark, text, name, path);
      return { ...l, frames: onRunway(l.clip, l.far), z, body: null, mark, error, text, name, path };
    });
    this.ways = [this.runway(Math.max(1, n), gap, metres), this.runway(1, gap, metres), this.runway(1, gap, metres, true)];
    this.replay();
    void Promise.all(this.runs.map((_, i) => body(i))).then((made) => {
      if (mine !== this.built) return;
      made.forEach((b, i) => { this.runs[i].body = b; b.figure.group.position.set(0, 0, this.runs[i].z); b.figure.group.traverse((o) => { o.frustumCulled = false; }); if (avatar) b.figure.wear(avatar); this.root.add(b.figure.group); });
      this.cold = 0; this.waits = false;
    });
    this.waits = true;
  }

  /** The runway: its lanes, a mark at every ten centimetres, and one orange line where all of them take off. `back` is for eyes on the other side, so that they can read it too. */
  private runway(n: number, gap: number, metres: boolean, back = false) {
    const deep = n * gap, to = Math.ceil(this.far * 2 + 0.7) / 2 + 0.6, wide = to - FROM, all = new THREE.Group();
    const lines = ink(wide, deep + 0.36, 340, (g, w, h) => {
      const px = w / wide, at = (x: number) => (back ? to - x : x - FROM) * px, thin = Math.max(2, 0.008 * px), bottom = deep * px;
      for (let i = 0; i <= n; i++) { g.globalAlpha = i === 0 || i === n ? 0.85 : 0.22; g.fillRect(0, Math.min(h - thin, i * gap * px), w, thin); }
      g.globalAlpha = 0.85;
      for (let k = 1; k / 10 < to - 0.05; k++) { const long = k % 10 === 0 ? 0.13 : k % 5 === 0 ? 0.09 : 0.045; g.fillRect(at(k / 10) - thin / 2, bottom, thin, long * px); }
      g.textAlign = 'center'; g.textBaseline = 'top'; g.setTransform(1, 0, 0, 1.6, 0, 0); g.font = `520 ${0.13 * px}px ${FONT}`;
      if (metres) for (let m = 1; m < to - 0.1; m++) g.fillText(`${m} m`, at(m), (bottom + 0.15 * px) / 1.6);
    });
    lines.position.set((FROM + to) / 2, 0.0078, back ? -0.18 : 0.18); lines.rotation.y = back ? Math.PI : 0;
    const line = flat(0.05, deep, '#ff5a1f', 1, 0.0088); line.position.x = -0.025;
    all.add(lines, line); this.floor.add(all);
    return all;
  }

  /** All of them once more, together. */
  replay() { this.t = START; this.ended = 0; this.alone = null; }
  /** Straight to the end, where everybody stands. */
  finish() { this.t = this.air + SETTLE; this.ended = 9; }
  show(i: number | null) {
    if (i === null) { this.alone = null; this.finish(); return; }
    this.alone = i; this.now = this.from(i); this.hold = 0;
  }
  /** The first and the last moment of one jump, on the clock of the film. */
  span(i: number): [number, number] { return [this.from(i), this.to(i)]; }
  private from(i: number) { const r = this.runs[i]; return Math.max(r.frames[0].t, r.clip.takeoff - 1000); }
  private to(i: number) { const r = this.runs[i]; return Math.min(r.frames[r.frames.length - 1].t, r.clip.land + 700); }

  enter(c: Cast) { this.c = c; c.scene.add(this.root); this.cold = 0; }
  leave(c: Cast) { c.scene.remove(this.root); c.hero.group.visible = true; this.c = null; }

  frame(dt: number, c: Cast): Shot {
    this.c = c; c.hero.group.visible = false;
    const ready = !this.waits && this.runs.length > 0;
    // The first two pictures draw everybody once under the floor, in both looks, so that no shader is built in the middle of the jump.
    const cold = ready && this.cold < 2; if (cold) this.cold++;
    this.root.position.y = cold || this.empty ? -5 : 0;
    this.shade.clear();
    const one = this.alone === null ? null : this.runs[this.alone], way = !one ? 0 : this.front(one) ? 1 : 2;
    this.ways.forEach((w, i) => { w.visible = i === way || cold; w.position.z = one ? one.z : 0; });
    if (!ready) {
      // Before the first film he stands at the line himself.
      c.hero.group.visible = !this.runs.length && !this.empty; if (c.hero.group.visible) { this.still ??= { t: 0, footHeight: 0, joints: standing() }; c.pose(this.still); }
      return this.wide(START);
    }
    if (!cold && !this.paused) this.step(dt);
    this.runs.forEach((r, i) => this.draw(r, i, cold));
    this.shade.mesh.position.set(1, 0.0034, 0);
    return this.alone === null ? this.wide(this.t) : this.close(this.runs[this.alone]);
  }

  private step(dt: number) {
    if (this.alone !== null) {
      if (this.clock) { this.now = this.clock(); return; }
      const i = this.alone, { clip } = this.runs[i], end = this.to(i);
      this.now = Math.min(end, this.now + dt * 1000 * pace(this.now - clip.takeoff, clip.land - clip.takeoff));
      // Round and round, with a moment to look at the landing.
      if (this.now >= end && (this.hold += dt) > 1.1) { this.now = this.from(i); this.hold = 0; }
      return;
    }
    const end = this.air + SETTLE;
    this.t = Math.min(end, this.t + dt * 1000 * pace(this.t, this.air));
    if (this.t >= end) { const was = this.ended; this.ended += dt; if (was < 0.2 && this.ended >= 0.2) this.on.landed?.(); }
  }

  private draw(r: Run, i: number, cold: boolean) {
    const b = r.body!, alone = this.alone !== null, shown = cold || !alone || this.alone === i, t = alone ? this.now : r.clip.takeoff + this.t;
    b.figure.group.visible = shown;
    const landed = t - r.clip.land, down = smooth(landed / 130), read = alone ? 0 : smooth((landed - 60) / 260);
    r.mark.visible = r.error.visible = r.text.visible = (cold || down > 0) && shown && r.far !== null; r.name.visible = !alone;
    const u = Math.min(1, Math.max(0, (t - r.clip.takeoff) / (r.clip.land - r.clip.takeoff))); r.path.visible = (cold || u > 0) && shown && r.far !== null; r.path.scale.x = Math.max(0.001, u * (r.far ?? 0));
    r.mark.scale.z = r.error.scale.z = Math.max(0.001, cold ? 1 : down); (r.text.material as THREE.MeshBasicMaterial).opacity = cold ? 1 : read;
    if (alone) r.text.visible = false;
    if (!shown) return;
    paint(b, cold ? this.cold === 1 : !alone && !this.solid.has(i));
    const f = rise(sample(r.frames, t), alone ? 0 : smooth((this.ended - 0.05 - i * 0.05) / 0.9));
    b.feet.pose(f, COLD); this.shade.add(f, b.figure.group);
  }

  /** The whole runway, from the side and a little from above. It goes along with them, and ends where every distance can be read. */
  private wide(t: number): Shot {
    const n = Math.max(1, this.runs.length), deep = n * gapOf(n), u = smooth((t + 250) / (this.air + 700)), mix = THREE.MathUtils.lerp, far = this.far;
    return { at: new V(mix(0.35, far * 0.5 + 0.5, u), mix(0.8, 0.62, u), 0), yaw: mix(0.66, 0.42, u), rise: mix(0.2, 0.42, u), tall: mix(2.4, 2.35, u) + deep * 0.2, wide: mix(3.1, far + 2.9, u) + deep * 0.32 };
  }

  /** One jump, seen from where the camera of the film stood. */
  private close(r: Run): Shot {
    return { at: new V((r.far ?? 1.4) * 0.5 + 0.02, 0.88, r.z), yaw: this.front(r) ? 0.12 : Math.PI - 0.12, rise: 0.09, tall: 2.35, wide: (r.far ?? 1.4) + 1.7 };
  }
  /** Whether the film was taken from this side of the runway. */
  private front(r: Run) {
    if (r.front === undefined) { const [l, q] = [J.leftHip, J.rightHip].map((k) => joint(sample(r.frames, r.clip.takeoff - 200), k)); r.front = l[2] > q[2] === this.leftIsNear(r); }
    return r.front;
  }
  /** Which side of the body the film saw: the nearer hip has the higher z in the tracked frames. */
  private leftIsNear(r: Run) { const f = r.clip.frames, sum = f.reduce((s, q) => s + q.joints[J.leftHip * 3 + 2] + q.joints[J.leftShoulder * 3 + 2] - q.joints[J.rightHip * 3 + 2] - q.joints[J.rightShoulder * 3 + 2], 0); return sum > 0; }

  /** Where a lane's athlete is on the screen, for a click on him. In pixels of the stage. */
  spots(): { x: number; y: number }[] {
    const c = this.c; if (!c || this.waits) return [];
    return this.runs.map((r) => { const f = sample(r.frames, r.clip.takeoff + this.t), h = joint(f, J.leftHip), p = new V(h[0], h[1], r.z).project(c.camera); return { x: ((p.x + 1) / 2) * c.host.clientWidth, y: ((1 - p.y) / 2) * c.host.clientHeight }; });
  }
}
