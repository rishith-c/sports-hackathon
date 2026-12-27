import * as THREE from 'three';
import type { Reflector } from 'three/addons/objects/Reflector.js';
import { BIG, R, radius, TOP, type Mark, type Spot } from './trail-shot';

/** The floor, the plates and the line of light between them. Light is in the gym's own units: about 3 is as bright as a lamp. */

const RIM = 0.11, LAMP = 0.02, MOST = 8;
/** The mirror cannot see this layer, because the glass reads the mirror's picture. */
export const GLASS = 1;
const WARM = new THREE.Color(1, 0.8, 0.55), ORANGE = new THREE.Color(1, 0.17, 0.012);

/** What a plate shows now, each from 0 to 1 and eased by the trail. */
export interface Lit { done: number; now: number; /** How far the ring has closed. */ ring: number; hover: number; open: number; flash: number; stars: [number, number, number] }
export const dark = (): Lit => ({ done: 0, now: 0, ring: 1, hover: 0, open: 0, flash: 0, stars: [0, 0, 0] });

/** A shape turned on a lathe: flat faces with small rounded edges. Each point is a radius and a height, from the outside in. */
function turned(points: [number, number][], round = 160) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const face = points.slice(1).map(([r, y], i) => { const dr = r - points[i][0], dy = y - points[i][1], l = Math.hypot(dr, dy); return { n: [dy / l, -dr / l], l }; });
  face.forEach((f, i) => {
    const small = f.l < 0.012, a = small && i ? face[i - 1].n : f.n, b = small && i < face.length - 1 ? face[i + 1].n : f.n, from = pos.length / 3;
    for (let k = 0; k <= round; k++) for (const [[r, y], n, v] of [[points[i], a, 0], [points[i + 1], b, 1]] as const) {
      const t = (k / round) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      pos.push(r * c, y, r * s); nor.push(n[0] * c, n[1], n[0] * s); uv.push((k / round) * 24, v * f.l * 8);
    }
    for (let k = 0; k < round; k++) { const q = from + k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}

const rimShape = (r: number) => turned([[r, 0], [r, 0.014], [r - 0.004, 0.019], [r - RIM + 0.007, TOP + 0.004], [r - RIM + 0.002, TOP + 0.003], [r - RIM, TOP - 0.001], [r - RIM, TOP - 0.008]]);
const flat = (inside: number, outside: number) => new THREE.RingGeometry(inside, outside, 160, 1).rotateX(-Math.PI / 2);

function starShape(r: number, thick: number) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, q = i % 2 ? r * 0.47 : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); }
  s.closePath();
  // Lies flat, one point away from the middle of the plate.
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: thick > 0.002, bevelThickness: r * 0.12, bevelSize: r * 0.1, bevelOffset: -r * 0.1, bevelSegments: 2 }).rotateX(-Math.PI / 2);
}

const NOISE = /* glsl */ `float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float soft(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
const WORLD = 'varying vec3 at; void main() { at = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.); }';

/** A dark floor of big slabs over the gym's own, which takes the light of the rings. */
function floor(spots: { value: THREE.Vector3[] }, light: { value: THREE.Color[] }, n: { value: number }) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 13.8).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { spots, light, n }, vertexShader: WORLD,
    fragmentShader: `varying vec3 at; uniform vec3 spots[${MOST}], light[${MOST}]; uniform int n; ${NOISE}
      void main() {
        vec2 p = at.xz; float near = 1. - smoothstep(.002, .012, fwidth(p.x) + fwidth(p.y));
        float grain = mix(1., .72 + .56 * soft(p * 260.), near) * (.86 + .28 * soft(p * 1.3 + 4.) * soft(p * 5.));
        vec2 slab = abs(fract(p / 1.5 + .5) - .5) * 1.5; float gap = min(slab.x, slab.y), w = fwidth(gap);
        float seam = 1. - smoothstep(.003, .003 + w * 1.5, gap);
        vec3 c = vec3(.0125, .013, .0145) * (1. + 2.4 * exp(-(p.x + 5.2) * .7));
        vec3 glow = vec3(0.);
        for (int i = 0; i < ${MOST}; i++) { if (i >= n) break;
          float d = max(0., length(p - spots[i].xy) - spots[i].z);
          c *= mix(.25, 1., smoothstep(0., .16, d));
          glow += light[i] * (.085 / (1. + d * d * 130.) + .034 / (1. + d * d * 9.)) * smoothstep(-.01, .05, d);
        }
        gl_FragColor = vec4((c + glow) * grain * (1. - .7 * seam), 1.);
      }`,
  }));
  m.position.set(1.3, 0.0015, 0);
  return m;
}

/** The line set in the floor. `far` is how many plates it is lit to. */
function line(marks: Mark[], far: { value: number }, level: { value: number }) {
  const W = 0.09, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  marks.forEach((m, i) => {
    const a = marks[Math.max(0, i - 1)], b = marks[Math.min(marks.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z), nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
    for (const s of [-1, 1]) { pos.push(m.x + nx * W * s, 0, m.z + nz * W * s); uv.push(m.s, s * W); }
    if (i) { const q = i * 2; idx.push(q - 2, q, q - 1, q - 1, q, q + 1); }
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { far, level, warm: { value: WARM }, orange: { value: ORANGE } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying vec2 u; void main() { u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec2 u; uniform float far, level; uniform vec3 warm, orange;
      void main() {
        float d = abs(u.y), w = fwidth(u.y), core = 1. - smoothstep(.0055, .0055 + w * 1.4, d), edge = 1. - smoothstep(.0105, .0105 + w * 1.4, d), on = smoothstep(far + .04, far - .04, u.x) * level;
        vec3 tint = mix(warm, orange, smoothstep(far - .75, far - .1, u.x));
        vec3 c = tint * on * (core * 3. + .11 * exp(-d * 42.) * smoothstep(${W.toFixed(3)}, .03, d)) + vec3(.045, .046, .05) * (edge - core) + vec3(.003) * core;
        gl_FragColor = vec4(c, edge);
      }`,
  }));
  m.position.y = 0.0085; m.renderOrder = 2;
  return m;
}

