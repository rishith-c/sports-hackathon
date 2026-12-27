import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import { J, type PoseFrame } from '../types';
import bodyUrl from './assets/body.glb?url';
import rig from './assets/body.json';
import type { Look } from './look';

const V3 = THREE.Vector3, Q = THREE.Quaternion, X = new V3(1, 0, 0), rad = THREE.MathUtils.degToRad, ease = THREE.MathUtils.smoothstep;
const v3 = (a: number[]) => new V3(a[0], a[1], a[2]);
const names = rig.bones.map((b) => b.name);
const rest = new Map(rig.bones.map((b) => [b.name, { from: v3(b.from), to: v3(b.to) }]));
const dirOf = (n: string) => rest.get(n)!.to.clone().sub(rest.get(n)!.from).normalize();
const lenOf = (n: string) => rest.get(n)!.to.distanceTo(rest.get(n)!.from);

/** A turn made of a main direction and a second one that says how it is rolled. */
function basis(dir: THREE.Vector3, hint: THREE.Vector3) {
  const y = dir.clone().normalize(), x = hint.clone().addScaledVector(y, -hint.dot(y)).normalize();
  return new Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new V3().crossVectors(x, y)));
}
const turn = (d0: THREE.Vector3, h0: THREE.Vector3, d1: THREE.Vector3, h1: THREE.Vector3) => basis(d1, h1).multiply(basis(d0, h0).invert());

/** Splits the turn from `a` to `b` into a swing of a limb and a twist about it. */
function parts(a: THREE.Quaternion, b: THREE.Quaternion, limb: THREE.Vector3) {
  const rel = a.clone().invert().multiply(b), swing = new Q().setFromUnitVectors(limb, limb.clone().applyQuaternion(rel).normalize());
  const t = swing.clone().invert().multiply(rel), twist = 2 * Math.atan2(t.x * limb.x + t.y * limb.y + t.z * limb.z, t.w);
  return { swing, twist: Math.atan2(Math.sin(twist), Math.cos(twist)) };
}
function halfway(a: THREE.Quaternion, b: THREE.Quaternion, limb: THREE.Vector3) {
  const { swing, twist } = parts(a, b, limb);
  return a.clone().multiply(new Q().slerp(swing, 0.5)).multiply(new Q().setFromAxisAngle(limb, twist / 2));
}
/** A turn about a fixed point. */
const about = (at: THREE.Vector3, q: THREE.Quaternion) => new THREE.Matrix4().makeTranslation(at).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(at.clone().negate()));

/** Where the ball is and how firmly the hand holds it: 1 with every finger on it, 0 with the hand free. */
export interface Grip { ball: [number, number, number]; hold: number }

const BALL = 0.1195;
/** Free hands, in degrees, thumb first: spread, then the bend of each of the three joints. */
type Fingers = [spread: number, a: number, b: number, c: number][];
const EASY: Fingers = [[4, 6, 10, 10], [2, 16, 22, 10], [0, 20, 26, 12], [-1, 23, 28, 13], [-3, 22, 26, 12]];
const LOOSE: Fingers = [[8, 4, 8, 6], [2, 30, 14, 7], [0, 27, 16, 8], [-2, 17, 18, 9], [-6, 9, 16, 9]];
const OPEN: Fingers = [[10, -4, 0, 0], [5, -4, 5, 2], [1, -1, 6, 3], [-3, 2, 7, 3], [-8, 0, 6, 3]];
const ON_BALL = [12, 6, 1, -5, -12];

const SIDES = (['L', 'R'] as const).map((s) => {
  const h = rig.hands[s], along = v3(h.along), palm = v3(h.palm), k = s === 'L' ? 1 : -1;
  const joints = [1, 2, 3, 4, 5].map((f) => [...['a', 'b', 'c'].map((p) => rest.get(`finger.${f}.${p}.${s}`)!.from), rest.get(`finger.${f}.c.${s}`)!.to]);
  const out = joints[1][0].clone().sub(joints[4][0]), sign = Math.sign(new V3().crossVectors(palm, along).dot(out));
  const fingers = joints.map((j, f) => {
    const pad = v3(h.pads[f]), bend = [0, 1, 2].map((i) => { const d = j[i + 1].clone().sub(j[i]).normalize(); return new V3().crossVectors(d, pad).normalize(); });
    // Skin that meets the ball: under the two middle joints and in the centre of the finger tip.
    const skin = [j[1].clone().addScaledVector(pad, 0.0092), j[2].clone().addScaledVector(pad, 0.0078), j[2].clone().lerp(j[3], 0.62).addScaledVector(pad, 0.0072)];
    return { j, bend, skin };
  });
  return { s, k, along, palm, sign, fingers };
});

const files = new Map<string, Promise<THREE.Group>>();
const load = (url: string) => {
  if (!files.has(url)) files.set(url, new GLTFLoader().loadAsync(url).then((g) => g.scene));
  return files.get(url)!;
};

