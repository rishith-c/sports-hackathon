import * as THREE from 'three';
import type { BodyView } from './contract';
import type { Heat } from './stage';
import { J, sideJoints, type PoseFrame, type Side } from './types';

const LOW = new THREE.Color('#ff9a1f'), HIGH = new THREE.Color('#ff1450');

/** Glow colour for 0 to 1. Values above 1 per channel are what the bloom pass picks up. */
export function glow(h: number, out = new THREE.Color()) {
  return out.copy(LOW).lerp(HIGH, Math.min(1, h)).multiplyScalar(h * 2.4);
}

/** A rounded trunk: narrow at the waist, wide at the shoulders. One unit tall, one unit half-width. */
export function torsoCurve() {
  const outline: [number, number][] = [[0, -0.16], [0.42, -0.14], [0.66, -0.06], [0.7, 0.06], [0.62, 0.28], [0.68, 0.5], [0.9, 0.78], [0.98, 0.94], [0.86, 1.04], [0.45, 1.09], [0, 1.1]];
  return new THREE.SplineCurve(outline.map(([x, y]) => new THREE.Vector2(x, y)));
}

type Part = keyof Heat | null;
const PARTS = ['knee', 'hip', 'elbow', 'hand'] as const satisfies readonly (keyof Heat)[];

/** One rigid piece of the body. Its points are stored relative to it and move with it. */
interface Piece {
  kind: 'limb' | 'ball' | 'hand' | 'torso' | 'neck' | 'head';
  a: number;
  b: number;
  /** Radius at each end, in metres. */
  ra: number;
  rb: number;
  part: Part;
  /** Rough skin area, which decides how many points it gets. */
  area: number;
  at: THREE.Vector3;
  x: THREE.Vector3;
  y: THREE.Vector3;
  z: THREE.Vector3;
  size: THREE.Vector3;
}

/** Seconds for the particles to follow a change in form. */
const SETTLE = 0.28;
/** Metres the loosest particle travels when form is 0. */
const REACH = 0.62;
/** Seconds the loosest particle trails behind the body when form is 0. */
const TRAIL = 0.4;
/** Direction of the key light in stage.ts, so the particles shade like the solid body. */
const LIGHT = new THREE.Vector3(2.5, 4, 3).normalize();

const VERTEX = `
attribute vec3 tint;
attribute float grain;
uniform float scale;
varying vec3 vTint;
#include <fog_pars_vertex>
void main() {
  vTint = tint;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = max(1.5, grain * scale * projectionMatrix[1][1] / -mvPosition.z);
  #include <fog_vertex>
}`;

const FRAGMENT = `
varying vec3 vTint;
#include <fog_pars_fragment>
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  float soft = fwidth(r);
  float alpha = 1.0 - smoothstep(1.0 - soft, 1.0, r);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(vTint * (1.0 - 0.28 * r * r), alpha);
  #include <fog_fragment>
}`;

/** Repeatable randomness, so the same body is built every time. */
function random(seed: number) {
  let s = seed;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}

/**
 * The player as a cloud of points, in one draw call.
 * Good form holds the points on the body. Poor form lets them drift off it and trail behind.
 */
