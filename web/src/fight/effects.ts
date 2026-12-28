import * as THREE from 'three';

/** Flat coloured shapes: bursts, speed lines, rings, streamers. One mesh and one shader for all of them, and the graphics chip moves them. */

/** What the camera curve (NeutralToneMapping) does to a colour. Undone first, so that a flat colour arrives as it was meant. */
function curve(c: number[]): number[] {
  const x = Math.min(...c), off = x < 0.08 ? x - 6.25 * x * x : 0.04, a = c.map((v) => v - off), peak = Math.max(...a);
  if (peak < 0.76) return a;
  const next = 1 - 0.0576 / (peak + 0.24 - 0.76), g = 1 - 1 / (0.15 * (peak - next) + 1);
  return a.map((v) => { const s = (v * next) / peak; return s + (next - s) * g; });
}
export function flat(hex: string, top = 0.88): THREE.Color {
  // Brighter than this the curve pales a strong colour, so it stops just below.
  const to = new THREE.Color(hex).toArray().map((v) => Math.min(top, v)); let c = [...to];
  for (let i = 0; i < 40; i++) { const now = curve(c); c = c.map((v, k) => Math.max(0, v + (to[k] - now[k]) * 0.9)); }
  return new THREE.Color(c[0], c[1], c[2]);
}

export interface Colours { main: THREE.Color; second: THREE.Color; third: THREE.Color; /** For the gloves, which stand in the light. */ leather: string }
export const colours = (hex: string, second: string, third: string, leather: string): Colours => ({ leather, main: flat(hex), second: flat(second), third: flat(third) });
export const ORANGE = colours('#ff5a1f', '#ffc51f', '#e3123f', '#ff3a00'), BLUE = colours('#1746ff', '#17b8ff', '#101a4a', '#0a2cff'), RED = colours('#f0142f', '#ff8f1f', '#5a0718', '#e8001c');
export const PARTY = ['#ff5a1f', '#ffc51f', '#1746ff', '#17b8ff', '#00b877', '#f0142f'].map((h) => flat(h));
export const PAPER = flat('#ffffff');

export const DISC = 0, TRIANGLE = 1, STREAK = 2, RING = 3, STAR = 4, RIBBON = 5, SHARD = 6;
export interface Bit {
  shape: number; at: THREE.Vector3; color: THREE.Color; /** Seconds. */ life: number; /** Metres across and along. */ w: number; h: number;
  v?: [number, number, number]; /** Slows down, per second. */ drag?: number; /** Falls, in m/s². */ fall?: number; turn?: number; spin?: number;
  /** Turned along the way it flies. */ along?: boolean; /** 0 shrinks away, 1 shoots open and is gone, 2 stays and only goes at the end. */ grow?: 0 | 1 | 2; /** Starts later, in seconds. */ wait?: number;
}

const MAX = 900;
export class Bits {
  readonly mesh: THREE.Mesh;
  private now = { value: 0 }; private next = 0; private touched: [number, number] | null = null; private until = 0;
  private a = new Float32Array(MAX * 4).fill(-99); private b = new Float32Array(MAX * 4).fill(1); private c = new Float32Array(MAX * 4); private d = new Float32Array(MAX * 4); private e = new Float32Array(MAX * 4);
  private list: THREE.InstancedBufferAttribute[];

