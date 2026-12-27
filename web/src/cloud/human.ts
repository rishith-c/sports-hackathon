import * as THREE from 'three';
import type { Athlete } from '../game/body';
import type { Look } from '../game/look';
import type { Player } from '../game/player';
import type { Heat } from '../stage';
import { J, type PoseFrame } from '../types';
import { cut, cuttable } from './finish';
import { ACCENTS, BASES, HAIR_COLORS, JERSEYS, SKINS, type Avatar } from './avatar';

/** Mario's player in the clothes of our avatar. Nobody's face, number or team. */
const lookOf = (a: Avatar): Look => {
  const cloth = JERSEYS[a.jersey].color, accent = ACCENTS[a.accent].color;
  return {
    jersey: cloth, shorts: cloth, trim: accent, number: a.number === null ? '' : String(a.number),
    shoe: BASES[a.base].color, accent, sole: '#eeebe3', lace: a.base === 'bone' ? '#f6f4ef' : BASES[a.base].color, sock: '#efece5',
    skin: SKINS[a.skin].color, hair: HAIR_COLORS[a.hairColor].color, hairStyle: 'short', beard: false,
  };
};

/** One set of colours for the player and every still copy, so a change reaches all of them at once. */
const worn = { skin: new THREE.Color(), hair: { value: new THREE.Color() }, style: { value: new THREE.Vector2() }, ink: { value: new THREE.Vector4() } };

/**
 * His skin and cloth were made for the picture of his arena: another film curve (AgX), then more contrast and colour.
 * In the dark gym, where ours ends in ACES, each pixel is worked out as his picture shows it, and turned into the light that
 * ACES shows as that. The curve of the white studio shows colours as they are, so there his only need more light.
 */
const WHITE = globalThis.document?.documentElement.dataset.look !== 'dark';
const PICTURE = /* glsl */ `
uniform float hDim;
vec3 hisPicture(vec3 c) {
  c = max(mat3(.54481, .14042, .08882, .37380, .75411, .17886, .08138, .10540, .73232) * c * 1.32, 1e-10);
  c = clamp((log2(c) + 12.47393) / 16.5, 0., 1.);
  vec3 d = c * c, e = d * d;
  c = 15.5 * e * d - 40.14 * e * c + 31.96 * e - 6.868 * d * c + .4298 * d + .1191 * c - .00232;
  c = pow(max(mat3(1.12710, -.14133, -.14133, -.11061, 1.15782, -.11061, -.01649, -.01649, 1.25194) * c, 0.), vec3(2.2));
  c = clamp(mat3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187) * c, 0., 1.);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  c = mix(c, c * c * (3. - 2. * c), .42); c = mix(vec3(dot(c, vec3(.2126, .7152, .0722))), c, 1.16);
  return clamp(c, 0., .955);
}
vec3 forAces(vec3 c) {
  c = mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c));
  c = clamp(mat3(.64304, .05927, .00596, .31119, .93144, .06393, .04578, .00929, .93012) * c, 0., .93);
  vec3 a = .983729 * c - 1., b = .432951 * c - .0245786, k = .238081 * c + .000090537;
  c = (-b - sqrt(b * b - 4. * a * k)) / (2. * a);
  return max(mat3(1.76474, -.14703, -.03634, -.67578, 1.16025, -.16244, -.08896, -.01322, 1.19877) * c, 0.) * .5714;
}`;