const SHELLS = 16;
let curls: THREE.BufferGeometry | null = null;
/** The scalp, stacked: each copy sits a little higher, and the shader leaves only the hairs that reach it. */
function stack(g: THREE.BufferGeometry) {
  if (curls) return curls;
  const out = new THREE.BufferGeometry(), n = g.getAttribute('position').count, index = g.index!;
  for (const [name, size, norm] of [['position', 3, false], ['normal', 3, false], ['skinIndex', 4, false], ['skinWeight', 4, false], ['_mask', 4, false]] as const) {
    const a = g.getAttribute(name), to = new Float32Array(n * size * SHELLS);
    for (let s = 0; s < SHELLS; s++) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) to[(s * n + i) * size + k] = a.getComponent(i, k);
    out.setAttribute(name, name === 'skinIndex' ? new THREE.BufferAttribute(Uint16Array.from(to), size) : new THREE.BufferAttribute(to, size, norm));
  }
  const shell = new Float32Array(n * SHELLS), tri = new Uint32Array(index.count * SHELLS);
  for (let s = 0; s < SHELLS; s++) { shell.fill((s + 0.5) / SHELLS, s * n, (s + 1) * n); for (let i = 0; i < index.count; i++) tri[s * index.count + i] = index.getX(i) + s * n; }
  out.setAttribute('shell', new THREE.BufferAttribute(shell, 1)); out.setIndex(new THREE.BufferAttribute(tri, 1));
  return (curls = out);
}

/** Upper lashes: fine hairs along the edge of the lid, longer towards the outside. Without them an eye looks like glass. */
function lashes(): THREE.BufferGeometry {
  const at: number[] = [], index: number[] = [], count = 52, mid = new V3(0.0326, 1.5737, 0.1218), r = 0.0122;
  for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
    const u = (i / (count - 1)) * 2 - 1, n = Math.sin(i * 12.9898 + side) * 43758.5453, chance = n - Math.floor(n), x = u * 0.0119, y = 1.5789 - 34 * x * x;
    const z = mid.z + Math.sqrt(Math.max(0, r * r - x * x - (y - mid.y) ** 2)) + 0.0008, dir = new V3(u * 0.55 + (chance - 0.5) * 0.3, 0.12, 1).normalize(), long = (0.0040 + 0.0020 * Math.max(0, u)) * (0.75 + 0.45 * chance);
    for (let k = 0; k < 4; k++) {
      const t = k / 3, half = 0.00016 * (1 - 0.85 * t), px = x + dir.x * long * t, base = at.length / 3;
      for (const e of [-1, 1]) at.push(side * (mid.x + px) + e * half, y + dir.y * long * t + long * 0.55 * t * t, z + dir.z * long * t);
      if (k < 3) index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const out = new THREE.BufferGeometry(), n = at.length / 3, bones = new Uint16Array(n * 4), weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { bones[i * 4] = names.indexOf('head'); weights[i * 4] = 1; }
  out.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); out.setIndex(index);
  out.setAttribute('skinIndex', new THREE.BufferAttribute(bones, 4)); out.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4));
  return out;
}

/** The bare athlete: skin, eyes and hair, moved by the same 33 joints as the camera gives. Kit and shoes hang on `bones`. */
export class Athlete implements BodyView {
  readonly group = new THREE.Group();
  /** Every bone. `matrixWorld` takes a rest-pose vertex straight to its place in the world. */
  readonly bones = new Map(names.map((n) => [n, new THREE.Bone()]));
  /** All bones in the order of the model's skin indices, for anything else that is skinned the same way. */
  readonly skeleton = new THREE.Skeleton(names.map((n) => this.bones.get(n)!), names.map(() => new THREE.Matrix4()));
  private hot = { value: names.map(() => 0) };
  private materials: THREE.Material[] = [];
  private size = 0;
  /** Finger angles of the last frame and its time, so fingers open and close smoothly. */
  private fingers = { t: NaN, at: new Float32Array(40) };

  static async load(look: Look) { return new Athlete(await load(bodyUrl), look); }

