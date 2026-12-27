import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { JumpClip } from '../contract';
import { COLD } from '../stage';
import { J, type PoseFrame } from '../types';
import { Figure } from './figure';
import { Ground } from './ground';
import { better, centre, flight, instant, joint, look, sample, says, steady, type Fix } from './marks-body';
import { machined, numeral } from './marks-digits';
import { eyes, glide, ramp, score, smooth, type Moment, type Score } from './marks-time';
import type { Cast, Shot, View } from './scene';
import { Track } from './trail-runway';

export type { Fix } from './marks-body';
export type { Moment } from './marks-time';

/** A place for a label. x and y are screen pixels, `s` is how many pixels a metre is there, `on` is 0 hidden to 1 shown. The words go to the right of the point, both sides of it, or to its left. */
export interface Word { x: number; y: number; s: number; on: number; align: 'start' | 'middle' | 'end'; value?: number; /** The angle in words, like 26° deeper. */ text?: string }
/** unit: after the big number, on its foot line. best: at the mark to beat. angle: beside the orange arc. example: over the glass athlete. */
export type WordName = 'unit' | 'best' | 'angle' | 'example';

const V = THREE.Vector3;
/** Lit things that are not lamps: under what the bloom picks up, so they are bright and never flare. */
const WHITE = globalThis.document?.documentElement?.dataset.look !== 'dark';
const WARM = new THREE.Color(WHITE ? '#17181a' : '#ffe9d0'), ORANGE = WHITE ? new THREE.Color(0.8, 0.088, 0.012) : new THREE.Color('#ff7a1f');

/** Light held in a solid: the edges carry more of it than the faces, so a thin thing still shows its thickness. In the white studio nothing glows: there it is flat ink, and a path fades toward its start. */
function lit(color: THREE.Color, power: number, see = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: color }, power: { value: power }, see: { value: see }, tip: { value: -1 } }, transparent: WHITE || see < 1, depthWrite: !WHITE && see >= 1,
    vertexShader: `attribute float along; varying vec3 vN, vV; varying float vAlong; void main() { vAlong = along; vec4 p = viewMatrix * modelMatrix * vec4(position, 1.); vN = normalize(mat3(viewMatrix) * mat3(modelMatrix) * normal); vV = -p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform vec3 color; uniform float power, see, tip; varying vec3 vN, vV; varying float vAlong;
      ${WHITE ? 'void main() { gl_FragColor = vec4(color, see * (tip < 0. ? 1. : mix(.12, .9, smoothstep(0., 1., vAlong / max(tip, .02))) / max(1., tip))); } void glow()' : 'void main()'} { float f = abs(dot(normalize(vN), normalize(vV))), g = tip < 0. ? 0. : exp(-max(0., tip - vAlong) * 9.);
        gl_FragColor = vec4(color * power * (.5 + .65 * pow(1. - f, 1.5) + .55 * g), see); }`,
  });
}

/** A band along a line of points: `high` across the line in its own plane, `deep` along z. `along` runs 0 to 1, for showing only the first part of it. */
function band(line: THREE.Vector3[], high: (u: number) => number, deep: number) {
  const n = line.length, ring = 12, at: number[] = [], out: number[] = [], along: number[] = [], tri: number[] = [], t = new V(), nor = new V(), z = new V(0, 0, 1);
  for (let i = 0; i < n; i++) {
    t.subVectors(line[Math.min(n - 1, i + 1)], line[Math.max(0, i - 1)]).normalize(); nor.crossVectors(z, t).normalize();
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), h = Math.max(1e-4, high(i / (n - 1)));
      // A lens in section, so its faces are nearly flat and its edges catch the light.
      at.push(line[i].x + (nor.x * s * h) / 2, line[i].y + (nor.y * s * h) / 2, line[i].z + (c * deep) / 2);
      const q = new V((nor.x * s) / h, (nor.y * s) / h, c / deep).normalize(); out.push(q.x, q.y, q.z); along.push(i / (n - 1));
      if (i) { const p = (i - 1) * ring + k, r = (i - 1) * ring + ((k + 1) % ring); tri.push(p, r, p + ring, r, r + ring, p + ring); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3)); g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1)); g.setIndex(tri);
  return { g, show: (u: number) => g.setDrawRange(0, Math.round(Math.min(1, Math.max(0, u)) * (n - 1)) * ring * 6) };
}

