import { beforeEach, expect, it, vi } from 'vitest';
import type { SessionState } from '../src/app';
import { Auto, busiest, shotsOf } from '../src/auto';
import type { AskState, AstraNote } from '../src/coach';
import type { GameState, JumpClip, Rep } from '../src/contract';
import { type Earned, judge } from '../src/learn';
import { SPORTS } from '../src/sports';
import type { PoseFrame } from '../src/types';
import { nextStep, resultView } from '../src/ui/result';

const NOTE: AstraNote = { good: 'g', fix: 'f', why: 'w', drill: 'd', cue: 'c', say: 's', better: 'first', moments: [], clear: true };
const clip = (over: Partial<JumpClip> = {}) => ({ exercise: 'broadjump', rep: { n: 1, start: 1000, bottom: 1500, end: 2900 }, takeoff: 1800, top: 2050, land: 2300, frames: [], ...over }) as unknown as JumpClip;
const game = (phase: string, over = {}) => ({ phase, game: {}, reps: [], lesson: { id: 'far', spec: { exercise: 'broadjump', goal: 'jump further' }, teaches: 'arms' }, ...over }) as unknown as SessionState;
const PLAYING = game('playing'), RESULT = game('result', { nothing: 'nobody' }), HOME = { phase: 'home' } as unknown as SessionState;

let now = 0, sent: { on(s: AskState): void; one: any; stopped: boolean }[] = [], moved: { t: number; v: number }[] = [];
const wait = () => new Promise((r) => setTimeout(r, 0));
function make() {
  sent = [];
  moved = [];
  const held: number[] = [];
  const keeper = { saw: vi.fn(), body: vi.fn(), stop: vi.fn(), moved, cut: vi.fn(async (from: number) => ({ start: from, sheets: [] })), hold: vi.fn((n: number, _a: unknown, _b: unknown) => { held.push(n); }), forget: vi.fn(() => { held.length = 0; }), cutSet: vi.fn(async () => ({ start: 0, sheets: [], reps: held.splice(0) })) };
  const auto = new Auto(() => {}, ((_cut: unknown, one: unknown, on: (s: AskState) => void) => { const x = { on, one, stopped: false }; sent.push(x); return () => { x.stopped = true; }; }) as any, keeper as any);
  return { auto, keeper };
}
/** Calm, then a jump of 1.2 s in the middle of the picture, then calm. */
const jumpAt = (t: number) => { for (let x = t - 3500; x <= t + 2500; x += 33) moved.push({ t: x, v: x > t - 600 && x < t + 600 ? 0.06 : 0.004 }); };
/** A body side on: how far each knee is bent, where the hips are, in picture heights. */
const frame = (t: number, left: number, right: number, x = 1): PoseFrame => {
  const joints = new Array(99).fill(0), picture = new Array(99).fill(0.9), put = (i: number, a: number, b: number) => { joints[i * 3] = a; joints[i * 3 + 1] = b; };
  for (const [hip, knee, ankle, deg] of [[23, 25, 27, left], [24, 26, 28, right]]) { const a = (180 - deg) * Math.PI / 180; put(hip, 0, 0.9); put(knee, 0, 0.45); put(ankle, -0.45 * Math.sin(a), 0.45 - 0.45 * Math.cos(a)); picture[hip * 3] = x; }
  picture[1] = 0.4;
  return { t, joints, picture, footHeight: 0 };
};
/** The body and the pictures, from `from` to `to`, about 30 a second. The page asks for the state every 100 ms. */
async function film(auto: Auto, from: number, to: number, at: (t: number) => [number, number, number?] | null, state = PLAYING) {
  for (let t = from; t <= to; t += 33) {
    now = t;
    const b = at(t);
    moved.push({ t, v: !b || Math.min(b[0], b[1]) < 150 ? 0.05 : 0.004 });
    if (b) auto.body(frame(t, ...b));
    if (Math.round((t - from) / 33) % 3 === 0) { auto.phase(state, false); await wait(); }
  }
}
/** Standing, a dip of 0.4 s that ends at `t`, the flight, and a landing with bent knees. */
const jumping = (t: number) => (x: number): [number, number] => (x > t - 400 && x < t || x > t + 450 && x < t + 1000 ? [105, 108] : [176, 174]);
/** One leg is always nearly straight, and the hips move. */
const walking = (x: number): [number, number, number] => (x % 1000 < 500 ? [125, 172, x / 5000] : [172, 125, x / 5000]);
const store = new Map<string, string>();
vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
beforeEach(() => { store.clear(); now = 0; vi.spyOn(performance, 'now').mockImplementation(() => now); });