  private constructor(scene: THREE.Group, look: Look) {
    const part = (name: string) => scene.getObjectByName(name) as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    const add = (geometry: THREE.BufferGeometry, material: THREE.MeshPhysicalMaterial, kind: keyof typeof SHADERS) => {
      material.onBeforeCompile = (s) => {
        const [vertex, paint, light] = SHADERS[kind];
        Object.assign(s.uniforms, { hot: this.hot, hair: { value: new THREE.Color(look.hair) }, style: { value: new THREE.Vector2(look.hairStyle === 'short' ? 1 : 0, look.beard ? 1 : 0) } });
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vRest; varying float vHot; varying vec4 vMask, vTone; varying float vShell; uniform float hot[${names.length}];\n#ifdef HAIR\nattribute float shell;\n#endif\n#ifndef EYE\nattribute vec4 _mask;\n#endif\n#ifdef SKIN\nattribute vec4 _tone;\n#endif`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRest = position; vHot = 0.; vMask = vTone = vec4(0.); vShell = 0.;\n#ifndef EYE\nfor (int i = 0; i < 4; i++) vHot += skinWeight[i] * hot[int(skinIndex[i])];\n#endif\n${vertex}`)
          // Skin glows softly past the edge of the light, so its own shadow must start a little later.
          .replace('#include <shadowmap_vertex>', kind === 'eye' ? '#include <shadowmap_vertex>' : THREE.ShaderChunk.shadowmap_vertex.replace('directionalLightShadows[ i ].shadowNormalBias', '(directionalLightShadows[ i ].shadowNormalBias + .007)'));
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vHot; varying vec4 vMask, vTone; varying float vShell; uniform vec3 hair; uniform vec2 style;\n' + NOISE)
          .replace('#include <map_fragment>', '').replace('#include <color_fragment>', paint)
          .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('// Light reflected by the specular interface', 'irradiance = softLight( dot( geometryNormal, directLight.direction ) ) * directLight.color;\n// Light reflected by the specular interface'))
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;')
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bump(normal, relief, -vViewPosition);')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vHot * mix(vec3(.9, .16, .02), vec3(1.6, .8, .25), vHot);')
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= wet;\n#endif')
          .replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace('* aoMapIntensity', '* bakedShade()') + '\n' + light);
      };
      material.defines = { ...material.defines, [kind.toUpperCase()]: '' };
      material.customProgramCacheKey = () => 'body-' + kind;
      this.materials.push(material);
      // The model's vertices already stand in the rest pose, so each bone only needs one matrix: rest pose to now.
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.bindMode = THREE.DetachedBindMode; mesh.bind(this.skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = kind === 'skin'; mesh.name = kind;
      this.group.add(mesh);
    };

    const skin = part('skin'), { normalMap, map } = skin.material;
    normalMap!.anisotropy = 8; map!.colorSpace = THREE.NoColorSpace;
    add(skin.geometry, new THREE.MeshPhysicalMaterial({ color: look.skin, normalMap, normalScale: new THREE.Vector2(1.7, 1.7), aoMap: map, aoMapIntensity: 1, roughness: 0.5, ior: 1.4, specularIntensity: 0.6, clearcoat: 1, clearcoatRoughness: 0.3 }), 'skin');
    const eye = part('eye').geometry;
    if (!eye.getAttribute('skinIndex')) {
      const n = eye.getAttribute('position').count, j = new Uint16Array(n * 4), w = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { j[i * 4] = names.indexOf('head'); w[i * 4] = 1; }
      eye.setAttribute('skinIndex', new THREE.BufferAttribute(j, 4)); eye.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    }
    add(eye, new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 }), 'eye');
    const lash = new THREE.SkinnedMesh(lashes(), new THREE.MeshBasicMaterial({ color: '#0b0706', side: THREE.DoubleSide }));
    lash.bindMode = THREE.DetachedBindMode; lash.bind(this.skeleton, new THREE.Matrix4()); lash.frustumCulled = false; lash.name = 'lashes';
    this.materials.push(lash.material); this.group.add(lash);
    if (look.hairStyle === 'short') add(stack(part('hair').geometry), new THREE.MeshPhysicalMaterial({ color: look.hair, roughness: 0.8, specularIntensity: 0.3, envMapIntensity: 0.35, alphaTest: 0.5, alphaToCoverage: true }), 'hair');
  }

  /** The solid athlete does not come apart, so form does not change it. */
  setForm() {}
  dispose() { for (const m of this.materials) m.dispose(); this.skeleton.dispose(); }

  pose(f: PoseFrame, heat: Heat, hands?: { right: Grip; left: Grip }) {
    const p = (i: number) => new V3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
    const mid = (a: number, b: number) => p(a).lerp(p(b), 0.5);
    const lh = p(J.leftHip), rh = p(J.rightHip), ls = p(J.leftShoulder), rs = p(J.rightShoulder);
    const hips = lh.clone().lerp(rh, 0.5), chest = ls.clone().lerp(rs, 0.5);

    // One size for the whole body, from its long bones, so a tall player is also thicker.
    const spans: [string, number, number][] = [['thigh.L', J.leftHip, J.leftKnee], ['thigh.R', J.rightHip, J.rightKnee], ['shin.L', J.leftKnee, J.leftAnkle], ['shin.R', J.rightKnee, J.rightAnkle], ['upperArm.L', J.leftShoulder, J.leftElbow], ['upperArm.R', J.rightShoulder, J.rightElbow]];
    const size = THREE.MathUtils.clamp(spans.reduce((s, [, a, b]) => s + p(a).distanceTo(p(b)), 0) / spans.reduce((s, [n]) => s + lenOf(n), 0), 0.75, 1.4);
    this.size = this.size ? this.size + (size - this.size) * 0.1 : size;
    const S = this.size;

    /** Puts a bone's rest point `from` at `joint`, turned by q. */
    const place = (name: string, joint: THREE.Vector3, q: THREE.Quaternion, stretch = 1, from = rest.get(name)!.from) => {
      const d = dirOf(name), m = this.bones.get(name)!.matrixWorld;
      // Longer along the bone only, then the body's size, then the turn, all about the joint.
      const k = stretch - 1, e = [d.x, d.y, d.z], a = e.map((v, i) => e.map((w, j) => S * ((i === j ? 1 : 0) + k * v * w)));
      m.set(a[0][0], a[0][1], a[0][2], 0, a[1][0], a[1][1], a[1][2], 0, a[2][0], a[2][1], a[2][2], 0, 0, 0, 0, 1);
      m.premultiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(from.clone().negate()));
      m.premultiply(new THREE.Matrix4().makeTranslation(joint));
      return m;
    };

    const up = chest.clone().sub(hips), trunk = up.length(), restUp = new V3(0, 1, 0);
    const lower = turn(restUp, X, up, lh.clone().sub(rh));
    // The pelvis tips a little toward the thighs, so sitting down does not fold the shorts.
    const thighs = lh.clone().sub(p(J.leftKnee)).normalize().add(rh.clone().sub(p(J.rightKnee)).normalize());
    const sit = lower.clone().slerp(new Q().setFromUnitVectors(up.clone().normalize(), thighs.normalize()).multiply(lower), 0.22);
    const hipRest = new V3(0, 0.895, 0.008), pelvisAt = hips.clone();
    place('pelvis', pelvisAt.add(rest.get('pelvis')!.from.clone().sub(hipRest).multiplyScalar(S).applyQuaternion(sit)), sit);
    const waist = rest.get('pelvis')!.to.clone().sub(rest.get('pelvis')!.from).multiplyScalar(S).applyQuaternion(sit).add(pelvisAt);
    const chestRest = new V3(0, 1.345, -0.008), rib = chest.clone().sub(waist);
    const spine = turn(dirOf('spine'), X, rib, ls.clone().sub(rs));
    // Raised arms lift the shoulders, not the ribs, so the trunk takes only part of that length.
    const long = rib.length() / (S * chestRest.distanceTo(rest.get('spine')!.from)), chestM = place('spine', waist, spine, 1 + (long - 1) * 0.45);

    const ears = mid(J.leftEar, J.rightEar), across = p(J.leftEar).sub(p(J.rightEar)), face = p(J.nose).sub(ears);
    const headTurn = turn(new V3(0, -0.033, 0.139), X, face, across);
    const neckFrom = rest.get('neck')!.from.clone().applyMatrix4(chestM);
    const earRest = new V3(0, 1.5718, 0.025), headFrom = rest.get('head')!.from.clone().sub(earRest).multiplyScalar(S).applyQuaternion(headTurn).add(ears);
    const neckDir = headFrom.clone().sub(neckFrom);
    place('neck', neckFrom, turn(dirOf('neck'), X, neckDir, across.clone().lerp(ls.clone().sub(rs).multiplyScalar(across.length() / trunk), 0.5)), neckDir.length() / (S * lenOf('neck')));
    place('head', headFrom, headTurn);

    const gone = f.t - this.fingers.t, ease1 = gone >= 0 && gone < 80 ? 1 - Math.exp(-gone / 26) : 1; this.fingers.t = f.t;
    /** Moves a finger angle toward where it should be. A jump in time goes straight there. */
    const settle = (i: number, to: number) => (this.fingers.at[i] += (to - this.fingers.at[i]) * ease1);
    for (const side of SIDES) {
      const { k, along, palm, sign, fingers } = side, s = '.' + side.s, left = side.s === 'L';
      const [shoulder, elbow, wrist, index, pinky, hip, knee, ankle, heel, toe] = left
        ? [J.leftShoulder, J.leftElbow, J.leftWrist, J.leftIndex, 17, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot]
        : [J.rightShoulder, J.rightElbow, J.rightWrist, J.rightIndex, 18, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot];
      const limb = (a: string, b: string, i: number, j: number, l: number, parent: THREE.Quaternion, hingeRest: THREE.Vector3, share: number) => {
        const u = p(j).sub(p(i)), v = p(l).sub(p(j)), hinge = new V3().crossVectors(u, v), bent = hinge.length() / (u.length() * v.length() || 1);
        const swing = (n: string, d: THREE.Vector3, from: THREE.Quaternion) => new Q().setFromUnitVectors(dirOf(n).applyQuaternion(from), d.clone().normalize()).multiply(from);
        const sure = ease(bent, 0.05, 0.22);
        let q = swing(a, u, parent);
        // Roll the limb so the joint folds the way it really does. A straight limb has no fold, so it keeps the easy turn.
        if (sure) q = q.slerp(turn(dirOf(a), hingeRest, u, hinge), sure * share);
        let r = swing(b, v, q);
        if (sure) r = r.slerp(turn(dirOf(b), hingeRest, v, hinge), sure);
        place(a, p(i), q, u.length() / (S * lenOf(a))); place(b, p(j), r, v.length() / (S * lenOf(b)));
        return [q, r] as const;
      };
      // The collar bone swings out from the breastbone to wherever the shoulder is.
      const collar = rest.get('clavicle' + s)!.from.clone().applyMatrix4(chestM), reach = p(shoulder).sub(collar), cd = dirOf('clavicle' + s);
      const clavicle = new Q().setFromUnitVectors(cd.clone().applyQuaternion(spine), reach.clone().normalize()).multiply(spine);
      place('clavicle' + s, collar, clavicle, reach.length() / (S * lenOf('clavicle' + s)));

      const [upper, fore] = limb('upperArm' + s, 'foreArm' + s, shoulder, elbow, wrist, clavicle, new V3(-1, 0, 0), 0.7);
      const [thigh, shin] = limb('thigh' + s, 'shin' + s, hip, knee, ankle, sit, new V3(1, 0, 0), 0.9);
      place('half.shoulder' + s, p(shoulder), halfway(clavicle, upper, dirOf('upperArm' + s))); place('half.elbow' + s, p(elbow), halfway(upper, fore, dirOf('foreArm' + s)));
      place('half.hip' + s, p(hip), halfway(sit, thigh, dirOf('thigh' + s))); place('half.knee' + s, p(knee), halfway(thigh, shin, dirOf('shin' + s)));

      const p0 = rest.get('hand' + s)!.from, w = p(wrist), tip = p(index), little = p(pinky);
      let hand = new Q().setFromUnitVectors(along.clone().applyQuaternion(fore), tip.clone().sub(w).normalize()).multiply(fore);
      if (little.lengthSq()) {
        const line = tip.clone().add(little).multiplyScalar(0.5).sub(w), thumb = tip.clone().sub(little);
        hand = turn(along, palm, line, k === 1 ? new V3().crossVectors(line, thumb) : new V3().crossVectors(thumb, line));
      }
      const handM = place('hand' + s, w, hand), fd = dirOf('foreArm' + s), rolled = fore.clone().multiply(new Q().setFromAxisAngle(fd, parts(fore, hand, fd).twist));
      const foreM = this.bones.get('foreArm' + s)!.matrixWorld;
      place('twist.wrist' + s, rest.get('foreArm' + s)!.from.clone().applyMatrix4(foreM), rolled, p(wrist).distanceTo(p(elbow)) / (S * lenOf('foreArm' + s)));
      place('half.wrist' + s, w, halfway(rolled, hand, along));

      // Fingers, solved in the rest pose of the hand: roll each joint until its skin meets the ball.
      const grip = hands?.[left ? 'left' : 'right'], hold = grip ? THREE.MathUtils.clamp(grip.hold, 0, 1) : 0, free = !grip ? EASY : left ? OPEN : LOOSE;
      const ball = grip && hold > 0 ? v3(grip.ball).applyMatrix4(handM.clone().invert()) : null, R = BALL / S;
      // A ball that has left the palm no longer shapes the hand.
      const on = ball ? hold * (1 - ease(ball.distanceTo(p0.clone().addScaledVector(along, 0.09).addScaledVector(palm, 0.016)) - R, 0.03, 0.08)) : 0;
      fingers.forEach(({ j, bend, skin }, i) => {
        const [fan, ...easy] = free[i], at = (left ? 0 : 20) + i * 4, spread = new Q().setFromAxisAngle(palm, sign * settle(at, rad(THREE.MathUtils.lerp(fan, ON_BALL[i], on))));
        const m = about(j[0], spread);
        for (let q = 0; q < 3; q++) {
          let angle = rad(easy[q]);
          if (ball && on > 0) {
            const gap = (t: number) => skin[q].clone().applyMatrix4(m.clone().multiply(about(j[q], new Q().setFromAxisAngle(bend[q], t)))).distanceTo(ball) - R;
            // First touch while closing. A finger that passes beside the ball stops where it comes nearest.
            const from = rad([-42, -22, -14][q]), step = rad([5.5, 5, 3.5][q]); let lo = from, hi = from, best = gap(from), near = from;
            for (let n = 1; n <= 16 && best > 0; n++) { const t = from + n * step, g = gap(t); if (g < best) { best = g; near = t; lo = t - step; hi = t; } }
            if (best > 0) lo = near; else if (hi > lo) for (let n = 0; n < 10; n++) { const c = (lo + hi) / 2; if (gap(c) > 0) lo = c; else hi = c; }
            // A joint that cannot reach the ball stays open instead of hooking toward it.
            angle += (lo - angle) * on * (1 - ease(best, 0.004, 0.03));
          }
          m.multiply(about(j[q], new Q().setFromAxisAngle(bend[q], settle(at + 1 + q, angle))));
          this.bones.get(`finger.${i + 1}.${'abc'[q]}${s}`)!.matrixWorld.multiplyMatrices(handM, m);
        }
      });

      const footRest = dirOf('foot' + s), sole = p(toe).sub(p(heel)), ankleRest = rest.get('shin' + s)!.to;
      const foot = turn(footRest, X, sole, X.clone().applyQuaternion(shin).setY(0).lerp(new V3().crossVectors(new V3(0, 1, 0), sole).normalize(), 0.9));
      place('foot' + s, rest.get('foot' + s)!.from.clone().sub(ankleRest).multiplyScalar(S).applyQuaternion(foot).add(p(ankle)), foot);
    }

    const h: Record<string, number> = { pelvis: heat.hip * 0.5, spine: heat.hip * 0.3, 'upperArm.R': heat.elbow, 'foreArm.R': heat.elbow, 'half.elbow.R': heat.elbow, 'twist.wrist.R': heat.elbow, 'hand.R': heat.hand, 'half.wrist.R': heat.hand };
    for (const n of names) { if (/thigh|shin|half\.knee|half\.hip/.test(n)) h[n] = heat.knee; else if (n.startsWith('finger') && n.endsWith('R')) h[n] = heat.hand; }
    names.forEach((n, i) => { this.hot.value[i] = h[n] ?? 0; });
  }
}