type Shade = Pick<THREE.Material, 'onBeforeCompile'> & { key: () => string };
/** Mario's own shader of each material, before ours is put on top. */
const his = new WeakMap<THREE.Material, Shade>();
/** 'far' is the skin of a copy: pores and spots are smaller than a pixel there and cost the most, so it goes without. */
type Kind = 'skin' | 'far' | 'cloth' | 'plain';
/** Fits one of his materials to our room. `dim` is 1 for the player and less for the copies. */
function fit(m: THREE.MeshPhysicalMaterial, kind: Kind, dim: number, press: { value: THREE.Vector2 }, from: THREE.Material = m) {
  if (from === m) his.set(m, { onBeforeCompile: m.onBeforeCompile, key: kind === 'plain' ? () => 'shoe' : m.customProgramCacheKey.bind(m) });
  const first = his.get(from)!; his.set(m, first);
  // Hairs are cut out by their alpha, which must not reach the picture, or a white page shines through them.
  if (m.alphaToCoverage) { m.blending = THREE.CustomBlending; m.blendSrc = m.blendSrcAlpha = m.blendDstAlpha = THREE.OneFactor; m.blendDst = THREE.ZeroFactor; m.blendEquationAlpha = THREE.MaxEquation; }
  m.onBeforeCompile = (s, r) => {
    first.onBeforeCompile.call(m, s, r);
    Object.assign(s.uniforms, { hDim: { value: dim }, ...(kind === 'skin' || kind === 'far' ? { hair: worn.hair, style: worn.style, press } : kind === 'cloth' ? { hInk: worn.ink } : {}) });
    if (kind === 'far') s.fragmentShader = s.fragmentShader.replace('vec4 waves(vec3 x) {', 'vec4 waves(vec3 x) { return vec4(0.);');
    if (kind === 'skin' || kind === 'far') {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 press; attribute float under;').replace('#include <skinning_vertex>', `transformed -= objectNormal * under * .004;\n#include <skinning_vertex>\n${PRESSED}`)
        .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 back = projectionMatrix * vec4(mvPosition.xyz * (1. - .03 * under / mvPosition.z), 1.); gl_Position.z = back.z / back.w * gl_Position.w; }');
    }
    // White digits do not read on pale cloth.
    if (kind === 'cloth') s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, hInk.rgb, hInk.a * smoothstep(.3, .7, kitMask.b) * smoothstep(.5, .7, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${kind === 'cloth' ? 'uniform vec4 hInk;' : ''}${PICTURE}`)
      .replace('#include <opaque_fragment>', `outgoingLight = ${WHITE ? `mix(vec3(.92), outgoingLight * ${kind === 'skin' || kind === 'far' ? 1.45 : 1.15}, hDim)` : 'forAces(hisPicture(outgoingLight)) * hDim'};\n#include <opaque_fragment>`);
    cuttable(s, cut.human);
  };
  m.customProgramCacheKey = () => first.key() + (kind === 'far' ? '+far' : '+gym');
  return m;
}
/** The same material for a copy: it shares pictures, colours and shader, and has its own brightness. */
function twin(m: THREE.MeshPhysicalMaterial, kind: Kind, dim: number, press: { value: THREE.Vector2 }) {
  const c = new THREE.MeshPhysicalMaterial().copy(m); c.color = m.color; c.sheenColor = m.sheenColor;
  return fit(c, kind, dim, press, m);
}

/** The shadow of the skin, stepped back in the same way, so covered skin does not darken the cloth over it. */
const shadow = new THREE.MeshDepthMaterial();
shadow.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float under;').replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z -= .03 * under * projectionMatrix[2][2];'); };

/** Each finger from the thumb: how far it moves sideways, then the bend of its three joints, in degrees on top of the model's own hand. */
type Grasp = readonly (readonly [number, number, number, number])[];
const EASY: Grasp = [[-14, 6, 8, 6], [-10, 6, 12, 6], [-3, 10, 16, 8], [2.5, 2, 18, 9], [16, 18, 16, 8]];
const REACH: Grasp = [[-22, 0, 0, 0], [-9, -12, -6, -2], [-3, -13, -3, -1], [2, -25, 0, 0], [13, -10, -1, 0]];
const FLAT: Grasp = [[0, 0, 0, 0], [-2, -14, -7, -3], [0, -15, -4, -2], [0, -27, 0, 0], [4, -13, -2, 0]];
const v3 = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]), about = (at: THREE.Vector3, axis: THREE.Vector3, degrees: number) => new THREE.Matrix4().makeTranslation(at).multiply(new THREE.Matrix4().makeRotationAxis(axis, degrees * THREE.MathUtils.DEG2RAD)).multiply(new THREE.Matrix4().makeTranslation(at.clone().negate()));

const HANDS = ['hand.L', 'hand.R'] as const, FEET = ['foot.L', 'foot.R'] as const;
let PRESSED = '';
/** What was found once on a shape, for the copies that share it: by the first bone asked for, then each bone and its points. */
const found = new WeakMap<THREE.BufferGeometry, Map<string, [string, Float32Array][]>>();
/** Skin and soles that can touch the floor, by the bone that moves them, in the rest pose. */
export type Touch = { mesh: THREE.Object3D; bone: THREE.Bone; at: Float32Array }[];

