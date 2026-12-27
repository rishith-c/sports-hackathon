import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { J, type PoseFrame } from '../types';

/** The looks of one moment, from the film to the measured jump. `light` is a jump without a film: its points as light on black. */
export const LOOKS = ['film', 'light', 'points', 'bones', 'clay', 'metal', 'gym', 'mark'] as const;
export type Look = (typeof LOOKS)[number];
export const isFilm = (l: Look) => l === 'film' || l === 'points' || l === 'light';
export const inGym = (l: Look) => l === 'gym' || l === 'mark';

/** The part of the picture on the screen, in picture heights. */
export interface Crop { x: number; y: number; w: number; h: number }

const LIMBS: [number, number][] = [
  [J.leftShoulder, J.rightShoulder], [J.leftShoulder, J.leftHip], [J.rightShoulder, J.rightHip], [J.leftHip, J.rightHip],
  [J.leftShoulder, J.leftElbow], [J.leftElbow, J.leftWrist], [J.rightShoulder, J.rightElbow], [J.rightElbow, J.rightWrist],
  [J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle], [J.rightHip, J.rightKnee], [J.rightKnee, J.rightAnkle],
  [J.leftAnkle, J.leftHeel], [J.leftHeel, J.leftFoot], [J.leftFoot, J.leftAnkle], [J.rightAnkle, J.rightHeel], [J.rightHeel, J.rightFoot], [J.rightFoot, J.rightAnkle],
  [J.leftWrist, J.leftIndex], [J.rightWrist, J.rightIndex],
];
/** Points that carry the film from one picture to the next. */
const CARRY = [J.nose, J.leftShoulder, J.rightShoulder, J.leftElbow, J.rightElbow, J.leftWrist, J.rightWrist, J.leftIndex, J.rightIndex, J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle, J.leftFoot, J.rightFoot, J.leftHeel, J.rightHeel];
/** Radius of a point and of a limb, in picture heights. The face has eleven points close together, so those are smaller. */
const DOT = 0.0068, FACE = 0.0034, LINE = 0.0021;
const dot = (i: number) => (i < 11 || (i > 16 && i < 23) ? FACE : DOT);

/** The film, and on top of it the tracker's points and limbs. */
export class Film {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.Camera();
  readonly crop = { value: new THREE.Vector4(0, 0, 1, 1) };
  private u = {
    a: { value: null as THREE.Texture | null }, b: { value: null as THREE.Texture | null }, mixed: { value: 0 }, aspect: { value: 16 / 9 }, dark: { value: 0 },
    carry: { value: CARRY.map(() => new THREE.Vector4()) }, crop: this.crop,
  };
  private glow = { value: 0 }; private back: THREE.Mesh;
  private marks: THREE.Mesh;
  private ends: THREE.InstancedBufferAttribute; private sizes: THREE.InstancedBufferAttribute;

