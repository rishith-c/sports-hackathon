import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Athlete, KEY } from '../../mobile/src/flow/athlete';
import { fightScreen } from '../src/fight/page';
import { newProgress, type Progress } from '../src/learn';
import { Hitter } from '../src/madeup-hits';
import { J, type PoseFrame } from '../src/types';

/** The whole page, from the opponents to the end, once for each way to play. Nobody looks at it here: how it looks is checked in a real browser. All punches are made up. */

/** Just enough of a page to press its buttons and to read its words. */
class El {
  className = ''; type = ''; title = ''; hidden = false; ariaLabel = ''; ariaHidden = ''; isConnected = false; onclick: (() => void) | null = null;
  dataset: Record<string, string> = {}; style: Record<string, string> = {}; classList = { add() {}, remove() {} }; has = new Map<string, string>(); inside: (El | string)[] = [];
  constructor(readonly tag: string) {}
  append(...x: (El | string)[]) { this.inside.push(...x); }
  replaceChildren(...x: (El | string)[]) { this.inside = x; }
  get children() { return this.inside.filter((x): x is El => x instanceof El); }
  get textContent(): string { return this.inside.map((x) => (typeof x === 'string' ? x : x.textContent)).join(''); }
  set textContent(v: string) { this.inside = v ? [v] : []; }
  setAttribute(k: string, v: string) { this.has.set(k, v); }
  toggleAttribute(k: string, on: boolean) { if (on) this.has.set(k, ''); else this.has.delete(k); }
  animate() { return { finished: Promise.resolve(), cancel() {} }; }
  focus() {} blur() {} remove() {}
  click() { this.onclick?.(); }
  /** What a person sees, in order. */
  get shown(): El[] { return this.hidden ? [] : [this, ...this.children.flatMap((c) => c.shown)]; }
}
let frame: ((t: number) => void) | null = null, listens: Record<string, ((e: unknown) => void)[]> = {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] }); frame = null; listens = {};
  vi.stubGlobal('document', { createElement: (t: string) => new El(t), activeElement: null }); vi.stubGlobal('HTMLElement', El); vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frame = f; return 1; }); vi.stubGlobal('cancelAnimationFrame', () => { frame = null; });
  vi.stubGlobal('addEventListener', (k: string, f: (e: unknown) => void) => { (listens[k] ??= []).push(f); }); vi.stubGlobal('removeEventListener', (k: string, f: (e: unknown) => void) => { listens[k] = (listens[k] ?? []).filter((x) => x !== f); });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function open(practice = false, camera = () => 'off', onCamera?: () => void) {
  let progress = newProgress(), backs = 0; const host = new El('div'), sounds: string[] = [], kept: Progress[] = [];
  const page = fightScreen(host as never, {
    practice, onCamera, progress: () => progress, keep: (p) => { progress = p; kept.push(p); }, air: () => 'no-bridge', camera, onBack: () => { backs++; },
    sound: { countdown: async (tick) => { [3, 2, 1, 0].forEach((n) => setTimeout(() => tick?.(n as 0), (3 - n) * 1000)); return true; }, punch: (how) => sounds.push(how), moment: (m) => sounds.push(m), unlock: () => sounds.push('unlock'), lessonDone: () => sounds.push('lessonDone'), stop() {} },
  });
  const buttons = () => host.shown.filter((e) => e.tag === 'button');
  const key = (code: string, type = 'keydown') => listens[type].forEach((f) => f({ code, key: code, repeat: false, preventDefault() {}, stopImmediatePropagation() {} }));
  return {
    page, sounds, kept, key, backs: () => backs, names: () => buttons().map((b) => b.textContent), words: () => host.shown.flatMap((e) => e.inside.filter((x): x is string => typeof x === 'string')).join(' / '),
    press(name: string) { const b = buttons().filter((x) => x.textContent === name); expect(b.map((x) => x.textContent)).toEqual([name]); b[0].click(); },
    /** Lets time pass, 60 pictures a second, until something is so. */
    run(until: () => boolean, most: number, each: (t: number) => void = () => {}) { const from = performance.now(); while (!until() && performance.now() - from < most) { vi.advanceTimersByTime(16); each(performance.now()); const f = frame!; frame = null; f(performance.now()); } return (performance.now() - from) / 1000; },
  };
}
type Open = ReturnType<typeof open>;
const over = (o: Open) => () => o.page.now.place === 'result';

