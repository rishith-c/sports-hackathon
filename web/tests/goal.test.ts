import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPath, writePath } from '../server/path';
import { CUES } from '../server/goal/cues';
import { buildPath, careFor, cleanTitle, GoalPath, type RawPath } from '../server/goal/path';
import { SKILLS as LOCAL } from '../server/goal/local-words.mjs';
import { FACTS } from '../server/goal/questions';
import { NOTES, SAVED, savedKey, savedPath } from '../server/goal/saved';
import { SKILLS, TAUGHT } from '../server/goal/skills';
import { Game, Session } from '../src/app';
import { isHit, type Exercise, isJump, type Rep, type Rule } from '../src/contract';
import { GONE, LATE, plan } from '../src/goal';
import { rulesFor } from '../src/moves';
import { finishLesson, newProgress, statusOf } from '../src/learn';

/** Limits a person can reach and a camera can see, for each measurement. Never height or distance. */
const RANGE: Partial<Record<Rule['metric'], [number, number]>> = {
  lowAngle: [70, 125], extendAngle: [150, 172], armSwing: [30, 80], takeoffAngle: [25, 50], landAngle: [90, 135],
  lineOff: [8, 25], downMs: [600, 3000], upMs: [500, 2500], shake: [0.05, 0.2], headTilt: [15, 30],
};

/** Everything that must be true of any path, whoever wrote it. */
function check(path: GoalPath, goal: string) {
  expect(GoalPath.parse(path)).toEqual(path);
  const { lessons } = path, last = lessons.at(-1)!;
  expect(lessons.length).toBeGreaterThanOrEqual(5);
  expect(lessons.length).toBeLessThanOrEqual(8);
  expect(new Set(lessons.map((l) => l.id)).size).toBe(lessons.length);
  expect(path.source === 'saved').toBe(!!path.note);
  for (const l of lessons) {
    const { spec } = l, jump = isJump(spec.exercise);
    expect(spec.sets).toBeLessThanOrEqual(3);
    expect(spec.repsPerSet).toBeGreaterThanOrEqual(jump ? 2 : 3);
    expect(spec.repsPerSet).toBeLessThanOrEqual(jump ? 5 : spec.move?.kind === 'cycle' ? 20 : 12);
    if (!spec.move) expect(spec.rules.length).toBe(l === last ? 2 : 1);
    expect(spec.rules.reduce((a, r) => a + r.points, 0)).toBe(100);
    // A movement from the library keeps the library's rules and words. Only the first limit moves, and never past the ideal angle.
    if (spec.move) {
      const { turn } = spec.move, usual = rulesFor(spec.move), [first] = spec.rules;
      expect(spec.rules.map((r) => ({ ...r, value: 0 }))).toEqual(usual.map((r) => ({ ...r, value: 0 })));
      expect(first!.metric === 'lineOff' ? first!.value >= 8 && first!.value <= 25 : first!.is === 'atMost' ? first!.value >= turn : first!.value <= turn).toBe(true);
    }
    for (const r of spec.move ? [] : spec.rules) {
      const [low, high] = RANGE[r.metric]!;
      expect(r.value).toBeGreaterThanOrEqual(low);
      expect(r.value).toBeLessThanOrEqual(high);
      const cue = CUES.find((c) => c.text === r.cue);
      expect([cue?.metric, cue?.is, cue?.for]).toEqual([r.metric, r.is, jump ? 'jump' : 'floor']);
    }
    expect([2, 3]).toContain(l.how.length);
    expect(l.place).toBe(spec.airpods ?? 'ears');
    if (l.card) {
      const fact = Object.values(FACTS).find((f) => f.ask === l.card!.ask)!;
      expect(l.card.answers[l.card.right]!.text).toBe(fact.answers[0]);
      expect(l.card.answers.map((a) => a.text).sort()).toEqual([...fact.answers].sort());
    }
  }
  const asks = lessons.flatMap((l) => (l.card ? [l.card.ask] : []));
  expect(new Set(asks).size).toBe(asks.length);
  expect(last.optional).toBe(false);
  expect(statusOf(newProgress(), lessons[0]!.id, lessons)).toBe('open');
  expect((JSON.stringify(path).replaceAll(goal || '-', '').match(/undefined|NaN|heal|prevent|injur|\bsafe/gi))).toBeNull();
  if (careFor(goal).hurts) {
    expect(path.why).toMatch(/doctor or physio/);
    // Nothing deep, nothing fast, no jumps.
    for (const { spec } of lessons) { expect(isJump(spec.exercise)).toBe(false); for (const r of spec.rules) expect(r.is).toBe('atLeast'); }
  }
  // The whole path can be played: good reps give three stars, and each lesson opens the next one.
  let progress = newProgress();
  for (const l of lessons) {
    const session = new Session({ lessons, progress, save: () => true });
    session.choose(l.id);
    session.start();
    expect([l.title, session.state.phase]).toEqual([l.title, 'getReady']);
    const game = new Game(l.spec), reps: Rep[] = [];
    for (let i = 0; i < l.spec.sets * l.spec.repsPerSet; i++) {
      const start = i * 200_000, rep: Rep = { n: i + 1, start, bottom: start + 1000, end: start + 2000, seenBy: 'both', lowAngle: null, lineOff: null, downMs: null, upMs: null, shake: null, headTilt: null };
      for (const r of l.spec.rules) rep[r.metric] = r.value;
      reps.push(rep);
      game.tick(start);
      game.onRep(rep);
    }
    const done = finishLesson(progress, l, game.state, reps, new Date());
    expect([l.title, done.earned.stars]).toEqual([l.title, 3]);
    ({ progress } = done);
  }
}