const solid = (g: THREE.BufferGeometry) => { const n = g.getAttribute('position').count; g.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1)); g.setAttribute('along', new THREE.BufferAttribute(new Float32Array(n), 1)); return g; };

/** Clear glass over any skinned part. It lies a little deeper than it is, so where both bodies agree only the metal shows. A `tube` is clearer still, lit from the light inside it. */
function glass(show: { value: number }, solidFirst: boolean, tube = false) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#000000', metalness: 0, roughness: 0.09, ior: 1.5, envMapIntensity: 1.1, transparent: true, depthWrite: solidFirst, colorWrite: !solidFirst });
  m.blending = THREE.CustomBlending; m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.onBeforeCompile = (s) => {
    s.uniforms.show = show;
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 deep = projectionMatrix * (mvPosition + vec4(normalize(mvPosition.xyz) * .035, 0.)); gl_Position.z = deep.z / deep.w * gl_Position.w; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float show;')
      .replace('#include <opaque_fragment>', tube ? `float face = abs(dot(normal, normalize(vViewPosition))), rim = pow(1. - face, 1.5);
        gl_FragColor = vec4(min(outgoingLight, vec3(1.2)) * .22 + vec3(1., .9, .76) * (.5 * rim + .2 * pow(face, 40.)), .1 + .4 * rim) * show;`
        : WHITE ? `float a = (.05 + .5 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.)) * show; gl_FragColor = vec4(vec3(.12, .125, .14) * a, a);`
        : `float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.4);
        outgoingLight = min(outgoingLight, vec3(2.4)) + vec3(.92, .96, 1.) * (.018 + .55 * rim);
        gl_FragColor = vec4(outgoingLight, .16 + .5 * rim) * show;`);
  };
  m.customProgramCacheKey = () => `marks-glass-${tube}`;
  return m;
}

interface Twin { figure: Figure; feet: Ground; show: { value: number }; group: THREE.Group }
let twin: Promise<Twin> | null = null;
/** The glass athlete, made once and kept for the next jump. */
function glassAthlete() {
  return (twin ??= Figure.load(0).then((figure) => {
    const show = { value: 0 }, group = new THREE.Group(), parts = [...figure.group.children] as THREE.SkinnedMesh[];
    for (const p of parts) {
      (p.material as THREE.Material).dispose(); p.material = glass(show, true); p.castShadow = p.receiveShadow = false; p.renderOrder = 2;
      const top = new THREE.SkinnedMesh(p.geometry, glass(show, false));
      top.bindMode = THREE.DetachedBindMode; top.bind(p.skeleton, new THREE.Matrix4()); top.frustumCulled = false; top.renderOrder = 3; top.visible = p.visible;
      figure.group.add(top);
    }
    group.add(figure.group);
    return { figure, feet: new Ground(figure), show, group };
  }));
}

/** Plays one measured jump as one shot: real speed, slow with its marks, the number, and the one thing to change. */
export class Marks implements View {
  /** Call it while the page loads, so the first replay does not wait. */
  static warm() { return glassAthlete().then(() => undefined); }

  /** The measured angle to change. Leave it out and the shot ends at the number. */
  fix?: Fix;
  /** Best jump before this one, in centimetres. */
  best?: number;
  /** How far off the number can be, in centimetres, as the clip says. Null shows no ±. */
  error: number | null;
  /** Seconds of show so far. */
  clock = 0;
  /** Stops the clock, for looking at one instant. */
  paused = false;

