import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyView } from '../src/contract';
import { Ground } from '../src/cloud/ground';
import type { Human, Touch } from '../src/cloud/human';
import rig from '../src/game/assets/athlete.json';
import { J, type PoseFrame } from '../src/types';

const names = rig.bones.map((b) => b.name), COLD = { knee: 0, hip: 0, elbow: 0, hand: 0 };
const FEET = [['foot.L', J.leftAnkle], ['foot.R', J.rightAnkle]] as const;
const from = (bone: string) => new THREE.Vector3(...rig.bones[names.indexOf(bone)].from as [number, number, number]);

/** A shoe as a plain box around both feet, with its sole at this height in the rest pose. */
function shoe(bones: THREE.Bone[], sole: number, toe: number) {
  const at: number[] = [], index: number[] = [];
  for (const [bone] of FEET) { const f = from(bone); for (const x of [-0.04, 0.04]) for (const z of [-0.05, toe]) for (const y of [sole, 0.08]) { at.push(f.x + x, y, f.z + z); index.push(names.indexOf(bone), 0, 0, 0); } }
  const g = new THREE.BufferGeometry(), n = at.length / 3;
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  const m = new THREE.SkinnedMesh(g, new THREE.MeshBasicMaterial()); m.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
  return m;
}

/** A body that is only feet: each follows its ankle, with the toes tilted down. */
function setup(tilt: number) {
  const bones = names.map(() => new THREE.Bone()), group = new THREE.Group(), slim = shoe(bones, 0, 0.2), runner = shoe(bones, -0.03, 0.24), human = shoe(bones, -0.012, 0.27), him = new THREE.Group();
  group.add(slim, runner, him.add(human));
  const touch: Human['touch'] = new Map();
  for (const bone of ['hand.L', 'hand.R', 'foot.L', 'foot.R']) {
    const i = names.indexOf(bone), at: number[] = [], p = human.geometry.getAttribute('position');
    for (let v = 0; v < p.count; v++) if (human.geometry.getAttribute('skinIndex').getX(v) === i) at.push(p.getX(v), p.getY(v), p.getZ(v));
    const all: Touch = [{ mesh: human, bone: bones[i], at: Float32Array.from(at) }]; touch.set(bone, { all, palm: all });
  }
  const second = { on: false, both: false, pose(f: PoseFrame) { body.pose(f); }, touch, press: { value: new THREE.Vector2() }, lay() {} };
  const body = {
    group, human: second as unknown as Human, setForm() {},
    pose(f: PoseFrame) { for (const [bone, ankle] of FEET) bones[names.indexOf(bone)].matrixWorld.makeRotationX(tilt).setPosition(f.joints[ankle * 3], f.joints[ankle * 3 + 1], f.joints[ankle * 3 + 2]).multiply(new THREE.Matrix4().makeTranslation(from(bone).negate())); },
  } satisfies BodyView & { human: Human };
  const wear = (w: 'slim' | 'runner' | 'human') => { slim.visible = w === 'slim'; runner.visible = w === 'runner'; him.visible = second.on = w === 'human'; };
  const low = () => {
    let y = Infinity; const v = new THREE.Vector3();
    group.traverse((o) => { if (!(o instanceof THREE.SkinnedMesh)) return; for (let q: THREE.Object3D | null = o; q; q = q.parent) if (!q.visible) return; const p = o.geometry.getAttribute('position'), s = o.geometry.getAttribute('skinIndex'); for (let i = 0; i < p.count; i++) y = Math.min(y, v.fromBufferAttribute(p, i).applyMatrix4(bones[s.getX(i)].matrixWorld).y); });
    return y;
  };
  return { ground: new Ground(body), wear, low };
}

const frame = (ankle: number): PoseFrame => { const joints = Array(33 * 3).fill(1); for (const [k, [, a]] of FEET.entries()) { joints[a * 3] = k ? -0.1 : 0.1; joints[a * 3 + 1] = ankle; joints[a * 3 + 2] = 0; } return { t: 0, joints } as PoseFrame; };

describe('the ground under the feet', () => {
  for (const worn of ['slim', 'runner', 'human'] as const) for (const tilt of [0.35, -0.3]) {
    it(`sets a tilted foot on the floor by what is worn: ${worn}, ${tilt > 0 ? 'on its toes' : 'on its heel'}`, () => {
      const { ground, wear, low } = setup(tilt); wear(worn);
      ground.pose(frame(-0.02), COLD); // the ankle is so low that every shoe would be in the floor
      expect(low()).toBeCloseTo(0, 5);
    });
  }
  it('follows a change of shoes', () => {
    const { ground, wear, low } = setup(0.35);
    for (const w of ['runner', 'human', 'slim', 'runner'] as const) { wear(w); ground.pose(frame(-0.02), COLD); expect(low()).toBeCloseTo(0, 5); }
  });
});