  constructor(aspect: number) {
    this.u.aspect.value = aspect;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: this.u,
      vertexShader: 'uniform vec4 crop; varying vec2 at, on; void main() { on = uv; at = vec2(crop.x + uv.x * crop.z, crop.y + (1. - uv.y) * crop.w); gl_Position = vec4(position.xy, 0., 1.); }',
      // Between two pictures each part of the body is carried along its own tracked way, so slow motion does not stutter.
      fragmentShader: `uniform sampler2D a, b; uniform float mixed, aspect, dark; uniform vec4 carry[${CARRY.length}]; varying vec2 at, on;
        void main() {
          vec2 way = vec2(0.); float all = .2;
          for (int i = 0; i < ${CARRY.length}; i++) { vec2 d = at - carry[i].xy; float w = exp(-dot(d, d) * 420.); way += w * carry[i].zw; all += w; }
          way /= all; vec2 p = at - way * mixed, q = at + way * (1. - mixed);
          vec3 c = mix(texture2D(a, vec2(p.x / aspect, p.y)).rgb, texture2D(b, vec2(q.x / aspect, q.y)).rgb, mixed);
          c = mix(c, mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .55) * .16, dark);
          c *= 1. - .5 * smoothstep(.42, 0., on.y) * (1. - dark);
          gl_FragColor = vec4(c, 1.); }`,
    }));
    const g = new THREE.InstancedBufferGeometry(), n = LIMBS.length + 33;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.ends = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); this.sizes = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('ends', this.ends); g.setAttribute('size', this.sizes); g.instanceCount = n;
    this.marks = new THREE.Mesh(g, new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, uniforms: { crop: this.crop, glow: this.glow },
      vertexShader: `uniform vec4 crop; uniform float glow; attribute vec4 ends; attribute vec2 size; varying vec2 p; flat varying vec3 s; varying float o;
        void main() { vec2 d = ends.zw - ends.xy; float l = length(d); vec2 e = l > 1e-6 ? d / l : vec2(1., 0.); float r = size.x + crop.w * (.004 + .03 * glow);
          p = vec2(position.x * (l * .5 + r), position.y * r); s = vec3(l * .5, size.x, 0.); o = size.y;
          vec2 at = (ends.xy + ends.zw) * .5 + e * p.x + vec2(-e.y, e.x) * p.y;
          gl_Position = vec4((at.x - crop.x) / crop.z * 2. - 1., 1. - (at.y - crop.y) / crop.w * 2., 0., 1.); }`,
      fragmentShader: `uniform float glow; varying vec2 p; flat varying vec3 s; varying float o;
        void main() { float d = length(vec2(max(abs(p.x) - s.x, 0.), p.y)) - s.y, w = fwidth(p.y) + 1e-6; float core = 1. - smoothstep(-w * .6, w * .6, d), halo = glow * .22 * exp(-max(d, 0.) * 190.) * smoothstep(.028, .012, d); gl_FragColor = vec4(vec3(.95), o * max(core, halo)); }`,
    }));
    for (const m of [quad, this.marks]) { m.frustumCulled = false; this.scene.add(m); }
    quad.renderOrder = 0; this.marks.renderOrder = 1; this.back = quad;
  }

  /** The two pictures around this moment, how far it is between them, and where the body is in each and now. */
  show(a: THREE.Texture | null, b: THREE.Texture | null, mixed: number, from: number[], to: number[], now: number[]) {
    this.u.a.value = a; this.u.b.value = b; this.u.mixed.value = mixed;
    CARRY.forEach((i, k) => this.u.carry.value[k].set(now[i * 3], now[i * 3 + 1], to[i * 3] - from[i * 3], to[i * 3 + 1] - from[i * 3 + 1]));
    const see = (i: number) => 0.45 + 0.55 * Math.min(1, Math.max(0, now[i * 3 + 2]));
    LIMBS.forEach(([p, q], k) => { this.ends.setXYZW(k, now[p * 3], now[p * 3 + 1], now[q * 3], now[q * 3 + 1]); this.sizes.setXY(k, LINE, 0.8 * Math.min(see(p), see(q))); });
    for (let i = 0; i < 33; i++) { const k = LIMBS.length + i, x = now[i * 3], y = now[i * 3 + 1]; this.ends.setXYZW(k, x, y, x, y); this.sizes.setXY(k, dot(i), 1); }
    this.ends.needsUpdate = this.sizes.needsUpdate = true;
  }
  wear(l: Look) { this.back.visible = l !== 'light'; this.u.dark.value = l === 'points' ? 1 : 0; this.marks.visible = l !== 'film'; this.glow.value = l === 'light' ? 1 : 0; }
  dispose() { for (const m of this.scene.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}

/** The same points and limbs, standing in space. */
export class Bones {
  readonly group = new THREE.Group();
  private balls: THREE.InstancedMesh; private rods: THREE.InstancedMesh;
  constructor() {
    const m = new THREE.MeshStandardMaterial({ color: '#efece6', roughness: 0.42, envMapIntensity: 1.1 });
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 16), m, 33); this.rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 14).translate(0, 0.5, 0), m, LIMBS.length);
    for (const o of [this.balls, this.rods]) { o.frustumCulled = false; this.group.add(o); }
  }
  /** `size` turns picture heights at the body into metres, so the limbs are as thick as the drawn ones. */
  pose(f: PoseFrame, size: number) {
    const at = (i: number) => new THREE.Vector3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 33; i++) { const r = dot(i) * size; this.balls.setMatrixAt(i, M.makeScale(r, r, r).setPosition(at(i))); }
    LIMBS.forEach(([a, b], k) => { const p = at(a), d = at(b).sub(p), l = d.length(); this.rods.setMatrixAt(k, M.compose(p, Q.setFromUnitVectors(up, d.divideScalar(l || 1)), new THREE.Vector3(LINE * size, l, LINE * size))); });
    this.balls.instanceMatrix.needsUpdate = this.rods.instanceMatrix.needsUpdate = true;
  }
  dispose() { for (const o of [this.balls, this.rods]) { o.geometry.dispose(); o.dispose(); } (this.balls.material as THREE.Material).dispose(); }
}

