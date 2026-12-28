import { expect, it } from 'vitest';
import { ShadowRound, ROUND_TARGET } from '../src/fight/training';
import { visibleJoint } from '../src/fight/tracking';
import { J } from '../src/types';

const extended = { seen:true, ready:true, guarding:false, hint:'' };
const guard = { ...extended, guarding:true };

it('requires a visible return to guard, once per punch and within a short window', () => {
  const r = new ShadowRound();
  r.update(0,0,guard);
  r.update(70,1,extended);
  expect(r.cue(extended)).toContain('cheeks');
  r.update(450,1,guard);
  r.update(470,1,guard);
  expect(r.returns).toBe(1);
  r.update(600,2,extended);
  r.update(720,2,{...extended,seen:false});
  r.update(810,2,guard);
  r.update(850,3,extended);
  r.update(2100,3,guard);
  expect(r.returns).toBe(1);
});

it('finishes only at ten and waits for the last return before showing the recap', () => {
  const r = new ShadowRound();
  for (let i=1; i<=ROUND_TARGET; i++) {
    r.update(i*1000,i,extended);
    expect(r.complete).toBe(false);
    r.update(i*1000+400,i,guard);
  }
  expect(r.complete).toBe(true);
  expect(r.returns).toBe(ROUND_TARGET);
  expect(r.cue(guard)).toContain('every punch');
});

it('does not let the tracker count a wrist past the true right edge', () => {
  const frame = { t:0, joints:Array(99).fill(.1), footHeight:0, pictureAspect:4/3, picture:Array(99).fill(.8) };
  expect(visibleJoint(frame,J.leftWrist)).toBe(true);
  frame.picture[J.leftWrist*3] = 1.4;
  expect(visibleJoint(frame,J.leftWrist)).toBe(false);
});
