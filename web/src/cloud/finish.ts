import * as THREE from 'three';
import rig from '../game/assets/athlete.json';

/** What a piece of the athlete is made of. */
export type Part = 'shell' | 'black' | 'joint' | 'glass' | 'light' | 'accent' | 'metal';

/** The line on the visor: `talk` 0 to 1 makes it breathe with the coach's voice, `wrong` 0 to 1 turns it orange. */
export const signal = { talk: { value: 0 }, wrong: { value: 0 } };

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
uniform float fDim; uniform sampler2D fTile;
// The tile laid on from three sides. Gives the slope in the rest pose, and the height in w.
vec4 fLay(float size) {
  vec3 p = vfAt / size, k = pow(abs(normalize(vfOut)), vec3(6.)); k /= k.x + k.y + k.z;
  vec3 a = texture2D(fTile, p.zy).rgb, b = texture2D(fTile, p.xz).rgb, c = texture2D(fTile, p.xy).rgb;
  a.xy = a.xy * 2. - 1.; b.xy = b.xy * 2. - 1.; c.xy = c.xy * 2. - 1.;
  return vec4(k.x * vec3(0., a.y, a.x) + k.y * vec3(b.x, 0., b.y) + k.z * vec3(c.xy, 0.), k.x * a.z + k.y * b.z + k.z * c.z);
}
vec3 fTilt(vec3 n, vec3 slope) { vec3 o = normalize(vfOut); return normalize(n - vfTurn * (slope - o * dot(o, slope))); }
`;

interface Recipe { look: THREE.MeshPhysicalMaterialParameters; /** How much light still reaches a closed gap. */ gap?: number; tile?: 'pits' | 'yarn'; head?: string; surface?: string; tone?: string }

const RECIPES: Record<Exclude<Part, 'light'>, Recipe> = {
  shell: {
    look: { color: '#cfbca4', metalness: 1, roughness: 0.43, envMapIntensity: 1 }, tile: 'pits',
    surface: `vec4 pit = fLay(.02);
      normal = fTilt(normal, pit.xyz * .035);
      roughnessFactor = clamp(roughnessFactor + (pit.w - .5) * .08, .05, 1.);`,
    // Anodised titanium: warm straight on, a cooler silver where it turns away.
    tone: `float edgeOn = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.66, .65, .67), .7 * edgeOn);`,
  },
  black: {
    look: { color: '#191a1f', metalness: 0, roughness: 0.52, envMapIntensity: 1.25, ior: 1.5 }, gap: 0.4, tile: 'pits',
    surface: `vec4 pit = fLay(.026); normal = fTilt(normal, pit.xyz * .06); roughnessFactor += (pit.w - .5) * .16;`,
    tone: `diffuseColor.rgb *= 1. + 1.6 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.);`,
  },
  joint: {
    look: { color: '#212227', metalness: 0, roughness: 0.8, envMapIntensity: 1.1 }, gap: 0.45, tile: 'yarn',
    surface: `vec4 knit = fLay(.0135); normal = fTilt(normal, knit.xyz * .85); roughnessFactor = .92 - .22 * knit.w;`,
    tone: `diffuseColor.rgb *= .35 + 1.5 * knit.w + 1.1 * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.);`,
  },
  metal: {
    look: { color: '#5b5854', metalness: 1, roughness: 0.24, anisotropy: 0.75 }, tile: 'pits',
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
  // Our orange, #ff7a1f, once the film curve has paled it.
  accent: {
    look: { color: '#f8600c', metalness: 0, roughness: 0.5, envMapIntensity: 0.6 }, tile: 'pits',
    surface: `vec4 pit = fLay(.026); normal = fTilt(normal, pit.xyz * .06);`,
  },
};

/**
 * The finish of one part, ready to put on a skinned mesh in the rest pose. It reads `position`, `normal` and `ao`.
 * `ghost` is for the still copies in a replay: 0 is the player, 1 is the faintest copy.
 */
export function finish(part: Part, ghost = 0): THREE.Material {
  const dim = { value: 1 - 0.8 * ghost };
  if (part === 'light') {
    const m = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { fDim: dim, fTalk: ghost ? { value: 0 } : signal.talk, fWrong: ghost ? { value: 0 } : signal.wrong });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vfOut, vfView;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec3 out1 = normal;
          #ifdef USE_SKINNING
            out1 = mat3(boneMatX) * normal * skinWeight.x + mat3(boneMatY) * normal * skinWeight.y + mat3(boneMatZ) * normal * skinWeight.z + mat3(boneMatW) * normal * skinWeight.w;
          #endif
          vfOut = normalMatrix * out1; vfView = -mvPosition.xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float fDim, fTalk, fWrong; varying vec3 vfOut, vfView;')
        // Just under what the bloom picks up, so it reads as lit but does not flare. A loud word takes it a little over.
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(vec3(2.35, 2.42, 2.5), vec3(1.55, .13, .002), fWrong) * (1. + .6 * fTalk) * fDim * fDim;\noutgoingLight *= mix(.22, 1., smoothstep(.15, .85, abs(dot(normalize(vfOut), normalize(vfView)))));\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'finish-light';
    return m;
  }
  // A copy stands still and further off, where a fine grain cannot be seen, so it goes without.
  const r = RECIPES[part], fine = !ghost || r.tile !== 'pits' || part === 'metal', m = new THREE.MeshPhysicalMaterial(r.look);
  m.onBeforeCompile = (s) => {
    pits ??= blast(); yarn ??= knit();
    Object.assign(s.uniforms, { fDim: dim, fTile: { value: r.tile === 'yarn' ? yarn : pits }, fHinge: { value: HINGES } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + VERTEX).replace('#include <begin_vertex>', '#include <begin_vertex>' + VERTEX_MAIN);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT}${r.head ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${fine ? r.surface ?? '' : ''}\n${r.tone ?? ''}`)
      // Gaps between the shells go dark for reflections first, then for direct light.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        float open1 = mix(${(r.gap ?? 0).toFixed(2)}, 1., saturate(vfOpen)), deep = mix(.1, 1., smoothstep(0., .5, open1));
        reflectedLight.indirectDiffuse *= mix(.2, 1., open1); reflectedLight.indirectSpecular *= mix(.25, 1., open1) * deep;
        reflectedLight.directDiffuse *= deep; reflectedLight.directSpecular *= deep;`)
      .replace('#include <opaque_fragment>', `// Bright, but always under what the bloom picks up: the gym lamps glow, the body does not.
        outgoingLight *= fDim * min(1., 2.8 / max(max(outgoingLight.r, outgoingLight.g), max(outgoingLight.b, 1e-4)));\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `finish-${part}-${fine}`;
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
