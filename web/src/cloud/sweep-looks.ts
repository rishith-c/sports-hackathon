import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { J } from '../types';

/** The looks of one moment, from the film to the measured jump. `drawn` is a jump without a film: only its points, in the room. */
export const LOOKS = ['film', 'points', 'drawn', 'clay', 'metal', 'mark'] as const;
export type Look = (typeof LOOKS)[number];
export const isFilm = (l: Look) => l === 'film' || l === 'points';
/** Seen from where the film was made, so points and body lie on each other. */
export const isFlat = (l: Look) => isFilm(l) || l === 'drawn';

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
    a: { value: null as THREE.Texture | null }, b: { value: null as THREE.Texture | null }, mixed: { value: 0 }, aspect: { value: 16 / 9 }, quiet: { value: 0 }, white: { value: 0 },
    carry: { value: CARRY.map(() => new THREE.Vector4()) }, crop: this.crop,
  };
  private film: THREE.Mesh; private marks: THREE.Mesh;
  private ends: THREE.InstancedBufferAttribute; private sizes: THREE.InstancedBufferAttribute;

  /** In the white room the points are black and the film behind them fades to paper. In the dark one they are light on dark. */
  constructor(aspect: number, white: boolean) {
    this.u.aspect.value = aspect; this.u.white.value = +white;
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: this.u,
      vertexShader: 'uniform vec4 crop; varying vec2 at; void main() { at = vec2(crop.x + uv.x * crop.z, crop.y + (1. - uv.y) * crop.w); gl_Position = vec4(position.xy, 0., 1.); }',
      // Between two pictures each part of the body is carried along its own tracked way, so slow motion does not stutter.
      fragmentShader: `uniform sampler2D a, b; uniform float mixed, aspect, quiet, white; uniform vec4 carry[${CARRY.length}]; varying vec2 at;
        void main() {
          vec2 way = vec2(0.); float all = .2;
          for (int i = 0; i < ${CARRY.length}; i++) { vec2 d = at - carry[i].xy; float w = exp(-dot(d, d) * 420.); way += w * carry[i].zw; all += w; }
          way /= all; vec2 p = at - way * mixed, q = at + way * (1. - mixed);
          vec3 c = mix(texture2D(a, vec2(p.x / aspect, p.y)).rgb, texture2D(b, vec2(q.x / aspect, q.y)).rgb, mixed);
          vec3 pale = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, .55);
          c = mix(c, mix(pale * .16, .74 + .2 * pale, white), quiet);
          gl_FragColor = vec4(c, 1.); }`,
    }));
    const g = new THREE.InstancedBufferGeometry(), n = LIMBS.length + 33;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.ends = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage); this.sizes = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('ends', this.ends); g.setAttribute('size', this.sizes); g.instanceCount = n;
    this.marks = new THREE.Mesh(g, new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, uniforms: { crop: this.crop, white: this.u.white },
      vertexShader: `uniform vec4 crop; attribute vec4 ends; attribute vec2 size; varying vec2 p; flat varying vec3 s; varying float o;
        void main() { vec2 d = ends.zw - ends.xy; float l = length(d); vec2 e = l > 1e-6 ? d / l : vec2(1., 0.); float r = size.x + crop.w * .004;
          p = vec2(position.x * (l * .5 + r), position.y * r); s = vec3(l * .5, size.x, 0.); o = size.y;
          vec2 at = (ends.xy + ends.zw) * .5 + e * p.x + vec2(-e.y, e.x) * p.y;
          gl_Position = vec4((at.x - crop.x) / crop.z * 2. - 1., 1. - (at.y - crop.y) / crop.w * 2., 0., 1.); }`,
      fragmentShader: `uniform float white; varying vec2 p; flat varying vec3 s; varying float o;
        void main() { float d = length(vec2(max(abs(p.x) - s.x, 0.), p.y)) - s.y, w = fwidth(p.y) + 1e-6; gl_FragColor = vec4(vec3(mix(.95, .006, white)), o * (1. - smoothstep(-w * .6, w * .6, d))); }`,
    }));
    for (const m of [quad, this.marks]) { m.frustumCulled = false; this.scene.add(m); }
    quad.renderOrder = 0; this.marks.renderOrder = 1; this.film = quad;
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
  wear(l: Look) { this.film.visible = isFilm(l); this.u.quiet.value = +(l === 'points'); this.marks.visible = l !== 'film'; }
  dispose() { for (const m of this.scene.children as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}

/** Unfired clay on the athlete's own shapes: one colour, no shine. Shapes that know how open each place is get darker in their joints. */
export function clay(open: boolean) {
  const m = new THREE.MeshStandardMaterial({ color: '#b9b8b5', roughness: 0.88, envMapIntensity: 0.75 });
  if (!open) return m;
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
  /** `ink` is for the white studio: its floor already has the one orange line, at 0, so everything here is dark and that line is left alone. */
  constructor(private ink?: string) {}
  private parts: THREE.Mesh[] = [];
  private flat(w: number, d: number, color: string, y: number, x: number, z: number) {
    const o = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, opacity: 0.94 }));
    o.position.set(x, y, z); o.renderOrder = 3; this.parts.push(o); this.group.add(o);
  }
  /** From x to x along the floor, beside the feet. */
  far(from: number, to: number, z: number) {
    const s = Math.sign(to - from) || 1, tape = 0.42;
    for (const [x, side] of [[from, -s], [to, s]]) if (x || !this.ink) this.flat(0.03, 1.1, this.ink ?? '#f4f1ec', 0.0072, x + 0.015 * side, z);
    this.flat(Math.abs(to - from), this.ink ? 0.035 : 0.07, this.ink ?? '#ff7a1f', 0.0076, (from + to) / 2, z + tape);
    return this;
  }
  /** A small hurdle as high as the soles were at the top. */
  high(x: number, z: number, h: number) {
    const m = new THREE.MeshBasicMaterial({ color: this.ink ?? '#ff7a1f' }), wide = 0.5, thick = 0.014, box = (w: number, t: number, px: number, py: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, t, thick), m); o.position.set(px, py, 0); this.parts.push(o); this.group.add(o); };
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

