import { afterEach, describe, expect, it, vi } from 'vitest';
import { FormSession, type Camera } from '../src/form/session';
import { coachUpdates } from '../src/form/corrections';
import { buildPath } from '../src/form/build';
import { skillOf } from '../src/form/skills';
import { sampleMove } from '../src/screens/sample';
import { J, type PoseFrame } from '../src/types';

const shallow = Array.from({ length: 76 }, (_, i) => ({
  ...sampleMove('pushup', 215 * (1 - Math.cos(Math.min(1, i / 60) * Math.PI * 2))), t: i * 40,
}));
const file = new File([], 'studio.mp4');

function studio(skill: string, options: Partial<Camera> = {}) {
  vi.useFakeTimers();
  let send!: (f: PoseFrame | null) => void;
  const camera: Camera = {
    video: {} as HTMLVideoElement, onFrame(callback) { send = callback; }, close: vi.fn(),
    record: vi.fn(), stop: async () => ({ frames: shallow, film: null }), ...options,
  };
  const open = vi.fn(async (_skill?: string) => camera);
  const read = vi.fn(async (_file: File, _tell: unknown, _stopped: unknown, _skill?: string) => ({ frames: shallow, film: null }));
  const save = vi.fn(() => true);
  const session = new FormSession({ skill, tools: { open, read }, save });
  return { session, open, read, camera, save, send: (f: PoseFrame | null) => send(f) };
}
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('Form Studio from a typed goal', () => {
  it('opens a path safely even for raw URL words containing a #', () => {
    const { session } = studio('go:50% better & faster #1');
    expect(session.state).toMatchObject({ phase: 'home', skill: { id: buildPath('50% better & faster #1').id } });
  });

  it('uses the movement of the current lesson for the camera and the live counter while keeping the path', async () => {
    const path = buildPath('stronger legs'), { session, open, send } = studio(path.id);
    session.choose(path.lessons[0].id);
    await session.openCamera();
    expect(open).toHaveBeenCalledWith('squat');
    session.record();
    vi.advanceTimersByTime(3000);
    for (let t = 0; t < 3050; t += 40) send({ ...sampleMove('squat', Math.min(2600, t)), t });
    expect(session.state).toMatchObject({ phase: 'record', found: 1, clean: 1 });
    session.back();
    expect(session.state).toMatchObject({ phase: 'home', skill: { id: path.id } });
  });

  it('tracks front push-ups and reports the same correction on a custom check, live or uploaded', async () => {
    const { session, open, send, read } = studio('go:push-ups');
    session.check(false);
    await session.openCamera();
    expect(open).toHaveBeenCalledWith('pushup');
    session.record();
    vi.advanceTimersByTime(3000);
    shallow.forEach(send);
    expect(session.state).toMatchObject({ found: 1, clean: 0, correction: 'Go lower' });
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result', clean: 0, corrections: ['Go lower'] });
    session.again();
    await session.clip(file);
    expect(read.mock.calls[0][3]).toBe('pushup');
    expect(session.state).toMatchObject({ phase: 'result', clean: 0, corrections: ['Go lower'] });
  });
});

describe('Recovering a session', () => {
  it('ends a stuck countdown and can still grade a clip', async () => {
    const { session, camera } = studio('pushup', { busy: () => true });
    session.check(false);
    await session.openCamera();
    session.record();
    vi.advanceTimersByTime(3000);
    expect(session.state).toMatchObject({ countdown: 1 });
    vi.advanceTimersByTime(12000);
    expect(session.state).toMatchObject({ phase: 'record', camera: 'blocked', countdown: null, video: null });
    expect(camera.close).toHaveBeenCalledOnce();
    expect(camera.record).not.toHaveBeenCalled();
    await session.clip(file);
    expect(session.state).toMatchObject({ phase: 'result', corrections: ['Go lower'] });
  });

  it('keeps the grade when recording and storage fail at the end', async () => {
    const lost = () => { throw new Error('gone'); };
    const { session, send, save } = studio('pushup', { close: lost, stop: lost });
    save.mockImplementation(lost);
    session.check(false);
    await session.openCamera();
    session.record();
    vi.advanceTimersByTime(3000);
    shallow.forEach(send);
    await session.stop();
    expect(session.state).toMatchObject({ phase: 'result', corrections: ['Go lower'], message: expect.stringContaining('saved') });
  });

  it('does not let a failed switch on the old device overwrite a retry', async () => {
    let reject!: (e: Error) => void;
    const { session } = studio('pushup', { use: () => new Promise((_ok, no) => { reject = no; }) });
    session.check(false);
    await session.openCamera();
    session.useCamera('old');
    await session.openCamera();
    reject(Error('gone'));
    await Promise.resolve();
    expect(session.state).not.toHaveProperty('hint');
  });

  it('speaks once per uploaded clip, including a second clip chosen on the result screen', async () => {
    const { session } = studio('pushup'), say = vi.fn();
    session.subscribe(coachUpdates(say, () => {}));
    session.check(false);
    await session.clip(file);
    await session.clip(file);
    expect(say.mock.calls).toEqual([['Go lower'], ['Go lower']]);
  });

  it('does not award a squat when both knees are outside the picture', () => {
    const frames = Array.from({ length: 78 }, (_, i) => ({
      ...sampleMove('squat', Math.min(2600, i * 40)), t: i * 40, hidden: [J.leftKnee, J.rightKnee],
    }));
    expect(skillOf('squat')!.find(frames)).toEqual([]);
  });
});
