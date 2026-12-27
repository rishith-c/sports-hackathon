import { describe, expect, it } from 'vitest';
import { Game } from '../src/app/game';
import type { GameState, Rep } from '../src/contract';
import { footCue, type FootJump } from '../src/air/foot';
import { BROAD_GAME, FAKE_JUMPS, FAKE_REPS, HIGH_GAME, PUSHUP_GAME } from '../src/fixtures';
import { finishLesson, LESSONS, newProgress } from '../src/learn';
import { savedPath } from '../src/goal';
import { MOVES } from '../src/moves';
import { cueWords, doNow, drillWords, gameView, gameWords, partsSeen, replayTimes } from '../src/ui/game';
import { amount, asksAstra, heightText, readFeet, reply } from '../src/ui/lesson';
import { astraWords, coachWords, loopWords, nextStep, oneFix, resultView } from '../src/ui/result';
import { Loop } from '../src/loop';

const jump = (n: number, over: Partial<Rep> = {}): Rep => ({ ...FAKE_JUMPS[0], n, start: n * 9000, bottom: n * 9000 + 620, end: n * 9000 + 1900, distanceCm: 180, ...over });
/** Plays these jumps through the real engine. */
function after(reps: Rep[], spec = BROAD_GAME): GameState {
  const game = new Game(spec);
  game.tick(0);
  for (const r of reps) game.onRep(r);
  return game.state;
}

describe('the game screen', () => {
  it('shows no number before a jump, and none until the replay has landed', () => {
    expect(gameView(BROAD_GAME, after([]), [], true, false)).toMatchObject({ number: '', unit: '', missing: false });
    const reps = [jump(1, { distanceCm: 203.4 })], state = after(reps);
    const flying = gameView(BROAD_GAME, state, reps, false, true);
    expect(flying).toMatchObject({ number: '', unit: '', missing: false, tone: 'good' });
    expect(flying.slots).toEqual(['now', 'next', 'next']);
    const down = gameView(BROAD_GAME, state, reps, true, true);
    expect(down).toMatchObject({ number: '203', unit: 'cm' });
    expect(down.slots[0]).toBe('good');
  });

  it('shows the time in the air for a missing distance and never uses the height for it', () => {
    const reps = [jump(1, { distanceCm: null })], v = gameView(BROAD_GAME, after(reps), reps, true, true);
    expect(v).toMatchObject({ number: '0.56', unit: 'seconds in the air', missing: true, tone: 'good' });
    expect(v.slots[0]).toBe('good');
    expect(gameView(HIGH_GAME, after(reps, HIGH_GAME), reps, true, true)).toMatchObject({ number: '38', unit: 'cm' });
  });

  it('keeps the words of the last jump of a set while it is shown, then says to rest', () => {
    const reps = [jump(1), jump(2), jump(3, { armSwing: 10 })], state = after(reps);
    expect(state.phase).toBe('rest');
    expect(gameView(BROAD_GAME, state, reps, true, true)).toMatchObject({ tone: 'retry', text: 'Swing your arms further back' });
    expect(gameView(BROAD_GAME, state, reps, true, false).tone).toBe('rest');
    const one = { ...BROAD_GAME, sets: 1 }, done = after(reps, one);
    expect(done.phase).toBe('done');
    expect(gameView(one, done, reps, true, false)).toMatchObject({ tone: 'retry', number: '180', fraction: 1 });
  });

  it('tells good, again, not seen and unknown apart in the row of jumps', () => {
    const none = { armSwing: null, extendAngle: null, landAngle: null }, reps = [jump(1), jump(2, { armSwing: 10 }), jump(3, none)];
    expect(gameView(BROAD_GAME, after(reps), reps, true, true).slots).toEqual(['good', 'retry', 'unseen']);
    // The page was opened in the middle of a set: the first jump happened, but this screen did not see it.
    expect(gameView(BROAD_GAME, after(reps.slice(0, 2)), [reps[1]], true, false).slots).toEqual(['done', 'retry', 'now']);
    expect(gameView(BROAD_GAME, after(reps), reps, true, true)).toMatchObject({ tone: 'unseen', text: 'Counted.' });
  });

  it('puts the instruction first while it waits for the player, and the last jump away', () => {
    const reps = [jump(1)], state = { ...after(reps), phase: 'ready' as const }, told = { ...BROAD_GAME, why: 'Hold this position for one second.' };
    expect(gameView(told, state, reps, true, false)).toMatchObject({ text: told.why, detail: '', number: '' });
    expect(gameView(told, state, reps, true, true)).toMatchObject({ text: 'Nice jump!', number: '180' });
  });

  it('names the best jump so far only when there is something to beat', () => {
    const reps = [jump(1), jump(2, { distanceCm: 195 })];
    expect(gameView(BROAD_GAME, after(reps.slice(0, 1)), reps.slice(0, 1), true, true).detail).toBe('');
    expect(gameView(BROAD_GAME, after(reps), reps, false, true).detail).toBe('');
    expect(gameView(BROAD_GAME, after(reps), reps, true, true).detail).toBe('Your best jump so far');
  });

  it('counts reps at once for a movement that is not a jump', () => {
    const reps = FAKE_REPS.slice(0, 2);
    expect(gameView(PUSHUP_GAME, after(reps, PUSHUP_GAME), reps, true, true)).toMatchObject({ number: '2', unit: 'of 5', tone: 'retry' });
  });

  it('knows when a replay lands, slower than the real flight', () => {
    const t = replayTimes('broadjump', jump(1));
    expect(t.takeoff).toBeGreaterThan(1000);
    expect(t.land - t.takeoff).toBeGreaterThan(557 * 3);
    expect(t.end).toBeGreaterThan(t.land);
    expect(replayTimes('highjump', jump(1, { upMs: null, flightMs: null })).end).toBeLessThan(9000);
  });
});