  private high: boolean;
  /** The number in metres, or null when nobody measured it. Then no number and no scale are shown. */
  private far: number | null;
  private frames: PoseFrame[];
  private span: number;
  /** The highest his hands get. */
  private reach: number;
  private plan!: Score;
  private planned: Fix | undefined | null = null;
  /** The fix that is shown: the one that was given, unless its number cannot be true. */
  private change?: Fix;
  private fixAt = 0;
  private said = new Set<Moment>();
  private root = new THREE.Group();
  private warmed = 0;
  private c: Cast | null = null;
  private twin: Twin | null = null;
  private built: { dispose(): void }[] = [];
  private ribbon!: { show(u: number): void; mesh: THREE.Mesh; from: number; to: number };
  private line: THREE.Mesh | null = null; private track: Track | null = null;
  private ticks: { m: THREE.InstancedMesh; x: number[]; tall: number }[] = [];
  private ends: THREE.Mesh[] = [];
  private mast: THREE.Mesh | null = null;
  private bar: THREE.Mesh | null = null;
  private number: ReturnType<typeof numeral> | null = null;
  private small: ReturnType<typeof numeral> | null = null;
  private bestMark: THREE.Mesh | null = null;
  private arc: { mesh: THREE.Mesh; fan: THREE.Mesh; was: THREE.Mesh; now: THREE.Mesh; all: THREE.Mesh[]; key: string } | null = null;
  private spots: Partial<Record<WordName, { at: THREE.Vector3; on: number; value?: number }>> = {};

  constructor(private clip: JumpClip, private on: { moment?(name: Moment): void } = {}) {
    this.high = clip.exercise === 'highjump';
    const cm = this.high ? clip.rep.heightCm : clip.rep.distanceCm;
    this.far = cm == null ? null : cm / 100;
    this.error = (this.high ? clip.heightError : clip.distanceErrorCm) ?? null;
    const s = steady(clip, this.far);
    this.frames = s.frames; this.span = this.far ?? s.seen;
    this.reach = Math.max(1.8, ...s.frames.filter((f) => f.t > clip.takeoff - 200 && f.t < clip.land + 100).map((f) => Math.max(joint(f, J.leftIndex)[1], joint(f, J.rightIndex)[1], joint(f, J.nose)[1] + 0.15)));
    this.replan();
    void glassAthlete().then((t) => { this.twin = t; if (this.c) this.root.add(t.group); });
  }

  private replan() {
    if (this.planned === this.fix) return;
    this.planned = this.fix;
    this.change = this.fix && this.known(this.fix.metric) ? this.fix : undefined;
    if (this.change) this.fixAt = instant(this.clip, this.frames, this.change.metric);
    const { takeoff, top, land } = this.clip;
    this.plan = score({ first: this.frames[0].t, last: this.frames[this.frames.length - 1].t, takeoff, top, land, high: this.high, fix: this.change ? this.fixAt : null }, this.clock);
    if (this.change) this.said.delete('done');
  }

  /** False where the tracker had lost him: then the dip and the arms were measured on a broken body, and there is nothing to teach. */
  private known(metric: Fix['metric']) { return metric === 'extendAngle' || metric === 'landAngle' || this.frames.length === this.clip.frames.length || this.clip.rep.bottom >= this.frames[0].t; }

  /** Seconds of show where the slow pass starts, for a short replay. */
  get slow() { this.replan(); return this.plan.beat.slow!; }

  /** Straight to the last picture. Only 'done' is reported. */
  skip() { this.replan(); for (const m of Object.keys(this.plan.beat)) this.said.add(m as Moment); this.said.delete('done'); this.clock = this.plan.long; }

  enter(c: Cast) {
    this.c = c; this.clock = 0; this.said.clear(); this.warmed = 0;
    this.build();
    if (this.twin) this.root.add(this.twin.group);
    c.scene.add(this.root);
  }

  leave(c: Cast) {
    c.scene.remove(this.root); this.root.clear(); this.track?.clear(); this.track = null;
    for (const b of this.built) b.dispose();
    this.built = []; this.ticks = []; this.ends = []; this.c = null;
  }

  private add<T extends THREE.Object3D>(o: T, to: THREE.Object3D = this.root): T { o.traverse((x) => { x.frustumCulled = false; }); to.add(o); return o; }
  private keep<T extends { dispose(): void }>(x: T): T { this.built.push(x); return x; }

