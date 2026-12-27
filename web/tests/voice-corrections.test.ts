import { afterEach, describe, expect, it, vi } from 'vitest';
import { coachUpdates, feedback } from '../src/form/corrections';
import { FormSession } from '../src/form/session';
import { skillOf } from '../src/form/skills';
import { sampleMove } from '../src/screens/sample';
import { feel } from '../src/feel';
import { hush, playerTalks, speak } from '../src/feel/speak';
import type { FormState } from '../src/form/types';

function harness() {
  const heard: string[] = [];
  const cancel = vi.fn();
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [{ name: 'Samantha', lang: 'en-US', localService: true }],
    speak: (u: SpeechSynthesisUtterance) => heard.push(u.text),
    cancel,
  });
  const onUpdate = coachUpdates(speak, hush);
  const session = new FormSession({
    skill: 'pushup', save: () => true,
    tools: { open: async () => { throw new Error(); }, read: async () => { throw new Error(); } },
  });
  session.check(false);
  const lesson = session.state;
  if (lesson.phase !== 'lesson') throw new Error(lesson.phase);
  const state: FormState = { ...lesson, phase: 'record', seconds: 3, countdown: null, found: 1,
    correction: 'Go lower', camera: 'on', video: null, inView: true };
  const frames = Array.from({ length: 76 }, (_, i) => ({
    ...sampleMove('pushup', 215 * (1 - Math.cos(Math.min(1, i / 60) * Math.PI * 2))), t: i * 40,
  }));
  session.grade(frames, null);
  return { state, onUpdate, heard, cancel, lesson, result: session.state };
}

afterEach(() => { hush(); playerTalks(false); feel.setOn(true); vi.unstubAllGlobals(); });

describe('Form Studio uses the shared voice', () => {
  it('speaks once for a measured miss and does not repeat it on Stop or redraw', () => {
    const { state, onUpdate, heard, result, lesson, cancel } = harness();
    onUpdate(state);
    onUpdate({ ...state, seconds: 4 });
    onUpdate(result);
    onUpdate(result);
    expect(heard).toEqual(['Go lower']);
    onUpdate(lesson);
    expect(cancel).toHaveBeenCalled();
  });

  it('speaks the measured correction on an uploaded clip and a final rep caught at stop', () => {
    const { state, heard, onUpdate, result, lesson } = harness();
    onUpdate(result);
    expect(heard).toEqual(['Go lower']);
    onUpdate(lesson);
    onUpdate({ ...state, found: 0, correction: null });
    onUpdate(result);
    expect(heard).toEqual(['Go lower', 'Go lower']);
  });

  it('respects mute and the player talking, and never coaches a missed camera frame', () => {
    const { state, heard, onUpdate } = harness();
    feel.setOn(false);
    onUpdate(state);
    feel.setOn(true);
    playerTalks(true);
    onUpdate({ ...state, found: 2 });
    playerTalks(false);
    onUpdate({ ...state, found: 3, inView: false });
    onUpdate({ ...state, found: 4, correction: null });
    expect(heard).toEqual([]);
    onUpdate({ ...state, found: 5 });
    expect(heard).toEqual(['Go lower']);
  });

  it('never credits an unseen check as clean or makes up a correction', () => {
    const skill = skillOf('pushup')!;
    const unseen = feedback({ skill: skill.id, side: 'left', frames: [], moments: [],
      values: { line: null, range: null, tempo: null } }, skill.stats);
    expect(unseen).toEqual({ clean: false, correction: null });
  });
});