/** At a desk: the camera sees the head and the arms, and guesses everything below. */
const sitting = (f: PoseFrame): PoseFrame => ({ ...f, picture: Array.from({ length: 33 }, (_, i) => [0.9 + (i === J.leftShoulder ? 0.1 : i === J.rightShoulder ? -0.1 : 0), 0.4, i >= J.leftHip ? 0.1 : 0.95]).flat() });
const WAYS: Record<string, (o: Open) => (t: number) => void> = {
  'one AirPod in the fist': (o) => {
    const h = new Hitter('punch'); let sent = 0;
    return (t) => { if (t > h.end && o.page.now.fight?.phase === 'fight') h.hit(t, { speed: 900, beat: 700 }); if (t - sent >= 40) { sent = t; o.page.air({ t, turn: h.air(Math.max(0, t - 80), 'left').speed, up: 0, side: 0, pitch: 0, roll: 0, total: 1, bud: null }); } };
  },
  'the camera, sitting at a desk': (o) => {
    const h = new Hitter('punch'), stand = new Athlete('squat', 0, KEY.stand); let n = 0, sent = 0;
    return (t) => { if (t > h.end && o.page.now.fight?.phase === 'fight') h.hit(t, { punch: n++ % 2 ? 'cross' : 'jab', speed: 850, beat: 800 }); if (t - sent >= 32) { sent = t; o.page.body(sitting(h.on({ ...stand.body(t).frame, t }))); } };
  },
  'the keys': (o) => { let next = 0, n = 0; return (t) => { if (t < next) return; next = t + 160; const code = ['KeyJ', 'KeyK', 'KeyL'][n++ % 3]; o.key(code); o.key(code, 'keyup'); }; },
};