  private build() {
    const metal = this.keep(machined()), light = this.keep(lit(WARM, 2.1)), faint = this.keep(lit(WARM, 0.75)), { takeoff, land, top } = this.clip, D = this.span;
    // The path of the body's centre: a light inside a clear body, wider where he was faster.
    const from = takeoff, to = this.high ? top : land, way = flight(this.frames, takeoff, land), part = (to - from) / (land - takeoff), line = Array.from({ length: 161 }, (_, i) => new V(...way((i / 160) * part)));
    const pace = line.map((p, i) => p.distanceTo(line[Math.max(0, i - 1)])), most = Math.max(...pace), wide = (u: number) => (0.35 + 0.65 * (pace[Math.max(1, Math.round(u * 160))] / most) ** 2) * (0.2 + 0.8 * smooth(u / 0.1) * smooth((1 - u) / 0.07));
    const fine = this.high ? 0.55 : 1, core = band(line, (u) => WHITE ? 0.009 : 0.009 * fine * wide(u), 0.006), skin = band(line, (u) => 0.05 * fine * wide(u), 0.018), whole = { value: 1 };
    this.keep(core.g); this.keep(skin.g);
    const clear = this.add(new THREE.Mesh(skin.g, this.keep(glass(whole, false, true)))); clear.renderOrder = 1; clear.visible = !WHITE;
    this.ribbon = { show: (u) => { core.show(u); skin.show(u); }, mesh: this.add(new THREE.Mesh(core.g, this.keep(lit(WARM, 2.6)))), from, to };

    const box = (x: number, y: number, z: number, r: number, m: THREE.Material) => { const o = new THREE.Mesh(this.keep(solid(new RoundedBoxGeometry(x, y, z, 2, r))), m); return this.add(o); };
    this.mast = this.bar = this.bestMark = this.line = this.track = null; this.number = this.small = null; this.arc = null;
    if (this.high) this.buildUp(box, metal, light, faint); else this.buildAlong(box, metal, light, faint);
    if (this.far !== null) {
      const text = String(Math.round(this.far * 100)), tall = this.high ? 0.5 : Math.min(this.error === null ? 0.6 : 0.55, D * 0.29);
      this.number = numeral(text, tall, metal); this.add(this.number.group);
      const off = this.error;
      this.small = off === null ? null : numeral(`±${Math.ceil(off - 0.05)}`, tall * 0.36, this.keep(machined(0.5)));
      const w = this.number.wide + (this.small ? 0.07 + this.small.wide : 0);
      if (this.high) this.number.group.position.set(0.78, 0, -0.4); else this.number.group.position.set(D / 2 - w / 2 - (this.small ? 0.16 : 0.06), 0, -0.55);
      if (this.small) { this.add(this.small.group); this.small.group.position.copy(this.number.group.position).add(new V(this.number.wide + 0.07, 0, 0.04)); }
    }
  }

  private buildAlong(box: (x: number, y: number, z: number, r: number, m: THREE.Material) => THREE.Mesh, metal: THREE.Material, light: THREE.Material, faint: THREE.Material) {
    const D = this.span;
    // No measured distance, no line either: its length would be a guess.
    if (this.far === null) return;
    if (WHITE) { this.track = Track.floor; if (this.track) { this.track.held = true; if (this.best) this.track.best.value = this.best / 100; } return; }
    this.line = box(1, 0.006, 0.011, 0.0028, light); this.line.geometry.translate(0.5, 0, 0); this.line.position.y = 0.0105;
    this.ends = [0, D].map((x) => { const o = box(0.011, 0.006, 0.6, 0.0028, light); o.position.set(x, 0.0105, 0); return o; });
    // Machined marks: small at every 10 cm, taller at the half metre, tallest at the metre.
    const all = Array.from({ length: Math.floor(D * 10 - 0.05) }, (_, i) => i + 1);
    for (const [tall, deep, pick] of [[0.04, 0.09, (i: number) => i % 5 !== 0], [0.065, 0.13, (i: number) => i % 5 === 0 && i % 10 !== 0], [0.105, 0.19, (i: number) => i % 10 === 0]] as const) {
      const x = all.filter(pick).map((i) => i / 10);
      if (!x.length) continue;
      const m = new THREE.InstancedMesh(this.keep(solid(new RoundedBoxGeometry(0.009, tall, deep, 2, 0.0022))), metal, x.length);
      m.castShadow = m.receiveShadow = true; this.add(m); this.keep(m); this.ticks.push({ m, x, tall });
    }
    if (this.best) { this.bestMark = box(0.007, 0.004, 0.7, 0.0018, faint); this.bestMark.position.set(this.best / 100, 0.009, 0); }
  }