it('sends nothing before the player said yes, and nothing after a no', async () => {
  for (const answer of [null, false]) {
    const { auto } = make();
    if (answer !== null) auto.set(answer);
    expect([auto.state.on, auto.state.asked]).toEqual([answer, answer !== null]);
    auto.phase(PLAYING, false);
    auto.jump(clip(), 'jump further');
    await film(auto, 4000, 9000, jumping(6000));
    auto.phase(RESULT, false);
    await wait();
    expect(sent).toEqual([]);
    expect(auto.state.k).toBe('idle');
  }
});

it('remembers the answer in this tab, so that the next visitor is asked again', () => {
  make().auto.set(true);
  expect(make().auto.state).toMatchObject({ on: true, asked: true });
  make().auto.set(false);
  expect(make().auto.state).toMatchObject({ on: false, asked: true });
});

it('never sends a made-up try', async () => {
  const { auto, keeper } = make();
  auto.set(true);
  auto.phase(PLAYING, true);
  auto.saw({} as HTMLVideoElement, 1);
  auto.jump(clip({ madeUp: true }), 'x');
  auto.phase(game('playing', { madeUp: true }), false);
  auto.phase(game('result', { madeUp: true, nothing: null }), true);
  await wait();
  expect([sent.length, keeper.saw.mock.calls.length, auto.once()]).toEqual([0, 0, false]);
});

it('drops what waits and stops what is on its way when it is turned off', async () => {
  const { auto } = make();
  auto.set(true);
  auto.phase(PLAYING, false);
  auto.jump(clip(), 'x'); await wait();
  auto.jump(clip({ land: 9000 }), 'x'); await wait();
  auto.set(false);
  sent[0].on({ k: 'answered', note: NOTE }); await wait();
  expect([sent.map((x) => x.stopped), auto.state.k]).toEqual([[true, true], 'idle']);
});

it('drops one whose pictures are still being cut when it is turned off', async () => {
  const { auto } = make();
  auto.set(true);
  auto.phase(PLAYING, false);
  auto.jump(clip(), 'x');
  auto.set(false);
  await wait();
  expect(sent).toEqual([]);
});

it('asks once for one try after a no, and stays off', async () => {
  const { auto } = make();
  auto.set(false);
  auto.phase(PLAYING, false);
  auto.jump(clip(), 'x');
  expect(auto.once()).toBe(true); await wait();
  sent[0].on({ k: 'answered', note: NOTE });
  auto.jump(clip({ land: 9000 }), 'x'); await wait();
  expect([sent.length, auto.state.on, auto.state.note]).toEqual([1, false, NOTE]);
});

it('looks at the newest jump at once and stops asking about the one before, and has the fix early', async () => {
  const { auto } = make();
  auto.set(true);
  auto.phase(PLAYING, false);
  const jumps = [2300, 9000, 16000].map((land) => clip({ land }));
  for (const j of jumps) { auto.jump(j, 'x'); await wait(); }
  expect(sent.map((x) => x.stopped)).toEqual([true, true, false]);
  expect(auto.state).toMatchObject({ k: 'looking', clip: jumps[2] });
  sent[2].on({ k: 'watching', fix: 'early' });
  expect(auto.state).toMatchObject({ k: 'fix', fix: 'early', uncounted: false });
  sent[0].on({ k: 'answered', note: { ...NOTE, fix: 'old' } }); // too late, and about another jump
  sent[2].on({ k: 'answered', note: NOTE }); await wait();
  expect(auto.state).toMatchObject({ k: 'note', note: NOTE, clip: jumps[2] });
  expect(sent.length).toBe(3);
});

