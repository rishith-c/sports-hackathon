import { expect, it, vi } from 'vitest';
import { FloorTracker } from '../src/pose';
import { practiceFrame } from '../src/practice';
import { J } from '../src/types';

vi.mock('@mediapipe/tasks-vision', () => ({}));

const ASPECT = 16 / 9, LEGS: number[] = [J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle];
/** A player standing in a 16:9 picture, as the model reports them. */
function standing(legs = 0.95, size = 0.3, down = 0) {
  const f = practiceFrame(500), at = (i: number) => f.joints.slice(i * 3, i * 3 + 3), hip = (at(J.leftHip)[1] + at(J.rightHip)[1]) / 2;
  const world = Array.from({ length: 33 }, (_, i) => ({ x: at(i)[0], y: hip - at(i)[1], z: -at(i)[2], visibility: 1 }));
  return { world, image: world.map((p, i) => ({ x: 0.5 + (p.x * size) / ASPECT, y: 0.5 + p.y * size + down, z: 0, visibility: LEGS.includes(i) ? legs : 0.99 })) };
}

it('hands on the points in the picture, in picture heights', () => {
  const { world, image } = standing(), f = new FloorTracker().place(0, world, image, ASPECT);
  expect(f.picture).toHaveLength(99);
  expect(f.picture!.slice(J.leftKnee * 3, J.leftKnee * 3 + 3)).toEqual([image[J.leftKnee].x * ASPECT, image[J.leftKnee].y, 0.95]);
});

it('learns neither its size nor its floor from a body it only guessed', () => {
  const fresh = new FloorTracker(), fooled = new FloorTracker(), real = standing(), tree = standing(0.3, 0.1, 0.2);
  for (let t = 0; t < 2000; t += 33) fooled.place(t, tree.world, tree.image, ASPECT);
  expect(fooled.place(2000, real.world, real.image, ASPECT).joints).toEqual(fresh.place(2000, real.world, real.image, ASPECT).joints);
});