  private buildUp(box: (x: number, y: number, z: number, r: number, m: THREE.Material) => THREE.Mesh, metal: THREE.Material, light: THREE.Material, faint: THREE.Material) {
    const D = this.span, Z = -0.34, X = 0.52;
    if (this.far === null) return;
    const tall = Math.max(D, (this.best ?? 0) / 100) + 0.12;
    this.mast = box(0.02, tall, 0.03, 0.004, metal); this.mast.position.set(X, tall / 2, Z); this.mast.castShadow = true;
    const all = Array.from({ length: Math.floor(tall * 10 - 0.05) }, (_, i) => i + 1);
    const m = new THREE.InstancedMesh(this.keep(solid(new RoundedBoxGeometry(0.075, 0.007, 0.03, 2, 0.002))), metal, all.length);
    m.castShadow = true; this.add(m); this.keep(m); this.ticks.push({ m, x: all.map((i) => i / 10), tall: 0.075 });
    this.bar = box(1, 0.009, 0.02, 0.003, light); this.bar.geometry.translate(-0.5, 0, 0); this.bar.position.set(X, D, Z);
    if (this.best) { this.bestMark = box(1.2, 0.005, 0.01, 0.002, faint); this.bestMark.position.set(X - 0.6, this.best / 100, Z - 0.02); }
  }

  frame(dt: number, c: Cast): Shot {
    this.c = c; this.replan();
    if (!this.paused) this.clock += dt;
    // The first two pictures draw everything once under the floor, so no shader is built in the middle of the shot.
    const cold = this.warmed < 2; if (cold) this.warmed++;
    this.root.position.y = cold ? -4 : 0;
    const s = this.clock, { beat } = this.plan, t = this.plan.clip(s), f = this.proud(sample(this.frames, t), s);
    c.hero.group.visible = true; c.hero.group.position.set(0, 0, 0); c.hero.group.quaternion.identity();
    c.pose(f);
    this.draw(s, t, f, cold);
    for (const m of ['real', 'takeoff', 'top', 'landing', 'number', 'fix', 'done'] as const) {
      if (beat[m] === undefined || s < beat[m]! || this.said.has(m)) continue;
      this.said.add(m); if (m !== 'number' || this.far !== null) this.on.moment?.(m);
    }
    const limb = this.change && this.pivot(sample(this.frames, this.fixAt));
    const e = glide(eyes(beat, { high: this.high, far: this.span, reach: this.reach, fix: limb ? this.framed(limb, sample(this.frames, this.fixAt)) : null }), s);
    return { at: new V(e.x, e.y, e.z), yaw: e.yaw, rise: e.rise, tall: e.tall, wide: e.wide };
  }

  /** Once he stands beside his number he turns to it. A film that ends while he is still low leaves him as he is. */
  private proud(f: PoseFrame, s: number): PoseFrame {
    const b = this.plan.beat, on = this.high || this.far === null ? 0 : ramp(s, b.number! + 0.45, 0.75) * (1 - ramp(s, b.close ?? Infinity, 0.35));
    if (on <= 0) return f;
    const h = joint(f, J.leftHip), c = joint(f, J.leftShoulder), up = (c[1] - h[1]) / Math.hypot(c[0] - h[0], c[1] - h[1], c[2] - h[2]), k = on * smooth((up - 0.8) / 0.15);
    return k > 0 ? look(f, 26 * k, 62 * k, 16 * k) : f;
  }