it('shows Astra a jump that nobody counted, once it is over, and says so', async () => {
  const { auto } = make();
  auto.set(true);
  now = 1; auto.phase(PLAYING, false);
  await film(auto, 1000, 5100, jumping(5000));
  expect(sent.length).toBe(0); // still in the air
  await film(auto, 5133, 7400, jumping(5000));
  expect(sent.length).toBe(1);
  expect(sent[0].one).toMatchObject({ exercise: 'broadjump', goal: 'jump further', times: {}, numbers: {} });
  expect(auto.state.k).toBe('idle'); // nothing on screen while the player may only be walking
  now = 7500; auto.phase(RESULT, false);
  expect(auto.state).toMatchObject({ k: 'looking', uncounted: true });
  sent[0].on({ k: 'answered', note: { ...NOTE, clear: false } });
  expect(auto.state).toMatchObject({ k: 'note', uncounted: true, fix: null });
});

it('asks at the end about the last movement when nothing was measured', async () => {
  const { auto } = make();
  auto.set(true);
  now = 1; auto.phase(PLAYING, false);
  await film(auto, 1000, 5700, jumping(5000));
  auto.phase(RESULT, false); await wait();
  expect([sent.length, auto.state.k]).toEqual([1, 'looking']);
  auto.phase(HOME, false);
  auto.phase(PLAYING, false);
  expect([sent[0].stopped, auto.state.k]).toEqual([true, 'idle']);
});

it('keeps the landing of the last jump, which ends the game', () => {
  const { auto, keeper } = make();
  auto.set(true);
  now = 1; auto.phase(PLAYING, false);
  auto.jump(clip(), 'x');
  auto.phase(RESULT, false);
  now = 700; auto.saw({} as HTMLVideoElement, 700);
  now = 3000; auto.saw({} as HTMLVideoElement, 3000);
  expect(keeper.saw).toHaveBeenCalledTimes(1);
});

it('tells Astra its last two pieces of advice, and forgets them with a new lesson and when it is turned off', async () => {
  const { auto } = make(), other = game('playing', { lesson: { id: 'high', spec: { exercise: 'highjump', goal: 'x' } } });
  let land = 2300;
  const jump = async (fix: string) => { auto.jump(clip({ land: land += 5000 }), 'x'); await wait(); const { one, on } = sent.at(-1)!; on({ k: 'answered', note: { ...NOTE, fix } }); await wait(); return one.before.map((b: { fix: string }) => b.fix); };
  auto.set(true);
  auto.phase(PLAYING, false);
  expect([await jump('one'), await jump('two'), await jump('three'), await jump('four')]).toEqual([[], ['one'], ['one', 'two'], ['two', 'three']]);
  auto.phase(RESULT, false); auto.phase(PLAYING, false);
  expect(await jump('five')).toEqual(['three', 'four']); // the same lesson again
  auto.phase(HOME, false); auto.phase(other, false);
  expect(await jump('six')).toEqual([]);
  auto.set(false); auto.set(true);
  expect(await jump('seven')).toEqual([]);
});

it('finds the missed jump between the walk before it and the walk to the laptop after it, and sends that alone', async () => {
  const { auto, keeper } = make();
  auto.set(true);
  await film(auto, 1, 4000, walking);
  await film(auto, 4033, 10000, jumping(7000));
  await film(auto, 10033, 16000, walking);
  expect(sent.length).toBe(1);
  const [from, to] = keeper.cut.mock.calls[0] as unknown as [number, number];
  expect([from < 6500, from > 5000, to > 7900, to < 9000]).toEqual([true, true, true, true]);
  auto.phase(RESULT, false);
  sent[0].on({ k: 'answered', note: NOTE }); await wait();
  expect([sent.length, auto.state.k, auto.state.note?.clear, auto.state.uncounted]).toEqual([1, 'note', true, true]);
});

