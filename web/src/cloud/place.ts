import * as THREE from 'three';
import type { JumpClip } from '../contract';
import { J, type PoseFrame } from '../types';
import { move } from './moves';
import type { Cast, Shot, View } from './scene';
import { type Cloud, type Splat, unfilm } from './splat';

/**
 * The player's own room or field, made from one photo, with their athlete jumping in it. The athlete stays at the middle of
 * our stage, on its floor, and the photo's 3D scene is moved around them: floor to floor, upright, in metres.
 */

const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
const clamp = THREE.MathUtils.clamp;
const linear = (byte: number) => { const u = byte / 255; return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4; };

// --- Finding the floor -----------------------------------------------------------------------------------------------

/** A floor in the photo's own space: every point p on it has up.dot(p) = -eye. */
export interface Floor { up: THREE.Vector3; eye: number; /** false: none was found, so the camera is taken to be level. */ sure: boolean }

/**
 * How high a phone on a stand or a laptop on a table is, in metres. One photo cannot really tell how big a place is: SHARP
 * was two times off with our own gym. So its guess and this one meet half way, unless the page knows the true height.
 */
const EYE = { usual: 1.15, low: 0.45, high: 2.2 };
/** What a person needs above the floor: their height, and some air to jump. */
const TALL = 2.25;

/**
 * The lowest big flat thing under the camera. Tries many planes through three dots each: dots on the plane count for it, and
 * dots under it count against it, because nothing is seen through a floor. That is how a table loses to the floor.
 */
export function findFloor(cloud: Cloud): Floor {
  let seed = 5;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pts: number[] = [], step = Math.max(1, Math.floor(cloud.count / 40000));
  for (let i = 0; i < cloud.count; i += step) {
    const x = cloud.xyz[i * 3], y = cloud.xyz[i * 3 + 1], z = cloud.xyz[i * 3 + 2], d = Math.hypot(x, y, z);
    // A little above the camera's own level is let in, for a photo that was tipped up or down.
    if (cloud.rgba[i * 4 + 3] > 120 && y > -0.1 * z && z > 0.3 && d < 14) pts.push(x, y, z, Math.min(d, 6) ** 2, 0.015 + 0.006 * d);
  }
  const n = pts.length / 5, few = Math.max(1, Math.floor(n / 3000));
  const score = (a: number, b: number, c: number, every: number) => {
    // The plane is y = a x + b z + c.
    let on = 0, all = 0; const k = 1 / Math.sqrt(1 + a * a + b * b);
    for (let i = 0; i < n; i += every) { const o = i * 5, w = pts[o + 3], t = pts[o + 4], under = (pts[o + 1] - a * pts[o] - b * pts[o + 2] - c) * k; all += w; if (Math.abs(under) < t) on += w; else if (under > 3 * t) on -= 1.5 * w; }
    return on / (all || 1);
  };
  let best = { a: 0, b: 0, c: 0, s: 0.03 }, found = false;
  const at = (i: number) => [pts[i * 5], pts[i * 5 + 1], pts[i * 5 + 2]];
  for (let k = 0; k < 2500 && n > 200; k++) {
    const [p, q, r] = [0, 0, 0].map(() => at(Math.floor(rnd() * n)));
    const ux = q[0] - p[0], uz = q[2] - p[2], vx = r[0] - p[0], vz = r[2] - p[2], det = ux * vz - uz * vx;
    if (Math.abs(det) < 0.02) continue;
    const uy = q[1] - p[1], vy = r[1] - p[1], a = (uy * vz - uz * vy) / det, b = (ux * vy - uy * vx) / det;
    // Nobody films with the camera tipped more than about 35 degrees.
    if (a * a + b * b > 0.5) continue;
    const c = p[1] - a * p[0] - b * p[2], s = c > 0.1 ? score(a, b, c, few) : 0;
    if (s > best.s) { best = { a, b, c, s }; found = true; }
  }
  // Then the best plane is laid through all the dots that lie on it.
  for (let turn = 0; found && turn < 4; turn++) {
    const m = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0), e = m.elements, v = new THREE.Vector3();
    for (let i = 0; i < n; i++) { const [x, y, z] = at(i), w = pts[i * 5 + 3]; if (Math.abs(y - best.a * x - best.b * z - best.c) > pts[i * 5 + 4]) continue; const g = [x, z, 1]; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) e[c * 3 + r] += w * g[r] * g[c]; v.setComponent(r, v.getComponent(r) + w * g[r] * y); } }
    if (Math.abs(m.determinant()) < 1e-9) break;
    v.applyMatrix3(m.invert()); best = { a: v.x, b: v.y, c: v.z, s: best.s };
  }
  if (!found || best.c < 0.1) {
    const low = Array.from({ length: n }, (_, i) => pts[i * 5 + 1]).sort((a, b) => a - b);
    return { up: new THREE.Vector3(0, -1, 0), eye: Math.max(0.3, low[Math.floor(n * 0.97)] ?? 1.3), sure: false };
  }
  const k = 1 / Math.sqrt(1 + best.a ** 2 + best.b ** 2);
  return { up: new THREE.Vector3(best.a * k, -k, best.b * k), eye: best.c * k, sure: true };
}

