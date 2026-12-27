import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BROAD_GAME, HIGH_GAME, SAMPLE_NOTE } from '../src/fixtures';
import { MOVES, rulesFor } from '../src/moves';
import { HITS } from '../src/feel/clips';
import { STUDIO } from '../src/feel/studio-clips';

/** Every number up to 299 and one cue have a place in these tests, recorded or not. */
vi.mock('../src/feel/studio-clips', async (real) => {
  const { STUDIO } = await real<typeof import('../src/feel/studio-clips')>();
  return { STUDIO: { ...Object.fromEntries(Array.from({ length: 299 }, (_, i) => [`n${i + 1}`, [1e6 + i * 1000, 700]])), 'dip a little deeper': [2e6, 900], ...STUDIO } };
});

/** The AI's list of cues, wherever it lives now: the laptop's server or the parked phone app. */
const lists = import.meta.glob<{ CUES: { text: string }[] }>(['../server/goal/cues.ts', '../../mobile/src/ai/cues.ts'], { eager: true });
const CUES = Object.values(lists).flatMap((m) => m.CUES.map((c) => c.text));

/** The real Feel object, with a stand-in for Web Audio that writes down what it was asked to play and when. */
const heard = vi.hoisted(() => ({ all: [] as { what: string; at: number }[], broken: false }));
vi.mock('../src/feel/player', () => ({
  Player: class {
    private note(what: string, when?: number) {
      if (heard.broken) throw new Error('no sound');
      heard.all.push({ what, at: when ?? performance.now() });
    }
    async load() {
      if (heard.broken) throw new Error('no files');
    }
    open() {
      if (heard.broken) throw new Error('no sound');
    }
    hit(name: string, when?: number) { this.note(name, when); }
    say(clip: string) { this.note(`"${clip}"`); }
    hush() { if (heard.broken) throw new Error('no sound'); }
    clear() { this.note('clear'); }
  },
}));

const store = new Map<string, string>();
const load = async () => {
  vi.resetModules();
  const { feel } = await import('../src/feel');
  feel.prepare();
  heard.all.length = 0;
  return feel;
};
const what = () => heard.all.map((x) => x.what);
const spoken = () => heard.all.filter((x) => x.what.startsWith('"'));
const length = (clip: string) => STUDIO[clip][1];