it('never takes a walk for a try, not while playing and not at the end', async () => {
  const { auto } = make();
  auto.set(true);
  await film(auto, 1, 12000, walking);
  auto.phase(RESULT, false); await wait();
  expect([sent.length, auto.state.k]).toEqual([0, 'idle']);
  expect(auto.can).toBe(true); // the player can still ask for it
});

it('sends nothing by itself before the game has seen the whole player ready once', async () => {
  const { auto } = make();
  auto.set(true);
  await film(auto, 1, 8000, jumping(4000), game('getReady'));
  auto.phase(RESULT, false); await wait();
  expect([sent.length, auto.state.k]).toEqual([0, 'idle']);
});

it('leaves out standing up from the laptop, which ends when the game begins', async () => {
  const { auto } = make();
  auto.set(true);
  await film(auto, 1, 3000, (t) => (t < 2700 ? [45, 40] : [176, 175]), game('getReady'));
  await film(auto, 3033, 9000, walking);
  await film(auto, 9033, 12000, (t) => (t < 9500 ? [176, 175] : [50, 45])); // and kneeling down there again
  auto.phase(RESULT, false); await wait();
  expect(sent.length).toBe(0);
});

it('takes a jump in which the tracker lost him, but only when he stood there just before', async () => {
  for (const [before, asked] of [[() => [176, 174], 1], [walking, 0]] as [(t: number) => [number, number, number?], number][]) {
    const { auto } = make();
    auto.set(true);
    await film(auto, 1, 9000, (t) => (t > 5000 && t < 6200 ? null : t < 5000 ? before(t) : [176, 174]));
    expect(sent.length).toBe(asked);
  }
});

it('keeps a real note when a later movement was no jump, and does not ask without end', async () => {
  const { auto } = make();
  auto.set(true);
  now = 1; auto.phase(PLAYING, false);
  auto.jump(clip({ land: 900 }), 'x'); await wait();
  sent[0].on({ k: 'answered', note: NOTE });
  for (let t = 6000; t < 100_000; t += 5000) { await film(auto, t - 2400, t + 2400, jumping(t)); sent.at(-1)!.on({ k: 'answered', note: { ...NOTE, clear: false } }); await wait(); }
  expect([sent.length, auto.state.note?.clear]).toEqual([9, true]);
});

it('does not hold advice against a jump that was made before the advice came', async () => {
  const { auto } = make();
  auto.set(true);
  auto.phase(PLAYING, false);
  auto.jump(clip({ land: 2300 }), 'x'); await wait();
  auto.jump(clip({ land: 7300 }), 'x'); await wait();
  sent[0].on({ k: 'answered', note: NOTE }); await wait();
  expect([sent.length, sent[1].one.before]).toEqual([2, []]);
  sent[1].on({ k: 'answered', note: NOTE }); await wait();
  auto.jump(clip({ land: 12300 }), 'x'); await wait();
  expect(sent[2].one.before).toHaveLength(1); // the first answer came too late to be said
});

it('lets a counted jump take the place of a guess, also when the old answer still comes', async () => {
  const { auto } = make();
  auto.set(true);
  now = 1; auto.phase(PLAYING, false);
  await film(auto, 1, 6400, jumping(4000));
  await film(auto, 6433, 11000, jumping(8500)); // and a second one waits
  expect(sent.length).toBe(1);
  const mine = clip({ land: 13000 });
  auto.jump(mine, 'x'); await wait();
  expect(sent.length).toBe(2);
  sent[0].on({ k: 'answered', note: { ...NOTE, fix: 'old' } }); await wait();
  expect([auto.state.k, auto.state.clip]).toEqual(['looking', mine]);
  sent[1].on({ k: 'answered', note: { ...NOTE, fix: 'new' } }); await wait();
  expect([auto.state.k, auto.state.clip, auto.state.note?.fix, auto.state.uncounted, sent.length, sent[0].stopped]).toEqual(['note', mine, 'new', false, 2, true]);
});