/** Where the scene goes on our stage, and what the photo's camera was. */
export interface Settled {
  /** From the photo's space to the stage: floor at y 0, the athlete's place at 0, the photo's right along +x. */
  matrix: THREE.Matrix4;
  /** The photo's camera on the stage, and the way it looked. */
  eye: THREE.Vector3; ahead: THREE.Vector3;
  /** Half the photo's width and height, for each metre away from it. */
  half: { x: number; y: number };
  /** How far the athlete is from the camera, and how much of the floor for the jump was really seen free, 0 to 1. */
  far: number; free: number;
  floor: Floor;
}

/**
 * Finds the floor, then a free place on it where the whole athlete is in the picture. `known` is the true height of the camera
 * above the floor and `long` the length of the jump, both in metres.
 */
export function settle(cloud: Cloud, known?: number, long = 1.8): Settled {
  const floor = findFloor(cloud), eye = known ?? clamp(Math.sqrt(floor.eye * EYE.usual), EYE.low, EYE.high), scale = eye / floor.eye;
  const back = new THREE.Vector3(0, 0, -1).addScaledVector(floor.up, floor.up.z).normalize(), right = new THREE.Vector3().crossVectors(floor.up, back);
  const turn = new THREE.Matrix4().makeBasis(right, floor.up, back).transpose().multiply(new THREE.Matrix4().makeScale(scale, scale, scale)), ahead = new THREE.Vector3(0, 0, 1).transformDirection(turn);
  // Without the photo's own numbers: the 30 mm lens that SHARP takes when a photo says nothing.
  const p = cloud.photo ?? { width: 3, height: 2, focal: (30 * Math.hypot(3, 2)) / Math.hypot(36, 24) }, half = { x: p.width / 2 / p.focal, y: p.height / 2 / p.focal };

  // The floor seen from above, in squares of 20 cm: what is floor, and what stands on it.
  const CELL = 0.2, W = 60, D = 50, ground = new Uint16Array(W * D), stuff = new Uint16Array(W * D), e = turn.elements;
  for (let i = 0; i < cloud.count; i += 2) {
    if (cloud.rgba[i * 4 + 3] < 90) continue;
    const x = cloud.xyz[i * 3], y = cloud.xyz[i * 3 + 1], z = cloud.xyz[i * 3 + 2], h = e[1] * x + e[5] * y + e[9] * z + eye;
    const u = Math.floor((e[0] * x + e[4] * y + e[8] * z) / CELL + W / 2), v = Math.floor(-(e[2] * x + e[6] * y + e[10] * z) / CELL);
    if (u < 0 || u >= W || v < 0 || v >= D) continue;
    if (Math.abs(h) < 0.04 + 0.012 * v * CELL) ground[v * W + u]++; else if (h > 0.15 && h < 2) stuff[v * W + u]++;
  }
  const open = (x: number, z: number) => { const c = Math.floor(z / CELL) * W + Math.floor(x / CELL + W / 2); return stuff[c] > 3 ? 0 : ground[c] > 1 ? 1 : 0.25; };
  const inside = (x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y - eye, -z), c = v.applyMatrix4(turn.clone().invert()); return c.z > 0 && Math.abs(c.x) < half.x * c.z * 0.97 && Math.abs(c.y) < half.y * c.z * 0.97; };
  let best = { x: 0, z: 3.4, s: -Infinity, free: 0 };
  for (let z = 1.8; z <= 7; z += 0.1) for (let x = -1.4; x <= 1.4; x += 0.1) {
    let free = 0, count = 0;
    for (let u = -long / 2 - 0.3; u <= long / 2 + 0.31; u += 0.2) for (const w of [-0.3, -0.1, 0.1, 0.3]) { free += open(x + u, z + w); count++; }
    free /= count;
    let fits = 0; for (const u of [-long / 2, long / 2]) for (const y of [0, TALL]) if (inside(x + u, y, z)) fits++;
    // Free floor first, then the whole body in the picture, then big and near the middle.
    const s = free * 4 + fits * 0.8 - Math.abs(z - 3.8) * 0.3 - Math.abs(x) * 0.35;
    if (s > best.s) best = { x, z, s, free };
  }
  const matrix = new THREE.Matrix4().makeTranslation(-best.x, eye, best.z).multiply(turn);
  return { matrix, eye: new THREE.Vector3(-best.x, eye, best.z), ahead, half, far: best.z, free: best.free, floor };
}