/**
 * How far each point of the skin is under the clothes: 0 is bare, 1 is covered. The clothes bend a little differently
 * from the skin, so covered skin steps back in depth, and the shoulders do not come through the straps. Only 3 cm, or the far
 * side of the jersey would show in front of an open armpit.
 */
function cover(skin: THREE.BufferGeometry, clothes: THREE.BufferGeometry[]) {
  const P = skin.getAttribute('position'), N = skin.getAttribute('normal'), under = new Float32Array(P.count), CELL = 0.03, STEP = [-1, 0, 1];
  const cell = (x: number, y: number, z: number) => (Math.floor(x / CELL) + 64) * 16384 + Math.floor(y / CELL) * 128 + Math.floor(z / CELL) + 64;
  for (const g of clothes) {
    const p = g.getAttribute('position'), grid = new Map<number, number[]>();
    for (let i = 0; i < p.count; i++) { const k = cell(p.getX(i), p.getY(i), p.getZ(i)); if (!grid.has(k)) grid.set(k, []); grid.get(k)!.push(p.getX(i), p.getY(i), p.getZ(i)); }
    for (let v = 0; v < P.count; v++) {
      const x = P.getX(v), y = P.getY(v), z = P.getZ(v);
      if (y < 0.45 || y > 1.5 || Math.abs(x) > 0.26) continue;
      const a = N.getX(v), b = N.getY(v), c = N.getZ(v); let beside = 1;
      for (const i of STEP) for (const j of STEP) for (const k of STEP) {
        const near = grid.get(cell(x + i * CELL, y + j * CELL, z + k * CELL)); if (!near) continue;
        for (let q = 0; q < near.length; q += 3) { const dx = near[q] - x, dy = near[q + 1] - y, dz = near[q + 2] - z, out = dx * a + dy * b + dz * c; if (out > -0.004) beside = Math.min(beside, Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - out * out))); }
      }
      under[v] = Math.max(under[v], 1 - THREE.MathUtils.smoothstep(beside, 0.012, 0.02));
    }
  }
  skin.setAttribute('under', new THREE.BufferAttribute(under, 1));
}

/** His shoes bend at the toes: two bones that only their own skeleton knows, and moves. */
type Shod = THREE.Skeleton & { toes?: { bone: THREE.Bone; foot: THREE.Bone; side: number }[] };
/** The same kind of skeleton for another body. `of` gives that body's bone, and bones the body does not have are made new. */
function same(from: Shod, of: (b: THREE.Bone) => THREE.Bone | undefined): THREE.Skeleton {
  const bones = from.bones.map((b) => of(b) ?? new THREE.Bone()), made: Shod = new (from.constructor as typeof THREE.Skeleton)(bones, bones.map(() => new THREE.Matrix4()));
  if (from.toes) made.toes = from.toes.map((t) => ({ side: t.side, foot: of(t.foot)!, bone: bones[from.bones.indexOf(t.bone)] }));
  return made;
}

// WebGLRenderer sorts even uncullable meshes by their bounding sphere. Computing
// SkinnedMesh bounds there skins every vertex on the CPU and can dereference a
// bone while the rig is being attached. These meshes only need a sorting centre.
export function setSortBounds(mesh: THREE.SkinnedMesh) {
  if (mesh.frustumCulled || mesh.boundingSphere) return;
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  mesh.boundingSphere = g.boundingSphere!.clone();
}

/** Where the picture is made, as seen from the player's own drawing. */
type Host = { gl: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.Camera; to: THREE.WebGLRenderTarget };
let host: Host | null = null;
/** Those who wait for it. The first athlete that is drawn answers all of them. */
const waiting: ((h: Host) => void)[] = [];
/** What is built already: which body, cut or whole, and under which lamps. Every set of lamps has shaders of its own. */
const warmed = new Set<string>();
/** One at a time. */
let queue: Promise<unknown> = Promise.resolve();
/** The still copies, which are made after the player and share all they can. */
const copies: Human[] = [];
/** Set once the player's human is ready to appear: copies that are made later get ready by themselves. */
let early: Avatar | null = null;
/** The first human that was made. It brings the pictures, and the others borrow them. */
let first: Promise<{ player: Player; clothes: THREE.Object3D[]; shoes: THREE.Object3D }> | null = null, free = true;
let cloth: { key: string; jersey: THREE.MeshPhysicalMaterial; shorts: THREE.MeshPhysicalMaterial } | null = null;
let kit: typeof import('../game/kit') | null = null;
const clothKey = (a: Avatar) => `${a.jersey} ${a.accent} ${a.number}`;