  /** What the close picture must hold: both bodies, the angle with its words, and the number. */
  private framed(p: THREE.Vector3, f: PoseFrame) {
    const x: number[] = [], y: number[] = [], m = this.change!.metric, n = this.number;
    for (const q of [f, better(f, this.change!, 1)]) for (let i = 0; i < q.joints.length; i += 3) { x.push(q.joints[i]); y.push(q.joints[i + 1]); }
    // The words stand left of the arc, and "Example" right of the glass head.
    const words = m === 'armSwing' ? 1.5 : m === 'lowAngle' ? 1.2 : 0.95, from = Math.min(p.x - words, ...x.map((v) => v - 0.15)), to = Math.max(...x) + (m === 'armSwing' ? 0.3 : 0.5), tall = Math.max(1.7, Math.max(...y) + 0.45);
    if (!n) return { tall, from: from - 0.3, to: to + 0.3 };
    const a = n.group.position.x, b = a + n.wide + (this.small ? this.small.wide + 0.07 : 0) + 0.3;
    return { tall, from: Math.min(from, a - 0.1), to: Math.max(to, b) };
  }

  /** The joint the better version turns about, on the side nearer to the camera. */
  private pivot(f: PoseFrame) {
    const arm = this.change!.metric === 'armSwing', a = joint(f, arm ? J.leftShoulder : J.leftKnee), b = joint(f, arm ? J.rightShoulder : J.rightKnee);
    return new V(...(a[2] > b[2] ? a : b));
  }

  private draw(s: number, t: number, f: PoseFrame, cold: boolean) {
    const { beat } = this.plan, { takeoff, land } = this.clip, D = this.span, again = s >= beat.slow!, over = beat.landing !== undefined && s > beat.landing;
    // The furthest the second pass has got. Everything drawn stays, also when the clip goes back for the fix.
    const reach = !again ? -Infinity : beat.close !== undefined && s >= beat.close ? Infinity : t;
    const r = this.ribbon, u = (reach - r.from) / (r.to - r.from), x = centre(f)[0], m = new THREE.Matrix4();
    // The end stays just inside him while he flies, and comes out behind him when he has landed.
    r.show(cold ? 1 : u - 0.06 * (1 - (over || reach === Infinity || this.high ? 1 : 0))); ((r.mesh.material as THREE.ShaderMaterial).uniforms.tip.value as number) = u < 1 ? Math.max(0, u) : 1 + ramp(s, (over ? beat.landing! : beat.top!), 1.2) * 0.6;
    const flown = reach === Infinity ? D : reach < takeoff ? 0 : Math.min(D, Math.max(0.001, D * Math.min(1, (reach - takeoff) / (land - takeoff))));
    if (this.track) this.track.roll(flown, smooth((reach - land + 5) / 60));
    else if (this.line) {
      this.line.scale.x = Math.max(0.001, flown); this.line.visible = cold || flown > 0.001;
      this.ends[0].visible = cold || (again && reach > takeoff - 60); this.ends[1].visible = cold || (again && reach >= land - 5);
      this.ends[0].scale.z = cold ? 1 : Math.max(0.001, smooth((reach - takeoff + 60) / 110)); this.ends[1].scale.z = cold ? 1 : Math.max(0.001, smooth((reach - land + 5) / 60));
      for (const k of this.ticks) { k.x.forEach((at, i) => { const up = reach === Infinity || (again && t > land) ? 1 : again && reach > takeoff ? smooth((x - at + 0.05) / 0.3) : 0; k.m.setMatrixAt(i, m.makeTranslation(at, cold ? 0 : k.tall * (up - 0.5) - (1 - up) * 0.06, 0)); }); k.m.instanceMatrix.needsUpdate = true; }
    } else if (this.mast) {
      const feet = Math.min(...[J.leftFoot, J.rightFoot, J.leftHeel, J.rightHeel].map((i) => f.joints[i * 3 + 1])), high = s > beat.top! ? 9 : again && t > takeoff ? feet : -1;
      const tall = (this.mast.geometry as RoundedBoxGeometry).parameters.height, up = again ? ramp(s, beat.slow!, 0.9) : 0;
      this.mast.position.y = tall * (cold ? 0.5 : up - 0.5);
      for (const k of this.ticks) { k.x.forEach((y, i) => { const out = smooth((high - y + 0.06) / 0.1); k.m.setMatrixAt(i, m.makeTranslation(0.52 + 0.038 * out, cold || out > 0 ? y : -1, -0.34).multiply(new THREE.Matrix4().makeScale(Math.max(0.01, out), 1, 1))); }); k.m.instanceMatrix.needsUpdate = true; }
      const w = ramp(s, beat.top! - 0.1, 0.55); this.bar!.visible = cold || w > 0; this.bar!.scale.x = Math.max(0.001, w * 0.98);
    }
    if (this.bestMark) this.bestMark.visible = true;

    const n0 = beat.number ?? 0;
    this.spots = {};
    if (this.number) {
      const stand = (d: THREE.Mesh, i: number) => { const up = smooth((s - n0 - i * 0.09) / 0.75); d.position.y = cold ? 0 : (up - 1) * d.scale.y * 1.04; d.visible = cold || up > 0; };
      this.number.digits.forEach(stand); this.small?.digits.forEach((d, i) => stand(d, i + this.number!.digits.length));
      const p = this.number.group.position; this.spots.unit = { at: new V(p.x + this.number.wide + 0.045 + (this.small ? this.small.wide + 0.07 : 0), 0, p.z + 0.06), on: ramp(s, n0 + 0.55, 0.4) };
    }
    if ((this.bestMark || this.track) && this.best) this.spots.best = { at: this.high ? new V(-0.72, this.best / 100, -0.36) : new V(this.best / 100, 0.01, 0.37), on: this.high ? Math.max(ramp(s, 0.1, 0.5) - ramp(s, beat.rewind!, 0.3), ramp(s, n0 + 0.3, 0.4) - ramp(s, beat.close ?? Infinity, 0.4)) : ramp(s, 0.1, 0.5) };
    this.drawFix(s, cold);
  }