/** The last step to the screen: the film keeps its own colours, the room gets the stage's curve, and the line lies on top. */
export class LinePass extends Pass {
  readonly u = { tDiffuse: { value: null as THREE.Texture | null }, toneMappingExposure: { value: 1 }, line: { value: -1 }, wide: { value: 1440 },
    /** 1 for the side that is film and keeps its colours. */
    film: { value: new THREE.Vector2() }, white: { value: 0 } };
  private quad = new FullScreenQuad(new THREE.RawShaderMaterial({
    uniforms: this.u,
    vertexShader: 'precision highp float; attribute vec3 position; attribute vec2 uv; varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `precision highp float; uniform sampler2D tDiffuse; uniform float line, wide, white; uniform vec2 film; varying vec2 vUv;
      #include <tonemapping_pars_fragment>
      #include <colorspace_pars_fragment>
      void main() {
        float d = line < 0. ? 1e4 : (vUv.x - line) * wide; // in screen points
        vec4 c = texture2D(tDiffuse, vUv);
        if ((d < 0. ? film.x : film.y) < .5) c.rgb = white > .5 ? NeutralToneMapping(c.rgb) : ACESFilmicToneMapping(c.rgb);
        c = sRGBTransferOETF(vec4(clamp(c.rgb, 0., 1.), 1.));
        float core = 1. - smoothstep(1.1, 1.9, abs(d)), glow = .4 * exp(-abs(d) / 3.) * (1. - white);
        c.rgb *= 1. - .34 * white * exp(-abs(d) / 9.); // a white line on white paper needs a soft shadow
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