/** Everything that changes without new pictures. */
function colour(a: Avatar, shoes?: THREE.Object3D) {
  const l = lookOf(a); worn.skin.set(l.skin); worn.hair.value.set(l.hair); worn.style.value.set(a.hair === 'short' ? 1 : 0, 0);
  const c = new THREE.Color(l.jersey); worn.ink.value.set(0.012, 0.013, 0.016, 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.35 ? 1 : 0);
  const parts: Record<string, [string, number]> = { upper: [l.shoe, 1], overlay: [l.shoe, 0.94], accent: [l.accent, 1], midsole: [l.sole, 1], outsole: [l.accent, 1], lace: [l.lace, 1], lining: [l.accent, 1], sock: [l.sock, 1] };
  shoes?.children.forEach((o) => { const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial, [hex, k] = parts[m.name]; m.color.set(hex).multiplyScalar(k); if (m.sheen) m.sheenColor.set(hex); });
}

/** The realistic body. It is loaded when a player first chooses it, and until then costs nothing. */
export class Human {
  /** True while the human is the body on show. */
  on = false;
  /** True while both bodies show, for the moment one turns into the other. */
  both = false;
  readonly press = { value: new THREE.Vector2() };
  /** What can touch the floor: all of each hand and foot, and the palms alone. */
  readonly touch = new Map<string, { all: Touch; palm: Touch }>();
  private group = new THREE.Group();
  private body: Athlete | null = null;
  private meshes: Record<string, THREE.SkinnedMesh> = {};
  private wants: Avatar | null = null;
  private ready: Promise<void> | null = null;
  private key = '';
  private reach = [0, 0];
  private fingers: Record<'L' | 'R', { at: THREE.Vector3[]; bend: THREE.Vector3[]; palm: THREE.Vector3 }[]> = { L: [], R: [] };

  /** `still` is undefined for the player, and 0 to 1 for the copies a replay leaves behind. */
  constructor(private into: THREE.Group, private still?: number) { if (still !== undefined) { copies.push(this); if (early) void this.prepare(early); } }
  /** The copies all fade a little toward the room, the white paper or the dark, and equally, so they stay one person. */
  private get dim() { return this.still === undefined ? 1 : WHITE ? 0.72 : 0.8; }

  wear(a: Avatar) {
    this.wants = a;
    if (a.body === 'human') void this.load(a);
    this.show();
  }

  /**
   * Loads him and builds his shaders while nothing of him shows, so that he can appear at once: whole, and also cut, for the
   * change from one body to the other. Calling it again is cheap.
   */
  async prepare(a: Avatar): Promise<void> {
    await this.load(a);
    if (this.still !== undefined) return;
    await this.warm(false); await this.warm(true);
    early = a; for (const c of copies) await c.prepare(a);
  }
  private load(a: Avatar) { return (this.ready ??= this.build(a).catch((e) => { this.ready = null; console.error('The human could not be loaded', e); })); }

  /** Shows both bodies, while one turns into the other. False when there is no human yet. */
  share(both: boolean) { this.both = both && !!this.body; this.show(); return this.both; }

  private show() {
    const a = this.wants;
    if (!a) { this.group.visible = this.both; return; }
    this.on = a.body === 'human' && !!this.body;
    this.group.visible = this.on || this.both;
    // Layers, because the machine's own parts switch `visible` for visors and gear.
    for (const m of this.into.children) if (m !== this.group) m.layers.mask = this.on && !this.both ? 0 : 1;
    if (this.on && this.dressed !== a) {
      this.dressed = a;
      void this.dress(a);
    }
  }