it('does not take a counted jump for a missed one', async () => {
  const { auto } = make();
  auto.set(true);
  now = 1; auto.phase(PLAYING, false);
  jumpAt(5000);
  auto.jump(clip({ land: 5400 }), 'x'); await wait();
  now = 7600; auto.phase(PLAYING, false); await wait();
  sent[0].on({ k: 'answered', note: NOTE }); await wait();
  expect(sent.length).toBe(1);
});

it('finds where the most happens, and nothing in a calm picture', () => {
  moved = [];
  jumpAt(5000);
  const { from, to } = busiest(moved, 0, 9000)!;
  expect(from).toBeLessThan(4400);
  expect(to).toBeGreaterThan(5600);
  expect(busiest(moved.map((m) => ({ ...m, v: 0.004 })), 0, 9000)).toBeNull();
});

it('names the moments of a jump on the page clock', () => {
  const shots = shotsOf(clip());
  expect(shots.length).toBe(36);
  expect(shots.find((s) => s.what === 'leaving the ground')!.t).toBeCloseTo(1800, -1);
  expect(shots.find((s) => s.what === 'landing')!.t).toBeCloseTo(2300, -1);
  expect(shots.at(-1)!.t).toBeLessThanOrEqual(2300 + 640);
});

it('keeps about 30 pictures a second, also from a camera that gives 60', () => {
  const keeper = { saw: vi.fn(), body: vi.fn(), stop: vi.fn(), moved: [], hold: vi.fn(), forget: vi.fn(), cut: vi.fn(async () => null), cutSet: vi.fn(async () => null) }, auto = new Auto(() => {}, vi.fn(), keeper), video = {} as HTMLVideoElement;
  auto.want = true;
  for (let i = 0; i < 60; i++) auto.saw(video, 1000 + (i * 1000) / 60);
  expect(keeper.saw).toHaveBeenCalledTimes(30);
  for (let i = 0; i < 30; i++) auto.saw(video, 3000 + (i * 1000) / 30 + (i % 3) * 4);
  expect(keeper.saw).toHaveBeenCalledTimes(60);
});

const rep = (n: number) => ({ n, start: n * 2000, bottom: n * 2000 + 700, end: n * 2000 + 1500, lowAngle: 90, lineOff: 30, downMs: 700, upMs: 800 }) as unknown as Rep;
const punch = (n: number, seenBy = 'camera') => ({ n, start: n * 400, bottom: n * 400 + 150, end: n * 400 + 300, seenBy, punch: 'jab' }) as unknown as Rep;
const pushups = (phase: string, reps: number, over = {}) => game(phase, { reps: Array.from({ length: reps }, (_, i) => rep(i + 1)), lesson: { id: 'push', spec: { exercise: 'pushup', goal: 'more push-ups' }, teaches: 'one line' }, ...over });
const SET: AstraNote = { ...NOTE, reps: [{ n: 1, real: true, clean: true, reason: '' }, { n: 2, real: false, clean: null, reason: 'you were still getting into place' }, { n: 3, real: true, clean: false, reason: 'hips hang down' }, { n: 4, real: null, clean: null, reason: '' }] };

it('looks at no set before the page says that it shows the line and the off switch for it', async () => {
  const { auto, keeper } = make();
  auto.set(true);
  auto.phase(pushups('playing', 2), false);
  auto.saw({} as HTMLVideoElement, 1);
  auto.phase(pushups('result', 3), false);
  await wait();
  expect([sent.length, keeper.hold.mock.calls.length, keeper.saw.mock.calls.length, auto.can]).toEqual([0, 0, 0, false]);
});

