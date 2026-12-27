/** Mario's first skeleton (his web/src/game/athlete.ts before the realistic player). Our athlete only borrows its bones. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import { J, type PoseFrame } from '../types';
import bodyUrl from '../game/assets/athlete.glb?url';
import rig from '../game/assets/athlete.json';

const V3 = THREE.Vector3;
const names = rig.bones.map((b) => b.name);
const rest = new Map(rig.bones.map((b) => [b.name, { from: new V3(...b.from as [number, number, number]), to: new V3(...b.to as [number, number, number]) }]));
const dirOf = (n: string) => rest.get(n)!.to.clone().sub(rest.get(n)!.from).normalize();
const lenOf = (n: string) => rest.get(n)!.to.distanceTo(rest.get(n)!.from);

/** A turn made of a main direction and a second one that says how it is rolled. */
function basis(dir: THREE.Vector3, hint: THREE.Vector3) {
  const y = dir.clone().normalize(), x = hint.clone().addScaledVector(y, -hint.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new V3().crossVectors(x, y)));
}
const turn = (d0: THREE.Vector3, h0: THREE.Vector3, d1: THREE.Vector3, h1: THREE.Vector3) => basis(d1, h1).multiply(basis(d0, h0).invert());

export interface Look { shirt: string; shorts: string; trim: string; shoe: string; sole: string; lace: string; skin: string; hair: string }

const files = new Map<string, Promise<THREE.Group>>();
const load = (url: string) => {
  if (!files.has(url)) files.set(url, new GLTFLoader().loadAsync(url).then((g) => g.scene));
  return files.get(url)!;
};

/** The athlete made in Blender, moved by the same 33 joints as the camera gives. */
export class Athlete implements BodyView {
  readonly group = new THREE.Group();
  private bones = new Map(names.map((n) => [n, new THREE.Bone()]));
  private hot = { value: names.map(() => 0) };
  private materials: THREE.Material[] = [];
  private size = 0;

  static async load(look: Look) { return new Athlete(await load(bodyUrl), look); }