  private drawFix(s: number, cold: boolean) {
    const g = this.twin, b = this.plan.beat, go = this.change && b.fix !== undefined ? ramp(s, b.fix, 0.95) : 0;
    if (g) {
      g.group.visible = cold || go > 0; g.show.value = Math.min(1, go * 3);
      if (cold || go > 0) { const f = sample(this.frames, this.fixAt); g.feet.pose(go > 0 ? better(f, this.change!, go) : f, COLD); }
    }
    if (!this.change) { for (const o of this.arc?.all ?? []) o.visible = false; return; }
    const f = sample(this.frames, this.fixAt), best = better(f, this.change, 1), arm = this.change.metric === 'armSwing', p = this.pivot(f), left = p.z === joint(f, arm ? J.leftShoulder : J.leftKnee)[2];
    const key = `${this.fixAt} ${this.change.metric} ${this.change.is} ${this.change.want}`;
    const limb = (q: PoseFrame) => { const a = joint(q, arm ? (left ? J.leftShoulder : J.rightShoulder) : left ? J.leftKnee : J.rightKnee), e = joint(q, arm ? (left ? J.leftElbow : J.rightElbow) : left ? J.leftHip : J.rightHip); return Math.atan2(e[1] - a[1], e[0] - a[0]); };
    const from = limb(f); let turn = limb(best) - from; if (turn > Math.PI) turn -= 2 * Math.PI; if (turn < -Math.PI) turn += 2 * Math.PI;
    const R = arm ? 0.66 : 0.6, z = p.z + 0.13, on = (r: number, u: number) => new V(p.x + Math.cos(from + turn * u) * r, p.y + Math.sin(from + turn * u) * r, z);
    if (this.arc?.key !== key) {
      for (const o of this.arc?.all ?? []) o.removeFromParent();
      const deep = WHITE ? ORANGE : new THREE.Color(ORANGE.r, ORANGE.g * 0.62, ORANGE.b * 0.25), hot = this.keep(lit(deep, 2.0)), pale = this.keep(lit(deep, 0.6, 0.16)); pale.side = THREE.DoubleSide;
      const a = band(Array.from({ length: 81 }, (_, i) => on(R, i / 80)), () => 0.012, 0.012), side = () => { const l = band([0.05, 0.3, R + 0.05].map((r) => new V(r, 0, 0)), () => 0.007, 0.006); this.keep(l.g); const o = this.add(new THREE.Mesh(l.g, hot)); o.position.set(p.x, p.y, z); return o; };
      const at: number[] = [], tri: number[] = []; for (let i = 0; i <= 80; i++) { const o = on(R - 0.004, i / 80); at.push(p.x, p.y, z, o.x, o.y, z); if (i) tri.push(i * 2 - 2, i * 2 - 1, i * 2 + 1); }
      const g2 = solid(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3))); g2.setIndex(tri); g2.computeVertexNormals();
      this.keep(a.g); this.keep(g2);
      const mesh = this.add(new THREE.Mesh(a.g, hot)), fan = this.add(new THREE.Mesh(g2, pale)), was = side(), now = side();
      this.arc = { mesh, fan, was, now, all: [mesh, fan, was, now], key };
      for (const o of this.arc.all) o.renderOrder = 5; fan.renderOrder = 4;
    }
    const n = Math.round(go * 80), a = this.arc, out = smooth(go * 3);
    a.mesh.geometry.setDrawRange(0, cold ? Infinity : n * 72); a.fan.geometry.setDrawRange(0, cold ? Infinity : n * 3);
    for (const o of a.all) o.visible = cold || n > 0;
    a.was.rotation.z = from; a.now.rotation.z = from + turn * go; a.was.scale.x = a.now.scale.x = Math.max(0.01, out);
    // The angle is written past its arc, clear of the body. At the landing the number stands there, so it goes over the upper line.
    const now = from + turn * go, tip = (a: number, r: number, up: number) => new V(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r + up, z), over = this.change.metric === 'landAngle' && !!this.number;
    const side = tip(from + (turn * go) / 2, R + 0.05, 0); if (this.change.metric === 'extendAngle') side.x = Math.min(...[J.leftHip, J.rightHip, J.leftShoulder, J.rightShoulder].map((i) => joint(f, i)[0])) - 0.24;
    // Over the digits too, so the words never touch them.
    const above = tip(Math.sin(from) > Math.sin(now) ? from : now, R - 0.03, 0.075); if (this.number) above.y = Math.max(above.y, this.number.digits[0].scale.y + 0.13);
    this.spots.angle = { at: over ? above : side, on: Math.min(1, go * 2), value: Math.round(Math.abs(this.change.want - this.change.is) * go) };
    // "Example" stands by the part that is glass only: the head when the whole body moves, the hand when the arms do.
    const nose = joint(better(f, this.change, go), J.nose);
    this.spots.example = { at: arm ? tip(now, R - 0.05, 0.1) : this.change.metric === 'extendAngle' ? new V(nose[0] + 0.3, nose[1] - 0.16, nose[2]) : new V(nose[0] + 0.08, nose[1] + 0.03, nose[2]), on: ramp(s, b.fix ?? Infinity, 0.6) };
  }

  /** Where the labels go in the picture on screen now, in pixels of the stage. */
  words(): Partial<Record<WordName, Word>> {
    const c = this.c, out: Partial<Record<WordName, Word>> = {};
    if (!c) return out;
    c.camera.updateMatrixWorld();
    const w = c.host.clientWidth, h = c.host.clientHeight;
    for (const [name, p] of Object.entries(this.spots) as [WordName, { at: THREE.Vector3; on: number; value?: number }][]) {
      const v = p.at.clone().applyMatrix4(c.camera.matrixWorldInverse), far = -v.z, q = v.applyMatrix4(c.camera.projectionMatrix);
      out[name] = { x: ((q.x + 1) / 2) * w, y: ((1 - q.y) / 2) * h, s: h / 2 / Math.tan((c.camera.fov * Math.PI) / 360) / far, align: name === 'best' ? (this.high ? 'end' : 'middle') : name === 'angle' ? 'end' : name === 'example' && this.change?.metric === 'armSwing' ? 'middle' : 'start', on: far > 0 ? p.on : 0, value: p.value, text: name === 'angle' && this.change ? says(this.change, p.value!) : undefined };
    }
    return out;
  }
}