// --- Light from the photo --------------------------------------------------------------------------------------------

/** What the athlete's metal mirrors and is lit by: a small picture of the place all around them. */
export interface Light { map: THREE.DataTexture; /** The way to the brightest part, and its colour. */ sun: THREE.Vector3; color: THREE.Color; /** How much light there is compared to what the picture shows. */ power: number }

export function lightFrom(cloud: Cloud, s: Settled, exposure: number): Light {
  const W = 64, H = 32, sum = new Float64Array(W * H * 4), e = s.matrix.elements, chest = 1.2, size = s.matrix.getMaxScaleOnAxis();
  let floor = 0, floorN = 0;
  for (let i = 0; i < cloud.count; i += 3) {
    const px = cloud.xyz[i * 3], py = cloud.xyz[i * 3 + 1], pz = cloud.xyz[i * 3 + 2];
    const x = e[0] * px + e[4] * py + e[8] * pz + e[12], y = e[1] * px + e[5] * py + e[9] * pz + e[13] - chest, z = e[2] * px + e[6] * py + e[10] * pz + e[14], d = Math.hypot(x, y, z);
    if (d < 0.3) continue;
    const r = linear(cloud.rgba[i * 4]), g = linear(cloud.rgba[i * 4 + 1]), b = linear(cloud.rgba[i * 4 + 2]);
    if (Math.abs(y + chest) < 0.06 && d < 3) { floor += 0.21 * r + 0.72 * g + 0.07 * b; floorN++; }
    // three's way of laying the world out flat: x and z go around, y goes up.
    const u = Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * W) % W, v = Math.min(H - 1, Math.floor((Math.asin(y / d) / Math.PI + 0.5) * H)), o = (v * W + u) * 4;
    const k = Math.min(3, size * Math.max(cloud.size[i * 3], cloud.size[i * 3 + 1], cloud.size[i * 3 + 2]) / d) ** 2 * cloud.rgba[i * 4 + 3];
    sum[o] += r * k; sum[o + 1] += g * k; sum[o + 2] += b * k; sum[o + 3] += k;
  }
  const seen = new Uint8Array(W * H), col = new Float32Array(W * H * 3), mean = [0, 0, 0]; let all = 0;
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { const i = v * W + u, k = sum[i * 4 + 3], a = Math.cos(((v + 0.5) / H - 0.5) * Math.PI); if (k > 1e-7) { seen[i] = 1; all += a; for (let c = 0; c < 3; c++) { col[i * 3 + c] = sum[i * 4 + c] / k; mean[c] += col[i * 3 + c] * a; } } }
  for (let c = 0; c < 3; c++) mean[c] /= all || 1;
  // The photo does not show what is behind its camera. A room is mostly alike on both sides, so there the picture is mirrored.
  // This is a guess, and it only shows as soft light and reflections. What is left takes the colours next to it.
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { const i = v * W + u, m = v * W + (W - 1 - u); if (seen[i] !== 1 && seen[m] === 1) { seen[i] = 2; for (let c = 0; c < 3; c++) col[i * 3 + c] = col[m * 3 + c]; } }
  for (let turn = 0; turn < 40; turn++) {
    const next: [number, number[]][] = [];
    for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) { const i = v * W + u; if (seen[i]) continue; const t = [0, 0, 0]; let k = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const w = v + b; if (w < 0 || w >= H) continue; const j = w * W + ((u + a + W) % W); if (seen[j]) { k++; for (let c = 0; c < 3; c++) t[c] += col[j * 3 + c]; } } if (k) next.push([i, t.map((q) => q / k)]); }
    if (!next.length) break;
    for (const [i, t] of next) { seen[i] = 3; for (let c = 0; c < 3; c++) col[i * 3 + c] = t[c]; }
  }
  const out = new Uint16Array(W * H * 4), sun = new THREE.Vector3(), glow = new THREE.Color(0, 0, 0), c = new THREE.Color(); let up = 0, upN = 0, bright = 0;
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    const i = v * W + u, lat = ((v + 0.5) / H - 0.5) * Math.PI, lon = ((u + 0.5) / W - 0.5) * 2 * Math.PI, a = Math.cos(lat);
    c.setRGB(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); const l = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b;
    unfilm(c, exposure);
    // A lamp or a window is far brighter than a photo can store.
    if (l > 0.8) c.multiplyScalar(1 + 12 * (l - 0.8));
    const lum = 0.21 * c.r + 0.72 * c.g + 0.07 * c.b;
    if (lat > 0) { up += lum * a * Math.sin(lat); upN += a * Math.sin(lat); }
    if (lat > -0.1) { const w = a * lum ** 3 * (seen[i] === 1 ? 1 : 0.35); bright += w; sun.x += w * Math.cos(lon) * a; sun.y += w * Math.sin(lat); sun.z += w * Math.sin(lon) * a; glow.r += c.r * w; glow.g += c.g * w; glow.b += c.b * w; }
    [c.r, c.g, c.b, 1].forEach((q, k) => { out[i * 4 + k] = THREE.DataUtils.toHalfFloat(Math.min(q, 60)); });
  }
  // The floor tells how strong the light really is: most floors give back a bit less than half of it.
  const ground = floorN ? unfilm(new THREE.Color().setScalar(floor / floorN), exposure).g : 0.3, power = clamp(ground / 0.42 / Math.max(0.02, up / upN), 0.8, 2.6);
  const map = new THREE.DataTexture(out, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  map.mapping = THREE.EquirectangularReflectionMapping; map.minFilter = map.magFilter = THREE.LinearFilter; map.wrapS = THREE.RepeatWrapping; map.needsUpdate = true;
  glow.multiplyScalar(1 / (bright || 1)); glow.multiplyScalar(1 / Math.max(glow.r, glow.g, glow.b, 1e-3));
  sun.normalize(); sun.y = Math.max(sun.y, 0.55); sun.normalize();
  return { map, sun, color: glow, power };
}