  private constructor(scene: THREE.Group, look: Look) {
    const color = (hex: string) => new THREE.Color(hex);
    scene.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      const src = o.material as THREE.MeshStandardMaterial, kind = src.name;
      const skin = kind === 'skin', cloth = kind === 'shirt' || kind === 'shorts';
      const m = new THREE.MeshPhysicalMaterial({
        color: skin ? look.skin : kind === 'eye' ? '#ffffff' : look[kind as 'shirt' | 'shorts' | 'shoe' | 'sole' | 'lace'],
        normalMap: src.normalMap, roughness: skin ? 0.5 : cloth ? 0.86 : kind === 'eye' ? 0.08 : 0.55, envMapIntensity: cloth ? 0.55 : 0.9,
        sheen: cloth ? 0.25 : 0, sheenRoughness: 0.8, sheenColor: color(look[kind === 'shorts' ? 'shorts' : 'shirt']), side: cloth ? THREE.DoubleSide : THREE.FrontSide,
      });
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { hot: this.hot, hair: { value: color(look.hair) }, trim: { value: color(look.trim) } });
        s.vertexShader = s.vertexShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vRest; varying float vHot; uniform float hot[${names.length}];`)
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vHot = 0.; for (int i = 0; i < 4; i++) vHot += skinWeight[i] * hot[int(skinIndex[i])];');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying float vHot; uniform vec3 hair, trim;\n' + PAINT)
          .replace('#include <color_fragment>', `#include <color_fragment>\n${{ skin: 'paintSkin(diffuseColor.rgb);', eye: 'paintEye(diffuseColor.rgb);', shirt: 'paintShirt(diffuseColor.rgb);', shorts: 'paintShorts(diffuseColor.rgb);' }[kind] ?? ''}`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${skin ? 'roughnessFactor = mix(roughnessFactor, .92, hairAt());' : ''}`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vHot * mix(vec3(.9, .16, .02), vec3(1.6, .8, .25), vHot);');
      };
      m.customProgramCacheKey = () => 'athlete-' + kind;
      this.materials.push(m);

      // The model's vertices already stand in the rest pose, so each bone only needs one matrix: rest pose to now.
      const order = o.skeleton.bones.map((b) => (b.userData.name as string | undefined) ?? b.name);
      const mesh = new THREE.SkinnedMesh(o.geometry, m);
      const bones = order.map((n) => this.bones.get(n) ?? this.bones.get(names.find((k) => k.replace('.', '') === n)!)!);
      const joints = o.geometry.getAttribute('skinIndex');
      if (!o.geometry.userData.sorted) { // same bone order as athlete.json, so heat and matrices share an index
        const to = bones.map((b) => names.findIndex((n) => this.bones.get(n) === b));
        for (let i = 0; i < joints.count; i++) for (let k = 0; k < 4; k++) joints.setComponent(i, k, to[joints.getComponent(i, k)]);
        o.geometry.userData.sorted = true;
      }
      mesh.bindMode = THREE.DetachedBindMode;
      mesh.bind(new THREE.Skeleton(names.map((n) => this.bones.get(n)!), names.map(() => new THREE.Matrix4())), new THREE.Matrix4());
      mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    });
  }

  /** The solid athlete does not come apart, so form does not change it. */
  setForm() {}
  dispose() { for (const m of this.materials) m.dispose(); }

  pose(f: PoseFrame, heat: Heat) {
    const p = (i: number) => new V3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
    const mid = (a: number, b: number) => p(a).lerp(p(b), 0.5);
    const lh = p(J.leftHip), rh = p(J.rightHip), ls = p(J.leftShoulder), rs = p(J.rightShoulder);
    const hips = lh.clone().lerp(rh, 0.5), chest = ls.clone().lerp(rs, 0.5), X = new V3(1, 0, 0);

    // One size for the whole body, from its long bones, so a tall player is also thicker.
    const spans: [string, number, number][] = [['thigh.L', J.leftHip, J.leftKnee], ['thigh.R', J.rightHip, J.rightKnee], ['shin.L', J.leftKnee, J.leftAnkle], ['shin.R', J.rightKnee, J.rightAnkle], ['upperArm.L', J.leftShoulder, J.leftElbow], ['upperArm.R', J.rightShoulder, J.rightElbow]];
    const size = THREE.MathUtils.clamp(spans.reduce((s, [, a, b]) => s + p(a).distanceTo(p(b)), 0) / spans.reduce((s, [n]) => s + lenOf(n), 0), 0.75, 1.4);
    this.size = this.size ? this.size + (size - this.size) * 0.1 : size;
    const S = this.size;

    const place = (name: string, joint: THREE.Vector3, q: THREE.Quaternion, stretch = 1) => {
      const r = rest.get(name)!, d = dirOf(name), m = this.bones.get(name)!.matrixWorld;
      // Longer along the bone only, then the body's size, then the turn, all about the joint.
      const k = stretch - 1, e = [d.x, d.y, d.z], a = e.map((v, i) => e.map((w, j) => S * ((i === j ? 1 : 0) + k * v * w)));
      m.set(a[0][0], a[0][1], a[0][2], 0, a[1][0], a[1][1], a[1][2], 0, a[2][0], a[2][1], a[2][2], 0, 0, 0, 0, 1);
      m.premultiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(r.from.clone().negate()));
      m.premultiply(new THREE.Matrix4().makeTranslation(joint));
    };

    const up = chest.clone().sub(hips), trunk = up.length(), restUp = new V3(0, 1, 0);
    const upper = turn(restUp, X, up, ls.clone().sub(rs)), lower = turn(restUp, X, up, lh.clone().sub(rh));
    // The pelvis tips a little toward the thighs, so sitting down does not fold the shorts.
    const thighs = lh.clone().sub(p(J.leftKnee)).normalize().add(rh.clone().sub(p(J.rightKnee)).normalize());
    const sit = lower.clone().slerp(new THREE.Quaternion().setFromUnitVectors(up.clone().normalize(), thighs.normalize()).multiply(lower), 0.22);
    const hipRest = new V3(0, 0.895, 0.008), pelvisAt = hips.clone();
    place('pelvis', pelvisAt.add(rest.get('pelvis')!.from.clone().sub(hipRest).multiplyScalar(S).applyQuaternion(sit)), sit);
    const waist = rest.get('pelvis')!.to.clone().sub(rest.get('pelvis')!.from).multiplyScalar(S).applyQuaternion(sit).add(pelvisAt);
    const chestRest = new V3(0, 1.345, -0.008), rib = chest.clone().sub(waist);
    const spine = turn(dirOf('spine'), X, rib, ls.clone().sub(rs)), stretch = rib.length() / (S * chestRest.distanceTo(rest.get('spine')!.from));
    place('spine', waist, spine, stretch);

    const ears = mid(J.leftEar, J.rightEar), across = p(J.leftEar).sub(p(J.rightEar)), face = p(J.nose).sub(ears);
    const headTurn = turn(new V3(0, -0.033, 0.139), X, face, across);
    const neckFrom = rest.get('neck')!.from.clone().sub(rest.get('spine')!.from).multiplyScalar(S).applyQuaternion(spine).add(waist);
    const earRest = new V3(0, 1.5718, 0.025), headFrom = rest.get('head')!.from.clone().sub(earRest).multiplyScalar(S).applyQuaternion(headTurn).add(ears);
    const neckDir = headFrom.clone().sub(neckFrom);
    place('neck', neckFrom, turn(dirOf('neck'), X, neckDir, across.clone().lerp(ls.clone().sub(rs).multiplyScalar(across.length() / trunk), 0.5)), neckDir.length() / (S * lenOf('neck')));
    place('head', headFrom, headTurn);

    for (const [s, k, shoulder, elbow, wrist, index, pinky, hip, knee, ankle, heel, toe] of [
      ['.L', 1, J.leftShoulder, J.leftElbow, J.leftWrist, J.leftIndex, 17, J.leftHip, J.leftKnee, J.leftAnkle, J.leftHeel, J.leftFoot],
      ['.R', -1, J.rightShoulder, J.rightElbow, J.rightWrist, J.rightIndex, 18, J.rightHip, J.rightKnee, J.rightAnkle, J.rightHeel, J.rightFoot],
    ] as const) {
      const limb = (a: string, b: string, i: number, j: number, l: number, parent: THREE.Quaternion, hingeRest: THREE.Vector3, share: number) => {
        const u = p(j).sub(p(i)), v = p(l).sub(p(j)), hinge = new V3().crossVectors(u, v), bent = hinge.length() / (u.length() * v.length() || 1);
        const swing = (n: string, d: THREE.Vector3, from: THREE.Quaternion) => new THREE.Quaternion().setFromUnitVectors(dirOf(n).applyQuaternion(from), d.clone().normalize()).multiply(from);
        const sure = THREE.MathUtils.smoothstep(bent, 0.05, 0.22);
        let q = swing(a, u, parent);
        // Roll the limb so the joint folds the way it really does. A straight limb has no fold, so it keeps the easy turn.
        if (sure) q = q.slerp(turn(dirOf(a), hingeRest, u, hinge), sure * share);
        let r = swing(b, v, q);
        if (sure) r = r.slerp(turn(dirOf(b), hingeRest, v, hinge), sure);
        place(a, p(i), q, u.length() / (S * lenOf(a))); place(b, p(j), r, v.length() / (S * lenOf(b)));
        return r;
      };
      const arm = limb('upperArm' + s, 'foreArm' + s, shoulder, elbow, wrist, upper, new V3(-1, 0, 0), 0.7);
      const shin = limb('thigh' + s, 'shin' + s, hip, knee, ankle, sit, new V3(1, 0, 0), 0.9);

      const w = p(wrist), tip = p(index), little = p(pinky), palmRest = new V3(-0.893 * k, -0.438, -0.102), handRest = dirOf('hand' + s);
      let hand = new THREE.Quaternion().setFromUnitVectors(handRest.clone().applyQuaternion(arm), tip.clone().sub(w).normalize()).multiply(arm);
      if (little.lengthSq()) {
        const fingers = tip.clone().add(little).multiplyScalar(0.5).sub(w), thumb = tip.clone().sub(little);
        hand = turn(handRest, palmRest, fingers, k === 1 ? new V3().crossVectors(fingers, thumb) : new V3().crossVectors(thumb, fingers));
      }
      place('hand' + s, w, hand);

      const footRest = dirOf('foot' + s), sole = p(toe).sub(p(heel)), ankleRest = rest.get('shin' + s)!.to;
      const foot = turn(footRest, X, sole, X.clone().applyQuaternion(shin).setY(0).lerp(new V3().crossVectors(new V3(0, 1, 0), sole).normalize(), 0.9));
      place('foot' + s, rest.get('foot' + s)!.from.clone().sub(ankleRest).multiplyScalar(S).applyQuaternion(foot).add(p(ankle)), foot);
    }

    const h: Record<string, number> = { pelvis: heat.hip * 0.5, spine: heat.hip * 0.3, 'upperArm.R': heat.elbow, 'foreArm.R': heat.elbow, 'hand.R': heat.hand };
    for (const n of names) if (n.startsWith('thigh') || n.startsWith('shin')) h[n] = heat.knee;
    names.forEach((n, i) => { this.hot.value[i] = h[n] ?? 0; });
  }
}