/** Shared by the three materials. Everything is measured on the body in its rest pose, in metres. */
const NOISE = /* glsl */ `
float hash3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
// Smooth noise from -1 to 1 in x, and how it changes in yzw.
vec4 waves(vec3 x) { vec3 i = floor(x), w = fract(x), u = w * w * w * (w * (w * 6. - 15.) + 10.), d = 30. * w * w * (w * (w - 2.) + 1.);
  float a = hash3(i), b = hash3(i + vec3(1, 0, 0)), c = hash3(i + vec3(0, 1, 0)), e = hash3(i + vec3(1, 1, 0)), f = hash3(i + vec3(0, 0, 1)), g = hash3(i + vec3(1, 0, 1)), h = hash3(i + vec3(0, 1, 1)), l = hash3(i + vec3(1, 1, 1));
  float k1 = b - a, k2 = c - a, k3 = f - a, k4 = a - b - c + e, k5 = a - c - f + h, k6 = a - b - f + g, k7 = -a + b + c - e + f - g - h + l;
  return vec4(-1. + 2. * (a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z),
    2. * d * vec3(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y)); }
float grain(vec3 x) { return waves(x).x * .5 + .5; }
// Tilts the normal by a height that changes by g over the rest pose.
vec3 bump(vec3 n, vec3 g, vec3 at) { vec2 h = vec2(dot(g, dFdx(vRest)), dot(g, dFdy(vRest))); vec3 sx = dFdx(at), sy = dFdy(at), r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1);
  vec3 b = abs(det) * n - sign(det) * (h.x * r1 + h.y * r2); float l = dot(b, b); return l > 1e-24 ? b * inversesqrt(l) : n; }
float sq(float v) { return v * v; }
// The hair comes down closer to the ear than the model's own outline.
float byEar(vec3 p) { vec3 d = (vec3(abs(p.x), p.yz) - vec3(.068, 1.590, .020)) / vec3(.03, .017, .030); return .0105 * exp(-dot(d, d)) * smoothstep(.0805, .0755, abs(p.x)); }
float edge(float d, float w) { return smoothstep(-w, w, d); }
#ifdef SKIN
// The armpit was baked with the arms down, and it opens when they go up.
float bakedShade() { vec3 d = vec3(abs(vRest.x) - .178, vRest.y - 1.232, vRest.z + .035) / vec3(.075, .11, .09); return 1. - .9 * exp(-dot(d, d)); }
// Light that enters skin comes out a little further on, red the furthest, so the shadow line is soft and warm.
vec3 softLight(float d) { vec3 w = vec3(.30, .105, .055); return pow(clamp((d + w) / (1. + w), 0., 1.), 1. + w) ; }
#else
vec3 softLight(float d) { return vec3(clamp(d, 0., 1.)); }
#endif
`;