it('sends a set of push-ups once, when it is over, with two pictures of each one', async () => {
  const { auto, keeper } = make();
  auto.sets = true;
  auto.set(true);
  for (const n of [0, 1, 1, 2, 3]) auto.phase(pushups('playing', n), false);
  expect(keeper.hold.mock.calls.map(([n, a, b]: any) => [n, a.name, a.t, b.name, b.t])).toEqual([[1, 'low', 2700, 'top', 3600], [2, 'low', 4700, 'top', 5600], [3, 'low', 6700, 'top', 7600]]);
  expect(sent).toEqual([]);
  // The last one ends the game, so it comes together with the result.
  auto.phase(pushups('result', 4), false);
  auto.phase(pushups('result', 4), false);
  await wait();
  expect(keeper.hold).toHaveBeenCalledTimes(4);
  expect(sent.length).toBe(1);
  expect(sent[0].one).toMatchObject({ exercise: 'pushup', goal: 'more push-ups', reps: [{ n: 1 }, { n: 2 }, { n: 3 }, { n: 4 }] });
  expect(auto.state).toMatchObject({ k: 'looking', uncounted: false, clip: null });
  const all = pushups('result', 4) as unknown as { reps: Rep[] };
  expect(auto.counted(all.reps, 'pushup')).toEqual({ reps: all.reps, line: null });
  sent[0].on({ k: 'answered', note: SET });
  expect(auto.state).toMatchObject({ k: 'note', note: SET });
  expect([1, 2, 3, 4, 5].map((n) => auto.verdict(n)?.clean)).toEqual([true, null, false, null, undefined]);
  expect(auto.counted(all.reps, 'pushup')).toMatchObject({ reps: [{ n: 1 }, { n: 3 }, { n: 4 }], line: 'I took out 1 that was no push-up.' });
});

it('sends every set of a game by itself, keeps the verdicts of all of them, and forgets them with the next game', async () => {
  const { auto, keeper } = make();
  auto.sets = true;
  auto.set(true);
  auto.phase(pushups('playing', 2), false);
  auto.phase(pushups('rest', 2), false);
  auto.phase(pushups('rest', 2), false);
  await wait();
  sent[0].on({ k: 'answered', note: { ...NOTE, reps: SET.reps!.slice(0, 2) } });
  auto.phase(pushups('playing', 3), false);
  auto.phase(pushups('result', 4), false);
  await wait();
  expect(sent.map((x) => x.one.reps.map((r: Rep) => r.n))).toEqual([[1, 2], [3, 4]]);
  sent[1].on({ k: 'answered', note: { ...NOTE, reps: SET.reps!.slice(2) } });
  expect(auto.verdicts).toEqual(SET.reps);
  auto.phase(pushups('getReady', 0), false);
  expect(auto.verdicts).toEqual([]);
  expect(keeper.forget).toHaveBeenCalledTimes(2);
});

it('sends no set without a yes, none of the made-up player and none of another movement, but the player can ask for the one that is over', async () => {
  for (const [on, madeUp, over] of [[null, false, {}], [false, false, {}], [true, true, {}], [true, false, { madeUp: true }], [true, false, { move: {} }]] as const) {
    const { auto } = make();
    auto.sets = true;
    if (on !== null) auto.set(on);
    auto.phase(pushups('playing', 2, over), madeUp);
    auto.phase(pushups('result', 3, over), madeUp);
    await wait();
    expect(sent).toEqual([]);
    expect(auto.can).toBe(on !== true);
    if (on !== null) continue;
    expect(auto.once()).toBe(true);
    await wait();
    expect(sent.length).toBe(1);
  }
});

it('looks at punches as they leave and at the furthest reach, but not at one that only an AirPod felt', async () => {
  const { auto, keeper } = make(), boxing = (phase: string, reps: Rep[]) => game(phase, { reps, lesson: { id: 'jab', spec: { exercise: 'punch', goal: 'a straight jab' }, teaches: 'reach' } });
  auto.sets = true;
  auto.set(true);
  auto.phase(boxing('playing', [punch(1), punch(2, 'airpods')]), false);
  auto.phase(boxing('result', [punch(1), punch(2, 'airpods'), punch(3, 'both')]), false);
  await wait();
  expect(keeper.hold.mock.calls.map(([n, a, b]: any) => [n, a.name, a.t, b.name, b.t])).toEqual([[1, 'before', 340, 'reach', 630], [3, 'before', 1140, 'reach', 1430]]);
  expect(sent.map((x) => x.one.reps.map((r: Rep) => r.n))).toEqual([[1, 3]]);
  sent[0].on({ k: 'answered', note: { ...NOTE, reps: [1, 3].map((n) => ({ n, real: false, clean: null, reason: 'you sat still' })) } });
  expect(auto.counted([punch(1), punch(2, 'airpods'), punch(3, 'both')], 'punch')).toMatchObject({ reps: [{ n: 2 }], line: 'I took out 2 that were no punches.' });
});