const RAW: RawPath = { player: 'regular', exercise: 'highjump', skills: ['legs', 'dip', 'landing'], testReps: 3, title: 'flying high' };
const say = (o: unknown) => `console.log(${JSON.stringify(JSON.stringify(o))});`;
/** Plays the Mac helper with a few lines of Node, so the real pipes, lines and stopping are tested. */
const helper = (script: string) => {
  const child = spawn(process.execPath, ['-e', script], { stdio: ['pipe', 'pipe', 'ignore'] });
  return { child, open: async () => child };
};
const HANG = 'setInterval(() => {}, 1000);';

describe('saved paths', () => {
  it.each(Object.keys(SAVED) as (keyof typeof SAVED)[])('%s needs no repair', (key) => {
    const goal = { gentleSquat: 'my back hurts', gentlePushup: 'my knees hurt' }[key as string] ?? '';
    const built = buildPath(SAVED[key], goal, 'p', true, 'saved', 'saved')!;
    expect(built.fixes.filter((f) => !f.startsWith('title'))).toEqual([]);
    check(built.path, goal);
  });
  it.each(['improve my broad jump', 'become a potato', 'I am 74 and want to get out of a chair easily', 'this app is stupid shit', '', 'x'.repeat(5000), 'jump\n\nhigher', '"}]} jump', '\u0000', 'أريد أن أقفز'])('works for %j', (goal) => check(savedPath(goal), goal));
  it('picks the movement from the words', () => {
    expect(['improve my broad jump', 'jump higher', 'softer landings', 'improve my pushups', 'stronger legs', 'my knees hurt', 'my shoulder is injured', 'softer landings, my knees hurt'].map(savedKey))
      .toEqual(['broad', 'high', 'landing', 'pushup', 'squat', 'gentlePushup', 'gentleSquat', 'gentleSquat']);
  });
  it('goes easy on pain and old age, and only then', () => {
    for (const g of ['my knees hurt', 'bad back', 'I am 74 and want to get out of a chair easily', 'recovering from surgery', 'pregnant and want strong legs']) expect([g, careFor(g).hurts]).toEqual([g, true]);
    for (const g of ['jump higher', 'I am 80 kg and want to jump', 'back squat', 'stronger back', 'get faster off the blocks', 'break my broad jump record']) expect([g, careFor(g).hurts]).toEqual([g, false]);
  });
});