  private dressed: Avatar | null = null;
  private async dress(a: Avatar) {
    const { shoes } = await first!;
    if (a !== this.wants) return;
    if (this.still === undefined) colour(a, shoes);
    if (this.meshes.hair) this.meshes.hair.visible = a.hair === 'short';
    if (this.key === clothKey(a)) return;
    if (cloth!.key !== clothKey(a)) {
      const old = cloth!, l = lookOf(a);
      cloth = { key: clothKey(a), jersey: kit!.kitMaterial('jersey', l) as THREE.MeshPhysicalMaterial, shorts: kit!.kitMaterial('shorts', l) as THREE.MeshPhysicalMaterial };
      for (const m of [cloth.jersey, cloth.shorts]) fit(m, 'cloth', 1, this.press);
      // Later, so that the shader is never without a user.
      setTimeout(() => { old.jersey.dispose(); old.shorts.dispose(); }, 3000);
    }
    this.key = cloth!.key;
    for (const k of ['jersey', 'shorts'] as const) {
      const was = this.meshes[k].material as THREE.Material;
      this.meshes[k].material = this.still === undefined ? cloth![k] : twin(cloth![k], 'cloth', this.dim, this.press);
      if (this.still !== undefined) setTimeout(() => was.dispose(), 3000);
    }
  }

