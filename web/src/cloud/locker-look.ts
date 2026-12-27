import * as THREE from 'three';
import { setSortBounds } from './human';
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import rest from '../game/assets/athlete.json';
import { J, type PoseFrame } from '../types';
import { HEADS, SHOES, VISORS, type Avatar } from './avatar';

type Uniform = { value: unknown };
type Copies = { clone(): Copies; copy(v: unknown): unknown; equals(v: unknown): boolean };
const copies = (v: unknown): v is Copies => !!v && typeof (v as Copies).equals === 'function' && typeof (v as Copies).copy === 'function';
const keep = (v: unknown) => (copies(v) ? v.clone() : v), alike = (a: unknown, b: unknown) => a === b || (copies(a) && a.equals(b));
/** The values in our materials that a new look changes. The materials share them, so they are found by name. */
const VALUES = ['fColor', 'fFeel', 'fEdge', 'fEtch', 'fInlay', 'hair', 'style', 'hInk'];

interface Look { parts: Map<THREE.Object3D, { visible: boolean; layers: number; material: THREE.Material | null }>; colors: Map<THREE.Color, THREE.Color>; values: Map<Uniform, unknown> }

/**
 * Changes the athlete's look with a line of light instead of a switch. The same athlete is drawn twice in one picture:
 * under the line as it is now, over the line as it was. A change during a run adds a line, so it starts from what is on screen.
 */
export class Lines {
  /** The newest look first, then the ones it is replacing. */
  private looks: Look[] = [];
  private runs: { at: number; from: number; to: number; long: number; y: number }[] = [];
  private pass: { render: (...a: [THREE.WebGLRenderer, THREE.WebGLRenderTarget, THREE.WebGLRenderTarget, number, boolean]) => void };
  private plain: Lines['pass']['render'];

  /** `front` gives the height on the picture, 0 to 1, of a line at a height in the gym. */
  constructor(private body: THREE.Object3D, private renderer: THREE.WebGLRenderer, composer: EffectComposer, private front: (y: number) => number) {
    this.pass = composer.passes[0] as unknown as Lines['pass']; this.plain = this.pass.render;
    this.pass.render = (r, write, read, dt, mask) => {
      const draw = () => this.plain.call(this.pass, r, write, read, dt, mask);
      if (!this.runs.length) return draw();
      const w = read.width, h = read.height, shadows = r.shadowMap.autoUpdate; let low = 0;
      const test = read.scissorTest, rect = read.scissor.clone();
      try {
        read.scissorTest = true;
        this.looks.forEach((look, i) => {
          const high = i < this.runs.length ? Math.round(Math.min(1, Math.max(0, this.front(this.runs[i].y))) * h) : h;
          if (high <= low) return;
          put(look); read.scissor.set(0, low, w, high - low); draw(); low = high; r.shadowMap.autoUpdate = false;
        });
      } finally {
        r.shadowMap.autoUpdate = shadows; read.scissorTest = test; read.scissor.copy(rect); put(this.looks[0]);
      }
    };
  }
  /** Heights in the gym of the lines that run now, the newest first, and how far each one is, 0 to 1. */
  get lines() { return this.runs.map((r) => ({ y: r.y, u: r.at / r.long })); }

  /** Call it before each picture. A look that is different from the last one starts a line from `from` to `to`. True when one started. */
  step(dt: number, from: number, to: number, long = 0.7): boolean {
    for (const r of this.runs) { r.at += dt; const u = Math.min(1, r.at / r.long); r.y = r.from + (r.to - r.from) * (0.45 * u + 0.55 * u * u * (3 - 2 * u)); }
    const over = this.runs.findIndex((r) => r.at >= r.long); if (over >= 0) { this.runs.length = over; this.looks.length = over + 1; }
    const old = this.looks[0]; if (!old) { this.looks = [read(this.body, this.renderer)]; return false; }
    const kind = differs(old, this.body, this.renderer); if (!kind) return false;
    const next = read(this.body, this.renderer), last = this.runs[0];
    if (kind === 'small') { this.looks[0] = next; return false; }
    // Clicked twice at once: the line that has just left takes the newer look along.
    if (last && last.at < 0.09) { this.looks[0] = next; return false; }
    this.looks.unshift(next); this.runs.unshift({ at: 0, from, to, long, y: from });
    // At most two render passes, even if the player scrubs through many looks.
    if (this.runs.length > 1) { this.runs.length = 1; this.looks.length = 2; }
    return true;
  }
  /** Takes a change over at once, with no line. */
  skip() { this.runs = []; this.looks = []; }
  dispose() { if (this.looks[0]) put(this.looks[0]); this.pass.render = this.plain; }
}