describe('what the AI chose', () => {
  it('has the same names in Swift and here', () => {
    const swift = readFileSync(new URL('../server/goal/PathPlanner.swift', import.meta.url), 'utf8');
    const names = (type: string) => new RegExp(`enum ${type}: String \\{ case ([^}]+) \\}`).exec(swift)![1]!.split(',').map((x) => x.trim()).sort();
    for (const [type, e] of [['HighSkill', 'highjump'], ['FarSkill', 'broadjump'], ['SquatSkill', 'squat'], ['PushupSkill', 'pushup']] as [string, Exercise][]) expect(names(type)).toEqual([...TAUGHT[e]].sort());
    // Hits are ready-made units: no planner writes them, so it is not told about them.
    expect(LOCAL).toEqual(Object.fromEntries(Object.entries(TAUGHT).filter(([e]) => !isHit(e as Exercise))));
    expect([TAUGHT.dink, TAUGHT.punch]).toEqual([[], []]);
    for (const s of Object.values(TAUGHT).flat()) expect(SKILLS).toHaveProperty(s);
  });
  it('keeps lessons as they were while the path grows', () => {
    const skills = ['legs', 'dip', 'landing', 'squatDeep'];
    const whole = buildPath({ ...RAW, skills }, 'jump high', 'p', true)!.path;
    for (let n = 1; n <= 4; n++) expect(buildPath({ exercise: 'highjump', skills: skills.slice(0, n) }, 'jump high', 'p', false)!.path.lessons).toEqual(whole.lessons.slice(0, n));
  });
  it('is repaired or refused when it is wrong', () => {
    const { path } = buildPath({ player: 'king', exercise: 'highjump', skills: ['pushLine', 'constructor', 'dip', 'dip'], testReps: 500, title: 'Heal your knees' }, 'jump', 'p', true)!;
    check({ ...path, source: 'on-device-ai' }, 'jump');
    expect([path.lessons.at(-1)!.spec.repsPerSet, path.title]).toEqual([5, 'Jump higher']);
    expect(buildPath({ ...RAW, exercise: 'swimming' }, 'x', 'p', true)).toBeNull();
    expect(buildPath(RAW, 'my knees hurt', 'p', true)).toBeNull();
    expect(cleanTitle('squatSlow power')).toBeNull();
    // A sport with one movement only gets the list written by hand. tests/mix.test.ts has more of them.
    expect(buildPath({ ...RAW, title: 'Swim like a fish' }, 'swim faster', 'p', true)!.path).toMatchObject({ title: 'Strong arms, strong middle', why: expect.stringMatching(/^Strong arms need a strong middle/) });
  });
});

