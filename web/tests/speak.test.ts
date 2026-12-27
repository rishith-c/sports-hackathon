import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fact } from '../server/talk/facts';
import { SENTENCES } from '../src/coach-live';
import { NUMBERS, WORDS } from '../src/feel/clips';

/** The real speak(), with a stand-in for Web Audio and one for the Mac's voice. Both write down what was heard, and from when to when. */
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
    recording(clip: string) { return { clip }; }
    say(clip: string) { heard.all.push(this.last = { what: clip, from: performance.now(), to: performance.now() + (WORDS[clip] ?? NUMBERS[clip])[1] }); }
    utter(b: { clip: string }, [, ms]: readonly [number, number], when = performance.now()) {
      const h: Heard = { what: b.clip, from: when, to: when + ms };
      heard.all.push(h);
      const stop = () => { h.to = Math.max(h.from, Math.min(h.to, performance.now())); };
      return { from: when, to: h.to, stop, finish: () => (h.to = Math.min(h.to, performance.now() + 100)) };
    }
    letFinish() { return 0; }
    hush() { if (this.last) this.last.to = Math.min(this.last.to, performance.now()); }
    level() { return 0; }
  },
}));

/** New sentences are made by Kokoro, in a worker. Without `kokoro.ms` it is not loaded, so the Mac's voice says them. */
const kokoro = vi.hoisted(() => ({ ms: 0, fails: false }));
vi.mock('../src/feel/live', () => ({
  warm() {},
  make: (text: string) => !kokoro.ms ? null : new Promise((done) => setTimeout(() => done(kokoro.fails ? null : { buffer: { clip: `new: ${text}` }, place: [0, 1000] }), kokoro.ms)),
}));

