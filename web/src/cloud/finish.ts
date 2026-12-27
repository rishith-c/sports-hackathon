import * as THREE from 'three';
import rig from '../game/assets/athlete.json';
import { ACCENTS, LIGHTS, type Avatar } from './avatar';

/** What a piece of the athlete is made of. Knit, foam and rubber are for what the athlete puts on. */
export type Part = 'shell' | 'black' | 'joint' | 'glass' | 'light' | 'accent' | 'metal' | 'knit' | 'foam' | 'rubber';

/** The line on the visor: `talk` 0 to 1 makes it breathe with the coach's voice, `wrong` 0 to 1 turns it orange. */
export const signal = { talk: { value: 0 }, wrong: { value: 0 } };
/** The line that turns one body into the other, for each of them: its height in the world, the side that is left out (1 above, -1 below) and how bright its edge is. */
export const cut = { machine: { value: new THREE.Vector3() }, human: { value: new THREE.Vector3() } };
/** Lets a material be cut at that line. It costs nothing until the material gets the define CUT. */
export function cuttable(s: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, at: { value: THREE.Vector3 }) {
  Object.assign(s.uniforms, { cutAt: at, cutLight: worn.light });
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n#ifdef CUT\nvarying float vCutY;\n#endif').replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef CUT\nvCutY = (modelMatrix * vec4(transformed, 1.)).y;\n#endif');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n#ifdef CUT\nuniform vec3 cutAt, cutLight; varying float vCutY;\n#endif')
    .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n#ifdef CUT\nif ((vCutY - cutAt.x) * cutAt.y > 0.) discard;\n#endif')
    .replace('#include <opaque_fragment>', '#ifdef CUT\n{ float d = abs(vCutY - cutAt.x); outgoingLight += cutLight * cutAt.z * (4.5 * exp(-d * d / .00002) + .45 * exp(-d / .018)); }\n#endif\n#include <opaque_fragment>');
}

const rgb = (c: string) => new THREE.Color(c);
/** The shells the player can choose. `edge` is the colour it turns to at a slant, `grain` how coarse it feels, `etch` the number cut into it. */
const SHELL: Record<Avatar['shell'], { color: string; rough: number; metal: number; grain: number; edge: string; etch: string }> = {
  titanium: { color: '#cfbca4', rough: 0.43, metal: 1, grain: 1, edge: '#d6d4d8', etch: '#2b2723' },
  graphite: { color: '#7c7f89', rough: 0.36, metal: 1, grain: 0.8, edge: '#b4bac8', etch: '#e9e6df' },
  pearl: { color: '#d3cdc3', rough: 0.27, metal: 0.22, grain: 0.12, edge: '#e6dcec', etch: '#3a3a3f' },
  cobalt: { color: '#2350c4', rough: 0.35, metal: 1, grain: 0.9, edge: '#86a6ff', etch: '#dfe6fb' },
  copper: { color: '#cf6f42', rough: 0.34, metal: 1, grain: 0.9, edge: '#ffc8a4', etch: '#33170d' },
  moss: { color: '#48603f', rough: 0.8, metal: 0, grain: 2.2, edge: '#7c8d72', etch: '#1c251a' },
  onyx: { color: '#40454d', rough: 0.28, metal: 0.85, grain: 0.45, edge: '#939fab', etch: '#f0eee9' },
  glacier: { color: '#a6c5d2', rough: 0.32, metal: 0.72, grain: 0.5, edge: '#deeff3', etch: '#192c39' },
  garnet: { color: '#993f51', rough: 0.4, metal: 0.76, grain: 0.8, edge: '#d7888d', etch: '#fff0df' },
  jade: { color: '#247f77', rough: 0.45, metal: 0.56, grain: 1.1, edge: '#89c7b9', etch: '#e7f6ec' },
};
/** The soft parts under the shells: a little deeper than the picker shows them, since the gym's lamps lift them. */
const BASE: Record<Avatar['base'], string> = {
  black: '#191a1f', slate: '#3a404a', bone: '#b3ab9d', navy: '#131b3a',
  forest: '#162f28', wine: '#40202d', sand: '#91795e', steel: '#405365',
};
/** What the athlete wears now. Every material reads these same values, so one change reaches them all. */
const worn = {
  shell: { value: rgb(SHELL.titanium.color) }, base: { value: rgb(BASE.black) }, accent: { value: rgb(ACCENTS.orange.color) }, light: { value: rgb(LIGHTS.white.color) },
  /** Roughness, metalness and grain of the shell. */
  feel: { value: new THREE.Vector3(SHELL.titanium.rough, SHELL.titanium.metal, SHELL.titanium.grain) },
  edge: { value: rgb(SHELL.titanium.edge) }, etch: { value: rgb(SHELL.titanium.etch) }, inlay: { value: rgb(SHELL.titanium.color) },
  number: { value: null as THREE.Texture | null }, has: { value: 0 },
};
type Follows = 'shell' | 'base' | 'accent' | 'light';