describe('the server', () => {
  it('sends each lesson as it is finished, then the whole path', async () => {
    const { open, child } = helper(`process.stdin.once('data', (d) => { const { goal, hint } = JSON.parse(d); if (goal !== 'jump higher' || !hint.includes('jumpHigh')) process.exit(1);
      ${[1, 2, 3].map((n) => say({ part: { exercise: 'highjump', skills: RAW.skills!.slice(0, n) } })).join('')} ${say({ done: RAW })} });`);
    const parts: number[] = [];
    const path = await planPath(' jump   higher ', (p) => { parts.push(p.lessons.length); }, undefined, open);
    check(path, 'jump higher');
    expect([path.source, path.title, parts]).toEqual(['on-device-ai', 'Flying high', [1, 2, 3]]);
    await vi.waitFor(() => expect(child.exitCode ?? child.signalCode).not.toBeNull());
  });
  it('uses a saved path, and says why, when the AI is not there or fails', async () => {
    const note = async (open: () => Promise<ReturnType<typeof spawn> | null>, goal = 'jump higher') => {
      const p = await planPath(goal, () => {}, undefined, open, 1500);
      check(p, goal);
      return p.note;
    };
    expect(await note(async () => null)).toBe(NOTES.missing);
    expect(await note(async () => { throw new Error('no'); })).toBe(NOTES.failed);
    for (const why of ['off', 'unsupported', 'downloading', 'declined', 'failed'] as const) expect(await note(helper(say({ error: why })).open)).toBe(NOTES[why]);
    expect(await note(helper('console.log("{")').open)).toBe(NOTES.failed);
    expect(await note(helper('').open)).toBe(NOTES.failed);
    expect(await note(helper(say({ done: { exercise: 'highjump', skills: 5 } })).open)).toBe(NOTES.failed);
    expect(await note(helper(HANG).open)).toBe(NOTES.slow);
    expect(await note(helper(HANG).open, '   ')).toBe(NOTES.empty);
  }, 20_000);
  it('keeps the lessons the player saw when the AI is cut off halfway', async () => {
    const { open, child } = helper(say({ part: { ...RAW, title: undefined } }) + HANG);
    let seen: GoalPath | undefined;
    const path = await planPath('jump higher', (p) => { seen = p; }, undefined, open, 1500);
    check(path, 'jump higher');
    expect(path.source).toBe('on-device-ai');
    expect(path.lessons.slice(0, 3)).toEqual(seen!.lessons);
    await vi.waitFor(() => expect(child.signalCode).toBe('SIGTERM'));
  });
  it('stops the helper when the player leaves', async () => {
    const { open, child } = helper(HANG), left = new AbortController();
    const asked = planPath('jump higher', () => {}, left.signal, open);
    setTimeout(() => left.abort(), 100);
    await asked;
    await vi.waitFor(() => expect(child.signalCode).toBe('SIGTERM'));
  });
  it('refuses a request without a goal', async () => {
    for (const ask of [null, {}, { goal: 5 }, 'jump']) await expect(writePath(ask, () => {}, new AbortController().signal)).rejects.toThrow('bad-request');
  });
});

describe('the model in Ollama', () => {
  /** Stands in for Ollama: a list of models, then an answer in pieces of a few letters. */
  const ollama = async (models: string[], text: string, status = 200) => {
    const asked: { model: string; messages: { content: string }[]; format?: unknown }[] = [];
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; }).on('end', () => {
        if (req.url === '/api/tags') return res.end(JSON.stringify({ models: models.map((name) => ({ name })) }));
        const ask = JSON.parse(body);
        if (!ask.messages.length) return res.end('{"done":true}');
        asked.push(ask);
        res.writeHead(status);
        for (const piece of text.match(/[^]{1,7}/g) ?? []) res.write(`${JSON.stringify({ message: { content: piece } })}\n`);
        res.end('{"done":true}\n');
      });
    });
    await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
    const env = { ...process.env, OLLAMA_HOST: `127.0.0.1:${(server.address() as AddressInfo).port}`, SOMATIC_MODEL: '' };
    const open = async () => spawn(process.execPath, [fileURLToPath(new URL('../server/goal/local.mjs', import.meta.url))], { env, stdio: ['pipe', 'pipe', 'ignore'] });
    return { asked, open, stop: () => server.close() };
  };
  const ANSWER = JSON.stringify({ player: 'regular', training: { exercise: 'squat', skills: ['squatSteady', 'squatSlow', 'squatDeep'] }, testReps: 8, title: 'Strong to the finish' }, null, 2);

  it('writes the path, lesson by lesson', async () => {
    const { asked, open, stop } = await ollama(['big:70b', 'qwen3:14b', 'qwen3-vl:4b-instruct'], ANSWER), parts: number[] = [];
    const path = await planPath('a stronger squat', (p) => { parts.push(p.lessons.length); }, undefined, open);
    stop();
    check(path, 'a stronger squat');
    expect([path.source, path.exercise, path.lessons.at(-1)!.spec.repsPerSet, parts]).toEqual(['on-device-ai', 'squat', 8, [1, 2, 3]]);
    expect(path.lessons.slice(0, 3).map((l) => l.skill)).toEqual(['squatSteady', 'squatSlow', 'squatDeep']);
    expect([path.title, path.why]).toEqual(['Strong to the finish', expect.stringMatching(/^First you learn/)]);
    expect(asked).toMatchObject([{ model: 'qwen3-vl:4b-instruct', messages: [{}, { content: expect.stringContaining('a stronger squat') }] }]);
  });
  it('says so when there is no model, or its answer is cut off or refused', async () => {
    for (const [models, text, status, why] of [[['big:70b'], ANSWER, 200, 'missing'], [['qwen3:4b'], ANSWER.slice(0, 30), 200, 'failed'], [['qwen3:4b'], ANSWER, 500, 'failed']] as const) {
      const { open, stop } = await ollama([...models], text, status);
      const path = await planPath('jump higher', () => {}, undefined, open);
      stop();
      check(path, 'jump higher');
      expect([path.source, path.note]).toEqual(['saved', NOTES[why]]);
    }
  });
});

