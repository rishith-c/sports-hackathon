import { afterEach, describe, expect, it, vi } from 'vitest';
import { coachUpdates, feedback } from '../src/form/corrections';
import { FormSession } from '../src/form/session';
import { skillOf } from '../src/form/skills';
import { sampleMove } from '../src/screens/sample';
import { STUDIO } from '../src/feel/studio-clips';
import { feel } from '../src/feel';
import { hush, playerTalks, speak } from '../src/feel/speak';
import type { FormState } from '../src/form/types';

// The production speaker uses VoiceStudio clips. Only replace the audio
// device, so the tests exercise the real mute, scheduling and clip lookup.
const output = vi.hoisted(() => ({ heard: [] as string[], cancel: vi.fn() }));
vi.mock('../src/feel/player', () => ({
  Player: class {
    get ready() { return true; }
    recording() { return {}; }
    clear() {}
    hush() {}
    letFinish() { return 0; }
    utter(_file: unknown, [at, length]: readonly [number, number]) {
      const key = Object.keys(STUDIO).find(k => STUDIO[k][0] === at);
      if (!key) throw new Error('Missing recorded cue');
      output.heard.push(key);
      const from = performance.now();
      return { from, to: from + length, stop: output.cancel, finish: () => from };
    }
  },
}));

function harness() {
  const { heard, cancel } = output;
  heard.length = 0;
  cancel.mockClear();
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
    expect(heard).toEqual(['go lower']);
    onUpdate(lesson);
    expect(cancel).toHaveBeenCalled();
  });

  it('speaks the measured correction on an uploaded clip and a final rep caught at stop', () => {
    const { state, heard, onUpdate, result, lesson } = harness();
    onUpdate(result);
    expect(heard).toEqual(['go lower']);
    onUpdate(lesson);
    onUpdate({ ...state, found: 0, correction: null });
    onUpdate(result);
    expect(heard).toEqual(['go lower', 'go lower']);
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
    expect(heard).toEqual(['go lower']);
  });

  it('interrupts a stale count when the next rep needs a correction', () => {
    const { state, heard, onUpdate, cancel } = harness();
    onUpdate({ ...state, correction: null, clean: 1 });
    onUpdate({ ...state, found: 2, clean: 1, correction: 'Straighten your arms' });
    expect(cancel).toHaveBeenCalledOnce();
    expect(heard).toEqual(['n1', 'straighten your arms']);
  });

  it('counts a clean rep aloud only when its clean total increases', () => {
    const { state, heard, onUpdate } = harness();
    onUpdate({ ...state, correction: null, clean: 1 });
    onUpdate({ ...state, correction: null, clean: 1 });
    expect(heard).toEqual(['n1']);
  });

  it('never credits an unseen check as clean or makes up a correction', () => {
    const skill = skillOf('pushup')!;
    const unseen = feedback({ skill: skill.id, side: 'left', frames: [], moments: [],
      values: { line: null, range: null, tempo: null } }, skill.stats);
    expect(unseen).toEqual({ clean: false, correction: null });
  });
});