  private async build(a: Avatar) {
    this.listen();
    const [{ Player }, { Athlete }, cut, { default: rig }] = await Promise.all([import('../game/player'), import('../game/body'), import('../game/kit'), import('../game/assets/body.json')]);
    kit = cut;
    const names = rig.bones.map((b) => b.name), of = (s: string) => names.flatMap((n, i) => (n === 'hand.' + s || (n.startsWith('finger') && n.endsWith(s)) ? [i] : []));
    const test = (s: string) => of(s).map((i) => `b == ${i}`).join(' || ');
    // Fingers that would go into the boards are laid flat on them, as in ground.ts.
    PRESSED ||= `{ float l = 0., r = 0.; for (int i = 0; i < 4; i++) { int b = int(skinIndex[i]); if (${test('L')}) l += skinWeight[i]; if (${test('R')}) r += skinWeight[i]; }
      float d = l * press.x + r * press.y; if (d > 0. && transformed.y < .05) transformed.y = max(.0006, .05 * (transformed.y + d) / (.05 + d)); }`;
    first ??= Player.load(lookOf(a)).then((player) => {
      const get = (n: string) => player.group.getObjectByName(n) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>, shoes = get('shoes') as THREE.Object3D;
      cloth = { key: clothKey(a), jersey: get('jersey').material, shorts: get('shorts').material };
      cover(get('skin').geometry, [get('jersey').geometry, get('shorts').geometry]); colour(a, shoes);
      return { player, shoes, clothes: player.group.children.filter((g) => g !== player.body.group) };
    }).catch(error => { first = null; throw error; });
    const { player, clothes: from } = await first, near = this.still === undefined;
    const lead = near && free; if (lead) free = false;
    const body = lead ? player.body : await Athlete.load({ ...lookOf(a), hairStyle: near ? 'short' : 'shaved' });
    const skeletons = new Map<THREE.Skeleton, THREE.Skeleton>(), nameOf = new Map([...player.body.bones].map(([n, b]) => [b, n]));
    const clothes = lead ? from : from.map((g) => { const c = new THREE.Group(); c.name = g.name; return c; });
    from.forEach((g, i) => g.children.forEach((o) => {
      const src = o as THREE.SkinnedMesh, kind = src.name === 'jersey' || src.name === 'shorts' ? 'cloth' : 'plain', m = src.material as THREE.MeshPhysicalMaterial;
      if (!his.has(m)) fit(m, kind, 1, this.press);
      if (lead) return;
      if (!skeletons.has(src.skeleton)) skeletons.set(src.skeleton, same(src.skeleton, (b) => body.bones.get(nameOf.get(b)!)));
      const c = new THREE.SkinnedMesh(src.geometry, twin(m, kind, this.dim, this.press));
      c.bindMode = THREE.DetachedBindMode; c.bind(skeletons.get(src.skeleton)!, new THREE.Matrix4());
      c.name = src.name; c.frustumCulled = false; c.castShadow = c.receiveShadow = true; clothes[i].add(c);
    }));
    for (const o of body.group.children as THREE.SkinnedMesh[]) { const m = o.material as THREE.MeshPhysicalMaterial; fit(m, near ? 'skin' : 'far', this.dim, this.press); if (o.name === 'skin') { m.color = worn.skin; o.customDepthMaterial = shadow; } }
    this.group.add(body.group, ...clothes);
    this.group.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) {
        setSortBounds(o);
        this.meshes[o.name] = o;
      }
    });
    for (const s of ['L', 'R'] as const) this.fingers[s] = rig.hands[s].pads.map((pad, f) => {
      const parts = [...'abc'].map((q) => rig.bones[names.indexOf(`finger.${f + 1}.${q}.${s}`)]);
      return { at: parts.map((b) => v3(b.from)), bend: parts.map((b) => v3(b.to).sub(v3(b.from)).cross(v3(pad)).normalize()), palm: v3(rig.hands[s].palm).normalize() };
    });
    this.key = cloth!.key; this.feel(body, names);
    await this.warm(false, 3000); this.body = body; this.into.add(this.group); this.show();
  }

  /**
   * Builds his shaders and brings his pictures to the graphics chip while the machine is still on show: one piece at a time,
   * each drawn once into a picture of a few pixels. Without this he stops the page for a second or more when he first appears.
   * With `cuts` it does the same for the shaders of both bodies that can be cut, for the change from one to the other.
   */
  private warm(cuts: boolean, patience?: number) { return (queue = queue.then(() => this.heat(cuts, patience)).catch((e) => console.error('The human could not be made ready', e))); }

  /** The machine's own pieces. */
  private get theirs() { return this.into.children.filter((o): o is THREE.SkinnedMesh => o instanceof THREE.SkinnedMesh); }

  /** Waits until an athlete is drawn, which shows how. */
  private seek(patience?: number) {
    return new Promise<Host | null>((done) => {
      if (host) return done(host);
      waiting.push(done); if (patience) setTimeout(() => done(null), patience);
    });
  }
  private listen() {
    const probe = this.still === undefined && !host && this.theirs.find((o) => o.visible); if (!probe) return;
    const old = probe.onBeforeRender;
    probe.onBeforeRender = (gl, scene, camera) => { const to = gl.getRenderTarget(); if (!to) return; probe.onBeforeRender = old; host = { gl, scene, camera, to }; for (const w of waiting.splice(0)) w(host); };
  }

  private async heat(cuts: boolean, patience?: number) {
    const at = await this.seek(patience); if (!at) return;
    const { gl, scene, camera, to } = at, him: THREE.SkinnedMesh[] = [], rest = (ms = 16) => new Promise((z) => setTimeout(z, ms));
    // A player's body has pieces of its own, the copies share theirs.
    const key = () => { const l: string[] = []; scene.traverseVisible((o) => { if ((o as THREE.Light).isLight) l.push(o.type + o.castShadow); }); return [this.still === undefined ? this.group.uuid : 'far', cuts, ...l.sort()].join(); };
    this.group.traverse((o) => { if (o instanceof THREE.SkinnedMesh) him.push(o); });
    const all = cuts ? [...him, ...this.theirs] : him, small = to.clone(); small.setSize(8, 8);
    const inside = (run: () => void) => { const was = gl.getRenderTarget(); gl.setRenderTarget(small); try { run(); } finally { gl.setRenderTarget(was); } };
    /** Does something with the material as it is during a change. */
    const as = (m: THREE.SkinnedMesh, run: () => void) => { const mat = m.material as THREE.Material, was = mat.defines; if (cuts) { mat.defines = { ...was, CUT: '' }; mat.needsUpdate = true; } run(); if (cuts) { mat.defines = was; mat.needsUpdate = true; } };
    // Again from the start when the lamps change meanwhile.
    for (let lamps = key(); !warmed.has(lamps); lamps = key()) {
      const built: Promise<unknown>[] = [];
      for (const m of all) { as(m, () => inside(() => { built.push(gl.compileAsync(m, camera, scene)); })); await rest(0); }
      await Promise.all(built);
      for (const m of all) {
        if (key() !== lamps) break;
        // Drawn alone, straight in the scene, as his body may not stand in it. The rest is on no layer for a moment, and the lamps stay.
        const home = m.parent!, i = home.children.indexOf(m), seen = m.visible, layer = m.layers.mask, masks: [THREE.Object3D, number][] = [];
        scene.traverse((o) => { if (o !== m && !(o as THREE.Light).isLight && o.layers.mask) { masks.push([o, o.layers.mask]); o.layers.mask = 0; } });
        scene.add(m); m.visible = true; m.layers.mask = 1;
        try { as(m, () => inside(() => gl.render(scene, camera))); } finally { scene.remove(m); home.children.splice(i, 0, m); m.parent = home; m.visible = seen; m.layers.mask = layer; for (const [o, k] of masks) o.layers.mask = k; }
        await rest();
      }
      if (key() === lamps) warmed.add(lamps);
    }
    small.dispose();
  }

  /** Finds the skin of the hands and the soles of the shoes. */
  private feel(body: Athlete, names: string[]) {
    const nameOf = new Map([...body.bones].map(([n, b]) => [b, n]));
    const sort = (m: THREE.SkinnedMesh, bones: THREE.Bone[], keep: (y: number) => boolean): Touch => {
      const known = found.get(m.geometry)?.get(nameOf.get(bones[0])!); if (known) return known.map(([n, at]) => ({ mesh: m, bone: body.bones.get(n)!, at }));
      const p = m.geometry.getAttribute('position'), si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), out = new Map<THREE.Bone, number[]>();
      // A toe counts as the foot, so that he stands and lifts his feet exactly as the machine does.
      const foot = new Map((m.skeleton as Shod).toes?.map((t) => [t.bone, t.foot])), owner = m.skeleton.bones.map((b) => foot.get(b) ?? b);
      for (let v = 0; v < p.count; v++) {
        if (!keep(p.getY(v))) continue;
        const held = new Map<THREE.Bone, number>(); for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w) { const b = owner[si.getComponent(v, k)]; held.set(b, (held.get(b) ?? 0) + w); } }
        for (const [b, w] of held) if (w >= 0.6 && bones.includes(b)) { if (!out.has(b)) out.set(b, []); out.get(b)!.push(p.getX(v), p.getY(v), p.getZ(v)); }
      }
      const all = [...out].map(([bone, at]) => ({ mesh: m, bone, at: Float32Array.from(at) }));
      if (!found.has(m.geometry)) found.set(m.geometry, new Map()); found.get(m.geometry)!.set(nameOf.get(bones[0])!, all.map((t) => [nameOf.get(t.bone)!, t.at]));
      return all;
    };
    for (const h of HANDS) {
      const all = sort(this.meshes.skin, names.filter((n) => n === h || (n.startsWith('finger') && n.endsWith(h.slice(-1)))).map((n) => body.bones.get(n)!), () => true);
      this.touch.set(h, { all, palm: all.filter((t) => t.bone === body.bones.get(h)) });
    }
    for (const f of FEET) { const all = ['outsole', 'midsole'].flatMap((n) => sort(this.meshes[n], [body.bones.get(f)!], (y) => y < 0.04)); this.touch.set(f, { all, palm: all }); }
  }

  pose(f: PoseFrame, heat: Heat) {
    if (!this.on && !this.both) return;
    this.body!.pose(f, heat);
    HANDS.forEach((h, k) => { const [wrist, shoulder] = k ? [J.rightWrist, J.rightShoulder] : [J.leftWrist, J.leftShoulder]; const [x, y, z] = [0, 1, 2].map((i) => f.joints[wrist * 3 + i] - f.joints[shoulder * 3 + i]); this.reach[k] = THREE.MathUtils.smoothstep(y / (Math.hypot(x, y, z) || 1), -0.55, 0.15); this.lay(h, 0); });
  }

  /** Sets the fingers: easy, straight when the arm reaches out or up, and flat on the floor when `flat` is 1. */
  lay(hand: 'hand.L' | 'hand.R', flat: number) {
    const bones = this.body!.bones, to = bones.get(hand)!.matrixWorld, s = hand.slice(-1) as 'L' | 'R', k = s === 'L' ? 1 : -1, up = this.reach[s === 'L' ? 0 : 1];
    this.fingers[s].forEach(({ at, bend, palm }, i) => {
      const turn = (q: number) => THREE.MathUtils.lerp(THREE.MathUtils.lerp(EASY[i][q], REACH[i][q], up), FLAT[i][q], flat), m = about(at[0], palm, k * turn(0));
      for (let q = 0; q < 3; q++) bones.get(`finger.${i + 1}.${'abc'[q]}.${s}`)!.matrixWorld.multiplyMatrices(to, m.multiply(about(at[q], bend[q], turn(q + 1))));
    });
  }

  dispose() { this.group.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose(); }); this.body?.dispose(); }
}
