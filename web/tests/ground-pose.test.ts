import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Ground } from '../src/cloud/ground';
import { Human } from '../src/cloud/human';
import { J, type PoseFrame } from '../src/types';

const heat = { knee: 0, hip: 0, elbow: 0, hand: 0 };
const ankle = J.leftAnkle * 3 + 1;

function sample(y: number) {
  const group = new THREE.Group(), human = new Human(group), bone = new THREE.Bone();
  const frame: PoseFrame = { t: 0, joints: Array(99).fill(1), footHeight: y };
  frame.joints[ankle] = y;
  const poses: number[] = [];
  human.on = true;
  for (const name of ['foot.L', 'foot.R', 'hand.L', 'hand.R']) {
    const all = name === 'foot.L' ? [{ mesh: group, bone, at: new Float32Array(3) }] : [];
    human.touch.set(name, { all, palm: all });
  }
  human.pose = (f) => {
    poses.push(f.joints[ankle]);
    bone.matrixWorld.makeTranslation(0, f.joints[ankle], 0);
  };
  // The combined figure moves the visible human too. During a transition the
  // machine's shoe may leave the human at a different height from the source.
  const ground = new Ground({
    group, human, setForm() {},
    pose(f, h) {
      if (human.both) bone.matrixWorld.makeTranslation(0, 0.25, 0);
      else human.pose(f, h);
    },
  });
  return { ground, human, frame, poses };
}

describe('posing the visible athlete', () => {
  it('solves the human only once when the feet clear the floor', () => {
    const { ground, frame, poses } = sample(0.1);
    ground.pose(frame, heat);
    expect(poses).toEqual([0.1]);
  });

  it('solves a second time only for the corrected sole and keeps the recording unchanged', () => {
    const { ground, frame, poses } = sample(-0.02);
    ground.pose(frame, heat);
    expect(poses).toEqual([-0.02, 0]);
    expect(frame.joints[ankle]).toBe(-0.02);
  });

  it('settles the human independently when the machine is also visible', () => {
    const { ground, human, frame, poses } = sample(-0.02);
    human.both = true;
    ground.pose(frame, heat);
    expect(poses).toEqual([-0.02, 0]);
  });

  it('preserves the finger transforms across repeated poses and hands', () => {
    const h = new Human(new THREE.Group()), bones = new Map<string, THREE.Bone>();
    const at = [0, 1, 2].map(i => new THREE.Vector3(i + 0.05, 0.2, -0.3));
    const palm = new THREE.Vector3(0, 1, 0), bend = at.map(() => new THREE.Vector3(1, 0, 0));
    const finger = { at, palm, bend };
    Object.assign(h, { body: { bones }, fingers: { L: [finger], R: [finger] } });
    for (const s of ['L', 'R']) for (const part of ['hand', 'finger.1.a', 'finger.1.b', 'finger.1.c']) {
      bones.set(part + '.' + s, new THREE.Bone());
    }
    const pivot = (p: THREE.Vector3, axis: THREE.Vector3, degrees: number) =>
      new THREE.Matrix4().makeTranslation(p).multiply(new THREE.Matrix4().makeRotationAxis(axis, THREE.MathUtils.degToRad(degrees)))
        .multiply(new THREE.Matrix4().makeTranslation(p.clone().negate()));
    for (const s of ['L', 'R', 'L'] as const) {
      const hand = bones.get('hand.' + s)!;
      hand.matrixWorld.makeTranslation(1, 0.5, -0.3);
      h.lay(`hand.${s}`, 0);
      const chain = pivot(at[0], palm, s === 'L' ? -14 : 14);
      for (const [i, deg] of [6, 8, 6].entries()) {
        chain.multiply(pivot(at[i], bend[i], deg));
        const bone = bones.get(`finger.1.${'abc'[i]}.${s}`)!;
        expect(bone.matrixWorld.elements).toEqual(hand.matrixWorld.clone().multiply(chain).elements);
      }
    }
  });
});
