import * as THREE from 'three';
import type { Athlete } from '../game/body';
import type { Look } from '../game/look';
import type { Player } from '../game/player';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import { ACCENTS, BASES, HAIR_COLORS, SHELLS, SKINS, type Avatar } from './avatar';

/** Mario's player in the clothes of our avatar. Nobody's face, number or team. */
const lookOf = (a: Avatar): Look => {
  const cloth = SHELLS[a.shell].color, accent = ACCENTS[a.accent].color;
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
 * Ours ends in ACES. So each pixel is worked out as his picture shows it, and turned into the light that ACES shows as that.
 */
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
type Kind = 'skin' | 'cloth' | 'plain';
/** Fits one of his materials to our gym. `dim` is 1 for the player and less for the copies. */
function fit(m: THREE.MeshPhysicalMaterial, kind: Kind, dim: number, press: { value: THREE.Vector2 }, from: THREE.Material = m) {
  if (from === m) his.set(m, { onBeforeCompile: m.onBeforeCompile, key: kind === 'plain' ? () => 'shoe' : m.customProgramCacheKey.bind(m) });
  const first = his.get(from)!; his.set(m, first);
  m.onBeforeCompile = (s, r) => {
    first.onBeforeCompile.call(m, s, r);
    Object.assign(s.uniforms, { hDim: { value: dim }, ...(kind === 'skin' ? { hair: worn.hair, style: worn.style, press } : kind === 'cloth' ? { hInk: worn.ink } : {}) });
    if (kind === 'skin') {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec2 press; attribute float under;').replace('#include <skinning_vertex>', `transformed -= objectNormal * under * .004;\n#include <skinning_vertex>\n${PRESSED}`)
        .replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 back = projectionMatrix * vec4(mvPosition.xyz * (1. - .1 * under / mvPosition.z), 1.); gl_Position.z = back.z / back.w * gl_Position.w; }');
    }
    // White digits do not read on pale cloth.
    if (kind === 'cloth') s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, hInk.rgb, hInk.a * smoothstep(.3, .7, kitMask.b) * smoothstep(.5, .7, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b))));');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${kind === 'cloth' ? 'uniform vec4 hInk;' : ''}${PICTURE}`)
      .replace('#include <opaque_fragment>', 'outgoingLight = forAces(hisPicture(outgoingLight)) * hDim;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => first.key() + '+gym';
  return m;
}
/** The same material for a copy: it shares pictures, colours and shader, and has its own brightness. */
function twin(m: THREE.MeshPhysicalMaterial, kind: Kind, dim: number, press: { value: THREE.Vector2 }) {
  const c = new THREE.MeshPhysicalMaterial().copy(m); c.color = m.color; c.sheenColor = m.sheenColor;
  return fit(c, kind, dim, press, m);
}

/** The shadow of the skin, stepped back in the same way, so covered skin does not darken the cloth over it. */
const shadow = new THREE.MeshDepthMaterial();
shadow.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float under;').replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z -= .1 * under * projectionMatrix[2][2];'); };

const HANDS = ['hand.L', 'hand.R'] as const, FEET = ['foot.L', 'foot.R'] as const;
let PRESSED = '';
/** Skin and soles that can touch the floor, by the bone that moves them, in the rest pose. */
export type Touch = { mesh: THREE.Object3D; bone: THREE.Bone; at: Float32Array }[];