export class ParticleBody implements BodyView {
  readonly group = new THREE.Group();
  private pieces: Piece[] = [];
  private pieceOf: Uint8Array;
  /** Per point: place on its piece, and the direction its skin faces there. */
  private local: Float32Array;
  private normal: Float32Array;
  /** Per point: where it drifts, how it sways, how far it goes and how much it trails. */
  private drift: Float32Array;
  private sway: Float32Array;
  private far: Float32Array;
  private phase: Float32Array;
  private position: THREE.BufferAttribute;
  private tint: THREE.BufferAttribute;
  private material: THREE.ShaderMaterial;
  private skin: THREE.Color;
  /** The last joints that made sense. A joint the camera lost stays where it was. */
  private joints = new Float32Array(99);
  private target = 1;
  private loose = 0;
  private last = -Infinity;
  private seconds = 0;
  private hot = new Float32Array((PARTS.length + 1) * 4);
  private v = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), chest: new THREE.Vector3(), pelvis: new THREE.Vector3() };
  private color = new THREE.Color();

  constructor(side: Side, color = '#eef2ff', count = 26000, private now: () => number = () => performance.now()) {
    this.skin = new THREE.Color(color);
    this.build(side);

    this.pieceOf = new Uint8Array(count);
    this.local = new Float32Array(count * 3);
    this.normal = new Float32Array(count * 3);
    this.drift = new Float32Array(count * 3);
    this.sway = new Float32Array(count * 3);
    this.far = new Float32Array(count);
    this.phase = new Float32Array(count);
    const grain = new Float32Array(count);
    this.scatter(count, grain);

    const g = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.position);
    g.setAttribute('tint', this.tint);
    g.setAttribute('grain', new THREE.BufferAttribute(grain, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, fog: true, alphaToCoverage: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { scale: { value: 450 } }]),
    });
    const points = new THREE.Points(g, this.material);
    points.frustumCulled = false;
    const size = new THREE.Vector2();
    // Half the picture height in real pixels turns metres into point size, whatever the window or screen.
    points.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      this.material.uniforms.scale.value = (target ? target.height : renderer.getDrawingBufferSize(size).y) / 2;
    };
    this.group.add(points);
  }

  /** How tightly the points hold right now, 0 to 1. It eases toward the last `setForm`. */
  get form() { return 1 - this.loose; }

  setForm(form: number) {
    if (Number.isFinite(form)) this.target = Math.min(1, Math.max(0, form));
  }

  dispose() {
    (this.group.children[0] as THREE.Points).geometry.dispose();
    this.material.dispose();
  }

  pose(f: PoseFrame, heat: Heat) {
    for (let i = 0; i < 99; i++) if (Number.isFinite(f.joints[i])) this.joints[i] = f.joints[i];
    const now = this.now(), gap = (now - this.last) / 1000;
    this.last = now;
    // After a pause, or the first time, start on the body and do not fly in from the old place.
    const fresh = !(gap < 0.5), dt = fresh ? 0 : Math.max(0, gap);
    this.seconds += dt;
    this.loose += (1 - this.target - this.loose) * (1 - Math.exp(-dt / SETTLE));
    this.placePieces();
    this.heatUp(heat);
    this.movePoints(dt, fresh);
  }

  private build(side: Side) {
    const add = (kind: Piece['kind'], a: number, b: number, ra: number, rb: number, part: Part, area: number) => this.pieces.push({
      kind, a, b, ra, rb, part, area,
      at: new THREE.Vector3(), x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1), size: new THREE.Vector3(1, 1, 1),
    });
    const limb = (a: number, b: number, ra: number, rb: number, length: number, part: Part) => add('limb', a, b, ra, rb, part, Math.PI * (ra + rb) * length);
    const ball = (at: number, r: number, part: Part) => add('ball', at, at, r, r, part, 4 * Math.PI * r * r * 0.5);

    for (const s of ['left', 'right'] as const) {
      const j = sideJoints(s), arm: Part = s === side ? 'elbow' : null;
      const heel = s === 'left' ? J.leftHeel : J.rightHeel, foot = s === 'left' ? J.leftFoot : J.rightFoot;
      limb(j.hip, j.knee, 0.088, 0.058, 0.43, 'knee');
      limb(j.knee, j.ankle, 0.058, 0.036, 0.42, 'knee');
      ball(j.hip, 0.088, 'knee'); ball(j.knee, 0.058, 'knee'); ball(j.ankle, 0.036, null);
      limb(heel, foot, 0.036, 0.03, 0.2, null); limb(j.ankle, heel, 0.036, 0.036, 0.07, null);
      ball(heel, 0.036, null); ball(foot, 0.03, null);
      limb(j.shoulder, j.elbow, 0.052, 0.04, 0.29, arm);
      limb(j.elbow, j.wrist, 0.04, 0.027, 0.26, arm);
      ball(j.shoulder, 0.058, arm); ball(j.elbow, 0.04, arm); ball(j.wrist, 0.028, arm);
      add('hand', j.wrist, j.index, 1, 1, s === side ? 'hand' : null, 0.034);
    }
    add('torso', J.leftHip, J.leftShoulder, 1, 1, 'hip', 0.62);
    add('neck', J.leftShoulder, J.leftEar, 0.052, 0.045, null, 0.045);
    add('head', J.leftEar, J.rightEar, 1, 1, null, 0.15);
  }

  /** Spreads the points over the pieces by area, mostly near the skin with some depth behind it. */
  private scatter(count: number, grain: Float32Array) {
    const r = random(20261227), total = this.pieces.reduce((a, p) => a + p.area, 0);
    const outline = torsoCurve().getPoints(120), n = new THREE.Vector3(), d = new THREE.Vector3();
    let piece = 0, filled = this.pieces[0].area;
    for (let i = 0; i < count; i++) {
      while (((i + 0.5) / count) * total > filled && piece < this.pieces.length - 1) filled += this.pieces[++piece].area;
      const p = this.pieces[piece], turn = r() * Math.PI * 2, depth = 1 - 0.3 * r() ** 2;
      this.pieceOf[i] = piece;
      let x: number, y: number, z: number;
      if (p.kind === 'limb' || p.kind === 'neck') {
        const u = r(), radius = (p.ra + (p.rb - p.ra) * u) * depth;
        n.set(Math.cos(turn), 0, Math.sin(turn));
        x = n.x * radius; y = u; z = n.z * radius;
      } else if (p.kind === 'torso') {
        // Along the outline, wide parts get more points, so the density stays even.
        let k = 0;
        do k = Math.floor(r() * 120); while (r() > outline[k].x);
        const w = Math.max(0, outline[k].x) * depth, up = outline[k].y + (outline[k + 1].y - outline[k].y) * r();
        n.set(Math.cos(turn), up > 1 ? 0.8 : up < -0.05 ? -0.6 : 0, Math.sin(turn)).normalize();
        x = Math.cos(turn) * w; y = up; z = Math.sin(turn) * w;
      } else {
        const up = r() * 2 - 1, ring = Math.sqrt(1 - up * up);
        n.set(Math.cos(turn) * ring, up, Math.sin(turn) * ring);
        x = n.x * depth; y = n.y * depth; z = n.z * depth;
      }
      this.local.set([x, y, z], i * 3);
      this.normal.set([n.x, n.y, n.z], i * 3);

      const lift = r() * 2 - 1, ring = Math.sqrt(1 - lift * lift), a = r() * Math.PI * 2;
      d.set(Math.cos(a) * ring, lift + 0.35, Math.sin(a) * ring).normalize();
      this.drift.set([d.x, d.y, d.z], i * 3);
      d.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      this.sway.set([d.x, d.y, d.z], i * 3);
      // Most points stay close enough to read as a person, and a few go a long way.
      this.far[i] = 0.06 + 0.94 * r() ** 2.6;
      this.phase[i] = r() * Math.PI * 2;
      grain[i] = 0.0065 + 0.005 * r();
    }
  }

  private joint(i: number, out: THREE.Vector3) { return out.fromArray(this.joints, i * 3); }

  /**
   * Points a piece along `dir`, turning it as little as possible from the last frame.
   * Working the turn out from scratch would make the points spin around a limb that hangs straight down.
   */
  private turnTo(p: Piece, dir: THREE.Vector3): number {
    const length = dir.length();
    if (length > 1e-5) p.y.copy(dir).divideScalar(length);
    p.x.addScaledVector(p.y, -p.x.dot(p.y));
    if (p.x.lengthSq() < 1e-6) {
      p.x.set(1, 0, 0);
      if (Math.abs(p.y.x) > 0.9) p.x.set(0, 0, 1);
      p.x.addScaledVector(p.y, -p.x.dot(p.y));
    }
    p.x.normalize();
    p.z.crossVectors(p.x, p.y);
    return length;
  }

  private placePieces() {
    const { a, b, c, d, chest, pelvis } = this.v;
    chest.copy(this.joint(J.leftShoulder, a)).add(this.joint(J.rightShoulder, b)).multiplyScalar(0.5);
    pelvis.copy(this.joint(J.leftHip, c)).add(this.joint(J.rightHip, d)).multiplyScalar(0.5);
    const torso = this.pieces[this.pieces.length - 3], neck = this.pieces[this.pieces.length - 2], head = this.pieces[this.pieces.length - 1];

    // The trunk faces where the shoulders face, so its sideways axis comes from them.
    const width = a.sub(b).length();
    if (width > 1e-4) torso.x.copy(a).divideScalar(width);
    torso.at.copy(pelvis);
    const tall = this.turnTo(torso, c.copy(chest).sub(pelvis));
    torso.size.set(Math.max(0.15, width / 2), tall, 0.105);

    this.joint(J.leftEar, a).add(this.joint(J.rightEar, b)).multiplyScalar(0.5);
    neck.at.copy(chest);
    neck.size.set(1, this.turnTo(neck, b.copy(a).sub(chest)), 1);
    head.at.copy(a);
    head.at.y += 0.02;
    head.x.copy(torso.x); head.y.copy(torso.y); head.z.copy(torso.z);
    head.size.set(0.082, 0.112, 0.096);

    for (const p of this.pieces) {
      if (p.kind === 'limb') {
        this.joint(p.a, p.at);
        p.size.y = this.turnTo(p, this.joint(p.b, a).sub(p.at));
      } else if (p.kind === 'ball') {
        this.joint(p.a, p.at);
        p.size.setScalar(p.ra);
      } else if (p.kind === 'hand') {
        this.joint(p.a, p.at);
        this.turnTo(p, this.joint(p.b, a).sub(p.at));
        p.at.addScaledVector(p.y, 0.085);
        p.size.set(0.042, 0.095, 0.026);
      }
    }
  }

  /** Glow colour and remaining skin brightness for each part, worked out once and shared by its points. */
  private heatUp(heat: Heat) {
    PARTS.forEach((part, k) => {
      const h = Math.min(1, Math.max(0, heat[part] || 0));
      glow(h, this.color);
      this.hot.set([this.color.r, this.color.g, this.color.b, 1 - 0.75 * h], k * 4);
    });
    this.hot.set([0, 0, 0, 1], PARTS.length * 4);
  }

  private movePoints(dt: number, fresh: boolean) {
    const { local, normal, drift, sway, far, phase, pieceOf, pieces, hot, loose, seconds } = this;
    const out = this.position.array as Float32Array, tint = this.tint.array as Float32Array;
    const { r, g, b } = this.skin;
    let p = pieces[0], h = 0, current = -1;
    for (let i = 0, k = 0; i < pieceOf.length; i++, k += 3) {
      if (pieceOf[i] !== current) {
        current = pieceOf[i];
        p = pieces[current];
        h = (p.part ? PARTS.indexOf(p.part) : PARTS.length) * 4;
      }
      const lx = local[k] * p.size.x, ly = local[k + 1] * p.size.y, lz = local[k + 2] * p.size.z;
      const away = loose * far[i] * REACH, wave = Math.sin(seconds * 1.7 + phase[i]) * 0.45;
      const x = p.at.x + p.x.x * lx + p.y.x * ly + p.z.x * lz + away * (drift[k] + sway[k] * wave);
      const y = p.at.y + p.x.y * lx + p.y.y * ly + p.z.y * lz + away * (drift[k + 1] + sway[k + 1] * wave);
      const z = p.at.z + p.x.z * lx + p.y.z * ly + p.z.z * lz + away * (drift[k + 2] + sway[k + 2] * wave);
      // Loose points lag behind the body. Held points have no lag at all.
      const lag = loose * far[i] * TRAIL, follow = fresh || lag < 1e-4 ? 1 : dt / (dt + lag);
      out[k] += (x - out[k]) * follow;
      out[k + 1] = Math.max(0.006, out[k + 1] + (y - out[k + 1]) * follow);
      out[k + 2] += (z - out[k + 2]) * follow;

      const nx = normal[k], ny = normal[k + 1], nz = normal[k + 2];
      const lit = (p.x.x * nx + p.y.x * ny + p.z.x * nz) * LIGHT.x + (p.x.y * nx + p.y.y * ny + p.z.y * nz) * LIGHT.y + (p.x.z * nx + p.y.z * ny + p.z.z * nz) * LIGHT.z;
      const shade = (0.56 + 0.42 * lit) * hot[h + 3];
      tint[k] = r * shade + hot[h];
      tint[k + 1] = g * shade + hot[h + 1];
      tint[k + 2] = b * shade + hot[h + 2];
    }
    this.position.needsUpdate = true;
    this.tint.needsUpdate = true;
  }
}