/** Two digits side by side, each filling its half. Red is the digit, green the same with a soft edge, for the bevel. */
function digits(n: number) {
  const W = 384, H = 576, c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
  c.width = W * 2; c.height = H;
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = `800 ${H}px "Avenir Next Condensed", "DIN Condensed", "Arial Narrow", Impact, sans-serif`;
  const eight = g.measureText('8'), tall = eight.actualBoundingBoxAscent + eight.actualBoundingBoxDescent, k = (H * 0.86) / tall, wide = Math.min(1.1, (W * 0.84) / ((eight.actualBoundingBoxLeft + eight.actualBoundingBoxRight) * k));
  [...String(n).padStart(2, '0')].forEach((d, i) => {
    const m = g.measureText(d), mid = (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
    g.setTransform(k * wide, 0, 0, k, W * (i + 0.5), H * 0.93 - eight.actualBoundingBoxDescent * k); g.fillText(d, -mid, 0);
  });
  const src = g.getImageData(0, 0, W * 2, H).data, w = W * 2, px = new Uint8Array(w * H * 4), R = 5;
  let a = new Float32Array(w * H), b = new Float32Array(w * H);
  for (let i = 0; i < a.length; i++) a[i] = src[i * 4 + 3];
  for (const step of [1, w, 1, w]) { // a box blur with a running sum, twice each way; the digits never touch the border
    const lines = step === 1 ? H : w, long = step === 1 ? w : H, next = step === 1 ? w : 1;
    for (let l = 0; l < lines; l++) {
      let sum = 0;
      for (let i = 0; i < long + R; i++) {
        if (i < long) sum += a[l * next + i * step];
        if (i > 2 * R) sum -= a[l * next + (i - 2 * R - 1) * step];
        if (i >= R) b[l * next + (i - R) * step] = sum / (2 * R + 1);
      }
    }
    [a, b] = [b, a];
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) { const i = y * w + x, o = ((H - 1 - y) * w + x) * 4; px[o] = src[i * 4 + 3]; px[o + 1] = a[i]; px[o + 3] = 255; }
  const t = new THREE.DataTexture(px, w, H);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

const bright = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
let shown: number | null = null;

/** Puts the player's look on every finish there is, the player's and the still copies', with no shader built again. */
export function dress(a: Avatar): void {
  const s = SHELL[a.shell], base = rgb(BASE[a.base]);
  worn.shell.value.set(s.color); worn.edge.value.set(s.edge); worn.etch.value.set(s.etch); worn.feel.value.set(s.rough, s.metal, s.grain);
  worn.base.value.copy(base); worn.accent.value.set(ACCENTS[a.accent].color); worn.light.value.set(LIGHTS[a.light].color);
  // The number on the back is laid in the shell's own material, unless that would not stand out from the base.
  const l = bright(base), m = bright(worn.shell.value);
  worn.inlay.value.set((Math.max(l, m) + 0.05) / (Math.min(l, m) + 0.05) > 2.4 ? s.color : l > 0.25 ? '#2b2b30' : '#e9e6df');
  if (a.number !== shown) { worn.number.value?.dispose(); worn.number.value = a.number === null ? null : digits(a.number); worn.has.value = a.number === null ? 0 : 1; shown = a.number; }
}

const HINGES = rig.bones.filter((b) => b.name !== 'pelvis' && b.name !== 'spine').map((b) => new THREE.Vector3(...b.from as [number, number, number]));

/** A small tile that repeats: slope across and up in red and green, how deep it lies in blue. */
function tile(n: number, height: (u: number, v: number) => number, steep: number) {
  const h = new Float32Array(n * n), px = new Uint8Array(n * n * 4), at = (x: number, y: number) => h[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = height(x / n, y / n);
  const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    px.set([byte(0.5 + (at(x + 1, y) - at(x - 1, y)) * steep), byte(0.5 + (at(x, y + 1) - at(x, y - 1)) * steep), byte(at(x, y)), 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(px, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/** Bead-blasted metal: soft round pits, all sizes mixed, no direction. */
function blast() {
  const n = 256; let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let a = Float32Array.from({ length: n * n }, rnd);
  const soften = (src: Float32Array) => src.map((_, i) => {
    const x = i % n, y = (i / n) | 0; let s = 0;
    for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) s += src[((y + q + n) % n) * n + ((x + p + n) % n)] * (2 - Math.abs(p)) * (2 - Math.abs(q));
    return s / 16;
  });
  a = soften(a);
  return tile(n, (u, v) => 0.5 + (a[Math.round(v * n) * n + Math.round(u * n)] - 0.5) * 1.7, 2);
}

/** A tight ribbed knit: columns of V shaped stitches, every second pair set back. */
const knit = () => tile(256, (u, v) => {
  const c = u * 8, a = Math.abs((c % 1) - 0.5) * 2, leg = Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, a * 0.92 + 0.04))));
  const stitch = 0.62 + 0.38 * Math.cos(2 * Math.PI * (v * 10 + a * 0.55)), rib = 0.5 + 0.5 * Math.cos((2 * Math.PI * c) / 4);
  return leg * stitch * (0.55 + 0.45 * rib) * 0.75 + rib * 0.25;
}, 1.6);

let pits: THREE.Texture | undefined, yarn: THREE.Texture | undefined;

const VERTEX = /* glsl */ `
attribute float ao;
varying vec3 vfAt, vfOut; varying float vfOpen; varying mat3 vfTurn;`;
const VERTEX_MAIN = /* glsl */ `
vfAt = position; vfOut = normal; vfOpen = ao; vfTurn = mat3(modelViewMatrix);
#ifdef USE_SKINNING
  vfTurn = vfTurn * mat3(skinMatrix);
#endif`;
const FRAGMENT = /* glsl */ `
varying vec3 vfAt, vfOut; varying float vfOpen; varying mat3 vfTurn;
uniform float fDim; uniform bool fFine; uniform vec3 fColor; uniform sampler2D fTile;
// The tile laid on from three sides. Gives the slope in the rest pose, and the height in w.
vec4 fLay(float size) {
  if (!fFine) return vec4(0., 0., 0., .5);
  vec3 p = vfAt / size, k = pow(abs(normalize(vfOut)), vec3(6.)); k /= k.x + k.y + k.z;
  vec3 a = texture2D(fTile, p.zy).rgb, b = texture2D(fTile, p.xz).rgb, c = texture2D(fTile, p.xy).rgb;
  a.xy = a.xy * 2. - 1.; b.xy = b.xy * 2. - 1.; c.xy = c.xy * 2. - 1.;
  return vec4(k.x * vec3(0., a.y, a.x) + k.y * vec3(b.x, 0., b.y) + k.z * vec3(c.xy, 0.), k.x * a.z + k.y * b.z + k.z * c.z);
}
vec3 fTilt(vec3 n, vec3 slope) { vec3 o = normalize(vfOut); return normalize(n - vfTurn * (slope - o * dot(o, slope))); }
`;

/** Finds the number on the chest or the back. x is how much of it is here, yz how its edge slopes across and up. */
const NUMBER = /* glsl */ `
uniform sampler2D fNumber; uniform float fHas; uniform vec3 fEtch, fInlay;
vec3 fDigits() {
  bool front = vfOut.z > 0.; float turn = front ? 1. : -1., tall = front ? .064 : .086, wide = tall * .667, off = front ? .0245 : .043;
  vec2 p = vec2(vfAt.x * turn, vfAt.y - (front ? 1.262 : 1.334)), gx = dFdx(vfAt.xy) * vec2(turn, 1.), gy = dFdy(vfAt.xy) * vec2(turn, 1.);
  float side = p.x < 0. ? 0. : 1.; vec2 at = vec2((p.x - (side * 2. - 1.) * off) / wide, p.y / tall) + .5, s = vec2(.5 / wide, 1. / tall);
  if (fHas < .5 || min(at.x, at.y) < 0. || max(at.x, at.y) > 1.) return vec3(0.);
  vec2 uv = vec2((side + at.x) * .5, at.y); gx *= s; gy *= s; const float e = 3. / 1024.;
  float c = textureGrad(fNumber, uv, gx, gy).g;
  vec2 slope = vec2(textureGrad(fNumber, uv + vec2(e, 0.), gx, gy).g, textureGrad(fNumber, uv + vec2(0., e * 1.333), gx, gy).g) - c;
  return vec3(textureGrad(fNumber, uv, gx, gy).r, slope.x * turn, slope.y);
}`;

interface Recipe { look: THREE.MeshPhysicalMaterialParameters; /** How much light still reaches a closed gap. */ gap?: number; /** The choice of the player that colours it. */ follows?: Follows; tile?: 'pits' | 'yarn'; head?: string; base?: string; surface?: string; tone?: string }

const RECIPES: Record<Exclude<Part, 'light'>, Recipe> = {
  shell: {
    look: { color: '#ffffff', metalness: 1, roughness: 0.43, envMapIntensity: 1 }, gap: 0.2, tile: 'pits', follows: 'shell', head: `uniform vec3 fFeel, fEdge; ${NUMBER}`,
    base: `roughnessFactor = fFeel.x; metalnessFactor = fFeel.y;`,
    surface: `vec4 pit = fLay(.02); normal = fTilt(normal, pit.xyz * .035 * fFeel.z); roughnessFactor = clamp(roughnessFactor + (pit.w - .5) * .08 * fFeel.z, .05, 1.);`,
    // Turned away from the eye, an anodised skin shows another colour. The number is burnt in: darker, duller, a hair deep.
    tone: `float edgeOn = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, fEdge, .7 * edgeOn);
      vec3 cut = fDigits(); normal = fTilt(normal, vec3(cut.yz, 0.) * 2.2);
      diffuseColor.rgb = mix(diffuseColor.rgb, fEtch, cut.x); roughnessFactor = mix(roughnessFactor, .55, cut.x); metalnessFactor = mix(metalnessFactor, .35, cut.x);`,
  },
  black: {
    look: { color: '#191a1f', metalness: 0, roughness: 0.52, envMapIntensity: 1.25, ior: 1.5, specularIntensity: 0.65 }, gap: 0.4, tile: 'pits', follows: 'base', head: `uniform vec3 fFeel; ${NUMBER}`,
    surface: `vec4 pit = fLay(.026); normal = fTilt(normal, pit.xyz * .06); roughnessFactor += (pit.w - .5) * .16;`,
    tone: `diffuseColor.rgb *= 1. + .8 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.);
      vec3 cut = fDigits(); normal = fTilt(normal, vec3(cut.yz, 0.) * -2.2);
      diffuseColor.rgb = mix(diffuseColor.rgb, fInlay, cut.x); roughnessFactor = mix(roughnessFactor, fFeel.x, cut.x); metalnessFactor = mix(metalnessFactor, fFeel.y, cut.x);`,
  },
  joint: {
    look: { color: '#212227', metalness: 0, roughness: 0.8, envMapIntensity: 1.1 }, gap: 0.45, tile: 'yarn', follows: 'base',
    surface: `vec4 knit = fLay(.0135); normal = fTilt(normal, knit.xyz * .85); roughnessFactor = .92 - .22 * knit.w;`,
    // The gaps between the threads show less on a pale yarn.
    tone: `vec2 yarn = mix(vec2(.45, 1.9), vec2(.75, .6), smoothstep(.02, .3, diffuseColor.g));
      diffuseColor.rgb *= yarn.x + yarn.y * knit.w + 1.1 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.);`,
  },
  metal: {
    look: { color: '#5b5854', metalness: 1, roughness: 0.32, anisotropy: 0.5 }, tile: 'pits',
    head: `uniform vec3 fHinge[${HINGES.length}];`,
    // Turned on a lathe: fine grooves run in circles round the nearest hinge.
    surface: `vec3 mid = fHinge[0]; for (int i = 1; i < ${HINGES.length}; i++) if (distance(vfAt, fHinge[i]) < distance(vfAt, mid)) mid = fHinge[i];
      vec3 arm = vfAt - mid, out1 = normalize(vfOut), face = abs(out1.x) > .7 ? vec3(1., 0., 0.) : vec3(0., 1., 0.);
      vec3 round1 = cross(face, arm); round1 = length(round1) > 1e-5 ? normalize(round1) : vec3(0., 0., 1.);
      float r = length(arm - face * dot(arm, face)), wave = r * 13000., clear = 1. - smoothstep(.6, 2.6, fwidth(wave));
      normal = fTilt(normal, normalize(cross(round1, face) + 1e-5) * sin(wave) * .06 * clear * step(.7, abs(dot(out1, face))));
      vec3 along = normalize(vfTurn * round1); along = normalize(along - normal * dot(along, normal)); tbn = mat3(along, cross(normal, along), normal);`,
  },
  glass: {
    look: { color: '#040507', metalness: 0, roughness: 0.3, ior: 1.5, envMapIntensity: 1, clearcoat: 1, clearcoatRoughness: 0.02 }, tile: 'pits',
    // Under the clear coat lies a dark layer, seen a little shifted, so the glass has a thickness and no face behind it.
    tone: `vec3 look1 = normalize(vViewPosition); float facing = saturate(dot(normal, look1));
      vec3 in1 = normalize(vfTurn[1]); float lift = dot(refract(-look1, normal, .66), in1);
      diffuseColor.rgb += vec3(.010, .013, .020) * smoothstep(-.1, .75, lift + .35 * facing) * facing;`,
  },
  accent: {
    look: { color: '#ff7a1f', metalness: 0, roughness: 0.5, envMapIntensity: 0.6 }, tile: 'pits', follows: 'accent',
    surface: `vec4 pit = fLay(.026); normal = fTilt(normal, pit.xyz * .06);`,
    // The film curve pales strong colours, so this one starts deeper.
    tone: `diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.35));`,
  },
  knit: {
    look: { color: '#e9e6df', metalness: 0, roughness: 0.95, envMapIntensity: 0.8 }, gap: 0.3, tile: 'yarn',
    surface: `vec4 knit = fLay(.016); normal = fTilt(normal, knit.xyz * .7);`,
    // Loose fibres catch the light along the edge.
    tone: `diffuseColor.rgb *= .5 + .7 * knit.w + .7 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.5);`,
  },
  foam: {
    look: { color: '#e9e6df', metalness: 0, roughness: 0.9, envMapIntensity: 0.8, specularIntensity: 0.5 }, gap: 0.2, tile: 'pits',
    surface: `vec4 pit = fLay(.045); normal = fTilt(normal, pit.xyz * .2); diffuseColor.rgb *= .8 + .4 * pit.w;`,
  },
  rubber: {
    look: { color: '#1b1c1f', metalness: 0, roughness: 0.6, envMapIntensity: 1 }, gap: 0.25, tile: 'pits',
    surface: `vec4 pit = fLay(.03); normal = fTilt(normal, pit.xyz * .07); roughnessFactor += (pit.w - .5) * .2;`,
  },
};

/**
 * The finish of one part, ready to put on a skinned mesh in the rest pose. It reads `position`, `normal` and `ao`.
 * Its colour follows what the player chose (see dress). `follows` picks another of those choices for a part, as in finish('knit', 0, 'accent').
 * Metal, glass, knit, foam and rubber follow nothing by themselves: set `color` on the material.
 * `ghost` is for the still copies in a replay: 0 is the player, 1 is the faintest copy.
 */
export function finish(part: Part, ghost = 0, follows?: Follows): THREE.Material {
  const dim = { value: 1 - 0.8 * ghost };
  if (part === 'light') {
    const m = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { fDim: dim, fColor: worn[follows ?? 'light'], fTalk: ghost ? { value: 0 } : signal.talk, fWrong: ghost ? { value: 0 } : signal.wrong });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vfOut, vfView;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec3 out1 = normal;
          #ifdef USE_SKINNING
            out1 = mat3(boneMatX) * normal * skinWeight.x + mat3(boneMatY) * normal * skinWeight.y + mat3(boneMatZ) * normal * skinWeight.z + mat3(boneMatW) * normal * skinWeight.w;
          #endif
          vfOut = normalMatrix * out1; vfView = -mvPosition.xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 fColor; uniform float fDim, fTalk, fWrong; varying vec3 vfOut, vfView;')
        // Just under what the bloom picks up, so it reads as lit but does not flare. A loud word takes it a little over.
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(pow(fColor, vec3(1.6)) * mix(1.5, 2.45, min(fColor.r, min(fColor.g, fColor.b))), vec3(1.55, .13, .002), fWrong) * (1. + .6 * fTalk) * fDim * fDim;\noutgoingLight *= mix(.22, 1., smoothstep(.15, .85, abs(dot(normalize(vfOut), normalize(vfView)))));\n#include <opaque_fragment>');
    };
    const paint = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { paint.call(m, s, r); cuttable(s, cut.machine); };
    m.customProgramCacheKey = () => 'finish-light';
    return m;
  }
  // A copy stands still and further off, where a fine grain cannot be seen, so it goes without. It is a switch in one shared
  // shader and not a second shader, which would have to be built, and freeze the picture, when the first copy appears.
  const r = RECIPES[part], fine = !ghost || r.tile !== 'pits' || part === 'metal', m = new THREE.MeshPhysicalMaterial(r.look);
  m.onBeforeCompile = (s) => {
    pits ??= blast(); yarn ??= knit();
    const by = follows ?? r.follows;
    Object.assign(s.uniforms, { fColor: by ? worn[by] : { value: m.color }, fFeel: worn.feel, fEdge: worn.edge, fEtch: worn.etch, fInlay: worn.inlay, fNumber: worn.number, fHas: worn.has });
    Object.assign(s.uniforms, { fDim: dim, fFine: { value: fine }, fTile: { value: r.tile === 'yarn' ? yarn : pits }, fHinge: { value: HINGES } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + VERTEX).replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_MAIN);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}${r.head ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\ndiffuseColor.rgb = fColor;\n${r.base ?? ''}\n${r.surface ?? ''}\n${r.tone ?? ''}`)
      // Gaps between the shells go dark for reflections first, then for direct light.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float open1 = mix(${(r.gap ?? 0).toFixed(2)}, 1., saturate(vfOpen)), deep = mix(.1, 1., smoothstep(0., .45, open1));
        reflectedLight.indirectDiffuse *= mix(.2, 1., open1); reflectedLight.indirectSpecular *= mix(.25, 1., open1) * deep;
        reflectedLight.directDiffuse *= deep; reflectedLight.directSpecular *= deep;`)
      .replace('#include <opaque_fragment>', `// Bright, but always under what the bloom picks up: the gym lamps glow, the body does not.
        outgoingLight *= fDim * min(1., 2.8 / max(max(outgoingLight.r, outgoingLight.g), max(outgoingLight.b, 1e-4)));\n#include <opaque_fragment>`);
    cuttable(s, cut.machine);
  };
  m.customProgramCacheKey = () => `finish-${part}`;
  return m;
}

