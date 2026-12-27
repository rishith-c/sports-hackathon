import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { BodyView } from './contract';
import { within } from './joints';
import { Solids } from './solids';
import type { Heat } from './stage';
import { J, sideJoints, type PoseFrame, type Side } from './types';

/** The people made by blender/make_people.py. Heights are in metres. */
export const PEOPLE = {
  leo: { name: 'Leo', height: 1.84 }, maya: { name: 'Maya', height: 1.63 }, dev: { name: 'Dev', height: 1.75 }, nia: { name: 'Nia', height: 1.8 },
  sam: { name: 'Sam', height: 1.88 }, ana: { name: 'Ana', height: 1.71 }, tane: { name: 'Tane', height: 1.93 }, rosa: { name: 'Rosa', height: 1.58 },
} as const;
export type PersonId = keyof typeof PEOPLE;

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/** One motion that was recorded from a real person. */
export interface Move { id: string; name: string; frames: number; at: number; cycle: boolean; source: string }

/** All motions, worked out for one person by blender/rehearse.mjs: real gravity, feet that stand still, and no part inside another. */
export class Moves {
  static readonly ROW = 3;
  private constructor(readonly list: Move[], readonly fps: number, readonly bones: string[], private data: Int16Array) {}

  static async load(who: PersonId, base = './people/'): Promise<Moves> {
    const [about, data] = await Promise.all([fetch(`${base}moves.json`).then((r) => r.json()), fetch(`${base}${who}.moves`).then((r) => r.arrayBuffer())]);
    return Moves.from(about, data);
  }

  static from(about: { fps: number; bones: string[]; moves: Move[] }, data: ArrayBuffer): Moves {
    return new Moves(about.moves, about.fps, about.bones, new Int16Array(data));
  }

  find(id: string): Move {
    const move = this.list.find((m) => m.id === id);
    if (!move) throw new Error(`There is no move called ${id}`);
    return move;
  }

  /** How long one round takes, in seconds. */
  length(m: Move) { return (m.frames - 1) / this.fps; }

  /** Reads one moment into `turns`, and returns where the hips are, in metres. A motion that is not a cycle waits at its end. */
  read(m: Move, seconds: number, turns: THREE.Quaternion[]): THREE.Vector3 {
    const wide = Moves.ROW + this.bones.length * 4, last = m.frames - 1;
    const f = m.cycle ? THREE.MathUtils.euclideanModulo(seconds * this.fps, last) : THREE.MathUtils.clamp(seconds * this.fps, 0, last);
    const i = Math.min(last - 1, Math.floor(f)), u = f - i, a = (m.at + i) * wide, b = a + wide, d = this.data, q = new THREE.Quaternion();
    const mix = (k: number) => (d[a + k] * (1 - u) + d[b + k] * u) / 4000;
    for (let n = 0, k = Moves.ROW; n < this.bones.length; n++, k += 4) {
      turns[n] ??= new THREE.Quaternion();
      turns[n].set(d[a + k], d[a + k + 1], d[a + k + 2], d[a + k + 3]).normalize().slerp(q.set(d[b + k], d[b + k + 1], d[b + k + 2], d[b + k + 3]).normalize(), u);
    }
    return new THREE.Vector3(mix(0), mix(1), mix(2));
  }
}

interface Rest { bone: THREE.Bone; parent: string | null; turn: THREE.Quaternion; at: THREE.Vector3; offset: THREE.Vector3 }

/** A turn that carries one direction and its hinge axis onto another pair. */
function frameTurn(dir0: THREE.Vector3, axis0: THREE.Vector3, dir: THREE.Vector3, axis: THREE.Vector3) {
  const basis = (d: THREE.Vector3, a: THREE.Vector3) => {
    const x = a.clone().addScaledVector(d, -a.dot(d)).normalize();
    return new THREE.Matrix4().makeBasis(x, d, new THREE.Vector3().crossVectors(x, d));
  };
  return new THREE.Quaternion().setFromRotationMatrix(basis(dir, axis).multiply(basis(dir0, axis0).transpose()));
}