  constructor() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.list = ([['a', this.a], ['b', this.b], ['c', this.c], ['d', this.d], ['e', this.e]] as const).map(([n, v]) => { const x = new THREE.InstancedBufferAttribute(v, 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, x); return x; });
    g.instanceCount = MAX;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { now: this.now },
      // a: place, birth. b: speed, life. c: width, height, turn, spin. d: colour, shape. e: drag, fall, along, grow.
      vertexShader: /* glsl */ `attribute vec4 a, b, c, d, e; uniform float now; varying vec2 at; varying vec3 color; varying float shape, age, wide, curl;
        void main() {
          float t = now - a.w, u = t / b.w; at = position.xy; color = d.rgb; shape = d.a; age = u; wide = 1.; curl = 0.;
          if (u < 0. || u >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          float k = e.x > .01 ? (1. - exp(-e.x * t)) / e.x : t; vec3 p = a.xyz + b.xyz * k; p.y -= .5 * e.y * t * t; vec3 v = b.xyz * exp(-e.x * t); v.y -= e.y * t;
          float turn = c.z + c.w * t, s = e.w < .5 ? 1. - u * u : e.w < 1.5 ? 1. - pow(1. - min(1., u * 1.7), 3.) : min(1., t * 9.) * (1. - smoothstep(.86, 1., u));
          vec2 size = c.xy * s;
          if (d.a > 4.5 && d.a < 5.5) { // a streamer turns over while it falls, and drifts from side to side
            p.x += sin(t * 2.3 + c.z * 5.) * .16; p.z += cos(t * 1.9 + c.z * 3.) * .1; wide = cos(t * (4. + c.w) + c.z); size.x *= wide; curl = c.y > .25 ? 1. + abs(c.z) + t * 5. : 0.;
          }
          vec4 m = viewMatrix * vec4(p, 1.); vec2 q = position.xy * size;
          if (e.z > .5) { vec2 w = (viewMatrix * vec4(v, 0.)).xy; float l = length(w); vec2 y = l > 1e-4 ? w / l : vec2(0., 1.); q = y * q.y + vec2(y.y, -y.x) * q.x; }
          else { float co = cos(turn), si = sin(turn); q = vec2(q.x * co - q.y * si, q.x * si + q.y * co); }
          m.xy += q; gl_Position = projectionMatrix * m;
        }`,
      fragmentShader: /* glsl */ `varying vec2 at; varying vec3 color; varying float shape, age, wide, curl;
        void main() {
          float r = length(at), f, u = age; vec3 c = color;
          if (shape < .5) f = 1. - r;
          else if (shape < 1.5) f = min(at.y + .5, .5 - abs(at.x) * .866 - at.y * .5);
          else if (shape < 2.5) f = (1. - abs(at.x)) - (at.y > 0. ? pow(at.y, 3.) : -at.y); // a drop that is pointed behind and blunt ahead
          else if (shape < 3.5) f = min(1. - r, r - mix(.8, .99, u));
          else if (shape < 4.5) { // a star with straight sides, every point another length, opening from the middle when it goes
            float n = 11., w = atan(at.y, at.x) / 6.2831853 * n + 20., x = abs(fract(w) - .5) * 2., tip = .72 + .28 * fract(sin(mod(floor(w), n) * 12.99) * 437.5), edge = 1. / mix(1. / tip, 1. / .42, x);
            f = min(edge - r, r - 1.02 * smoothstep(.4, 1., u)); if (r < edge * .56) c = vec3(1.02);
          }
          else if (shape < 5.5) { f = curl > 0. ? min(.42 - abs(at.x - .55 * sin(at.y * 4.5 + curl)), 1. - abs(at.y)) : min(1. - abs(at.x), 1. - abs(at.y)); c *= .74 + .26 * abs(wide); }
          else f = min(1. - abs(at.y), (1. - at.y) * .5 - abs(at.x)); // a wedge
          float o = clamp(f / max(fwidth(f), 1e-4) + .5, 0., 1.); if (o < .01) discard;
          gl_FragColor = vec4(c, o);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 6;
  }

  add(p: Bit) {
    const i = this.next, o = i * 4, v = p.v ?? [0, 0, 0]; this.next = (i + 1) % MAX;
    this.a.set([p.at.x, p.at.y, p.at.z, this.now.value + (p.wait ?? 0)], o); this.b.set([v[0], v[1], v[2], p.life], o); this.c.set([p.w / 2, p.h / 2, p.turn ?? 0, p.spin ?? 0], o);
    this.d.set([p.color.r, p.color.g, p.color.b, p.shape], o); this.e.set([p.drag ?? 0, p.fall ?? 0, p.along ? 1 : 0, p.grow ?? 0], o);
    this.touched = this.touched ? [Math.min(this.touched[0], i), Math.max(this.touched[1], i)] : [i, i]; this.until = Math.max(this.until, this.now.value + (p.wait ?? 0) + p.life);
  }
  /** Seconds that went by for the shapes. */
  tick(dt: number) {
    this.now.value += dt; this.mesh.visible = this.now.value < this.until;
    if (!this.touched) return;
    const [from, to] = this.touched; for (const x of this.list) { x.addUpdateRange(from * 4, (to - from + 1) * 4); x.needsUpdate = true; } this.touched = null;
  }
  clear() { this.a.fill(-99); this.b.fill(1); this.touched = [0, MAX - 1]; this.until = 0; }

  /** A punch lands: a star, wedges that shoot out, small pieces that fly on. All of it is gone after a quarter of a second. */
  burst(at: THREE.Vector3, c: Colours, size: number, way: number, rnd = Math.random) {
    const base = rnd() * 6;
    this.add({ shape: STAR, at, color: c.main, life: 0.21, w: 1.15 * size, h: 1.15 * size, turn: base, spin: 1.2, grow: 1 });
    if (size > 0.6) this.add({ shape: RING, at, color: c.second, life: 0.25, w: 1.75 * size, h: 1.75 * size, grow: 1 });
    const n = Math.round(5 + 8 * size);
    for (let i = 0; i < n; i++) {
      const a = base + (i / n) * 6.283 + rnd() * 0.25, s = (3.6 + rnd() * 3.4) * size, p = at.clone().add(new THREE.Vector3(Math.cos(a), Math.sin(a), 0).multiplyScalar(0.24 * size));
      this.add({ shape: SHARD, at: p, color: i % 3 ? c.second : c.third, life: 0.16 + rnd() * 0.09, w: (0.07 + 0.05 * rnd()) * (0.6 + size), h: (0.26 + 0.24 * rnd()) * (0.5 + size), v: [Math.cos(a) * s + way * size, Math.sin(a) * s, 0], drag: 5, along: true });
      if (i % 2) this.add({ shape: i % 4 === 1 ? TRIANGLE : DISC, at: p, color: i % 4 === 1 ? c.main : c.second, life: 0.25, w: 0.1 * (0.5 + size), h: 0.1 * (0.5 + size), v: [Math.cos(a + 0.2) * s * 1.15 + way * 2 * size, Math.sin(a + 0.2) * s * 1.15 + 0.6, 0], drag: 3, fall: 6, turn: rnd() * 6, spin: 9 });
    }
  }
  /** The guard caught it: a short flat bow, no star. */
  block(at: THREE.Vector3, c: Colours, size: number) {
    this.add({ shape: RING, at, color: PAPER, life: 0.2, w: 0.85 + 0.5 * size, h: 0.85 + 0.5 * size, grow: 1 }); this.add({ shape: RING, at, color: c.main, life: 0.24, w: 0.6 + 0.5 * size, h: 0.6 + 0.5 * size, grow: 1 });
    for (let i = 0; i < 5; i++) { const a = -0.9 + i * 0.45 + (Math.random() - 0.5) * 0.2; this.add({ shape: SHARD, at, color: c.second, life: 0.18, w: 0.06, h: 0.22, v: [Math.sin(a) * 2.6, Math.cos(a) * 2.6, 0], drag: 4, along: true }); }
  }
  /** Over the edge: rings one after the other and rays, to be seen from three metres away. */
  over(at: THREE.Vector3, c: Colours) {
    [c.main, c.second, c.main].forEach((color, i) => this.add({ shape: RING, at, color, life: 0.6 + i * 0.12, w: 2.2 + i * 1.5, h: 2.2 + i * 1.5, grow: 1, wait: i * 0.05 }));
    this.add({ shape: STAR, at, color: c.main, life: 0.34, w: 2.1, h: 2.1, turn: 0.3, spin: 0.8, grow: 1 });
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283 + Math.random() * 0.1, s = 6 + Math.random() * 5; this.add({ shape: i % 4 ? SHARD : TRIANGLE, at, color: [c.main, c.second, c.third][i % 3], life: 0.45 + Math.random() * 0.3, w: 0.13, h: i % 4 ? 0.75 : 0.16, v: [Math.cos(a) * s, Math.sin(a) * s, 0], drag: 3.4, along: !!(i % 4), spin: 7 }); }
  }
  /** Feet come down: a few flat puffs to both sides. */
  dust(at: THREE.Vector3, size: number, color: THREE.Color) {
    for (let i = 0; i < 8; i++) { const s = i % 2 ? 1 : -1; this.add({ shape: DISC, at: at.clone().add(new THREE.Vector3(s * 0.12, 0.05, 0.1 + Math.random() * 0.3)), color, life: 0.26 + Math.random() * 0.16, w: (0.1 + 0.12 * Math.random()) * size, h: (0.1 + 0.12 * Math.random()) * size, v: [s * (1 + Math.random() * 2.2) * size, 0.3 + Math.random() * 0.8, 0], drag: 5 }); }
  }
  streamers(x: number, y: number, n = 190, party = PARTY) {
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1, long = i % 3 === 0;
      this.add({ shape: RIBBON, at: new THREE.Vector3(x + s * (1.9 + Math.random() * 0.5), y - 0.2, -0.9 + Math.random() * 1.8), color: party[i % party.length], life: 0.85 + Math.random() * 0.45, w: long ? 0.17 : 0.085, h: long ? 0.62 : 0.12, v: [-s * (0.6 + Math.random() * 4.6), 3.2 + Math.random() * 1.6, (Math.random() - 0.5) * 0.8], drag: 1.5, fall: 4, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 6, grow: 2, wait: Math.random() * 0.5 });
    }
  }
}

/** A flat band of colour behind something that moves: one, two or three stripes. */
export class Band {
  readonly mesh: THREE.Mesh;
  private past: { x: number; y: number; z: number; t: number }[] = []; private pos: Float32Array; private t = 0; private attr: THREE.BufferAttribute; private hue: THREE.BufferAttribute;
  constructor(private n: number, private wide: number, private keep: number, private steps = 30) {
    this.pos = new Float32Array(steps * this.n * 6);
    const tint = new Float32Array(this.pos.length), at: number[] = [];
    for (let k = 0; k < this.n; k++) for (let i = 0; i < steps; i++) { const o = (k * steps + i) * 2; if (i) at.push(o - 2, o - 1, o, o - 1, o + 1, o); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.attr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('color', this.hue = new THREE.BufferAttribute(tint, 3)); g.setIndex(at);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  tint(colours: THREE.Color[]) { for (let i = 0; i < this.hue.count; i++) { const c = colours[Math.floor(i / (this.steps * 2))]; this.hue.setXYZ(i, c.r, c.g, c.b); } this.hue.needsUpdate = true; }
  /** `on` adds a point here. When it is off the band runs out by itself. */
  tick(dt: number, on: boolean, x: number, y: number, z: number, size = 1) {
    this.t += dt; if (on && dt > 0) this.past.unshift({ x, y, z, t: this.t });
    while (this.past.length && (this.past.length > 90 || this.t - this.past[this.past.length - 1].t > this.keep)) this.past.pop();
    const p = this.past, n = p.length; this.mesh.visible = n > 2; if (n < 3) return;
    for (let i = 0; i < this.steps; i++) {
      const f = (i / (this.steps - 1)) * (n - 1), a = Math.min(n - 2, Math.floor(f)), u = f - a, A = p[a], B = p[a + 1], q = p[Math.max(0, a - 1)], r = p[Math.min(n - 1, a + 2)];
      const cx = A.x + (B.x - A.x) * u, cy = A.y + (B.y - A.y) * u, cz = A.z + (B.z - A.z) * u; let dx = q.x - r.x, dy = q.y - r.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const old = Math.min(1, (this.t - (A.t + (B.t - A.t) * u)) / this.keep), w = this.wide * size * (1 - old) ** 0.8;
      for (let k = 0; k < this.n; k++) { const o = (k * this.steps + i) * 6; for (let e = 0; e < 2; e++) { const s = ((k + e) / this.n - 0.5) * w; this.pos[o + e * 3] = cx - dy * s; this.pos[o + e * 3 + 1] = cy + dx * s; this.pos[o + e * 3 + 2] = cz; } }
    }
    this.attr.needsUpdate = true;
  }
  clear() { this.past = []; this.mesh.visible = false; }
}