/** How long the Mac really takes, against the guess in speak.ts: 220 ms and 58 ms a letter. Like a browser, it says one line after the other. */
interface Utterance { text: string; onend?(): void; onerror?(): void }
let pace = 58, lost = false, line: Utterance[] = [], now: { h: Heard; t: ReturnType<typeof setTimeout> } | null = null;
const mac = {
  getVoices: () => [{ name: 'Samantha', localService: true, lang: 'en-US', default: true }],
  get pending() { return line.length > 1; },
  speak(u: Utterance) { if (line.push(u) === 1) mac.start(); },
  start() {
    const u = line[0], ms = 220 + u.text.length * pace, h = { what: `mac: ${u.text}`, from: performance.now(), to: performance.now() + ms };
    heard.all.push(h);
    now = { h, t: setTimeout(() => { (lost ? u.onerror : u.onend)?.(); line.shift(); now = null; if (line.length) mac.start(); }, ms) };
  },
  cancel() {
    if (now) { clearTimeout(now.t); now.h.to = performance.now(); }
    now = null;
    line.splice(0).forEach((u) => u.onerror?.());
  },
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

beforeEach(() => {
  vi.useFakeTimers();
  heard.all.length = 0;
  pace = 58; lost = false; now = null; line = [];
  kokoro.ms = 0; kokoro.fails = false;
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('speechSynthesis', mac);
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('an answer that grows while it is said', () => {
  // The Mac can be quicker or slower than the guess, and its end can come as an error.
  it.each([['as guessed', 58, false], ['quicker', 40, false], ['slower', 90, false], ['with an error at the end', 58, true]])('says the second part right after the first, %s', async (_, letters, error) => {
    pace = letters; lost = error;
    const { speak } = await load();
    speak(FIRST);
    await wait(2300);
    expect(speak(SECOND, { more: true })).toBeGreaterThan(1500);
    await wait(15_000);
    expect(what()).toEqual([`mac: ${FIRST}`, `mac: ${SECOND}`]);
    oneVoice();
    expect(heard.all[1].from - heard.all[0].to).toBeLessThan(260);
  });

  it('says it now when nobody is talking, and keeps parts that come close together in order', async () => {
    const { speak } = await load();
    speak(FIRST, { more: true });
    expect(what()).toEqual([`mac: ${FIRST}`]);
    speak('Go again.', { more: true });
    speak(SECOND, { more: true });
    await wait(15_000);
    expect(what().join(' ').replaceAll('mac: ', '')).toBe(`${FIRST} Go again. ${SECOND}`);
    oneVoice();
  });

  it('keeps a first part that is still waiting for its turn', async () => {
    const { speak } = await load();
    speak('Go lower');
    speak('That was 152 degrees.');
    speak(SECOND, { more: true });
    await wait(15_000);
    expect(what().join(' ').replaceAll('mac: ', '')).toBe(`go lower That was 152 degrees. ${SECOND}`);
    oneVoice();
  });

  it('is not stopped by an empty part: the last text is often the one before', async () => {
    const { speak } = await load();
    speak(FIRST);
    await wait(500);
    speak('', { more: true });
    speak('  ', { more: true });
    await wait(10_000);
    expect(what()).toEqual([`mac: ${FIRST}`]);
    expect(heard.all[0].to - heard.all[0].from).toBe(220 + FIRST.length * 58);
  });

  it('is thrown away by hush, by the player who starts to talk, by the switch, and by an urgent line', async () => {
    const { feel, speak, hush, playerTalks } = await load();
    const stops: [string, () => void, string[]][] = [
      ['hush', hush, []], ['empty text', () => speak(''), []], ['the player', () => playerTalks(true), []], ['the switch', () => feel.setOn(false), []], ['urgent', () => speak('Go', { urgent: true }), ['go']],
    ];
    for (const [name, stop, then] of stops) {
      heard.all.length = 0;
      speak(FIRST);
      await wait(1000);
      speak(SECOND, { more: true });
      await wait(500);
      stop();
      await wait(1000);
      playerTalks(false);
      feel.setOn(true);
      await wait(15_000);
      expect(what(), name).toEqual([`mac: ${FIRST}`, ...then]);
    }
  });

  it('does not lose its turn to an ordinary line', async () => {
    const { speak } = await load();
    speak(FIRST);
    await wait(2300);
    speak(SECOND, { more: true });
    speak('Go lower');
    await wait(15_000);
    expect(what().slice(0, 2)).toEqual([`mac: ${FIRST}`, `mac: ${SECOND}`]);
    speak('Go lower');
    expect(what().at(-1)).toBe('go lower');
  });
});

describe('sentences that Kokoro is still making', () => {
  const NEW = ['Your knees bent well.', 'Swing both arms at once.', 'Then push.'];

  it('says the recorded part at once and the new ones behind it, in order, however late they come', async () => {
    const { speak } = await load();
    kokoro.ms = 2500;
    speak(`34. ${NEW[0]}`);
    speak(NEW[1], { more: true });
    expect(what()).toEqual(['n34']);
    await wait(1000);
    speak(NEW[2], { more: true });
    await wait(12_000);
    expect(what()).toEqual(['n34', ...NEW.map((t) => `new: ${t}`)]);
    oneVoice();
  });

  it('throws them away when it is told to be quiet, when the player talks, and for an urgent line', async () => {
    const { speak, hush, playerTalks } = await load();
    kokoro.ms = 800;
    for (const stop of [hush, () => speak(''), () => { playerTalks(true); playerTalks(false); }, () => speak('Go lower', { urgent: true })]) {
      heard.all.length = 0;
      speak(`${NEW[0]} ${NEW[1]}`);
      speak(NEW[2], { more: true });
      await wait(300);
      stop();
      await wait(5000);
      expect(what().filter((w) => w !== 'go lower')).toEqual([]);
    }
  });

  it('does not wait long for a slow Kokoro', async () => {
    const { speak } = await load();
    kokoro.ms = 9000;
    speak(`34. ${NEW[0]} ${NEW[1]}`);
    await wait(15_000);
    expect(what()).toEqual(['n34', `mac: ${NEW[0]} ${NEW[1]}`]);
    expect(heard.all[1].from - heard.all[0].to).toBeLessThan(2100);
    oneVoice();
  });

  it('lets the Mac say the rest when Kokoro breaks', async () => {
    const { speak } = await load();
    kokoro.ms = 300; kokoro.fails = true;
    speak(`34. ${NEW[0]} ${NEW[1]}`);
    await wait(9000);
    expect(what()).toEqual(['n34', `mac: ${NEW[0]} ${NEW[1]}`]);
    oneVoice();
  });
});

describe('one line, one voice', () => {
  it('keeps the number when only the cue is recorded', async () => {
    const { speak } = await load();
    const last = { downMs: 400, upMs: 200, lowAngle: 131, lineOff: 0, shake: 0, headTilt: 0 }, rules = [{ metric: 'lowAngle' as const, is: 'atMost' as const, value: 110, cue: 'Dip a little deeper', points: 1 }];
    const { say } = fact('what went wrong?', { exercise: 'highjump', last, rules })!;
    expect(say).toBe('Dip a little deeper. That was 131 degrees, and we want 110 or less.');
    speak(say);
    expect(what()).toEqual([`mac: ${say}`]);
  });

  it('uses the recordings when it has all of them, and what it has when the Mac has no voice', async () => {
    const { speak } = await load();
    speak('34. Dip a little deeper');
    expect(what()).toEqual(['n34', 'dip a little deeper']);
    oneVoice();
    await wait(5000);
    vi.stubGlobal('speechSynthesis', { ...mac, getVoices: () => [] });
    speak('Go lower. That was 131 degrees.');
    expect(what().slice(2)).toEqual(['go lower']);
  });

  it('never talks over itself in five thousand random calls, whoever asks', async () => {
    const { feel, speak, hush, playerTalks } = await load();
    let seed = 11;
    const rnd = (n: number) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n), any = () => SENTENCES[rnd(SENTENCES.length)].replace('#', '34');
    const calls = [
      () => speak(any()), () => speak(any()), () => speak(any(), { more: true }), () => speak(`${any()}. ${any()}`, { more: true }), () => speak(any(), { urgent: true }),
      () => feel.rep(1 + rnd(20), true), () => feel.setDone(true), () => feel.measured(1 + rnd(299), true, performance.now() + rnd(1500)), hush, () => { playerTalks(true); playerTalks(false); },
    ];
    for (let i = 0; i < 5000; i++) {
      pace = 40 + rnd(50);
      kokoro.ms = rnd(3) ? 0 : 100 + rnd(4000); kokoro.fails = !rnd(5);
      calls[rnd(calls.length)]();
      await wait(rnd(1200));
    }
    expect(heard.all.length).toBeGreaterThan(1000);
    oneVoice();
  });
});

describe('VoiceStudio on our own server', () => {
  /** What the server was asked to say, and whether the page stopped waiting for it. */
  let asked: { text: string; gone: boolean }[], broken: boolean, ms: number;
  const open = async (ready: boolean) => {
    asked = []; broken = false; ms = 1500;
    vi.stubGlobal('location', { href: 'http://localhost:5173/' });
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async (b: ArrayBuffer) => ({ clip: new TextDecoder().decode(b), duration: 1 }); });
    vi.stubGlobal('fetch', (_: string, o: RequestInit = {}) => {
      if (o.method !== 'POST') return Promise.resolve(ready ? Response.json({ ready }) : new Response('<!doctype html>'));
      const it = { text: JSON.parse(String(o.body)).text as string, gone: false };
      asked.push(it);
      return new Promise((done, fail) => {
        o.signal!.addEventListener('abort', () => { it.gone = true; fail(new DOMException('gone', 'AbortError')); });
        setTimeout(() => done(broken ? new Response('', { status: 502 }) : new Response(`studio: ${it.text}`)), ms);
      });
    });
    const voice = await load(), { askStudio } = await import('../src/feel/studio');
    expect(await askStudio()).toBe(ready);
    return voice;
  };

  it('says a new line sentence by sentence, and the first one does not wait for the second', async () => {
    const { speak } = await open(true);
    speak(`${FIRST} ${SECOND}`, { urgent: true });
    const start = performance.now();
    await wait(1600);
    expect(asked.map((a) => a.text)).toEqual([FIRST, SECOND]);
    expect(heard.all[0].from - start).toBeLessThan(1520);
    await wait(3000);
    expect(what()).toEqual([`studio: ${FIRST}`, `studio: ${SECOND}`]);
    oneVoice();
  });
  it('stops at once for a new jump, and the server hears that nobody waits any more', async () => {
    const { speak } = await open(true);
    speak(FIRST);
    await wait(300);
    speak('', { urgent: true });
    await wait(5000);
    expect(what()).toEqual([]);
    expect(asked).toEqual([{ text: FIRST, gone: true }]);
  });
  it('asks twice, then the other voice takes over for the rest of the visit, so nobody hears nothing', async () => {
    const { speak, caption } = await open(true);
    broken = true;
    speak(FIRST);
    await wait(3100);
    expect(asked).toHaveLength(2);
    expect(what()).toEqual([`mac: ${FIRST}`]);
    expect(caption()?.text).toBe(FIRST);
    await wait(9000);
    broken = false;
    speak('Hold still');
    speak(SECOND, { urgent: true });
    expect(what().slice(1)).toEqual(['hold still', `mac: ${SECOND}`]);
    expect(asked).toHaveLength(2);
    oneVoice();
  });
  it('says a cue and a number that nobody made ahead, also for the old calls', async () => {
    const { feel } = await open(true);
    feel.measured(218);
    await wait(2000);
    expect(what()).toEqual(['studio: 218']);
    expect(feel.cue('Push the wall behind you')).toBe(true);
    await wait(4000);
    expect(what().at(-1)).toBe('studio: push the wall behind you');
  });
  it('leaves everything to the other voice on a page without that server', async () => {
    const { speak } = await open(false);
    speak('Hold still.');
    speak(FIRST, { urgent: true });
    expect(asked).toEqual([]);
    expect(what().at(-1)).toBe(`mac: ${FIRST}`);
  });
});