it('takes the stars back when none of the punches was one', async () => {
  const { spec } = SPORTS.flatMap((u) => u.lessons).find((l) => l.id === 'boxing-jab')!, reps = [1, 2, 3, 4].map((n) => ({ ...punch(n), handSpeed: 500, elbowAngle: 160 }));
  const { quality, stars } = judge(spec, reps), earned: Earned = { finished: true, measured: true, quality, stars, newBest: true, xp: 10, level: 1, leveledUp: false, streak: 1, streakGrew: true, dailyGoalReached: false, unlocked: null };
  const boxing = (phase: string) => game(phase, { reps, lesson: { id: 'jab', spec, teaches: 'reach' } });
  // What the result page says, with the verdict that Astra gives to each of the four.
  const page = async (real: (n: number) => boolean) => {
    const { auto } = make();
    auto.sets = true;
    auto.set(true);
    auto.phase(boxing('playing'), false);
    auto.phase(boxing('result'), false);
    expect(auto.won(spec, reps, earned)).toBe(earned);
    await wait();
    sent.at(-1)!.on({ k: 'answered', note: { ...NOTE, reps: reps.map(({ n }) => ({ n, real: real(n), clean: real(n) || null, reason: '' })) } });
    const won = auto.won(spec, reps, earned), v = resultView(spec, { score: 40 } as GameState, auto.counted(reps, 'punch').reps, won);
    return [v.big.value, v.stars, v.facts.length, nextStep(spec.title, v).go, won.xp];
  };
  expect(stars).toBe(3);
  expect(await page(() => true)).toEqual(['4', 3, 2, 'next', 10]);
  // Three of the eight that were planned are too few for more than one star.
  expect(await page((n) => n !== 2)).toEqual(['3', 1, 2, 'next', 10]);
  expect(await page(() => false)).toEqual(['Nothing measured', 0, 0, 'again', 10]);
});

it('says where the line and the off switch belong', () => {
  const { auto } = make(), lesson = (exercise: string, move?: object) => ({ phase: 'lesson', move, lesson: { spec: { exercise } } }) as unknown as SessionState;
  expect([lesson('broadjump'), lesson('pushup'), lesson('punch'), HOME].map((s) => auto.watches(s))).toEqual([true, false, false, false]);
  auto.sets = true;
  expect([lesson('highjump'), lesson('pushup'), lesson('squat', { name: 'pull-up' }), lesson('punch'), lesson('dink'), HOME].map((s) => auto.watches(s))).toEqual([true, true, false, true, false, false]);
});

it('waits with a set until the one before it is answered, so that no verdict is lost', async () => {
  const { auto } = make();
  auto.sets = true;
  auto.set(true);
  auto.phase(pushups('playing', 2), false);
  auto.phase(pushups('rest', 2), false);
  await wait();
  auto.phase(pushups('playing', 3), false);
  auto.phase(pushups('result', 4), false);
  await wait();
  expect(sent.map((x) => x.stopped)).toEqual([false]);
  sent[0].on({ k: 'answered', note: { ...NOTE, reps: SET.reps!.slice(0, 2) } });
  await wait();
  sent[1].on({ k: 'answered', note: { ...NOTE, reps: SET.reps!.slice(2) } });
  expect(auto.verdicts).toEqual(SET.reps);
});

it('does not take a yes for jumps as a yes for every try, also not one that was given a moment ago', () => {
  const { auto } = make();
  auto.set(true);
  expect(make().auto.state).toMatchObject({ on: true, asked: true });
  auto.sets = true;
  expect(auto.state).toMatchObject({ on: null, asked: false });
  auto.set(true);
  const later = make().auto;
  later.sets = true;
  expect(later.state).toMatchObject({ on: true, asked: true });
  expect([...store]).toEqual([['somatic.astra', 'yes'], ['somatic.astra.every', 'yes']]);
});