describe('a whole fight, from the opponents to the end', () => {
  for (const [name, way] of Object.entries(WAYS)) it(`with ${name}`, () => {
    const o = open(), play = way(o);
    expect(o.names()).toEqual(['Rookie', 'Regular', 'Quick', 'Heavy', 'Champion', 'Fight', 'Back', 'Vs computer', 'Fight a friend']);
    o.run(() => false, 500, play);
    o.press('Fight');
    expect(o.names()).toEqual(['Stop']);
    const seconds = o.run(over(o), 120_000, play), { fight, measured } = o.page.now;
    console.log(`${name}: ${fight!.winner} after ${seconds.toFixed(0)} s, ${o.words()}`);
    expect(o.page.now.place).toBe('result');
    expect(fight!.winner).toBe('you');
    expect(o.words()).toContain('You beat Rookie');
    // A clear end: back, once more, and on to the next one.
    expect(o.names()).toEqual(['Back', 'Fight again', 'Next opponent']);
    if (name === 'the keys') {
      expect(measured).toMatchObject({ punches: 0, fastest: null }); expect(o.kept).toEqual([]); expect(o.words()).toContain('no XP');
    } else {
      expect(measured.punches).toBeGreaterThan(8); expect(measured.by).toBe(name.includes('AirPod') ? 'airpod' : 'camera'); expect(o.kept[0].xp).toBe(20); expect(o.words()).toContain('20 XP');
    }
    expect(o.sounds.at(-1)).toBe('lessonDone');

    // Once more, and this time without a single punch: the bot wins, and the end is as clear.
    o.press('Fight again');
    expect(o.page.now).toMatchObject({ place: 'fight', level: 0, measured: { punches: 0, keys: 0 } });
    o.run(over(o), 120_000);
    expect(o.words()).toContain('Rookie wins this one');
    expect(o.names()).toEqual(['Back', 'Fight again']);
    o.press('Back'); expect(o.page.now.place).toBe('choose');
    expect(o.backs()).toBe(0); o.press('Back'); expect(o.backs()).toBe(1);
  });

  it('the next opponent comes after a win, and Stop or Escape leaves a fight', () => {
    const o = open(); o.press('Fight'); o.run(over(o), 120_000, WAYS['the keys'](o));
    o.press('Next opponent'); expect(o.page.now).toMatchObject({ place: 'fight', level: 1 });
    o.run(() => false, 4000); o.press('Stop'); expect(o.page.now.place).toBe('choose');
    o.press('Fight'); o.run(() => false, 4000); o.key('Escape'); expect(o.page.now.place).toBe('choose');
    o.key('Escape'); expect(o.backs()).toBe(1);
  });

  it('practice plays by itself, says so, and wins nothing', () => {
    const o = open(true); expect(o.words()).toContain('A made-up player');
    o.press('Fight'); o.run(over(o), 120_000);
    expect(o.page.now.place).toBe('result'); expect(o.words()).toContain('made-up player'); expect(o.kept).toEqual([]);
  });

  it('says what it feels and sees before the fight', () => {
    let eyes = 'off'; const o = open(false, () => eyes), says = (what: string) => { o.run(() => false, 100); expect(o.words()).toContain(what); };
    says('Enable the camera to shadowbox'); eyes = 'live'; says('I see nobody yet'); eyes = 'blocked'; says('No picture from the camera');
    const stand = new Athlete('squat', 0, KEY.stand); o.page.body(sitting({ ...stand.body(0).frame, t: performance.now() })); says('I see you. Sitting is fine');
  });

  it('plays two independent friends, replays, and switches back to the bot', () => {
    const o = open();
    o.press('Fight a friend');
    expect(o.names()).not.toContain('Rookie');
    expect(o.words()).toContain('Two players');
    o.press('Fight'); o.run(() => o.page.now.fight?.phase === 'fight', 4500);
    o.key('KeyA'); o.key('KeyK');
    expect(o.page.now.input.measured.keys).toBe(1);
    expect(o.page.now.second.measured.keys).toBe(1);
    expect(o.page.now.fight?.versus).toBe(true);
    o.run(over(o), 120000, WAYS['the keys'](o));
    expect(o.words()).toContain('Player 2 wins');
    expect(o.kept).toEqual([]);
    o.press('Rematch'); expect(o.page.now.second.measured.keys).toBe(0);
    o.press('Stop'); o.press('Vs computer');
    expect(o.names()).toContain('Rookie');
    expect(o.page.now.fight?.versus).toBe(false);
  });

  it('does not send a missing or solo pose to both players', () => {
    const o = open(), stand = new Athlete('squat', 0, KEY.stand);
    o.press('Fight a friend');
    const f = sitting(stand.body(70).frame);
    o.page.body(f);
    expect(o.page.now.input.tracking.seen).toBe(false);
    o.page.pair(null, f);
    expect(o.page.now.input.tracking.seen).toBe(false);
    expect(o.page.now.second.tracking.seen).toBe(true);
    o.page.pair(null, null);
    expect(o.page.now.second.tracking.seen).toBe(false);
  });

  it('after leaving, nothing listens and nothing runs', () => {
    const o = open(); o.press('Fight'); o.run(() => false, 5000); o.page.leave();
    expect(frame).toBeNull(); expect(Object.values(listens).flat()).toEqual([]);
  });
});

describe('live training in the ring', () => {
  it('requests the camera on click, recovers from refusal and counts visible punches without starting an opponent', () => {
    let status = 'off', asks = 0;
    const o = open(false, () => status, () => { status = ++asks === 1 ? 'blocked' : 'live'; });
    expect(asks).toBe(0);
    o.press('Train with camera');
    o.run(() => false, 60);
    expect(o.words()).toContain('Camera unavailable');
    o.press('Retry camera');
    expect(asks).toBe(2);
    expect(o.page.now).toMatchObject({place:'train',fight:{phase:'ready', bot:{act:'gone'}, you:{x:0}}});
    o.key('KeyJ');
    expect(o.page.now.measured.punches).toBe(0);
    const h = new Hitter('punch'), stand = new Athlete('squat', 0, KEY.stand);
    let sent = 0;
    o.run(() => o.words().includes('Round complete'), 24_000, t => {
      if (t > h.end) h.hit(t, { punch:'jab', speed:850, beat:850 });
      if (t - sent >= 32) { sent = t; o.page.body(sitting(h.on({ ...stand.body(t).frame, t }))); }
    });
    expect(o.words()).toContain('Round complete');
    expect(o.words()).toContain('10 / 10');
    expect(o.page.now.measured.by).toBe('camera');
    o.press('Another round');
    expect(o.page.now.measured.punches).toBe(0);
    o.press('Stop');
    expect(o.page.now.place).toBe('choose');
    expect(o.kept).toEqual([]);
    o.page.leave();
  });
});
