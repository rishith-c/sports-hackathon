import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fact } from '../server/talk/facts';
import { SENTENCES } from '../src/coach-live';
import { STUDIO } from '../src/feel/studio-clips';

/** Every number up to 299 and one cue have a place in these tests, recorded or not. */
vi.mock('../src/feel/studio-clips', async (real) => {
  const { STUDIO } = await real<typeof import('../src/feel/studio-clips')>();
  return { STUDIO: { ...Object.fromEntries(Array.from({ length: 299 }, (_, i) => [`n${i + 1}`, [1e6 + i * 1000, 700]])), 'dip a little deeper': [2e6, 900], ...STUDIO } };
});

/** The real speak(), with a stand-in for Web Audio that writes down what was heard, and from when to when. */
interface Heard { what: string; from: number; to: number }
const heard = vi.hoisted(() => ({ all: [] as { what: string; from: number; to: number }[] }));
vi.mock('../src/feel/player', () => ({
  Player: class {
    private last: Heard | null = null;
    get ready() { return true; }
    async load() {}
    open() {}
    hit() {}
    clear() {}
    recording() { return {}; }
    say(clip: string) { heard.all.push(this.last = { what: clip, from: performance.now(), to: performance.now() + STUDIO[clip][1] }); }
    utter({ made }: { made?: string }, [at, ms]: readonly [number, number], when = performance.now()) {
      const h: Heard = { what: made ?? Object.keys(STUDIO).find((k) => STUDIO[k][0] === at)!, from: when, to: when + ms };
      heard.all.push(h);
      const stop = () => { h.to = Math.max(h.from, Math.min(h.to, performance.now())); };
      return { from: when, to: h.to, stop, finish: () => (h.to = Math.min(h.to, performance.now() + 100)) };
    }
    letFinish() { return 0; }
    hush() { if (this.last) this.last.to = Math.min(this.last.to, performance.now()); }
    level() { return 0; }
  },
}));

/** Our server with VoiceStudio: how long it takes for a sentence, whether it is there, and whether it breaks. */
const server = { ms: 1500, there: true, breaks: false, asked: [] as { text: string; gone: boolean }[] };
const pretend = (_: string, o: RequestInit = {}) => {
  if (o.method !== 'POST') return Promise.resolve(server.there ? Response.json({ ready: true }) : new Response('<!doctype html>'));
  const it = { text: JSON.parse(String(o.body)).text as string, gone: false }, { breaks, ms } = server;
  server.asked.push(it);
  return new Promise<Response>((done, fail) => {
    o.signal!.addEventListener('abort', () => { it.gone = true; fail(new DOMException('gone', 'AbortError')); });
    setTimeout(() => done(breaks ? new Response('', { status: 502 }) : new Response(it.text)), ms);
  });
};

const load = async () => {
  vi.resetModules();
  const { feel } = await import('../src/feel'), voice = await import('../src/feel/speak');
  feel.prepare();
  return { feel, ...voice };
};
const what = () => heard.all.map((h) => h.what);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Nobody starts before the last one is done. A sentence that was stopped before its turn has no length: nobody heard it. */
const oneVoice = () => {
  const real = heard.all.filter((h) => h.to > h.from);
  real.slice(1).forEach((h, i) => expect(h.from, `"${h.what}" over "${real[i].what}"`).toBeGreaterThanOrEqual(real[i].to));
};

const FIRST = 'Your knees were at 152 degrees, and we want 125 or less.', SECOND = 'Let them bend as your heels touch, like sitting down on a low chair.';

/** The browser's own voice. Nobody may ever use it. */
const robot = { getVoices: vi.fn(() => []), speak: vi.fn(), cancel: vi.fn() };