// --- The view --------------------------------------------------------------------------------------------------------

/** A jump ready to play: running toward +x, with the tracker's trembling taken out, its middle at 0. */
interface Ready { frames: PoseFrame[]; clip: JumpClip; back: boolean; x: number; z: number; long: number }
function ready(clip: JumpClip): Ready {
  const src = clip.frames, frames = src.map((f, i) => {
    const sum = new Array<number>(f.joints.length).fill(0); let foot = 0, all = 0;
    for (let k = Math.max(0, i - 6); k <= Math.min(src.length - 1, i + 6); k++) { const w = Math.exp(-(((src[k].t - f.t) / 14) ** 2)); all += w; foot += src[k].footHeight * w; for (let j = 0; j < sum.length; j++) sum[j] += src[k].joints[j] * w; }
    return { t: f.t, joints: sum.map((v) => v / all), footHeight: foot / all };
  });
  const mid = (t: number, k: number) => { const f = at(frames, t); return (f.joints[J.leftAnkle * 3 + k] + f.joints[J.rightAnkle * 3 + k]) / 2; };
  const from = mid(clip.takeoff - 120, 0), to = mid(clip.land + 60, 0), back = to < from && clip.exercise === 'broadjump', s = back ? -1 : 1;
  return { frames, clip, back, x: (-s * (from + to)) / 2, z: -s * mid(clip.takeoff - 120, 2), long: Math.abs(to - from) };
}
function at(frames: PoseFrame[], t: number): PoseFrame {
  let a = 0, b = frames.length - 1;
  if (t <= frames[0].t) return frames[0];
  if (t >= frames[b].t) return frames[b];
  while (b - a > 1) { const m = (a + b) >> 1; if (frames[m].t <= t) a = m; else b = m; }
  const p = frames[a], q = frames[b], u = (t - p.t) / (q.t - p.t || 1);
  return { t, joints: p.joints.map((v, i) => v + (q.joints[i] - v) * u), footHeight: p.footHeight + (q.footHeight - p.footHeight) * u };
}

