import { afterEach, describe, expect, it, vi } from 'vitest';
import { FAKE_REPS, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { lineFor, planGame, say } from '../src/game/coach';
import { Game } from '../src/game/engine';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('planGame', () => {
  it('posts JSON and checks the limits again in the page', async () => {
    const goal = 'Stronger legs';
    const spec = { ...SQUAT_GAME, restSeconds: 1 };
    const post = vi.fn().mockResolvedValue(Response.json({ spec, saved: false }));
    vi.stubGlobal('fetch', post);
    expect(await planGame(goal)).toEqual({ spec: { ...spec, restSeconds: 15 }, saved: false });
    expect(post).toHaveBeenCalledWith('/api/plan', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal }), signal: expect.any(AbortSignal),
    });
  });

  it('keeps the saved flag from the server', async () => {
    const saved = { spec: PUSHUP_GAME, saved: true };
    vi.stubGlobal('fetch', async () => Response.json(saved));
    expect(await planGame('swimming')).toEqual(saved);
  });

  it('falls back on HTTP errors, broken JSON, bad specs and missing flags', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(Response.json({ spec: PUSHUP_GAME, saved: false }, { status: 500 }))
      .mockResolvedValueOnce(new Response('{'))
      .mockResolvedValueOnce(Response.json({ spec: {}, saved: false }))
      .mockResolvedValueOnce(Response.json({ spec: PUSHUP_GAME })));
    for (let i = 0; i < 4; i++) {
      expect(await planGame('Squat')).toEqual({ spec: SQUAT_GAME, saved: true });
    }
  });

  it.each(['SQUATS', 'leg day', 'stronger legs', 'jump higher', 'jumping', 'lower body', 'lower-body power'])(
    'saves a squat game offline for %s', async (goal) => {
      vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
      expect(await planGame(goal)).toEqual({ spec: SQUAT_GAME, saved: true });
    },
  );

  it('gives up after 17 seconds even if reading the response stalls', async () => {
    vi.useFakeTimers();
    const post = vi.fn().mockResolvedValue({ ok: true, json: () => new Promise(() => {}) });
    vi.stubGlobal('fetch', post);
    const pending = planGame('push-ups');
    const signal = post.mock.calls[0][1].signal;
    await vi.advanceTimersByTimeAsync(16_999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    expect(await pending).toEqual({ spec: PUSHUP_GAME, saved: true });
  });
});

describe('lineFor', () => {
  const [good, shallow, , , unseen] = FAKE_REPS;

  it('counts, corrects, then calls rest and the final score over cues', () => {
    const game = new Game({ ...PUSHUP_GAME, repsPerSet: 3 });
    const play = (rep: typeof good) => lineFor(game.state, game.onRep(rep));
    expect(lineFor(game.state, game.state)).toBeNull();
    expect(play(good)).toBe('1');
    expect(play(shallow)).toBe('Go lower');
    expect(play({ ...shallow, n: 3 })).toBe('Rest');
    expect(play(good)).toBeNull();
    expect(lineFor(game.state, game.tick(shallow.end + 30_000))).toBeNull();
    expect(play(good)).toBe('1');
    expect(play({ ...good, n: 2 })).toBe('2');
    expect(play(shallow)).toBe('Done. 450 points.');
    expect(play(good)).toBeNull();
  });

  it('calls each milestone once, even when a missed reading holds the streak', () => {
    const game = new Game({ ...PUSHUP_GAME, repsPerSet: 12 });
    const lines = Array.from({ length: 11 }, (_, i) => {
      const rep = { ...(i === 5 ? unseen : good), n: i + 1 };
      return lineFor(game.state, game.onRep(rep));
    });
    expect(lines).toEqual(['1', '2', '3', '4', '5 in a row!', '6', '7', '8', '9', '10', '10 in a row!']);
  });
});

describe('say', () => {
  it('does nothing without speech support', () => {
    vi.stubGlobal('speechSynthesis', undefined);
    expect(() => say('Rest')).not.toThrow();
  });

  it('interrupts the old cue before speaking', () => {
    const cancel = vi.fn(), speak = vi.fn();
    vi.stubGlobal('speechSynthesis', { cancel, speak });
    vi.stubGlobal('SpeechSynthesisUtterance', class {
      text: string;
      constructor(text: string) { this.text = text; }
    });
    say('Go lower');
    expect(cancel).toHaveBeenCalledBefore(speak);
    expect(speak).toHaveBeenCalledWith({ text: 'Go lower', rate: 1.1 });
  });
});
