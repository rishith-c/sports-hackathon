import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The real Feel object, with stand-ins for the phone's audio and touch that write down what they were asked to do. */
const log = vi.hoisted(() => ({ all: [] as string[], broken: false, music: false, cut: 0, open: true, until: 0 }));

vi.mock('../../mobile/node_modules/expo-audio', () => ({
  createAudioPlayer: (source: { uri: string } | null) => {
    if (log.broken) throw new Error('no audio');
    let uri = source?.uri ?? '';
    return {
      play: () => {
        if (!log.open) throw new Error('lost');
        log.until = Math.max(log.until, Date.now() + (/^(n\d|dip|best|go$)/.test(uri) ? 400 : 200));
        log.all.push(`play ${uri}`);
      },
      pause: () => log.all.push('pause'),
      replace: (s: { uri: string }) => (uri = s.uri),
      seekTo: async () => {},
    };
  },
  setAudioModeAsync: async (m: { interruptionMode: string; playsInSilentMode: boolean; allowsRecording: boolean }) => {
    if (log.broken) throw new Error('no audio');
    if (m.allowsRecording !== false || m.playsInSilentMode !== true) throw new Error('wrong mode');
    log.all.push(`mode ${m.interruptionMode}`);
  },
  setIsAudioActiveAsync: async (on: boolean) => {
    if (log.broken) throw new Error('no audio');
    if (!on && Date.now() < log.until) log.cut++;
    log.open = on;
    if (!on) await new Promise((r) => setTimeout(r, 50));
    log.all.push(`active ${on}`);
  },
}));
vi.mock('../../mobile/node_modules/expo-asset', () => ({
  Asset: { fromModule: (m: string) => ({ uri: m, localUri: m, downloadAsync: async () => ({ localUri: m }) }) },
}));
vi.mock('../../mobile/node_modules/expo-haptics', () => {
  const touch = (name: string) => async () => {
    if (log.broken) throw new Error('no touch');
    log.all.push(name);
  };
  return {
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid' },
    NotificationFeedbackType: { Success: 'success' },
    impactAsync: (s: string) => touch(`touch ${s}`)(),
    notificationAsync: (s: string) => touch(`touch ${s}`)(),
    selectionAsync: touch('touch tick'),
  };
});
vi.mock('../../mobile/node_modules/react-native', () => ({ AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock('../../mobile/modules/sound-route', () => ({ otherMusic: () => log.music }));
vi.mock('../../mobile/src/feel/clips', () => {
  const table = (ids: string[], ms: number) => Object.fromEntries(ids.map((id) => [id, { file: id, ms, at_once: 2 }]));
  return {
    HITS: table(['tap', 'right', 'wrong', 'star-1', 'star-2', 'star-3', 'xp', 'lesson-done', 'streak', 'unlock', 'takeoff', 'land', 'number', 'count', 'rep'], 200),
    VOICE: table(['dip-1', 'arms-1', 'ready', 'got-it', 'again', 'last-one', 'best', 'cant-see', 'cant-see-feet', 'nice-set', 'rest', 'go', 'n1', 'n2', 'n3', 'n4', 'n184'], 400),
  };
});

const load = async () => {
  vi.resetModules();
  const { feel } = await import('../../mobile/src/feel/index');
  await feel.prepare();
  log.all.length = 0;
  return feel;
};
const plays = () => log.all.filter((x) => x.startsWith('play ')).map((x) => x.slice(5));

beforeEach(() => {
  log.broken = false;
  Object.assign(log, { music: false, cut: 0, open: true, until: 0 });
  log.all.length = 0;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('feel', () => {
  it('counts three, two, one, go a second apart, and says so when it is done', async () => {
    const feel = await load();
    const ticks: [number, number][] = [];
    const t0 = Date.now();
    let result: boolean | null = null;
    void feel.countdown((n) => ticks.push([n, Date.now() - t0])).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(3000);
    expect(ticks).toEqual([[3, 0], [2, 1000], [1, 2000], [0, 3000]]);
    expect(result).toBe(true);
    expect(plays()).toEqual(['n3', 'count', 'n2', 'count', 'n1', 'count', 'go', 'number']);
  });

  it('can stop a countdown and start again', async () => {
    const feel = await load();
    const first = feel.countdown();
    await vi.advanceTimersByTimeAsync(1500);
    feel.stop();
    expect(await first).toBe(false);
    const seen: number[] = [];
    const second = feel.countdown((n) => seen.push(n));
    await vi.advanceTimersByTimeAsync(3000);
    expect(await second).toBe(true);
    expect(seen).toEqual([3, 2, 1, 0]);
  });

  it('says a distance and then that it is the best one', async () => {
    const feel = await load();
    feel.measured(184.3, true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(plays()).toEqual(['n184', 'best']);
  });

  it('leaves the audio session alone when no other music is playing', async () => {
    const feel = await load();
    feel.cue('dip-1');
    await vi.advanceTimersByTimeAsync(5000);
    expect(log.all).toEqual(['play dip-1']);
  });

  it('lowers other music for words and hands it back by ending the session', async () => {
    const feel = await load();
    log.music = true;
    feel.cue('dip-1');
    await vi.advanceTimersByTimeAsync(5000);
    expect(log.all).toEqual(['mode duckOthers', 'active true', 'play dip-1', 'active false', 'mode mixWithOthers', 'active true']);
  });

  it('never closes the session on a hit or a number, and loses neither', async () => {
    const feel = await load();
    log.music = true;
    // One hit and one number at every possible distance after a cue, in steps of 20 ms.
    for (let wait = 0; wait < 3000; wait += 20) {
      log.all.length = 0;
      feel.cue('dip-1');
      await vi.advanceTimersByTimeAsync(wait);
      feel.tap();
      if (wait > 700) feel.count(1);
      await vi.advanceTimersByTimeAsync(4000);
      const sounded = plays();
      expect(sounded).toContain('tap');
      if (wait > 700) expect(sounded).toContain('n1');
      // Count what is still sounding when the session closes: a hit lasts 200 ms and a line 400 ms in this test.
      expect(log.cut).toBe(0);
      expect(log.open).toBe(true);
    }
  });

  it('keeps quiet at the top of a jump', async () => {
    const feel = await load();
    feel.moment('top');
    await vi.advanceTimersByTimeAsync(1000);
    expect(log.all).toEqual([]);
  });

  it('keeps the touch and drops the sound when the player turns sound off', async () => {
    const feel = await load();
    feel.setSound(false);
    log.all.length = 0;
    feel.tap();
    feel.cue('dip-1');
    await vi.advanceTimersByTimeAsync(1000);
    expect(log.all).toEqual(['touch soft']);
  });

  it('never throws and still counts when audio and touch are broken', async () => {
    log.broken = true;
    const feel = await load();
    const all = () => {
      feel.tap(); feel.right(); feel.wrong(); feel.star(1); feel.star(3); feel.xp(); feel.lessonDone(); feel.streak(); feel.unlock();
      for (const m of ['dip', 'takeoff', 'top', 'land', 'end'] as const) feel.moment(m);
      feel.say('ready'); feel.cue(null); feel.cue('nope' as never); feel.measured(9999, true); feel.measured(NaN); feel.cantSeeYou(); feel.repGood();
      feel.repMissed(null); feel.count(1000); feel.lastOne(); feel.setDone(true); feel.restOver(); feel.gameDone(); feel.stop(); feel.setSound(true);
    };
    expect(all).not.toThrow();
    const done = feel.countdown();
    await vi.advanceTimersByTimeAsync(9000);
    expect(await done).toBe(true);
  });
});