function facing(across: THREE.Vector3, up: THREE.Vector3) {
  const y = up.clone().normalize(), x = across.clone().addScaledVector(y, -across.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
}

/**
 * A realistic person. `pose` follows the 33 tracked joints, `play` shows a recorded motion.
 * Bones keep their own length and only turn, so the body never stretches when the camera is unsure.
 */
export class Person implements BodyView {
  readonly group = new THREE.Group();
  private rest = new Map<string, Rest>();
  private heat: { value: Float32Array };
  /** For each bone: how far it has turned from standing still, and where it is, both as seen from the group. */
  private turned = new Map<string, THREE.Quaternion>();
  private places = new Map<string, THREE.Vector3>();
  private turns: THREE.Quaternion[] = [];
  private before: THREE.Quaternion[] = [];
  private inner: THREE.Object3D;
  /** Keeps arms, legs, trunk and floor out of each other while the camera moves the body. Off only to compare. */
  solid = true;
  readonly solids: Solids;
  /** How the model file itself is turned. */
  private root = new THREE.Quaternion();

  static async load(who: PersonId, side: Side = 'right', base = './people/'): Promise<Person> {
    return Person.parse(await fetch(`${base}${who}.glb`).then((r) => r.arrayBuffer()), side);
  }

  /** For a page that has to read the file in its own way, like the one inside the phone app. */
  static async parse(file: ArrayBuffer, side: Side = 'right'): Promise<Person> {
    return new Person((await new GLTFLoader().parseAsync(file, '')).scene, side);
  }

  constructor(scene: THREE.Object3D, private side: Side = 'right') {
    this.inner = scene;
    scene.updateMatrixWorld(true);
    const skins: THREE.SkinnedMesh[] = [];
    scene.traverse((o) => { if (o instanceof THREE.SkinnedMesh) skins.push(o); });
    if (!skins.length) throw new Error('The person file has no skeleton');
    const bones = skins[0].skeleton.bones, short = (o: THREE.Object3D) => o.name.replace(/^mixamorig:?/, '');
    this.heat = { value: new Float32Array(bones.length) };
    for (const bone of bones) {
      if (!bones.includes(bone.parent as THREE.Bone)) bone.parent!.getWorldQuaternion(this.root);
      const at = bone.getWorldPosition(new THREE.Vector3()), above = bone.parent as THREE.Object3D, parent = bones.includes(above as THREE.Bone) ? short(above) : null;
      const offset = parent ? at.clone().sub(above.getWorldPosition(new THREE.Vector3())) : at.clone();
      this.rest.set(short(bone), { bone, parent, at, offset, turn: bone.getWorldQuaternion(new THREE.Quaternion()) });
    }
    this.solids = new Solids(skins, (n) => this.at(n));
    for (const skin of skins) {
      skin.castShadow = skin.receiveShadow = true;
      skin.frustumCulled = false;
      skin.material = this.dress(skin.material as THREE.MeshStandardMaterial, bones.length);
    }
    this.group.add(scene);
  }

  private at(name: string) { return this.rest.get(name)!.at; }

  /** Every bone, at rest. */
  skeleton() { return [...this.rest].map(([name, r]) => ({ name, parent: r.parent, at: r.at })); }

  /** Adds the glow: every vertex takes the heat of the bones that move it. */
  private dress(from: THREE.MeshStandardMaterial, bones: number) {
    const m = from.clone();
    for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = 8;
    // Hair is made of cards with soft edges. Cutting them keeps the sorting right.
    if (m.transparent || m.alphaTest) { m.transparent = false; m.alphaTest = 0.4; m.alphaToCoverage = true; m.side = THREE.DoubleSide; m.depthWrite = true; m.roughness = 0.85; m.envMapIntensity = 0.35; }
    m.onBeforeCompile = (s) => {
      s.uniforms.boneHeat = this.heat;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float boneHeat[${bones}];\nvarying float vHeat;`)
        .replace('#include <skinning_vertex>', `#include <skinning_vertex>\nvHeat = skinWeight.x * boneHeat[int(skinIndex.x)] + skinWeight.y * boneHeat[int(skinIndex.y)] + skinWeight.z * boneHeat[int(skinIndex.z)] + skinWeight.w * boneHeat[int(skinIndex.w)];`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHeat;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float h = clamp(vHeat, 0.0, 1.0);
          totalEmissiveRadiance += mix(vec3(1.0, 0.33, 0.014), vec3(1.0, 0.007, 0.08), h) * h * 1.7;
          diffuseColor.rgb *= 1.0 - 0.6 * h;`);
    };
    return m;
  }

  /** A real body cannot come apart, so form does not change it. */
  setForm() {}

  dispose() {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.SkinnedMesh)) return;
      const m = o.material as THREE.MeshStandardMaterial;
      for (const t of [m.map, m.normalMap, m.roughnessMap]) t?.dispose();
      m.dispose(); o.geometry.dispose();
    });
  }

  /** Works out every bone from the turns that were set. A bone without its own turn moves with the one above it. */
  private settle() {
    for (const [name, r] of this.rest) {
      const above = r.parent ? this.turned.get(r.parent)! : new THREE.Quaternion();
      if (!this.turned.has(name)) this.turned.set(name, above.clone());
      const mine = this.turned.get(name)!.clone().multiply(r.turn);
      const base = r.parent ? above.clone().multiply(this.rest.get(r.parent)!.turn) : this.root;
      r.bone.quaternion.copy(base.clone().invert().multiply(mine));
      this.places.set(name, r.offset.clone().applyQuaternion(above).add(r.parent ? this.places.get(r.parent)! : new THREE.Vector3()));
    }
  }

  /** The pose, for the solids. */
  private get now() { return { places: this.places, turned: this.turned }; }

  /** Stands the body so that the middle of its ankles is over x, z, and its lowest part is at `low`. Then nothing is inside anything else. */
  private put(x: number, low: number, z: number) {
    const mid = this.places.get('LeftFoot')!.clone().lerp(this.places.get('RightFoot')!, 0.5);
    if (this.solid) { this.solids.separate(this.now); this.solids.raise(this.now); }
    const floor = this.solids.lowest(this.now) - low;
    if (this.solid) { this.solids.lay(this.now, floor); this.settle(); }
    this.inner.position.set(x - mid.x, -floor, z - mid.z);
  }

  /** The deepest overlap of two parts of the body as it stands now, in metres. */
  overlap() { return this.solids.overlap(this.now); }

  /** Where the weight balances, in the scene the group stands in. */
  balance() { return this.solids.balance(this.now).add(this.inner.position).applyQuaternion(this.group.quaternion).add(this.group.position); }

  /** Shows a motion at this many seconds. Everything was worked out ahead of time, so this only reads it. With `from`, it is still on its way from another motion: `mix` 0 is all of that one, 1 is all of this one. */
  play(moves: Moves, move: Move, seconds: number, from?: { move: Move; seconds: number; mix: number }) {
    const hips = moves.read(move, seconds, this.turns);
    if (from) {
      const start = moves.read(from.move, from.seconds, this.before);
      hips.lerpVectors(start, hips, from.mix);
      this.turns.forEach((q, i) => q.slerpQuaternions(this.before[i], q.clone(), from.mix));
    }
    this.turned.clear();
    moves.bones.forEach((bone, i) => this.turned.set(bone, this.turns[i].clone()));
    this.settle();
    this.inner.position.copy(hips).sub(this.places.get('Hips')!);
    this.heat.value.fill(0);
  }

  pose(f: PoseFrame, heat: Heat) {
    const p = (i: number) => new THREE.Vector3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
    const mid = (a: number, b: number) => p(a).lerp(p(b), 0.5);
    const pelvis = mid(J.leftHip, J.rightHip), chest = mid(J.leftShoulder, J.rightShoulder), up = chest.clone().sub(pelvis);
    const hips = facing(p(J.leftHip).sub(p(J.rightHip)), up), ribs = facing(p(J.leftShoulder).sub(p(J.rightShoulder)), up);
    this.turned.clear();
    this.turned.set('Hips', hips).set('Spine', hips.clone().slerp(ribs, 0.25)).set('Spine1', hips.clone().slerp(ribs, 0.6)).set('Spine2', ribs);

    // The nose gives the way the head faces. Ears alone cannot tell a nod.
    const ears = mid(J.leftEar, J.rightEar), nose = p(J.nose).sub(ears).normalize(), side = p(J.leftEar).sub(p(J.rightEar)).normalize();
    const crown = new THREE.Vector3().crossVectors(nose, side).normalize();
    const head = crown.lengthSq() > 0.5 && crown.dot(Y.clone().applyQuaternion(ribs)) > 0.2 ? ribs.clone().slerp(facing(side, crown), 0.7) : ribs;
    const neck = ribs.clone().multiply(within(ribs.clone().invert().multiply(ribs.clone().slerp(head, 0.4)), 'Neck'));
    this.turned.set('Neck', neck).set('Head', neck.clone().multiply(within(neck.clone().invert().multiply(head), 'Head')));

    for (const s of ['left', 'right'] as const) {
      const j = sideJoints(s), S = s === 'left' ? 'Left' : 'Right';
      const limb = (names: [string, string, string], a: number, b: number, c: number, axis0: THREE.Vector3, parent: THREE.Quaternion) => {
        const [upper, lower, end] = names.map((n) => this.at(S + n));
        const u0 = lower.clone().sub(upper).normalize(), l0 = end.clone().sub(lower).normalize();
        const u = p(b).sub(p(a)).normalize(), l = p(c).sub(p(b)).normalize();
        // A bent limb shows its hinge axis. A straight one does not, so carry the axis over from the body.
        const carried = axis0.clone().applyQuaternion(parent).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(u0.clone().applyQuaternion(parent), u));
        const seen = new THREE.Vector3().crossVectors(u, l), bend = seen.length();
        const axis = carried.lerp(seen.normalize(), THREE.MathUtils.smoothstep(bend, 0.12, 0.45)).normalize();
        const lowerTurn = frameTurn(l0, axis0, l, axis);
        this.turned.set(S + names[0], frameTurn(u0, axis0, u, axis)).set(S + names[1], lowerTurn);
        return lowerTurn;
      };
      // Shoulders ride up when the arm goes above level.
      const lift = THREE.MathUtils.clamp((p(j.elbow).sub(p(j.shoulder)).normalize().dot(Y.clone().applyQuaternion(ribs)) + 0.1) * 0.38, 0, 0.4);
      const shrug = new THREE.Quaternion().setFromAxisAngle(Z.clone().applyQuaternion(ribs), s === 'left' ? lift : -lift).multiply(ribs);
      this.turned.set(`${S}Shoulder`, shrug);
      const [ua, fa, ha] = ['Arm', 'ForeArm', 'Hand'].map((n) => this.at(S + n));
      const elbowAxis = new THREE.Vector3().crossVectors(fa.clone().sub(ua), ha.clone().sub(fa)).normalize();
      const fore = limb(['Arm', 'ForeArm', 'Hand'], j.shoulder, j.elbow, j.wrist, elbowAxis, shrug);
      const knuckles = this.at(`${S}HandMiddle1`).clone().sub(ha).normalize().applyQuaternion(fore), pointing = p(j.index).sub(p(j.wrist)).normalize();
      const flick = new THREE.Quaternion().setFromUnitVectors(knuckles, pointing);
      this.turned.set(`${S}Hand`, new THREE.Quaternion().slerp(flick, Math.min(1, 1.1 / Math.max(0.01, knuckles.angleTo(pointing)))).multiply(fore));

      const shin = limb(['UpLeg', 'Leg', 'Foot'], j.hip, j.knee, j.ankle, X, hips);
      const toe0 = this.at(`${S}ToeBase`).clone().sub(this.at(`${S}Foot`)).setY(0).normalize();
      const heel = p(s === 'left' ? J.leftHeel : J.rightHeel), toe = p(s === 'left' ? J.leftFoot : J.rightFoot).sub(heel).normalize(), now = toe0.clone().applyQuaternion(shin);
      const ankle = new THREE.Quaternion().setFromUnitVectors(now, toe);
      this.turned.set(`${S}Foot`, shin.clone().multiply(within(shin.clone().invert().multiply(ankle).multiply(shin), 'Foot', s === 'right')));
    }
    this.settle();
    // Feet decide where someone stands, because a jump is measured from them.
    const ankles = mid(J.leftAnkle, J.rightAnkle);
    this.put(ankles.x, f.footHeight, ankles.z);

    const S = this.side === 'left' ? 'Left' : 'Right';
    [...this.rest.keys()].forEach((name, i) => {
      this.heat.value[i] = /UpLeg|Leg$/.test(name) ? heat.knee : /^(Hips|Spine)/.test(name) ? heat.hip
        : name.startsWith(`${S}Hand`) ? heat.hand : name === `${S}Arm` || name === `${S}ForeArm` ? heat.elbow : 0;
    });
  }

  /** Where a bone is, in the scene the group stands in. */
  place(bone: string, out = new THREE.Vector3()) {
    return out.copy(this.places.get(bone)!).add(this.inner.position).applyQuaternion(this.group.quaternion).add(this.group.position);
  }

  /** The point on the floor under the hips. */
  middle() { return this.places.get('Hips')!.clone().add(this.inner.position).setY(0); }

  /** The 33 joints of the pose on screen, as the camera would report them. */
  frame(t: number): PoseFrame {
    const joints = new Array<number>(99).fill(0), o = this.inner.position;
    const place = (name: string, dx = 0, dy = 0, dz = 0) => new THREE.Vector3(dx, dy, dz).applyQuaternion(this.turned.get(name)!).add(this.places.get(name)!).add(o);
    const set = (i: number, v: THREE.Vector3) => { joints[i * 3] = v.x; joints[i * 3 + 1] = v.y; joints[i * 3 + 2] = v.z; };
    set(J.nose, place('Head', 0, 0.05, 0.12));
    for (const i of [1, 2, 3]) set(i, place('Head', 0.03, 0.09, 0.09));
    for (const i of [4, 5, 6]) set(i, place('Head', -0.03, 0.09, 0.09));
    set(J.leftEar, place('Head', 0.075, 0.07, 0.01)); set(J.rightEar, place('Head', -0.075, 0.07, 0.01));
    set(9, place('Head', 0.025, 0.01, 0.1)); set(10, place('Head', -0.025, 0.01, 0.1));
    for (const [s, S] of [['left', 'Left'], ['right', 'Right']] as const) {
      const j = sideJoints(s), k = s === 'left' ? 0 : 1, sole = this.at(`${S}Foot`).y;
      set(j.shoulder, place(`${S}Arm`)); set(j.elbow, place(`${S}ForeArm`)); set(j.wrist, place(`${S}Hand`));
      set(17 + k, place(`${S}HandPinky1`)); set(j.index, place(`${S}HandIndex1`)); set(21 + k, place(`${S}HandThumb2`));
      set(j.hip, place(`${S}UpLeg`)); set(j.knee, place(`${S}Leg`)); set(j.ankle, place(`${S}Foot`));
      set(29 + k, place(`${S}Foot`, 0, -sole + 0.02, -0.05)); set(31 + k, place(`${S}ToeBase`, 0, 0, 0.05));
    }
    return { t, joints, footHeight: this.solids.lowest(this.now) + o.y };
  }
}