/**
 * How far each point of the skin is under the clothes: 0 is bare, 1 is covered. The clothes bend a little differently
 * from the skin, so covered skin steps back in depth, and a raised arm does not push the chest through the jersey.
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

/** The first human that was made. It brings the pictures, and the others borrow them. */
let first: Promise<{ player: Player; clothes: THREE.Object3D[]; shoes: THREE.Object3D }> | null = null, free = true;
let cloth: { key: string; jersey: THREE.MeshPhysicalMaterial; shorts: THREE.MeshPhysicalMaterial } | null = null;
let kit: typeof import('../game/kit') | null = null;
const clothKey = (a: Avatar) => `${a.shell} ${a.accent} ${a.number}`;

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
  readonly press = { value: new THREE.Vector2() };
  /** What can touch the floor: all of each hand and foot, and the palms alone. */
  readonly touch = new Map<string, { all: Touch; palm: Touch }>();
  private group = new THREE.Group();
  private body: Athlete | null = null;
  private meshes: Record<string, THREE.SkinnedMesh> = {};
  private wants: Avatar | null = null;
  private ready: Promise<void> | null = null;
  private key = '';
  private dim: number;

  /** `still` is undefined for the player, and 0 to 1 for the copies a replay leaves behind. */
  constructor(private into: THREE.Group, private still?: number) { this.dim = 1 - 0.8 * (still ?? 0); }

  wear(a: Avatar) {
    this.wants = a;
    if (a.body === 'human') this.ready ??= this.build(a).catch((e) => { this.ready = null; console.error('The human could not be loaded', e); });
    this.show();
  }

  private show() {
    const a = this.wants;
    if (!a) return;
    this.on = a.body === 'human' && !!this.body;
    this.group.visible = this.on;
    // Layers, because the machine's own parts switch `visible` for visors and gear.
    for (const m of this.into.children) if (m !== this.group) m.layers.mask = this.on ? 0 : 1;
    if (this.on) void this.dress(a);
  }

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
    });
    const { player, clothes: from } = await first, near = this.still === undefined;
    const lead = near && free; if (lead) free = false;
    const body = lead ? player.body : await Athlete.load({ ...lookOf(a), hairStyle: near ? 'short' : 'shaved' });
    const skeletons = new Map<string, THREE.Skeleton>(), nameOf = new Map([...player.body.bones].map(([n, b]) => [b, n]));
    const clothes = lead ? from : from.map((g) => { const c = new THREE.Group(); c.name = g.name; return c; });
    from.forEach((g, i) => g.children.forEach((o) => {
      const src = o as THREE.SkinnedMesh, kind = src.name === 'jersey' || src.name === 'shorts' ? 'cloth' : 'plain', m = src.material as THREE.MeshPhysicalMaterial;
      if (!his.has(m)) fit(m, kind, 1, this.press);
      if (lead) return;
      const list = src.skeleton.bones.map((b) => nameOf.get(b)!), id = list.join();
      if (!skeletons.has(id)) skeletons.set(id, new THREE.Skeleton(list.map((n) => body.bones.get(n)!), list.map(() => new THREE.Matrix4())));
      const c = new THREE.SkinnedMesh(src.geometry, twin(m, kind, this.dim, this.press));
      c.bindMode = THREE.DetachedBindMode; c.bind(skeletons.get(id)!, new THREE.Matrix4());
      c.name = src.name; c.frustumCulled = false; c.castShadow = c.receiveShadow = true; clothes[i].add(c);
    }));
    for (const o of body.group.children as THREE.SkinnedMesh[]) { const m = o.material as THREE.MeshPhysicalMaterial; fit(m, 'skin', this.dim, this.press); if (o.name === 'skin') { m.color = worn.skin; o.customDepthMaterial = shadow; } }
    this.group.add(body.group, ...clothes);
    this.group.traverse((o) => { if (o instanceof THREE.SkinnedMesh) this.meshes[o.name] = o; });
    this.key = cloth!.key; this.feel(body, names);
    this.body = body; this.into.add(this.group); this.show();
  }

  /** Finds the skin of the hands and the soles of the shoes. */
  private feel(body: Athlete, names: string[]) {
    const sort = (m: THREE.SkinnedMesh, bones: THREE.Bone[], keep: (y: number) => boolean) => {
      const p = m.geometry.getAttribute('position'), si = m.geometry.getAttribute('skinIndex'), sw = m.geometry.getAttribute('skinWeight'), out = new Map<THREE.Bone, number[]>();
      for (let v = 0; v < p.count; v++) for (let k = 0; k < 4; k++) {
        const b = m.skeleton.bones[si.getComponent(v, k)];
        if (sw.getComponent(v, k) < 0.6 || !bones.includes(b) || !keep(p.getY(v))) continue;
        if (!out.has(b)) out.set(b, []); out.get(b)!.push(p.getX(v), p.getY(v), p.getZ(v));
      }
      return [...out].map(([bone, at]) => ({ mesh: m, bone, at: Float32Array.from(at) }));
    };
    for (const h of HANDS) {
      const all = sort(this.meshes.skin, names.filter((n) => n === h || (n.startsWith('finger') && n.endsWith(h.slice(-1)))).map((n) => body.bones.get(n)!), () => true);
      this.touch.set(h, { all, palm: all.filter((t) => t.bone === body.bones.get(h)) });
    }
    for (const f of FEET) { const all = ['outsole', 'midsole'].flatMap((n) => sort(this.meshes[n], [body.bones.get(f)!], (y) => y < 0.04)); this.touch.set(f, { all, palm: all }); }
  }

  pose(f: PoseFrame, heat: Heat) { if (this.on) this.body!.pose(f, heat); }

  /** Opens the fingers of a hand that is put on the floor: 0 is as posed, 1 is straight. */
  lay(hand: 'hand.L' | 'hand.R', flat: number) {
    const bones = this.body!.bones, to = bones.get(hand)!.matrixWorld.elements;
    for (const [n, b] of bones) if (n.startsWith('finger') && n.endsWith(hand.slice(-1))) { const e = b.matrixWorld.elements; for (let i = 0; i < 16; i++) e[i] += (to[i] - e[i]) * flat; }
  }

  dispose() { this.group.traverse((o) => { if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose(); }); this.body?.dispose(); }
}