/** The athlete's own parts, without the bones. */
function each(o: THREE.Object3D, does: (o: THREE.Object3D) => void) { for (const c of o.children) if (!(c as THREE.Bone).isBone) { does(c); each(c, does); } }
const materialOf = (o: THREE.Object3D) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).material as THREE.Material) : null);
const colorsOf = (m: THREE.Material) => { const { color, sheenColor } = m as THREE.MeshPhysicalMaterial; return color ? (sheenColor ? [color, sheenColor] : [color]) : []; };
function valuesOf(m: THREE.Material, r: THREE.WebGLRenderer): Uniform[] {
  const all = (r.properties.get(m) as { uniforms?: Record<string, Uniform> }).uniforms; return all ? VALUES.flatMap((n) => (all[n] ? [all[n]] : [])) : [];
}
function read(body: THREE.Object3D, r: THREE.WebGLRenderer): Look {
  const look: Look = { parts: new Map(), colors: new Map(), values: new Map() };
  each(body, (o) => {
    const material = materialOf(o); look.parts.set(o, { visible: o.visible, layers: o.layers.mask, material }); if (!material) return;
    for (const c of colorsOf(material)) if (!look.colors.has(c)) look.colors.set(c, c.clone());
    for (const u of valuesOf(material, r)) if (!look.values.has(u)) look.values.set(u, keep(u.value));
  });
  return look;
}
/** 'line' when a colour or the body is another one, 'small' when only something new turned up that was not known before. */
function differs(old: Look, body: THREE.Object3D, r: THREE.WebGLRenderer): 'line' | 'small' | null {
  let line = false, small = false;
  each(body, (o) => {
    const was = old.parts.get(o), material = materialOf(o); if (!was) { small = true; if (o.visible && o.layers.mask && !loose(o)) line = true; return; }
    if ((was.visible !== o.visible && !loose(o)) || was.layers !== o.layers.mask || was.material !== material) line = true;
    if (!material) return;
    for (const c of colorsOf(material)) { const w = old.colors.get(c); if (!w) small = true; else if (!w.equals(c)) line = true; }
    for (const u of valuesOf(material, r)) if (!old.values.has(u)) small = true; else if (!alike(old.values.get(u), u.value)) line = true;
  });
  return line ? 'line' : small ? 'small' : null;
}
function put(look: Look) {
  for (const [o, was] of look.parts) { if (!loose(o)) o.visible = was.visible; o.layers.mask = was.layers; if (was.material) (o as THREE.Mesh).material = was.material; }
  for (const [c, was] of look.colors) c.copy(was);
  for (const [u, was] of look.values) if (copies(u.value)) u.value.copy(was); else u.value = was;
}

// ---- Pieces that come off and snap on.

const KINDS = { visor: VISORS, head: HEADS, shoes: SHOES } as const;
type Kind = keyof typeof KINDS;
const KIND = Object.keys(KINDS) as Kind[];
/** Seconds until the new piece is on. The shoes wait for the jump. */
export const SNAP = { visor: 0.62, head: 0.6, shoes: 0.8 } as const;
const choiceOf = (o: THREE.Object3D): string => o.userData.only || o.name;
/** True for a visor, headgear or a shoe: these move by themselves, so a line of light does not switch them. */
export const loose = (o: THREE.Object3D) => KIND.some((k) => choiceOf(o) in KINDS[k]);