export class Plates {
  readonly group = new THREE.Group();
  /** How far the line is lit, in plates, and how bright. */
  readonly far = { value: 0 }; readonly level = { value: 1 };
  private spots = { value: Array.from({ length: MOST }, () => new THREE.Vector3()) };
  private light = { value: Array.from({ length: MOST }, () => new THREE.Color(0, 0, 0)) };
  private n = { value: 0 };
  private rims: THREE.MeshPhysicalMaterial[] = [];
  private rings: Record<string, THREE.IUniform>[] = [];
  private stars!: THREE.InstancedMesh; private pockets!: THREE.InstancedMesh; private places: THREE.Matrix4[] = [];
  private made: { dispose(): void }[] = [];
  private tint = new THREE.Color();
  /** The light of the current ring on his legs. */
  readonly lamp = new THREE.PointLight(ORANGE, 0, 2.6, 2);

  constructor(readonly at: Spot[], marks: Mark[], /** Where the camera is, so the stars face it. */ eye: Spot, mirror: Reflector | null) {
    const n = at.length; this.n.value = n;
    const shapes = new Map<number, { rim: THREE.BufferGeometry; lamp: THREE.BufferGeometry; glass: THREE.BufferGeometry }>();
    for (const r of [R, BIG]) shapes.set(r, { rim: rimShape(r), lamp: flat(r - RIM - LAMP, r - RIM), glass: flat(0, r - RIM - LAMP) });
    const see = { tex: { value: mirror?.getRenderTarget().texture ?? null }, map: { value: new THREE.Matrix4() }, has: { value: mirror ? 1 : 0 }, plane: { value: mirror?.position.y ?? 0 } };
    const back = mirror ? mirror.matrixWorld.clone().invert() : new THREE.Matrix4(), seen = mirror && (mirror.material as THREE.ShaderMaterial).uniforms.textureMatrix.value as THREE.Matrix4;

    at.forEach((p, i) => {
      const r = radius(i, n), g = shapes.get(r)!, one = new THREE.Group(); one.position.set(p.x, 0, p.z);
      this.spots.value[i].set(p.x, p.z, r);
      const rim = new THREE.MeshPhysicalMaterial({ color: '#cfbca4', metalness: 1, roughness: 0.36, anisotropy: 0.7 });
      this.rims.push(rim);
      const glow = { value: this.light.value[i] }, ring = { glow, ring: { value: 1 }, from: { value: new THREE.Vector2(eye.x - p.x, eye.z - p.z).normalize() } };
      this.rings.push(ring);
      const metal = new THREE.Mesh(g.rim, rim); metal.castShadow = metal.receiveShadow = true;
      const lamp = new THREE.Mesh(g.lamp, new THREE.ShaderMaterial({
        uniforms: ring, vertexShader: 'varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec2 p; uniform vec3 glow; uniform float ring; uniform vec2 from;
          void main() { float a = acos(clamp(dot(normalize(p), from), -1., 1.)) / 3.14159, on = smoothstep(ring * 1.06, ring * 1.06 - .06, a);
            gl_FragColor = vec4(vec3(.016, .0165, .018) + glow * on, 1.); }`,
      }));
      lamp.position.y = TOP - 0.003;
      const glass = new THREE.Mesh(g.glass, new THREE.ShaderMaterial({
        uniforms: { ...ring, ...see, edge: { value: r - RIM - LAMP }, mid: { value: new THREE.Vector2(p.x, p.z) } }, vertexShader: WORLD,
        fragmentShader: `varying vec3 at; uniform sampler2D tex; uniform mat4 map; uniform float has, plane, edge; uniform vec3 glow; uniform vec2 mid;
          void main() {
            float up = normalize(cameraPosition - at).y, f = clamp(.1 + 1.15 * pow(1. - up, 3.5), 0., .8), d = edge - length(at.xz - mid);
            // The mirror lies a little lower than the glass, so look the same bit lower in it.
            vec4 q = map * vec4(at.x, at.y - 2. * (at.y - plane), at.z, 1.);
            vec3 m = has > .5 ? min(texture2D(tex, q.xy / q.w).rgb, vec3(4.)) : vec3(0.);
            gl_FragColor = vec4(vec3(.0035, .0037, .0045) + m * f + glow * (.2 * exp(-d * 70.) + .022 * exp(-d * 11.)), 1.);
          }`,
      }));
      glass.position.y = TOP; glass.layers.set(GLASS);
      if (!i && seen) glass.onBeforeRender = () => { see.map.value.multiplyMatrices(seen, back); };
      one.add(metal, lamp, glass); this.group.add(one); this.made.push(rim, lamp.material, glass.material);
      // Three pockets for stars in the rim, on the side of the camera.
      const tilt = Math.atan2(TOP + 0.004 - 0.019, RIM - 0.011), mid = r - RIM / 2, high = 0.019 + (RIM / 2 - 0.004) * Math.tan(tilt), face = Math.atan2(eye.z - p.z, eye.x - p.x);
      for (const k of [-1, 0, 1]) {
        const a = face - k * (0.125 / mid);
        this.places.push(new THREE.Matrix4().makeTranslation(p.x + Math.cos(a) * mid, high, p.z + Math.sin(a) * mid).multiply(new THREE.Matrix4().makeRotationY(-a)).multiply(new THREE.Matrix4().makeRotationZ(-tilt)).multiply(new THREE.Matrix4().makeRotationY(Math.PI)));
      }
    });
    const pocket = new THREE.MeshStandardMaterial({ color: '#060607', roughness: 0.6, metalness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const star = new THREE.MeshPhysicalMaterial({ color: '#ffe9c9', metalness: 1, roughness: 0.2, emissive: '#ffcf8f', emissiveIntensity: 0.55 });
    const flatStar = starShape(0.05, 0.0004), fullStar = starShape(0.041, 0.004);
    this.pockets = new THREE.InstancedMesh(flatStar, pocket, n * 3); this.stars = new THREE.InstancedMesh(fullStar, star, n * 3);
    this.places.forEach((m, i) => this.pockets.setMatrixAt(i, m));
    this.pockets.frustumCulled = this.stars.frustumCulled = false;
    const ground = floor(this.spots, this.light, this.n), path = line(marks, this.far, this.level);
    this.lamp.position.y = 0.16;
    this.group.add(ground, path, this.pockets, this.stars, this.lamp);
    this.made.push(pocket, star, flatStar, fullStar, ground.geometry, ground.material as THREE.Material, path.geometry, path.material as THREE.Material, ...[...shapes.values()].flatMap((s) => [s.rim, s.lamp, s.glass]));
  }

  /** Puts the light on. `breath` is 0 to 1 and moves only the current ring. */
  show(lit: Lit[], breath: number, on: Spot, eye: Spot) {
    const m = new THREE.Matrix4();
    let most = 0;
    lit.forEach((l, i) => {
      const lift = 1 + 0.55 * l.hover, now = l.now * (2.7 + 1.1 * breath + 5 * l.flash), done = l.done * 2.6 + l.open * 0.5;
      this.light.value[i].copy(WARM).multiplyScalar(done * lift).add(this.tint.copy(ORANGE).multiplyScalar(now * 1.5 * lift));
      this.rings[i].ring.value = l.ring;
      const awake = Math.min(1, Math.max(l.done, l.now, l.open * 0.5) + 0.3 * l.hover);
      this.rims[i].color.setRGB(0.62, 0.5, 0.37).multiplyScalar(0.3 + 0.7 * awake);
      most = Math.max(most, now * lift);
      l.stars.forEach((s, k) => this.stars.setMatrixAt(i * 3 + k, m.copy(this.places[i * 3 + k]).scale(new THREE.Vector3().setScalar(Math.max(0.0001, s)))));
    });
    this.stars.instanceMatrix.needsUpdate = true;
    const l = Math.hypot(eye.x - on.x, eye.z - on.z);
    this.lamp.position.set(on.x + ((eye.x - on.x) / l) * 0.42, 0.16, on.z + ((eye.z - on.z) / l) * 0.42);
    this.lamp.intensity = most * 0.22;
  }

  dispose() { for (const d of this.made) d.dispose(); this.pockets.dispose(); this.stars.dispose(); this.group.removeFromParent(); }
}