/** The light of the empty room: from the back wall, brightest behind the jump. In every direction, also below the floor's end. */
const GLOW = `vec3 glow(vec3 way) { float side = atan(way.x, max(1e-4, -way.z)), up = asin(clamp(way.y, -1., 1.)); float g = exp(-side * side * 5. - (up - .02) * (up - .02) * 11.), low = exp(-side * side * .9 - up * up * 2.4);
  return vec3(.008, .0085, .0095) + vec3(.05, .053, .059) * low + vec3(.2, .203, .206) * g; }`;

/** The empty room: a soft light on the wall behind, and a lit floor with fine lines every half metre that runs out into it. */
export function emptyRoom() {
  const middle = { value: new THREE.Vector2() }, group = new THREE.Group(), vertexShader = 'varying vec3 at; void main() { at = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.); }';
  const wall = new THREE.Mesh(new THREE.SphereGeometry(28, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { middle }, vertexShader, fragmentShader: `uniform vec2 middle; varying vec3 at; ${GLOW} void main() { gl_FragColor = vec4(glow(normalize(at - vec3(middle.x, 1., middle.y + 4.))), 1.); }` }));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(56, 56).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    depthWrite: false, uniforms: { middle }, vertexShader,
    // Far away the floor has the wall's own colour, so there is no edge between them.
    fragmentShader: `uniform vec2 middle; varying vec3 at; ${GLOW}
      float lines(vec2 p, float step1, float wide) { vec2 q = p / step1, w = fwidth(q), d = abs(fract(q - .5) - .5) * step1; vec2 l = 1. - smoothstep(vec2(wide), vec2(wide) + w * step1 * 1.2, d); l *= min(vec2(1.), wide * 2.2 / (w * step1)); return max(l.x, l.y); }
      void main() { vec2 p = at.xz - middle; float pool = exp(-dot(p * vec2(.7, 1.), p * vec2(.7, 1.)) * .14);
        vec3 c = mix(glow(normalize(at - vec3(middle.x, 1., middle.y + 4.))), vec3(.17, .172, .176), pool) + vec3(.2, .205, .21) * pool * lines(at.xz, .5, .0022);
        gl_FragColor = vec4(c, 1.); }`,
  }));
  wall.renderOrder = -2; floor.renderOrder = -1; wall.frustumCulled = floor.frustumCulled = false; group.add(wall, floor);
  return { group, middle: middle.value, dispose: () => { for (const m of [wall, floor]) { m.geometry.dispose(); m.material.dispose(); } } };
}