describe('the result', () => {
  const lesson = { ...LESSONS[0], spec: { ...BROAD_GAME, sets: 1 } }, { spec } = lesson;
  const finish = (reps: Rep[]) => {
    const state = after(reps, spec);
    return resultView(spec, state, reps, finishLesson(newProgress(), lesson, state, reps, new Date(2026, 11, 27, 12)).earned);
  };

  it('shows the best jump, the stars, the XP and nothing to fix when all was good', () => {
    const v = finish([jump(1), jump(2, { distanceCm: 203 }), jump(3)]);
    expect(v).toMatchObject({ big: { name: `${spec.title}, best of 3`, value: '203', unit: 'cm' }, stars: 3, fix: null });
    expect(finish([jump(1), jump(2, { distanceCm: null }), jump(3)]).big.name).toBe(`${spec.title}, best of 2`);
    expect(v.facts).toEqual([['+20', 'XP'], ['3 of 3', 'clean'], ['1', 'day streak']]);
  });

  it('gives one thing to fix: the one missed most, with what was measured', () => {
    const reps = [jump(1, { armSwing: 20, landAngle: 150 }), jump(2, { landAngle: 150 }), jump(3, { landAngle: 150 })];
    expect(oneFix(spec, reps)).toMatchObject({ cue: 'Land softer, bend your knees', seen: 'Jump 3: knees on landing 150°. Aim for 115° or less.' });
    // One good jump must not hide the miss behind an average that passes.
    expect(oneFix(spec, [jump(1, { armSwing: 90 }), jump(2, { armSwing: 20 })])?.seen).toBe('Jump 2: arm swing 20°. Aim for 45° or more.');
  });

  it('says what one star does when none was won, and when the path is finished', () => {
    const { lessons } = savedPath('jump further'), needed = lessons.filter((l) => !l.optional), last = needed.at(-1)!;
    const play = (l: typeof last, over: Partial<Rep>, done: typeof lessons) => {
      const from = newProgress();
      for (const d of done) from.lessons[d.id] = { stars: 2, best: 1, xp: 1, times: 1, lastDay: null };
      const reps = Array.from({ length: l.spec.sets * l.spec.repsPerSet }, (_, i) => jump(i + 1, over)), state = after(reps, l.spec);
      const { earned, progress } = finishLesson(from, l, state, reps, new Date(2026, 11, 27, 12));
      return resultView(l.spec, state, reps, earned, { lessons, progress, id: l.id });
    };
    const bad = { armSwing: 5, extendAngle: 90, lowAngle: 170, landAngle: 175, takeoffAngle: 80, upMs: 900, downMs: 90, distanceCm: 90 };
    const first = play(needed[0], bad, []);
    expect(first).toMatchObject({ stars: 0, need: 'One star opens the next lesson.', finished: '' });
    expect(first.fix).not.toBeNull();
    expect(play(last, bad, needed.slice(0, -1))).toMatchObject({ stars: 0, need: 'One star finishes the path.', finished: '' });
    // A lesson that has its star already does not ask for one again.
    expect(play(needed[0], bad, [needed[0]])).toMatchObject({ stars: 0, need: '' });
    const good = { armSwing: 90, extendAngle: 178, lowAngle: 90, landAngle: 90, takeoffAngle: 30 };
    const end = play(last, good, needed.slice(0, -1));
    expect(end.stars).toBeGreaterThan(0);
    expect(end.finished).toBe(`Path finished · ${(needed.length - 1) * 2 + end.stars} of ${lessons.length * 3} stars`);
    expect(end.need).toBe('');
  });

  it('is honest when the form, or only the distance, was not seen', () => {
    const none = { armSwing: null, extendAngle: null, landAngle: null, distanceCm: null };
    expect(finish([jump(1, none), jump(2, none), jump(3, none)])).toMatchObject({ big: { value: 'Nothing measured' }, stars: 0, facts: [], fix: null });
    expect(finish([1, 2, 3].map((n) => jump(n, { distanceCm: null })))).toMatchObject({ big: { value: 'No distance', unit: '' }, stars: 3 });
  });

  it('shows the score when no lesson paid XP, and form for a movement that is not a jump', () => {
    const state = after([FAKE_REPS[0]], PUSHUP_GAME), v = resultView(PUSHUP_GAME, state, [FAKE_REPS[0]]);
    expect(v).toMatchObject({ big: { name: PUSHUP_GAME.title, value: '1', unit: 'done, 1 clean' }, facts: [['100', 'points']] });
  });
});