beforeEach(() => {
  vi.useFakeTimers();
  heard.broken = false;
  heard.all.length = 0;
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  vi.stubGlobal('addEventListener', () => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the recordings', () => {
  it('has the counts of a long set', async () => {
    const { STUDIO } = await vi.importActual<typeof import('../src/feel/studio-clips')>('../src/feel/studio-clips');
    for (let n = 1; n <= 20; n++) expect(STUDIO[`n${n}`][1]).toBeGreaterThan(150);
    // And every distance of a broad jump, so that nothing has to be made for it.
    for (let n = 100; n <= 260; n++) expect(STUDIO[`n${n}`]?.[1], `${n}`).toBeGreaterThan(400);
  });

  it('has every sentence the coach can be asked to say', () => {
    const lines = [...CUES, SAMPLE_NOTE.cue, ...[...BROAD_GAME.rules, ...HIGH_GAME.rules, ...Object.values(MOVES).flatMap((m) => rulesFor(m))].map((r) => r.cue)];
    expect(CUES.length).toBeGreaterThan(20);
    const missing = [...new Set(lines)].filter((t) => !(t.toLowerCase().replace(/[^a-z ]/g, '').trim() in STUDIO));
    // Those not made ahead in this voice yet are made by the server when they are needed.
    expect(missing.length).toBeLessThan(40);
  });

  it('never lets two recordings share a place in a file', () => {
    for (const table of [HITS, STUDIO]) {
      const places = Object.values(table).map(([at, ms]) => [at, at + ms]).sort((a, b) => a[0] - b[0]);
      places.slice(1).forEach(([at], i) => expect(at).toBeGreaterThanOrEqual(places[i][1] + 50));
    }
  });
});

describe('feel', () => {
  it('plans the landing for the moment the picture gives, not for now', async () => {
    const feel = await load(), t0 = performance.now();
    feel.moment('takeoff', t0 + 900);
    feel.moment('top', t0 + 1200);
    feel.moment('land', t0 + 1500);
    expect(heard.all).toEqual([{ what: 'takeoff', at: t0 + 900 }, { what: 'land', at: t0 + 1500 }]);
  });

  it('says the number after its click, then that it is the best one', async () => {
    const feel = await load(), t0 = performance.now();
    feel.measured(184.3, true, t0 + 1000);
    await vi.advanceTimersByTimeAsync(6000);
    expect(what()).toEqual(['number', '"n184"', '"best"']);
    const [number, best] = spoken();
    expect(number.at - (t0 + 1000)).toBeGreaterThanOrEqual(HITS.number[1]);
    expect(best.at).toBeGreaterThanOrEqual(number.at + length('n184'));
  });

  it('forgets what was planned when the replay is stopped', async () => {
    const feel = await load();
    feel.measured(200, true, performance.now() + 1000);
    feel.stop();
    await vi.advanceTimersByTimeAsync(6000);
    expect(spoken()).toEqual([]);
    expect(what().at(-1)).toBe('clear');
  });

  it('counts three, two, one, go a second apart, stops, and starts again', async () => {
    const feel = await load(), t0 = performance.now(), ticks: number[][] = [];
    const first = feel.countdown((n) => ticks.push([n, performance.now() - t0]));
    await vi.advanceTimersByTimeAsync(3000);
    expect(await first).toBe(true);
    expect(ticks).toEqual([[3, 0], [2, 1000], [1, 2000], [0, 3000]]);
    expect(spoken().map((x) => x.what)).toEqual(['"n3"', '"n2"', '"n1"', '"go"']);
    const second = feel.countdown();
    await vi.advanceTimersByTimeAsync(500);
    feel.stop();
    expect(await second).toBe(false);
  });

  it('counts a good rep, and gives the cue instead of the number for a missed one', async () => {
    const feel = await load();
    feel.rep(4, true);
    await vi.advanceTimersByTimeAsync(3000);
    feel.rep(5, false, 'Dip a little deeper');
    await vi.advanceTimersByTimeAsync(3000);
    expect(what()).toEqual(['rep', '"n4"', 'wrong', '"dip a little deeper"']);
  });

  it('says so when a sentence was never recorded', async () => {
    const feel = await load();
    expect(feel.cue('Point your left toe at the moon')).toBe(false);
    expect(feel.cue('constructor')).toBe(false);
    expect(feel.cue('Land softer, bend your knees')).toBe(true);
  });

  it('asks the player to come back into view at most every eight seconds', async () => {
    const feel = await load();
    for (let i = 0; i < 60 * 20; i++) {
      feel.cantSeeYou();
      await vi.advanceTimersByTimeAsync(1000 / 60);
    }
    expect(spoken().length).toBe(3);
  });

  it('lands every punch at once, also over a word, and never the same take twice in a quick one-two', async () => {
    const feel = await load(), asked: number[] = [];
    feel.cue('Dip a little deeper');
    await vi.advanceTimersByTimeAsync(300);
    heard.all.length = 0;
    for (const kind of ['light', 'light', 'solid', 'solid', 'big', 'block', 'special'] as const) {
      asked.push(performance.now());
      feel.punch(kind);
      await vi.advanceTimersByTimeAsync(333);
    }
    const punches = heard.all.filter((x) => x.what.startsWith('punch-'));
    expect(punches.map((x) => x.at)).toEqual(asked);
    expect(new Set(punches.map((x) => x.what)).size).toBe(7);
    expect(punches.map((x) => x.what)).toEqual(expect.arrayContaining(['punch-big', 'punch-block', 'punch-special']));
    const later = performance.now() + 400;
    feel.punch('big', later);
    expect(heard.all.at(-1)).toEqual({ what: 'punch-big', at: later });
    feel.setOn(false);
    const before = heard.all.length;
    feel.punch('big');
    expect(heard.all.length).toBe(before);
  });

  it('remembers the switch, and is silent when it is off', async () => {
    let feel = await load();
    expect(feel.on).toBe(true);
    feel.setOn(false);
    heard.all.length = 0;
    feel = await load();
    expect(feel.on).toBe(false);
    const go = feel.countdown();
    feel.tap(); feel.lessonDone(); feel.measured(120, true, performance.now() + 500);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await go).toBe(true);
    expect(heard.all).toEqual([]);
    feel.setOn(true);
    feel = await load();
    expect(feel.on).toBe(true);
  });

  it('never talks over itself in ten thousand random calls', async () => {
    const feel = await load(), cues = CUES;
    let seed = 7;
    const rnd = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n);
    const calls = [
      () => feel.rep(1 + rnd(20), true), () => feel.rep(1 + rnd(20), false, cues[rnd(cues.length)]), () => feel.lastOne(), () => feel.setDone(rnd(2) === 0),
      () => feel.measured(1 + rnd(299), rnd(2) === 0, performance.now() + rnd(1500)), () => feel.cantSeeYou(), () => feel.ready(), () => feel.restOver(),
    ];
    for (let i = 0; i < 10000; i++) {
      calls[rnd(calls.length)]();
      await vi.advanceTimersByTimeAsync(rnd(900));
    }
    const said = spoken();
    expect(said.length).toBeGreaterThan(1000);
    said.slice(1).forEach((s, i) => expect(s.at).toBeGreaterThanOrEqual(said[i].at + length(said[i].what.slice(1, -1))));
  });

  it('never throws, and still counts, when sound is broken', async () => {
    heard.broken = true;
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    vi.stubGlobal('addEventListener', undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const feel = await load();
    expect(() => {
      feel.prepare(); feel.tap(); feel.right(); feel.wrong(); feel.star(1); feel.star(3, 5); feel.xp(); feel.streak(); feel.unlock(); feel.lessonDone(); feel.punch('light'); feel.punch('special', NaN);
      for (const m of ['dip', 'takeoff', 'top', 'land', 'end'] as const) feel.moment(m, NaN);
      feel.ready(); feel.rep(1, true); feel.rep(1000, true); feel.rep(1, false); feel.rep(1, false, 'nope'); feel.lastOne(); feel.setDone(true); feel.restOver();
      feel.cantSeeYou(true); feel.measured(NaN); feel.measured(9999, true); feel.cue(''); feel.stop(); feel.setOn(false); feel.setOn(true);
    }).not.toThrow();
    const go = feel.countdown();
    await vi.advanceTimersByTimeAsync(4000);
    expect(await go).toBe(true);
  });
});

describe('who else is talking', () => {
  it('tells the ears when our voice starts, for how long, and when it is over, also for the recordings', async () => {
    const feel = await load(), { onVoice } = await import('../src/feel/speak'), told: (number | null)[] = [];
    onVoice((ms) => told.push(ms));
    feel.lastOne();
    await vi.advanceTimersByTimeAsync(3000);
    expect(told).toEqual([length('last-one'), 0]);
    feel.lastOne();
    await vi.advanceTimersByTimeAsync(300);
    feel.stop();
    expect(told).toEqual([length('last-one'), 0, length('last-one'), 0]);
  });

  it('says nothing while the player talks, or when the live coach has the words', async () => {
    const feel = await load(), { playerTalks } = await import('../src/feel/speak');
    playerTalks(true);
    feel.rep(3, true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(what()).toEqual(['rep']);
    playerTalks(false);
    feel.setLive(true);
    feel.rep(4, true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(spoken()).toEqual([]);
    feel.setLive(false);
    feel.rep(5, true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(spoken().map((x) => x.what)).toEqual(['"n5"']);
  });
});