const SHADERS = {
  skin: [
    // The skin under the shoulder straps sits a little lower, as if pressed, so it never shows through them.
    'vMask = _mask; vTone = _tone; { float s = (abs(position.x) - .10) / .045; transformed -= objectNormal * .006 * exp(-s * s) * smoothstep(1.32, 1.37, position.y) * smoothstep(1.47, 1.43, position.y); }',
    /* glsl */ `
    float wet, rough; vec3 relief;
    { vec3 P = vRest, c = diffuseColor.rgb; float ax = abs(P.x), near = length(fwidth(P)), front = smoothstep(.06, .09, P.z) * step(1.44, P.y);
      float palm = vMask.z, nail = smoothstep(.35, .65, vMask.w), dark = vTone.x, red = vTone.y, sweat = vTone.z, lid = vTone.w;
      float hairD = (vMask.x - .5) * .06 + byEar(P) * style.x, beardD = (vMask.y - .5) * .06, dim = clamp(dot(c, vec3(.4)) * 2.2, .25, 1.);
      // Uneven colour: blood under the skin, sun on the arms, small spots.
      float big = waves(P * 11.).x, mids = waves(P * 47.).x, fine = waves(P * 210.).x;
      float spots = waves(P * 420. + 3.).x * smoothstep(.0014, .0005, near), blood = waves(P * 85. + 11.).x;
      c *= 1. + .08 * big + .07 * mids + .06 * fine + .05 * spots; c *= 1. + vec3(.03, -.035, -.045) * blood; c *= 1. - .11 * smoothstep(.70, .95, waves(P * 310. + 31.).x) * smoothstep(-.1, .5, big) * (1. - palm); c = mix(vec3(dot(c, vec3(.3, .55, .15))), c, .69) * .64; c = mix(c, c * vec3(1.10, .88, .86), clamp(.30 + .5 * waves(P * 19. + 7.).x, 0., 1.) * .55);
      c = mix(c, c * vec3(1.10, .76, .74), red * .5);
      c = mix(c, c * vec3(.62, .54, .52), dark * .62);
      vec3 pale = mix(c, vec3(.62, .335, .235), .62); c = mix(c, pale * (.94 + .1 * mids), palm * .85);
      c = mix(c, mix(pale, vec3(.60, .38, .31), .4), nail * .6);
      // The hollow of the armpit is darker, with a shadow of short hair.
      vec3 pit = vec3(ax - .184, P.y - 1.231, P.z + .058) / vec3(.022, .024, .044); c *= 1. - .45 * exp(-dot(pit, pit)) * (.85 + .3 * fine);
      // Lips, by their own outline, and the dark line between them.
      float m = clamp(ax / .0265, 0., 1.), top = 1.5028 + .0076 * pow(1. - m * m, .75) - .0012 * exp(-sq(ax / .0045)), low = 1.5022 - .0078 * pow(1. - m * m, .62);
      float lip = edge(min(top - P.y, P.y - low) + .0004 * fine, .0019) * step(ax, .0265) * step(.10, P.z), slit = exp(-sq((P.y - 1.5024) / .0011)) * step(ax, .029) * step(.09, P.z);
      c = mix(c, mix(vec3(dot(c, vec3(.3, .55, .15))), c, .85) * vec3(.70, .47, .47), lip * .75); c *= 1. - .72 * slit; c *= 1. - .75 * step(P.z, .098) * step(ax, .027) * step(abs(P.y - 1.5025), .012) * step(.05, P.z);
      // Brows and lashes: short strokes, dense in the middle.
      float bx = clamp((ax - .0125) / .040, 0., 1.), by = 1.5872 + .0062 * sin(bx * 2.2) - .0052 * bx * bx, bw = mix(.0050, .0022, smoothstep(.35, 1., bx));
      float stroke = waves(vec3((ax * .8 - P.y * .9) * 2300., (P.y + ax * .35) * 420., 3.)).x * .5 + .5;
      float brow = smoothstep(1.15, .35, abs(P.y - by) / bw) * smoothstep(.0105, .0155, ax) * smoothstep(.0545, .046, ax) * front; brow *= mix(.85, .45 + .55 * smoothstep(.12, .6, stroke), smoothstep(.0009, .0003, near));
      c = mix(c, hair * 1.1, brow * .9);
      float lash = lid * smoothstep(1.5745, 1.5765, P.y); c = mix(c, hair * .6, clamp(lash * .8 + lid * .2, 0., 1.)); c *= 1. - .22 * exp(-sq((P.y - 1.5835) / .004)) * exp(-sq((ax - .033) / .013)) * front;
      // Hair as it leaves the skin: a shaved scalp, the skin under the curls, and a trimmed beard.
      float dots = mix(.62, smoothstep(.25, .72, grain(P * 1250.)), smoothstep(.0007, .0002, near));
      float scalp = edge(hairD + .0035 * style.x - .0018 * fine - .0026 * mids, mix(.010, .0085, style.x)) * step(1.42, P.y);
      c = mix(c, hair, scalp * mix(.30 + .26 * dots, mix(.93, .72 + .25 * dots, smoothstep(.014, .004, hairD)), style.x));
      float beard = style.y * step(1.42, P.y) * (1. - lip) * smoothstep(-.005, .021, beardD + .0025 * mids + .0008 * fine) * mix(.74, .94, smoothstep(1.508, 1.475, P.y)), tufts = waves(vec3(P.x * 1500., P.y * 640., P.z * 1500.)).x * .5 + .5;
      // Single hairs up close, with skin between them; from afar only their average.
      beard = mix(beard * (.80 + .12 * fine), beard * .45 + .55 * smoothstep(.92 - beard, 1.25 - beard, tufts), smoothstep(.0007, .00025, near) * step(.001, beard));
      c = mix(c, hair * (1.3 + .9 * mix(.5, tufts, smoothstep(.0007, .0003, near))), clamp(beard, 0., .92));
      diffuseColor.rgb = c;
      // Shine: oily and sweaty in patches, dull on palms and in hair.
      float patches = smoothstep(-.35, .6, big + .7 * mids + .35 * fine);
      rough = mix(.57, .42, sweat * patches) + .07 * fine + .05 * mids + .10 * palm - .04 * lip; rough = mix(rough, .33, nail * .8); rough = mix(rough, .8, clamp(beard + brow + scalp * style.x, 0., 1.)); rough += (.03 + .07 * dots) * scalp * (1. - style.x);
      wet = (.03 + .20 * sweat * patches + .10 * lip + .16 * nail + .03 * scalp * (1. - style.x)) * (1. - .9 * clamp(beard + brow + scalp * style.x, 0., 1.)) * (1. - .7 * palm) * (1. - slit); rough = mix(rough, 1., slit);
      // Pores, tiny folds and, over the joints, deeper creases. They fade out before they get smaller than a pixel.
      relief = vec3(0.); float f1 = smoothstep(.00055, .00018, near), f2 = smoothstep(.0016, .0005, near);
      if (f2 > 0.) { vec4 b = waves(P * 640.); relief += b.yzw * 640. * mix(mix(.0001, .00015, dark), .00015, beard) * f2 * (1. - nail); }
      float f3 = smoothstep(.0035, .0012, near); if (f3 > 0.) { vec4 b = waves(P * 235. + 5.); relief += b.yzw * 235. * .0001 * f3 * (1. - nail); }
      if (f1 > 0.) { vec4 a = waves(P * 1150.); relief += a.yzw * 1150. * mix(.000055, .000085, beard) * f1 * (1. - nail) * smoothstep(-.3, .5, a.x + .4); }
    }`,
    // Creases are darker and redder: light bounces inside them.
    /* glsl */ `reflectedLight.directDiffuse *= mix(vec3(1.), pow(vec3(ambientOcclusion), vec3(.75, 1.05, 1.15)), .75); reflectedLight.directSpecular *= ambientOcclusion * ambientOcclusion;
    #ifdef USE_CLEARCOAT
    clearcoatSpecularDirect *= ambientOcclusion;
    #endif`,
  ],
  eye: ['', /* glsl */ `
    float wet = 1., rough = .35; vec3 relief = vec3(0.);
    { vec2 d = vec2(abs(vRest.x) - .0326, vRest.y - 1.5748); float r = length(d), a = atan(d.y, d.x), rays = waves(vec3(a * 9., r * 900., sign(vRest.x) * 5.)).x;
      vec3 white = mix(vec3(.25, .222, .205), vec3(.20, .118, .10), smoothstep(.0065, .0125, r) * .7 + .1 * waves(vRest * 900.).x);
      vec3 iris = mix(vec3(.030, .013, .006), vec3(.070, .030, .012), smoothstep(.0022, .0046, r) * (.7 + .5 * rays)); iris *= 1. - .85 * smoothstep(.0046, .0059, r);
      vec3 c = mix(white, iris, smoothstep(.0062, .0056, r)); c = mix(c, vec3(.003), smoothstep(.0025, .0021, r));
      // The lids and lashes shade the top and the corners.
      float up = 1.5790 - 34. * d.x * d.x; c *= mix(.16, 1., smoothstep(.0002, -.0052, vRest.y - up)) * mix(.45, 1., smoothstep(.0135, .0075, abs(d.x)));
      diffuseColor.rgb = c; wet = mix(.45, 1., smoothstep(.001, -.004, vRest.y - up)); }`, 'reflectedLight.indirectDiffuse *= .7; reflectedLight.indirectSpecular *= .1;\n#ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect *= .14;\n#endif'],
  hair: [
    // Each layer stands higher. The edge is cut short, which gives a clean fade at the temples and the neck.
    /* glsl */ `vMask = _mask; vShell = shell; { float d = (_mask.x - .5) * .06; float tall = mix(.0008, .0085, smoothstep(.001, .026, d)) * mix(.45, 1., smoothstep(1.56, 1.63, position.y)); transformed += objectNormal * (shell * tall - .0002); }`,
    /* glsl */ `
    float wet = 0., rough = .72; vec3 relief;
    { float d = (vMask.x - .5) * .06 + byEar(vRest), s = vShell; vec3 q = vRest * 560.; vec4 w = waves(vRest * 160.);
      // The hairs coil: the pattern winds round as it climbs.
      q += .75 * vec3(sin(s * 7. + w.x * 6.), cos(s * 7. + w.y), sin(s * 5. + w.z)) * s; vec4 n = waves(q), n2 = waves(q * 2.3 + 9.);
      float h = .62 + .42 * n.x + .22 * n2.x + .16 * w.x, short_ = mix(.35, 1., smoothstep(.0, .016, d));
      diffuseColor.a = clamp((h - s * .98 / short_) * 3. + .5, 0., 1.) * smoothstep(.45, .6, clamp((d - .0005 - .0022 * waves(vRest * 47.).x) / .008, 0., 1.) * 1.4 + .16 * n2.x);
      diffuseColor.rgb = hair * mix(.35, 1.9, s) * (.8 + .4 * n2.x); relief = n.yzw * 560. * .0006; }`,
    'float deep = mix(.18, 1., vShell); reflectedLight.indirectDiffuse *= deep; reflectedLight.directDiffuse *= mix(.4, 1., vShell); reflectedLight.directSpecular *= deep * .8; reflectedLight.indirectSpecular *= deep * .6;',
  ],
} as const;