it('stops asking when the player leaves the result before the answer is here', async () => {
  const { auto } = make();
  auto.sets = true;
  auto.set(true);
  auto.phase(pushups('playing', 2), false);
  auto.phase(pushups('result', 2), false);
  await wait();
  auto.phase(pushups('result', 2), false);
  expect([sent[0].stopped, auto.state.k]).toEqual([false, 'looking']);
  auto.phase(HOME, false);
  expect([sent[0].stopped, auto.state.k]).toEqual([true, 'idle']);
});

it('asks about the first measured push-up once and keeps that reply if the set fails', async () => {
  const { auto, keeper } = make();
  auto.sets = auto.firstRep = true;
  auto.set(true);
  auto.phase(pushups('playing', 0), false);
  auto.phase(pushups('playing', 1), false);
  auto.phase(pushups('playing', 2), false);
  await wait();
  expect(keeper.cut).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(1);
  expect(sent[0].one).toMatchObject({ exercise: 'pushup', numbers: rep(1), times: { bottom: 2700 } });
  sent[0].on({ k: 'answered', note: NOTE });
  auto.phase(pushups('result', 3), false);
  await wait();
  expect(sent[1].one.reps).toHaveLength(3);
  sent[1].on({ k: 'no', why: 'no-server', text: 'Offline', again: true });
  expect(auto.state).toMatchObject({ k: 'note', firstRepN: 1, note: NOTE });
  expect(auto.verdicts).toEqual([]);
});

it('does not send a first push-up without consent or for practice', async () => {
  for (const yes of [true, false]) {
    const { auto, keeper } = make();
    auto.sets = auto.firstRep = true;
    auto.set(yes);
    auto.phase(pushups('playing', 1), yes);
    await wait();
    expect(keeper.cut).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  }
});

it('retries a cold relay once with the same jump measurements and respects a cancelled retry', async () => {
  const { askSheets, ofJump } = await import('../src/coach');
  const bodies: string[] = [], states: AskState[] = [];
  vi.useFakeTimers();
  vi.stubGlobal('XMLHttpRequest', class {
    status = 503;
    responseText = '{"why":"astra-off"}';
    upload = {};
    open() {}
    abort() {}
    setRequestHeader() {}
    onload() {}
    send(text: string) {
      bodies.push(text);
      if (bodies.length === 2) { this.status = 200; this.responseText = JSON.stringify({ note: NOTE }); }
      this.onload();
    }
  });
  try {
    const jump = clip();
    jump.rep.distanceCm = 189;
    const start = () => askSheets({ start: 500, sheets: [] }, ofJump(jump, 'jump further'), (s) => states.push(s));
    start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toEqual(bodies[1]);
    expect(JSON.parse(bodies[0]).job).toMatchObject({ numbers: { distanceCm: 189 }, times: { takeoff: 1300 } });
    expect(states.at(-1)).toMatchObject({ k: 'answered', note: NOTE });
    start()();
    await vi.advanceTimersByTimeAsync(1000);
    expect(bodies).toHaveLength(3);
    expect(states.at(-1)).toEqual({ k: 'cancelled' });
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

it('sends all ten paired push-ups once, even with the last one arriving at result', async () => {
  const { auto, keeper } = make();
  auto.sets = true;
  auto.set(true);
  for (let n = 0; n < 10; n++) auto.phase(pushups('playing', n), false);
  auto.phase(pushups('result', 10), false);
  auto.phase(pushups('result', 10), false);
  await wait();
  expect(keeper.hold).toHaveBeenCalledTimes(10);
  expect(keeper.cutSet).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(1);
  expect(sent[0].one.reps).toHaveLength(10);
  sent[0].on({ k: 'answered', note: { ...NOTE, reps: [10, 11].map((n) => ({ n, real: true, clean: true, reason: '' })) } });
  expect(auto.verdicts.map((v) => v.n)).toEqual([10]);
});