const unit = (x: number) => Math.min(1, Math.max(0, x));
/** From 1 to 0: comes in fast, waits a finger's width away, and is pulled on like a magnet. */
export const pull = (u: number) => { const near = 0.09; if (u >= 1) return 0; return u < 0.74 ? near + (1 - near) * (1 - unit(u / 0.74)) ** 3 : near * (1 - ((u - 0.74) / 0.26) ** 3); };

/** Where the head is and how high the feet are, in the athlete's own space. */
export interface Stand { head: THREE.Vector3; ahead: THREE.Vector3; up: number }

export class Pieces {
  private meshes: Record<Kind, THREE.Object3D[]>;
  private runs: Partial<Record<Kind, { off: string; on: string; t: number }>> = {};
  constructor(body: THREE.Object3D) { this.meshes = Object.fromEntries(KIND.map((k) => [k, body.children.filter((o) => choiceOf(o) in KINDS[k])])) as Record<Kind, THREE.Object3D[]>; }
  change(from: Avatar, to: Avatar) {
    for (const k of KIND) {
      if (from[k] === to[k]) continue;
      const run = this.runs[k];
      // The next one was not there yet, so it is simply another one that comes.
      if (run && run.t < SNAP[k] * 0.5) run.on = to[k]; else this.runs[k] = { off: from[k], on: to[k], t: 0 };
    }
    // What sits on the head makes room for a new visor.
    if (from.visor !== to.visor && !this.runs.head && to.head !== 'none') this.runs.head = { off: to.head, on: to.head, t: 0 };
  }
  /** Moves the pieces. Gives the kinds that snapped on just now. */
  step(dt: number, s: Stand): Kind[] {
    const done: Kind[] = [];
    for (const k of KIND) {
      const run = this.runs[k]; if (!run) continue;
      run.t += dt; const over = run.t >= SNAP[k]; if (over) { done.push(k); delete this.runs[k]; }
      const out = unit((run.t - (k === 'shoes' ? 0.3 : 0)) / 0.3), wait = k === 'shoes' ? 0.36 : 0.16, come = unit((run.t - wait) / (SNAP[k] - wait));
      for (const m of this.meshes[k]) {
        const c = choiceOf(m), same = run.on === run.off, coming = c === run.on && (!same || run.t > 0.3 || over), going = !coming && c === run.off;
        m.visible = coming ? over || run.t > wait : going && out < 1;
        if (over || !(coming || going)) lay(m, s.head, zero, 0, 0, 1); else if (coming) this.place(k, m, pull(come), 1, s); else this.place(k, m, out * out, -1, s);
      }
    }
    return done;
  }
  /** `far` is 0 on the body and 1 away from it. `way` is 1 for the one that comes and -1 for the one that goes. */
  private place(k: Kind, m: THREE.Object3D, far: number, way: number, s: Stand) {
    const size = Math.min(1, (1 - far) * 5);
    if (k === 'shoes') { // They stay on the platform while he is in the air: the old pair runs off ahead, the new one comes from behind.
      lay(m, to.set(0, 0, 0), by.set(-way * far * 0.95, -s.up, 0), 0, 0, size); return;
    }
    const side = across.crossVectors(s.ahead, UP).normalize();
    if (k === 'head') by.copy(UP).multiplyScalar(0.62 * far).addScaledVector(side, way * 0.12 * far); else by.copy(side).multiplyScalar(way * 0.62 * far).addScaledVector(s.ahead, 0.34 * far).addScaledVector(UP, (way > 0 ? 0.1 : 0.22) * far);
    lay(m, s.head, by, k === 'head' ? way * 0.5 * far : way * 1.1 * far, k === 'head' ? 0.35 * far : -0.25 * far, size);
  }
  /** Everything back on the body. */
  stop(a: Avatar) { for (const k of KIND) for (const m of this.meshes[k]) { lay(m, zero, zero, 0, 0, 1); m.visible = choiceOf(m) === a[k]; } this.runs = {}; }
}
const UP = new THREE.Vector3(0, 1, 0), zero = new THREE.Vector3(), by = new THREE.Vector3(), to = new THREE.Vector3(), across = new THREE.Vector3(), turn = new THREE.Euler();
/** Moves a piece by `by`, turned and sized about `at`. */
function lay(m: THREE.Object3D, at: THREE.Vector3, by: THREE.Vector3, yaw: number, tilt: number, size: number) {
  m.quaternion.setFromEuler(turn.set(0, yaw, tilt)); m.scale.setScalar(Math.max(size, 1e-3));
  m.position.copy(at).multiplyScalar(-Math.max(size, 1e-3)).applyQuaternion(m.quaternion).add(at).add(by);
}