it('answers the quick question kindly, and names the right one after a miss', () => {
  const { card } = savedPath('jump further').lessons.find((l) => l.card)!;
  expect(reply(card!, card!.right)).toBe('Right.');
  expect(reply(card!, card!.right ? 0 : 1)).toBe(`Not quite. It is number ${card!.right + 1}.`);
});

describe('a player who is stuck', () => {
  /** 33 points in the middle of the picture, all seen, but for these. */
  const picture = (...unseen: number[]) => Array.from({ length: 33 }, (_, i) => [0.8, 0.5, unseen.includes(i) ? 0.2 : 0.9]).flat();
  it('fills in only what the camera is sure of', () => {
    expect(partsSeen('nobody', picture())).toEqual([]);
    expect(partsSeen('camera')).toEqual([]);
    expect(partsSeen('feet', picture(27, 28, 31, 32))).toEqual(['head', 'arms', 'trunk', 'legs']);
    const below = picture(); for (const i of [27, 28, 31, 32]) below[i * 3 + 1] = 1.1;
    expect(partsSeen('feet', below)).not.toContain('feet');
    expect(partsSeen('feet')).toEqual(['head', 'trunk']);
  });
  it('reads a height in feet, and refuses what is none', () => {
    for (const text of ['5 ft 10', `5'10"`, '510', '5 10']) expect(readFeet(text)).toBe(178);
    expect(readFeet('6')).toBe(183);
    for (const text of ['', '9', '5 12', 'tall']) expect(readFeet(text)).toBeNull();
    expect([heightText(178, true), heightText(178, false)]).toEqual([`5' 10"`, '178']);
    expect(readFeet(heightText(201, true))).toBe(201);
  });
  it('leaves zeros out of a result', () => {
    const none = { armSwing: 0, extendAngle: 90, lowAngle: 179, landAngle: 179, lineOff: 80, distanceCm: null }, reps = [1, 2, 3].map((n) => jump(n, none));
    const v = resultView(BROAD_GAME, after(reps), reps);
    for (const [n] of v.facts) expect(n).not.toMatch(/^\+?0%?$/);
  });
  it("puts Astra's words in the place of its own, and says that nothing was measured", () => {
    const note = { good: 'Good arms.', fix: 'Push longer', why: 'Your knees are bent.', drill: 'Three slow jumps.', clear: true };
    expect(astraWords('feet', true)).toMatchObject({ title: 'I could not see your jump', by: '' });
    expect(astraWords('feet', true, { k: 'looking' })).toMatchObject({ title: 'I could not see your jump', by: 'Astra is looking at your jump.' });
    expect(astraWords('feet', true, { k: 'failed', text: 'Astra did not answer.' })).toMatchObject({ title: 'I could not see your jump', by: 'Astra did not answer.' });
    expect(astraWords('feet', true, { k: 'done', note })).toEqual({ title: 'Push longer', lines: ['Good arms. Your knees are bent.', 'To practise: Three slow jumps.'], by: 'Astra said this from the pictures. Nothing was measured.' });
    expect(astraWords('feet', true, { k: 'done', note: { ...note, clear: false } }).lines).toEqual(['Your knees are bent.']);
  });
  it('says only how fast the hand was when no camera saw the arm', () => {
    const spec = { ...BROAD_GAME, title: 'Straight jab', exercise: 'punch' as const, rules: [{ metric: 'handSpeed' as const, is: 'atLeast' as const, value: 300, cue: 'Faster', points: 100 }] };
    const hit = (n: number, over: Partial<Rep>) => jump(n, { distanceCm: null, heightCm: null, seenBy: 'airpods', elbowAngle: null, handSpeed: 600 + n * 40, ...over });
    const view = (over: Partial<Rep>) => { const reps = [1, 2, 3].map((n) => hit(n, over)); return resultView(spec, after(reps, spec), reps); };
    expect(view({}).big).toEqual({ name: 'Straight jab, hand speed', value: '720', unit: '°/s' });
    expect(JSON.stringify(view({}))).not.toContain('clean');
    expect(view({ seenBy: 'both', elbowAngle: 170 }).big).toMatchObject({ name: 'Straight jab', value: '3', unit: 'done, 3 clean' });
  });
  it('says better in the learning loop only for a change that is big enough', () => {
    const round = (knees: [number, number], cm: [number, number]) => {
      const loop = new Loop('broadjump'), two = (k: 0 | 1) => { for (const n of [1, 2]) loop.add(jump(n, { lowAngle: knees[k], distanceCm: cm[k] }), 4); loop.finish('nobody'); };
      two(0); const card = loopWords(loop.state)!; loop.go();
      for (const n of [1, 2, 3]) loop.add(jump(n, { lowAngle: knees[1] }), 4);
      loop.finish('nobody'); two(1);
      return [card, loopWords(loop.state)!];
    };
    const [card, up] = round([170, 95], [180, 200]);
    expect(card).toMatchObject({ value: '170', unit: '°', title: 'This is what holds you back', line: expect.stringMatching(/^You jumped 180 cm\. Aim for \d+° or less\.$/) });
    expect(up).toMatchObject({ value: '200', unit: 'cm', title: '20 cm further than your first two' });
    expect(up.line).toMatch(/170° before, 95° now\. Better\.$/);
    const [, same] = round([170, 168], [180, 182]);
    expect(same.title).toBe('Too close to call');
    expect(same.line).toMatch(/Too close to call\.$/);
    expect([drillWords({ verdict: 'better', value: 41.4 }), drillWords({ verdict: null, value: null })]).toEqual([['Better', '41°'], ['Not seen', '']]);
  });
  it("shows one line of advice: Astra's when there is one, else what was measured", () => {
    const v = { text: 'Swing your arms further back', detail: '' };
    expect(cueWords(v, null)[0]).toBe(v.text);
    expect(cueWords(v, { waits: false, fix: null })[0]).toBe(v.text);
    expect(cueWords(v, { waits: true, fix: null })[0]).toMatch(/^Got it/);
    expect(cueWords(v, { waits: true, fix: 'Push longer' })).toEqual(['Push longer']);
  });
  it('says to allow the camera only when it was refused', () => {
    expect(doNow({ why: 'camera', trouble: 'refused' })).toMatch(/^Allow/);
    for (const trouble of ['none', 'busy', 'black', 'frozen', null] as const) expect(doNow({ why: 'camera', trouble })).not.toMatch(/allow/i);
    expect(doNow({ why: 'feet' })).toBe('Step back until I see your feet');
  });
  it('says what is really wrong: an open question, tracking that loads or failed, a covered lens, and a body too near although its feet are seen', () => {
    expect(doNow({ why: 'camera', trouble: 'asking' })).toMatch(/^Press Allow/);
    expect(doNow({ why: 'camera', trouble: null })).toBe('Getting ready to see you');
    expect(doNow({ why: 'camera', trouble: 'tracker' })).toMatch(/Try again or use a clip/);
    expect([doNow({ why: 'nobody', trouble: 'black' }), doNow({ why: 'nobody', trouble: null })]).toEqual(['Uncover the camera', 'Stand in front of the camera']);
    expect(doNow({ why: 'feet', picture: picture() })).toBe('One step back, you fill the picture');
    expect(doNow({ why: 'feet', picture: picture(27, 28, 31, 32) })).toBe('Step back until I see your feet');
  });
  it('asks about the pictures again on the next lesson after a "Not now", and never after a yes', () => {
    expect([null, false, true].map((on) => asksAstra({ on }))).toEqual([true, true, false]);
    expect([asksAstra(null), asksAstra(undefined)]).toEqual([false, false]);
  });
  it('calls nothing good on the result while Astra still looks, and says why there is no answer', () => {
    const plain = 'Nothing to fix this time', own = { cue: 'Land softer', seen: 'Your knees: 140°' }, looks = 'Astra is looking at your last jump.', note = { good: 'g', fix: 'Push longer', why: 'It takes you further.', drill: 'd', clear: true };
    expect(coachWords(null, plain, null)).toEqual([plain]);
    expect(coachWords(null, plain, { k: 'idle' })).toEqual([plain]);
    expect(coachWords(null, plain, { k: 'looking' })).toEqual([looks]);
    expect(coachWords(own, plain, { k: 'looking' })).toEqual([own.cue, own.seen, looks]);
    expect(coachWords(null, plain, { k: 'fix', fix: note.fix })).toEqual([note.fix]);
    expect(coachWords(own, plain, { k: 'note', fix: note.fix, note })).toEqual([note.fix, note.why]);
    expect(coachWords(null, plain, { k: 'no', text: 'Astra took too long this time. Try again.' })).toEqual([plain, 'Astra took too long this time. Try again.']);
    expect(coachWords(null, '', { k: 'idle' })).toEqual([]);
  });
  it('names one next step after a lesson', () => {
    const [lesson] = LESSONS, next = { lesson, because: 'Your arms are the biggest gain.' }, fix = { cue: 'Swing your arms further back', metric: 'armSwing' as const, seen: '' };
    expect(nextStep('Swing big', { stars: 2, measured: true, finished: '', fix }, next)).toEqual({ title: `Next: ${lesson.title}`, line: next.because, go: 'next' });
    expect(nextStep('Swing big', { stars: 0, measured: true, finished: '', fix }, next)).toEqual({ title: 'Once more: Swing big', line: 'This time: swing your arms further back.', go: 'again' });
    expect(nextStep('Swing big', { stars: 0, measured: false, finished: '', fix: null }, next)).toMatchObject({ go: 'again', line: 'Keep your whole body in view.' });
    expect(nextStep('Swing big', { stars: 1, measured: true, finished: '', fix }, null)).toMatchObject({ title: 'Well done', go: 'next' });
  });

  it('gives a distance that only the foot felt with its error, and praises no form', () => {
    const spec = { ...BROAD_GAME, sets: 1, repsPerSet: 3, rules: [{ metric: 'distanceCm' as const, is: 'atLeast' as const, value: 1, cue: 'Jump', points: 100 }] };
    const reps = [171, 183, 160].map((cm, i) => jump(i + 1, { seenBy: 'airpods', distanceCm: cm, lowAngle: null, armSwing: null }));
    const jumps = reps.map((r) => ({ n: r.n, distanceCm: { value: r.distanceCm!, off: 15 } })) as unknown as FootJump[];
    const v = resultView(spec, after(reps, spec), reps, undefined, undefined, { jumps, cue: footCue([{ ...jumps[2], clean: false, toesUp: null, wobble: null, tucked: null }]) });
    expect(v).toMatchObject({ big: { name: 'Best of 3, give or take 15 cm', value: '183', unit: 'cm' }, stars: 0, felt: true, fix: { cue: 'Stick to the spot where you land', seen: 'A step after the landing. Aim: one landing, no step. That is our own rule of thumb.' } });
    expect(JSON.stringify(v.facts)).not.toContain('clean');
    // The same free game in front of the camera: a real distance, no stars, and on to the next one.
    const seen = [171, 183, 160].map((cm, i) => jump(i + 1, { distanceCm: cm })), free = resultView(spec, after(seen, spec), seen);
    expect(free).toMatchObject({ big: { value: '183' }, stars: 0, measured: true, free: true, fix: null });
    expect(nextStep('Just jump', free, null)).toMatchObject({ title: 'Well done', go: 'next' });
    expect(nextStep('Jump with your AirPod', v, null)).toMatchObject({ go: 'again', line: 'This time: stick to the spot where you land.' });
  });

  it('says one line under Start, and "Got it" only as long as it is true', () => {
    expect(amount({ sets: 1, repsPerSet: 3, exercise: 'broadjump' }, '2 of 3 jumps with both hands well behind you')).toBe('3 jumps. To pass: 2 with both hands well behind you.');
    expect(amount({ sets: 1, repsPerSet: 3, exercise: 'broadjump' }, 'Further than 203 cm')).toBe('3 jumps. To pass: further than 203 cm.');
    expect(amount({ sets: 3, repsPerSet: 5, exercise: 'pushup' })).toBe('3 × 5 reps');
    const v = { text: 'Nice jump!', detail: '' }, waits = { waits: true, fix: 'Got it. Walk back, I’m looking at it.' };
    expect(cueWords(v, waits)).toEqual([waits.fix]);
    expect(cueWords(v, waits, true)).toEqual(['Got it. I’m looking at it.']);
    expect(cueWords(v, { fix: 'Got it. Walk back.' }, true)).toEqual(['Got it.']);
    expect(cueWords(v, waits, false, true)).toEqual(['']);
    expect(cueWords(v, { fix: 'Push the ground away longer' }, true, true)).toEqual(['Push the ground away longer']);
  });

  it('keeps the advice in big for a player who walks to the laptop, sits down there or comes back, until the next jump', () => {
    const v = { text: 'Nice jump!', detail: '' }, cue = { fix: 'Push the ground away longer' }, step = 'Step back until I see your feet';
    // At the laptop, without his feet: the advice, and small what to do.
    expect(gameWords(v, cue, { back: true, gone: true })).toEqual([cue.fix, step]);
    // The help card says what to do, so it must not stand there twice.
    expect(gameWords(v, cue, { back: true, gone: true, helps: true })).toEqual([cue.fix]);
    // Back in his place.
    expect(gameWords(v, cue, { gone: true })).toEqual([cue.fix]);
    // "Got it" is no advice.
    for (const astra of [null, { waits: true, fix: 'Got it. Walk back, I’m looking at it.' }, { fix: 'Got it. Walk back.' }]) {
      expect(gameWords(v, astra, { back: true, gone: true })).toEqual([step]);
      expect(gameWords(v, astra, { gone: true })).toEqual(['Let’s go!']);
    }
    expect(gameWords(v, null, {})).toEqual(['Nice jump!', '']);
  });

  it('counts a hold in seconds and running in steps', () => {
    const plank = { ...PUSHUP_GAME, sets: 1, repsPerSet: 3, move: MOVES.plank }, run = { ...PUSHUP_GAME, sets: 1, repsPerSet: 10, move: MOVES.running };
    expect(amount(plank, '10 of 15 seconds with your body in one line')).toBe('15 seconds. To pass: 10 with your body in one line.');
    expect(amount({ ...plank, sets: 2 }, '15 of 30 seconds with your body in one line')).toBe('2 × 15 seconds. To pass: 15 with your body in one line.');
    expect(amount(plank)).toBe('15 seconds');
    expect(amount(run)).toBe('20 steps');
    expect(amount(run, '5 of 10 jumping jacks with arms all the way up')).toBe('10 jumping jacks. To pass: 5 with arms all the way up.');
    const reps = [1, 2].map((n) => ({ ...FAKE_REPS[0], n })), s = after(reps, plank);
    expect(gameView(plank, s, reps, true, false)).toMatchObject({ number: '10', unit: 'of 15 seconds' });
    expect(gameView(run, after(reps, run), reps, true, false)).toMatchObject({ number: '4', unit: 'of 20' });
    expect(resultView(plank, s, reps).big).toMatchObject({ value: '10' });
    expect(resultView(plank, s, reps).big.unit).toContain('seconds');
  });
});