beforeEach(() => {
  vi.useFakeTimers();
  heard.all.length = 0;
  Object.assign(server, { ms: 1500, there: true, breaks: false, asked: [] });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('speechSynthesis', robot);
  vi.stubGlobal('fetch', pretend);
  // Every new sentence takes two seconds to say.
  vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async (b: ArrayBuffer) => ({ made: new TextDecoder().decode(b), duration: 2 }); });
});
afterEach(() => {
  for (const f of Object.values(robot)) expect(f).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('an answer that grows while it is said', () => {
  it.each([['at once', 100], ['in time', 900], ['a little late', 3000]])('says the second part right after the first, made %s', async (_, ms) => {
    const { speak, say } = await load();
    say(FIRST);
    await wait(2300);
    server.ms = ms;
    expect(speak(SECOND, { more: true })).toBeGreaterThan(1500);
    await wait(15_000);
    expect(what()).toEqual([FIRST, SECOND]);
    oneVoice();
    expect(heard.all[1].from - Math.max(heard.all[0].to, 2300 + ms)).toBeLessThan(260);
  });

  it('asks for the next sentence while the first is made, and does not wait for it', async () => {
    const { say } = await load(), t0 = performance.now();
    say(`${FIRST} ${SECOND}`, { urgent: true });
    await wait(10);
    expect(server.asked.map((a) => a.text)).toEqual([FIRST, SECOND]);
    await wait(8000);
    expect(heard.all[0].from - t0).toBeLessThan(1520);
    expect(heard.all[1].from - heard.all[0].to).toBeLessThan(120);
  });

  it('cuts a very long sentence at its commas, because the server takes 200 letters', async () => {
    const { say } = await load(), long = `${'your hands were still at your thighs, '.repeat(9)}and that is it.`;
    say(long);
    await wait(30_000);
    expect(server.asked.length).toBeGreaterThan(1);
    expect(server.asked.every((a) => a.text.length <= 200)).toBe(true);
    expect(what().join(' ')).toBe(long);
  });

  it('keeps parts that come close together in order', async () => {
    const { speak } = await load();
    speak(FIRST, { more: true });
    speak('Go again.', { more: true });
    speak(SECOND, { more: true });
    await wait(15_000);
    expect(what()).toEqual([FIRST, 'Go again.', SECOND]);
    oneVoice();
  });

  it('keeps a first part that is still waiting for its turn', async () => {
    const { speak } = await load();
    speak('Go lower');
    speak('That was 152 degrees.');
    speak(SECOND, { more: true });
    await wait(15_000);
    expect(what()).toEqual(['go lower', 'That was 152 degrees.', SECOND]);
    oneVoice();
  });

  it('is not stopped by an empty part: the last text is often the one before', async () => {
    const { speak, say } = await load();
    say(FIRST);
    await wait(2000);
    speak('', { more: true });
    speak('  ', { more: true });
    await wait(10_000);
    expect(what()).toEqual([FIRST]);
    expect(heard.all[0].to - heard.all[0].from).toBe(2000);
  });

  it('is thrown away by hush, by the player who starts to talk, by the switch, and by an urgent line', async () => {
    const { feel, speak, hush, playerTalks, say } = await load();
    const stops: [string, () => void, string[]][] = [
      ['hush', hush, []], ['empty text', () => speak(''), []], ['the player', () => playerTalks(true), []], ['the switch', () => feel.setOn(false), []], ['urgent', () => speak('Go', { urgent: true }), ['go']],
    ];
    for (const [name, stop, then] of stops) {
      heard.all.length = 0;
      say(FIRST);
      await wait(2000);
      speak(SECOND, { more: true });
      await wait(500);
      stop();
      await wait(1000);
      playerTalks(false);
      feel.setOn(true);
      await wait(15_000);
      expect(what(), name).toEqual([FIRST, ...then]);
    }
  });

  it('does not lose its turn to an ordinary line', async () => {
    const { speak, say } = await load();
    say(FIRST);
    await wait(2300);
    speak(SECOND, { more: true });
    speak('Go lower');
    await wait(15_000);
    expect(what().slice(0, 2)).toEqual([FIRST, SECOND]);
    speak('Go lower');
    expect(what().at(-1)).toBe('go lower');
  });
});

describe('sentences that are still being made', () => {
  const NEW = ['Your knees bent well.', 'Swing both arms at once.', 'Then push.'];

  it('come behind the recorded part, which starts at once, in order, however late they are', async () => {
    const { speak, say } = await load();
    server.ms = 4000;
    say(`34. ${NEW[0]}`);
    speak(NEW[1], { more: true });
    expect(what()).toEqual(['n34']);
    await wait(1000);
    speak(NEW[2], { more: true });
    await wait(15_000);
    expect(what()).toEqual(['n34', ...NEW]);
    oneVoice();
  });

  it('are thrown away for a new jump, when the player talks, and for an urgent line, and the server hears that nobody waits', async () => {
    const { speak, hush, playerTalks } = await load();
    for (const stop of [hush, () => speak('', { urgent: true }), () => { playerTalks(true); playerTalks(false); }, () => speak('Go lower', { urgent: true })]) {
      heard.all.length = 0; server.asked = [];
      speak(`${NEW[0]} ${NEW[1]}`);
      speak(NEW[2], { more: true });
      await wait(300);
      stop();
      await wait(9000);
      expect(what().filter((w) => w !== 'go lower')).toEqual([]);
      expect(server.asked.every((a) => a.gone)).toBe(true);
    }
  });

  it('are left out after nine seconds of Astra\'s advice, and what comes behind them is still said', async () => {
    const { say } = await load();
    server.ms = 60_000;
    say(`34. ${NEW[0]} Hold still.`);
    await wait(30_000);
    expect(what()).toEqual(['n34', 'hold still']);
    oneVoice();
  });
});

describe('the coach\'s own line, with a voice server that never answers', () => {
  const never = async () => { const all = await load(); server.ms = 1e9; return all; };

  it('is said at once when all of it was made ahead', async () => {
    const { speak } = await never(), t = performance.now();
    speak("152. Got it. I'm looking at it");
    await wait(5000);
    expect(what()).toEqual(['n152', 'got it', 'im looking at it']);
    expect(heard.all[0].from - t).toBeLessThan(20);
    oneVoice();
  });

  it('leaves out every piece that is not there after 0.7 seconds, and the server hears that nobody waits', async () => {
    const { speak, caption } = await never(), t = performance.now();
    speak("340. Give or take 12. Got it. I'm looking at it");
    await wait(5000);
    expect(what()).toEqual(['got it', 'im looking at it']);
    expect(heard.all[0].from - t).toBeLessThanOrEqual(720);
    expect(server.asked.map((a) => [a.text, a.gone])).toEqual([['340.', true], ['Give or take 12.', true]]);
    speak('Hold still. This is new. Got it');
    expect(what().at(-1)).toBe('hold still');
    const first = heard.all.at(-1)!;
    await wait(first.to - performance.now() + 720);
    expect(what().slice(-2)).toEqual(['hold still', 'got it']);
    expect(caption()?.text).toBe('Hold still. This is new. Got it');
    oneVoice();
  });

  it('says "Got it" after a jump when nothing of the line was made ahead', async () => {
    const { speak, caption } = await never(), t = performance.now();
    speak('340. This is new');
    await wait(1000);
    expect(what()).toEqual(['got it']);
    expect(heard.all[0].from - t).toBeLessThanOrEqual(720);
    expect(caption()?.text).toBe('340. This is new');
    await wait(5000);
    speak('340');
    await wait(5000);
    expect(what()).toEqual(['got it']);
  });

  it('is never said when it is older than 2.5 seconds', async () => {
    const { speak, say } = await load();
    server.ms = 4000;
    say('New one.');
    expect(speak('Hold still')).toBeGreaterThan(0);
    await wait(12_000);
    expect(what()).toEqual(['New one.']);
  });

  it('does not stop Astra\'s own line from coming later', async () => {
    const { speak, say } = await load();
    server.ms = 6000;
    speak('340. Got it');
    await wait(3000);
    say('Reach back toward the windows');
    await wait(12_000);
    expect(what()).toEqual(['got it', 'Reach back toward the windows']);
    oneVoice();
  });
});

describe('one voice, or none', () => {
  it('stays a caption when it cannot be made, and tries again for the next line', async () => {
    const { say, caption } = await load();
    server.breaks = true;
    say(FIRST);
    await wait(3100);
    expect(server.asked).toHaveLength(2);
    expect(what()).toEqual([]);
    expect(caption()?.text).toBe(FIRST);
    await wait(5000);
    expect(caption()).toBeNull();
    server.breaks = false;
    say(SECOND);
    await wait(1600);
    expect(what()).toEqual([SECOND]);
  });

  it('says what was made ahead on a page without that server, and does not wait for the rest', async () => {
    server.there = false;
    const { speak, caption } = await load();
    speak(`Dip a little deeper. ${FIRST} Hold still.`);
    await wait(10);
    expect(what()).toEqual(['dip a little deeper', 'hold still']);
    expect(caption()?.text).toBe(`Dip a little deeper. ${FIRST} Hold still.`);
    expect(server.asked).toEqual([]);
    oneVoice();
  });

  it('makes a number and a cue that nobody made ahead, also for the old calls', async () => {
    const { feel } = await load();
    server.ms = 400;
    feel.measured(340);
    await wait(4000);
    expect(what()).toEqual(['340']);
    expect(feel.cue('Push the wall behind you')).toBe(false);
    await wait(4000);
    expect(what().at(-1)).toBe('push the wall behind you');
  });

  it('starts the recorded cue at once and makes the exact words behind it', async () => {
    const { say } = await load();
    const last = { downMs: 400, upMs: 200, lowAngle: 131, lineOff: 0, shake: 0, headTilt: 0 }, rules = [{ metric: 'lowAngle' as const, is: 'atMost' as const, value: 110, cue: 'Dip a little deeper', points: 1 }];
    const told = fact('what went wrong?', { exercise: 'highjump', last, rules })!.say;
    say(told);
    expect(what()).toEqual(['dip a little deeper']);
    await wait(5000);
    expect(what()).toEqual(['dip a little deeper', 'That was 131 degrees, and we want 110 or less.']);
  });

  it('never talks over itself in five thousand random calls, whoever asks', async () => {
    const { feel, speak, say, hush, playerTalks } = await load();
    let seed = 11;
    const rnd = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n), any = () => SENTENCES[rnd(SENTENCES.length)].replace('#', '34');
    const calls = [
      () => speak(any()), () => speak(any()), () => speak(any(), { more: true }), () => say(`${any()}. New ${rnd(1e6)}. ${any()}`), () => speak(any(), { urgent: true }),
      () => feel.rep(1 + rnd(20), true), () => feel.setDone(true), () => feel.measured(1 + rnd(299), true, performance.now() + rnd(1500)), hush, () => { playerTalks(true); playerTalks(false); },
    ];
    for (let i = 0; i < 5000; i++) {
      server.ms = 100 + rnd(6000); server.breaks = !rnd(5);
      calls[rnd(calls.length)]();
      await wait(rnd(1200));
    }
    expect(heard.all.length).toBeGreaterThan(1000);
    oneVoice();
  }, 60_000);
});