// ---- Another build: the body swells or slims, instead of jumping to its new shape.

const LONG = 0.6;
/** Goes a little too far and settles, like a muscle. */
const settle = (u: number) => { const k = 1.4, x = u - 1; return 1 + (k + 1) * x * x * x + k * x * x; };
export class Morph {
  private parts: { g: THREE.BufferGeometry; from: Float32Array[]; to: Float32Array[]; build: string }[] = [];
  private t = LONG; private own: THREE.Mesh[];
  constructor(body: THREE.Object3D) { this.own = body.children.filter((o) => typeof o.userData.only === 'string') as THREE.Mesh[]; this.read(); }
  private read() {
    const all = new Set(this.own.map((o) => o.geometry)); this.t = LONG;
    this.parts = [...all].map((g) => { const now = of(g).map((a) => (a.array as Float32Array).slice()); return { g, from: now, to: now.map((a) => a.slice()), build: g.userData.build }; });
  }
  step(dt: number) {
    // The body can get finer meshes while it is on show.
    if (this.own.some((o) => !this.parts.some((p) => p.g === o.geometry))) this.read();
    if (this.parts.some((p) => p.g.userData.build !== p.build)) {
      const was = settle(this.t / LONG);
      for (const p of this.parts) of(p.g).forEach((a, k) => { const from = p.from[k], to = p.to[k], next = a.array; for (let i = 0; i < from.length; i++) { from[i] += (to[i] - from[i]) * was; to[i] = next[i]; } p.build = p.g.userData.build; });
      this.t = 0;
    }
    if (this.t >= LONG) return;
    this.t = Math.min(LONG, this.t + dt); const e = settle(this.t / LONG);
    for (const p of this.parts) of(p.g).forEach((a, k) => { const from = p.from[k], to = p.to[k], now = a.array; for (let i = 0; i < from.length; i++) now[i] = from[i] + (to[i] - from[i]) * e; a.needsUpdate = true; });
  }
  stop() { if (this.t < LONG) this.step(LONG); }
}
const of = (g: THREE.BufferGeometry) => [g.getAttribute('position'), g.getAttribute('normal')] as THREE.BufferAttribute[];

// ---- Touching the athlete: which part is under the pointer, and a light along its edge.

/** What to light for a part of the machine: a mesh by its finish, and on which bones. Null is every bone. */
const LIT: Partial<Record<keyof Avatar, [finish: string[], bones: string[] | null][]>> = {
  shell: [[['shell'], null]], base: [[['joint', 'black'], null]], number: [[['shell'], ['spine']]], build: [[['shell'], ['upperArm', 'foreArm', 'thigh', 'shin']]], accent: [[['shell', 'joint', 'black'], ['hand']], [['accent', 'knit'], null]],
};
/** And of the human, by the names of his meshes. */
const WORN: Partial<Record<keyof Avatar, string[]>> = { skin: ['skin'], hair: ['hair'], hairColor: ['hair'], jersey: ['jersey', 'shorts'], number: ['jersey'], accent: ['accent', 'lining'], base: ['upper', 'overlay', 'midsole', 'outsole'] };
const BONES = rest.bones.map((b) => b.name.split('.')[0]);