/**
 * What the metal and the visor mirror: big soft boxes, the gym's upright lamps and its dark floor.
 * Made in the room's own directions, so use it with scene.environmentRotation at zero.
 */
export function reflections(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene(), made: { dispose(): void }[] = [];
  const add = (g: THREE.BufferGeometry, color: THREE.ColorRepresentation, power: number, soft = 0) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide, transparent: soft > 0, blending: soft ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: !soft });
    if (soft) m.onBeforeCompile = (s) => { // a lamp behind cloth: bright in the middle, falling off to its edge
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAcross;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAcross = uv * 2. - 1.;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAcross;')
        .replace('#include <opaque_fragment>', `vec2 e = smoothstep(vec2(1.), vec2(${(1 - soft).toFixed(3)}), abs(vAcross)); outgoingLight *= e.x * e.y;\n#include <opaque_fragment>`);
    };
    m.toneMapped = false; made.push(g, m);
    const o = new THREE.Mesh(g, m); room.add(o); return o;
  };
  const box = (w: number, h: number, at: [number, number, number], color: string, power: number, soft: number) => {
    const o = add(new THREE.PlaneGeometry(w, h), color, power, soft); o.position.set(...at); o.lookAt(0, 1, 0); return o;
  };
  // Walls: a little light low down, darker toward the ceiling.
  const sky = new THREE.SphereGeometry(20, 48, 24), tint = new Float32Array(sky.attributes.position.count * 3), c = new THREE.Color();
  for (let i = 0; i < tint.length / 3; i++) { const y = sky.attributes.position.getY(i) / 20; c.set(y < -0.04 ? '#232427' : '#5d6068').multiplyScalar(y < -0.04 ? 0.9 : 1.15 - 0.5 * y).toArray(tint, i * 3); }
  sky.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  (add(sky, '#ffffff', 1).material as THREE.MeshBasicMaterial).vertexColors = true;
  box(9, 5, [1.5, 7.5, 1], '#fff8ef', 4, 0.6);        // overhead soft box
  box(5, 6.5, [6.5, 3, 5.5], '#fff6ea', 4.2, 1);     // key, front of the player
  box(4, 6, [-6, 2.8, 5.5], '#e4ebff', 2.3, 1);        // cool side fill
  box(1.2, 6, [-5.5, 3, -6], '#ffe6cb', 5, 0.6);           // warm rim from behind
  for (const [x, z] of [[-8, 1.6], [-8, -2.6], [-3, -8], [2.4, -8], [7.8, -8], [9, 1]] as const) box(0.3, 5.2, [x, 2.7, z], '#ffffff', 16, 0.35);
  const wood = add(new THREE.PlaneGeometry(6, 4.4), '#c0b19d', 0.32, 0.9); wood.rotation.x = -Math.PI / 2; wood.position.set(1, -0.9, 0);
  const pmrem = new THREE.PMREMGenerator(renderer), map = pmrem.fromScene(room, 0, 0.1, 60, { size: 512, position: new THREE.Vector3(0, 1, 0) }).texture;
  pmrem.dispose(); for (const d of made) d.dispose();
  return map;
}