/** Unfired clay on the athlete's own shapes: one colour, no shine. */
export function clay() {
  const m = new THREE.MeshStandardMaterial({ color: '#a9a39a', roughness: 0.88, envMapIntensity: 0.75 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float ao; varying float vOpen;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpen = ao;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpen;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nfloat open1 = mix(.25, 1., smoothstep(0., .8, vOpen)); reflectedLight.indirectDiffuse *= open1; reflectedLight.indirectSpecular *= open1; reflectedLight.directDiffuse *= mix(.5, 1., open1);');
  };
  m.customProgramCacheKey = () => 'sweep-clay';
  return m;
}

/** The measured jump on the floor: a line where the toes left, one where the heels came down, and tape between them. */
export class Marks {
  readonly group = new THREE.Group();
  private parts: THREE.Mesh[] = [];
  private flat(w: number, d: number, color: string, y: number, x: number, z: number) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, opacity: 0.94 }));
    o.position.set(x, y, z); o.renderOrder = 3; this.parts.push(o); this.group.add(o);
  }
  /** From x to x along the floor, beside the feet. */
  far(from: number, to: number, z: number) {
    const s = Math.sign(to - from) || 1, tape = 0.42;
    this.flat(0.03, 1.1, '#f4f1ec', 0.0072, from - 0.015 * s, z); this.flat(0.03, 1.1, '#f4f1ec', 0.0072, to + 0.015 * s, z);
    this.flat(Math.abs(to - from), 0.07, '#ff7a1f', 0.0076, (from + to) / 2, z + tape);
    return this;
  }
  /** A small hurdle as high as the soles were at the top. */
  high(x: number, z: number, h: number) {
    const m = new THREE.MeshBasicMaterial({ color: '#ff7a1f' }), wide = 0.5, thick = 0.014, box = (w: number, t: number, px: number, py: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, t, thick), m); o.position.set(px, py, 0); this.parts.push(o); this.group.add(o); };
    box(wide, thick, 0, h - thick / 2); for (const side of [-1, 1]) box(thick, h, (side * (wide - thick)) / 2, h / 2);
    this.group.position.set(x, 0, z);
    return this;
  }
  dispose() { for (const p of this.parts) { p.geometry.dispose(); (p.material as THREE.Material).dispose(); } }
}

/** Draws the picture into the stage's own buffer: one look, or the new one left of the line and the old one right of it. */
export class SweepPass extends Pass {
  constructor(private draw: (r: THREE.WebGLRenderer, into: THREE.WebGLRenderTarget) => void) { super(); this.needsSwap = false; }
  override render(r: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const auto = r.autoClear; r.autoClear = false;
    try { this.draw(r, read); } finally { r.autoClear = auto; read.scissorTest = false; read.scissor.set(0, 0, read.width, read.height); }
  }
}

/** The last step to the screen: the film keeps its own colours, the rest gets the gym's film curve, and the line lies on top. */
export class LinePass extends Pass {
  readonly u = { tDiffuse: { value: null as THREE.Texture | null }, toneMappingExposure: { value: 1 }, line: { value: -1 }, wide: { value: 1440 }, film: { value: new THREE.Vector2() } };
  private quad = new FullScreenQuad(new THREE.RawShaderMaterial({
    uniforms: this.u,
    vertexShader: 'precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float; uniform sampler2D tDiffuse; uniform float line, wide; uniform vec2 film; varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      void main() {
        float d = line < 0. ? 1e4 : (vUv.x - line) * wide; // in screen points
        vec4 c = texture2D(tDiffuse, vUv);
        if ((d < 0. ? film.x : film.y) < .5) c.rgb = ACESFilmicToneMapping(c.rgb);
        c = sRGBTransferOETF(vec4(clamp(c.rgb, 0., 1.), 1.));
        float core = 1. - smoothstep(1.1, 1.9, abs(d)), glow = .4 * exp(-abs(d) / 3.);
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5; // hides the bands in soft light
        gl_FragColor = vec4(mix(c.rgb, vec3(1.), max(core, line < 0. ? 0. : glow)) + grain / 200., 1.); }`,
  }));
  /** An error must not get out of here: it would stop the stage for good. */
  constructor(private broke: (e: unknown) => void) { super(); }
  override render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    try {
      this.u.tDiffuse.value = read.texture; this.u.toneMappingExposure.value = r.toneMappingExposure;
      r.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(r);
    } catch (e) { this.broke(e); }
  }
  override dispose() { this.quad.material.dispose(); this.quad.dispose(); }
}