/** How far the camera goes to each side of where the photo was taken, in metres. Further out a one-photo scene falls apart. */
const REACH = 0.42;
/** Seconds for the camera to go from one side to the other and back. */
const ROUND = 15;

export class Place implements View {
  readonly settled: Settled;
  private jump: Ready | null = null;
  private t = 0; private held = 0; private clock = 0;
  private light: Light;
  private shade = new THREE.Mesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.34, depthWrite: false }));
  private undo: (() => void)[] = [];
  private eye = new THREE.Vector3(); private look = new THREE.Vector3(); private fov = 34;

  /** `known`: the true height of the camera above the floor in metres, when the page knows it. It sets the size of the place. */
  constructor(readonly splat: Splat, known?: number, exposure = 1.05) {
    const s = this.settled = settle(splat.cloud, known);
    s.matrix.decompose(splat.object.position, splat.object.quaternion, splat.object.scale); splat.object.updateMatrixWorld(true);
    splat.body = new THREE.Vector3(0, 0, 0);
    this.light = lightFrom(splat.cloud, s, exposure);
    this.shade.position.y = 0.0025; this.shade.receiveShadow = true;
  }

  /** Plays this jump again and again. null: the player as the camera sees them, or a made-up jump when it sees nobody. */
  play(clip: JumpClip | null) { this.jump = clip && ready(clip); this.t = clip?.frames[0].t ?? 0; this.held = 0; }

  enter(c: Cast) {
    const { scene } = c, put = <T extends object, K extends keyof T>(o: T, k: K, v: T[K]) => { const was = o[k]; o[k] = v; this.undo.push(() => { o[k] = was; }); };
    for (const o of scene.children) {
      const contact = o instanceof THREE.Mesh && !!(o.material as THREE.ShaderMaterial).uniforms?.balls;
      if ((o instanceof THREE.Group || o instanceof THREE.Mesh) && o !== c.hero.group && !contact) put(o, 'visible', false);
    }
    scene.add(this.splat.object, this.shade);
    const { map, sun, color, power } = this.light, lamps = scene.children.filter((o) => o instanceof THREE.DirectionalLight);
    put(scene, 'environment', map); put(scene, 'environmentIntensity', power); put(scene, 'environmentRotation', new THREE.Euler());
    // The stage's three lamps keep their jobs, in the place's own colour: the one with the shadow comes from its brightest side.
    for (const l of lamps) { const was = l.color.clone(); this.undo.push(() => l.color.copy(was)); l.color.lerp(color, 0.85); put(l, 'intensity', l.intensity * (l.castShadow ? 0.55 : 0.35) * Math.min(1.3, power)); }
    const main = lamps.find((l) => l.castShadow);
    // Last of all, just before the picture is drawn: a photo needs its own lens, and the stage only knows its gym's.
    put(scene, 'onBeforeRender', ((_r: unknown, _s: unknown, camera: THREE.PerspectiveCamera) => {
      if (camera !== c.camera) return;
      camera.fov = this.fov; camera.position.copy(this.eye); camera.lookAt(this.look); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      if (main) { main.position.copy(main.target.position).addScaledVector(sun, 6); main.updateMatrixWorld(true); }
    }) as THREE.Scene['onBeforeRender']);
  }

  leave() {
    while (this.undo.length) this.undo.pop()!();
    this.splat.object.removeFromParent(); this.shade.removeFromParent();
  }

  frame(dt: number, c: Cast): Shot {
    this.clock += dt;
    const g = c.hero.group;
    g.position.set(0, 0, 0); g.rotation.set(0, 0, 0);
    if (this.jump) {
      const { clip, frames, back, x, z } = this.jump, end = frames[frames.length - 1].t;
      // Slow while in the air, a rest at the end, then again.
      const slow = smooth((this.t - clip.takeoff + 160) / 160) * (1 - smooth((this.t - clip.land + 30) / 160));
      this.t = Math.min(end, this.t + dt * 1000 * (1 - 0.7 * slow));
      if (this.t >= end && (this.held += dt) > 1.4) { this.t = frames[0].t; this.held = 0; }
      g.position.set(x, 0, z); g.rotation.y = back ? Math.PI : 0;
      c.pose(at(frames, this.t));
    } else c.pose(c.live ?? move('highjump', this.clock * 1000));
    return this.aim(c);
  }

  /** A slow swing around the athlete: they stay where they are in the picture, and the place turns behind them. */
  private aim(c: Cast): Shot {
    const { eye, ahead, half, far } = this.settled, w = c.host.clientWidth || 16, h = c.host.clientHeight || 10, wide = w / h;
    // As much of the photo as fits, less a rim that the swing needs, and never so much that the athlete gets small.
    const reach = Math.min(REACH, 0.11 * far), rim = reach / far * 0.55, most = Math.min(half.y * 0.95, (half.x - rim) / wide), tall = Math.min(most, 1.62 / far);
    this.fov = (Math.atan(tall) * 360) / Math.PI;
    // The middle of the picture leans from the photo's own middle toward the athlete, as far as the photo's edges allow.
    const p0 = Math.atan2(ahead.x, -ahead.z), t0 = Math.asin(ahead.y), dx = -eye.x, dz = eye.z, pan = Math.atan2(dx, dz), tip = Math.atan2(1.02 - eye.y, Math.hypot(dx, dz));
    const sideways = Math.max(0, Math.atan(half.x) - Math.atan(tall * wide) - rim), upright = Math.max(0, Math.atan(half.y) - Math.atan(tall));
    const yaw = p0 + clamp(pan - p0, -sideways, sideways), rise = t0 + clamp(tip - t0, -upright, upright);
    this.look.set(Math.sin(yaw) * Math.cos(rise), Math.sin(rise), -Math.cos(yaw) * Math.cos(rise)).multiplyScalar(far).add(eye);
    const a = (this.clock / ROUND) * 2 * Math.PI;
    this.eye.set(eye.x - reach * Math.cos(a), eye.y + reach * 0.16 * Math.sin(a), eye.z - reach * 0.35 * Math.sin(a) ** 2);
    // The nearest thing the stage can say, for its lamps.
    const d = this.eye.clone().sub(this.look), l = d.length();
    return { at: new THREE.Vector3(0, 0.95, 0), yaw: Math.atan2(d.x, d.z), rise: Math.asin(clamp(d.y / l, -1, 1)), tall: 2 * Math.tan(Math.PI / 12) * Math.min(l, 6.5), wide: 0.1 };
  }

  dispose() { this.leave(); this.splat.dispose(); this.light.map.dispose(); this.shade.geometry.dispose(); (this.shade.material as THREE.Material).dispose(); }
}