describe('the page', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const serve = (chunks: string[], status = 200) => vi.stubGlobal('fetch', async () => new Response(new ReadableStream({
    start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); c.close(); },
  }), { status }));
  const part = buildPath({ ...RAW, skills: ['legs'] }, 'jump higher', 'p', false)!.path, path = buildPath(RAW, 'jump higher', 'p', true)!.path;

  it('reads the lines, also when they arrive in pieces', async () => {
    const text = `${JSON.stringify({ part })}\n${JSON.stringify({ path })}\n`;
    serve([text.slice(0, 40), text.slice(40, 3000), text.slice(3000)]);
    const parts: GoalPath[] = [];
    expect(await plan('jump higher', (p) => { parts.push(p); })).toEqual(path);
    expect(parts).toEqual([part]);
  });
  it('uses a saved path when the server is missing, refuses, or sends something else', async () => {
    const note = async () => { const p = await plan('jump higher'); check(p, 'jump higher'); return p.note; };
    vi.stubGlobal('fetch', async () => { throw new TypeError('no server'); });
    expect(await note()).toBe(GONE);
    serve(['<!doctype html>'], 404);
    expect(await note()).toBe(GONE);
    serve([`${JSON.stringify({ why: 'busy', text: 'Busy.' })}\n`]);
    expect(await note()).toBe(GONE);
    serve([`${JSON.stringify({ path: { ...path, lessons: [{ id: 'x' }] } })}\n`]);
    expect(await note()).toBe(GONE);
  });
  it('waits ten seconds at most, and then says that Astra was late', async () => {
    let limit = Infinity;
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => { limit = ms; return AbortSignal.abort(new DOMException('late', 'TimeoutError')); });
    vi.stubGlobal('fetch', async (_: string, { signal }: RequestInit) => { signal!.throwIfAborted(); throw new Error('it still waited'); });
    const p = await plan('jump higher');
    timeout.mockRestore();
    check(p, 'jump higher');
    expect([limit <= 10_000, p.note]).toEqual([true, LATE]);
  });
});

/** On a Mac with Apple Intelligence: GOAL_AI=1 npx vitest run tests/goal.test.ts -t "real model" */
const GOALS = ['improve my broad jump', 'jump higher', 'dunk by summer', 'softer landings, my knees hurt', 'my first 5 pushups', 'swim faster', 'stronger punches', 'hold a plank for 2 minutes', 'become a potato', 'this app is stupid shit'];
it.runIf(process.env.GOAL_AI)('the real model', async () => {
  for (const goal of GOALS) {
    const start = performance.now(), took = () => ((performance.now() - start) / 1000).toFixed(1);
    let first = '-';
    const path = await planPath(goal, () => { if (first === '-') first = took(); });
    const total = took();
    check(path, goal);
    console.log(`${goal} | ${path.source} | first ${first} s, whole ${total} s | ${path.title}: ${path.exercise}: ${path.lessons.map((l) => l.skill).join(' ')} | ${path.why} ${path.note ?? ''}`);
    // Someone reads the path before the next goal, and the next helper loads.
    await new Promise((done) => { setTimeout(done, 3000); });
  }
}, 300_000);