/** Colour that depends on the place on the body in its rest pose: hair, brows, lips, eyes and the lines on the kit. */
const PAINT = /* glsl */ `
float hash3(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float grain(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float hairAt() {
  float line = mix(1.628, 1.545, smoothstep(.105, .03, vRest.z)); line = mix(line, 1.505, smoothstep(.03, -.03, vRest.z));
  float ear = smoothstep(.074, .082, abs(vRest.x)) * smoothstep(1.6, 1.59, vRest.y);
  return smoothstep(-.004, .004, vRest.y - line + (grain(vRest * 420.) - .5) * .008) * (1. - ear);
}
void paintSkin(inout vec3 c) {
  c *= .93 + .14 * grain(vRest * 38.); c = mix(c, c * vec3(1.12, .86, .8), .35 * grain(vRest * 14.));
  float h = hairAt(); c = mix(c, hair * (.55 + .9 * grain(vRest * 900.)), h);
}
void paintEye(inout vec3 c) {
  vec2 d = vec2(abs(vRest.x) - .0329, vRest.y - 1.5737); float r = length(d);
  c = mix(vec3(.82, .8, .78), vec3(.16, .08, .035), smoothstep(.0062, .0056, r)); c = mix(c, vec3(.01), smoothstep(.0028, .0023, r));
}
void paintShirt(inout vec3 c) { float s = smoothstep(.0015, .0, abs(abs(vRest.x) - .118) - .006) * step(vRest.y, 1.24); c = mix(c, trim, s); }
void paintShorts(inout vec3 c) { float s = smoothstep(.0015, .0, abs(vRest.z - .01) - .012) * step(.1, abs(vRest.x)); c = mix(c, trim, max(s, step(vRest.y, .578))); }
`;