/** The edge of the chosen part glows. It draws the same meshes once more, and only while something is lit. */
export class Edge {
  readonly group = new THREE.Group();
  private on = { power: { value: 0 }, color: { value: new THREE.Color('#fff') } };
  private copies: { of: THREE.SkinnedMesh; mesh: THREE.SkinnedMesh; zone: Float32Array }[] = [];
  private part: keyof Avatar | null = null; private to = 0;
  constructor(private body: THREE.Object3D) { this.group.matrixAutoUpdate = false; this.group.visible = false; }
  /** Lights a part, or with null lets the light go out. */
  show(part: keyof Avatar | null, power = 1) { this.to = part ? power : 0; if (part) this.part = part; }
  step(dt: number, color: THREE.Color, human: boolean, part: keyof Avatar | null = this.part) {
    const p = this.on.power; p.value += (this.to - p.value) * (1 - Math.exp(-dt * (this.to > p.value ? 18 : 7)));
    this.group.visible = p.value > 0.01 && !!part; if (!this.group.visible) return;
    this.on.color.value.copy(color).lerp(WHITE, 0.35); this.body.updateMatrixWorld(); this.group.matrix.copy(this.body.matrixWorld); this.group.matrixWorldNeedsUpdate = true;
    const kind = KIND.find((k) => k === part), light = (o: THREE.SkinnedMesh): string[] | null | false => {
      if (human) return !!WORN[part!]?.includes(o.name) && null;
      if (kind || part === 'light') return choiceOf(o) in KINDS[kind ?? 'visor'] && null;
      const f = (o.material as THREE.Material).customProgramCacheKey().split(/[-+]/)[1]; for (const [is, bones] of LIT[part!] ?? []) if (is.includes(f) && !(part !== 'accent' && loose(o))) return bones;
      return false;
    };
    let n = 0;
    each(this.body, (x) => {
      const o = x as THREE.SkinnedMesh; if (!o.isSkinnedMesh || !o.visible || !o.layers.mask || !o.parent!.visible) return;
      const bones = light(o); if (bones === false) return;
      const c = (this.copies[n++] ??= this.copy(o)); if (c.of !== o || c.mesh.geometry !== o.geometry) { c.of = o; c.mesh.geometry = o.geometry; c.mesh.skeleton = o.skeleton; c.mesh.boundingSphere = null; setSortBounds(c.mesh); }
      c.zone.set(BONES.map((b) => (bones === null || bones.includes(b) ? 1 : 0))); (c.mesh.material as THREE.ShaderMaterial).uniforms.all.value = bones === null ? 1 : 0; c.mesh.visible = true;
    });
    for (let i = n; i < this.copies.length; i++) this.copies[i].mesh.visible = false;
  }
  private copy(of: THREE.SkinnedMesh) {
    const zone = new Float32Array(BONES.length), mesh = new THREE.SkinnedMesh(of.geometry, new THREE.ShaderMaterial({
      uniforms: { ...this.on, zone: { value: zone }, all: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6,
      vertexShader: `#include <common>\n#include <skinning_pars_vertex>\nuniform float zone[${BONES.length}], all; varying float vIn; varying vec3 vOut, vSee;
        float zoneOf(float i) { return zone[int(min(i, ${BONES.length - 1}.))]; }
        void main() {\n#include <beginnormal_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <defaultnormal_vertex>\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <project_vertex>
        vIn = max(all, dot(skinWeight, vec4(zoneOf(skinIndex.x), zoneOf(skinIndex.y), zoneOf(skinIndex.z), zoneOf(skinIndex.w)))); vOut = transformedNormal; vSee = -mvPosition.xyz; }`,
      fragmentShader: 'uniform vec3 color; uniform float power; varying float vIn; varying vec3 vOut, vSee; void main() { float e = 1. - abs(dot(normalize(vOut), normalize(vSee))); gl_FragColor = vec4(color * power * smoothstep(.35, .65, vIn) * (.012 + .07 * e * e + 2.6 * pow(e, 4.5)), 1.); }',
    }));
    mesh.bindMode = THREE.DetachedBindMode; mesh.bind(of.skeleton, new THREE.Matrix4()); mesh.frustumCulled = false; setSortBounds(mesh); mesh.renderOrder = 2; this.group.add(mesh);
    return { of, mesh, zone };
  }
  dispose() { for (const { mesh } of this.copies) (mesh.material as THREE.Material).dispose(); }
}
const WHITE = new THREE.Color('#fff');

const J2 = (a: number, b = a) => [a, b] as const;
/** The body as a few thick lines: the joints at both ends, how thick, and what they stand for on the machine and on the human. */
const LIMBS: [readonly [number, number], readonly [number, number], number, keyof Avatar, keyof Avatar][] = (['left', 'right'] as const).flatMap((s) => {
  const j = (n: 'Shoulder' | 'Elbow' | 'Wrist' | 'Index' | 'Hip' | 'Knee' | 'Ankle' | 'Heel' | 'Foot') => J[`${s}${n}` as keyof typeof J];
  return [[J2(j('Shoulder')), J2(j('Elbow')), 0.062, 'build', 'skin'], [J2(j('Elbow')), J2(j('Wrist')), 0.05, 'shell', 'skin'], [J2(j('Wrist')), J2(j('Index')), 0.055, 'accent', 'skin'], [J2(j('Elbow')), J2(j('Elbow')), 0.055, 'base', 'skin'],
    [J2(j('Hip')), J2(j('Knee')), 0.09, 'shell', 'jersey'], [J2(j('Knee')), J2(j('Ankle')), 0.062, 'shell', 'skin'], [J2(j('Knee')), J2(j('Knee')), 0.068, 'base', 'skin'], [J2(j('Heel')), J2(j('Foot')), 0.065, 'shoes', 'base']] as (typeof LIMBS)[number][];
});
/** The part of the athlete a line of sight goes through, nearest first. `ray` is in the athlete's own space. */
export function touched(ray: THREE.Ray, f: PoseFrame, human: boolean): keyof Avatar | null {
  const at = ([a, b]: readonly [number, number]) => new THREE.Vector3(...([0, 1, 2].map((k) => (f.joints[a * 3 + k] + f.joints[b * 3 + k]) / 2) as [number, number, number]));
  let best: keyof Avatar | null = null, near = Infinity; const on = new THREE.Vector3(), mid = new THREE.Vector3();
  const hit = (a: THREE.Vector3, b: THREE.Vector3, r: number, part: (h: THREE.Vector3) => keyof Avatar) => {
    const d = Math.sqrt(ray.distanceSqToSegment(a, b, on, mid)); if (d > r) return;
    const t = on.distanceTo(ray.origin) - Math.sqrt(r * r - d * d); if (t < near) { near = t; best = part(on); }
  };
  for (const [a, b, r, machine, man] of LIMBS) hit(at(a), at(b), r, () => (human ? man : machine));
  const hips = at([J.leftHip, J.rightHip]), chest = at([J.leftShoulder, J.rightShoulder]), ears = at([J.leftEar, J.rightEar]), belly = hips.clone().lerp(chest, 0.32);
  hit(hips, chest.clone().lerp(belly, 0.15), 0.15, (h) => (h.y > belly.y ? 'number' : human ? 'jersey' : h.y > hips.y + 0.04 ? 'base' : 'shell'));
  hit(ears.clone().setY(ears.y - 0.02), ears.clone().setY(ears.y + 0.06), 0.125, (h) => (h.y > ears.y + 0.085 ? (human ? 'hair' : 'head') : human ? 'skin' : 'visor'));
  return best;
}

/** Tells the panel what was touched on the body, and the body what the pointer is over in the panel. */
export const link = Object.assign(new EventTarget(), {
  /** True once the human is loaded and can be chosen. */
  human: false, failed: false,
  /** A still picture of the athlete, while the locker is on show. */
  picture: null as (() => Promise<Blob | null>) | null,
});
export const tell = (kind: 'touch' | 'over', part: keyof Avatar | null) => link.dispatchEvent(new CustomEvent(kind, { detail: part }));
/** Ends the choosing: he turns to the camera and the light rises. With false he goes back to it. */
export const finish = (on: boolean) => link.dispatchEvent(new CustomEvent('finish', { detail: on }));
/** Puts on a whole look from outside, for example one that was said out loud. The panel and the body follow. */
export const putOn = (a: Avatar) => link.dispatchEvent(new CustomEvent('look', { detail: a }));
export const canBeHuman = (yes: boolean, failed = false) => {
  if (link.human === yes && link.failed === failed) return;
  link.human = yes; link.failed = failed; link.dispatchEvent(new Event('human'));
};
