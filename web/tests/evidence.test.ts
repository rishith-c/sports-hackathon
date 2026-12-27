import { describe, expect, it } from 'vitest';
import { EXERCISES } from '../src/contract';
import { EVIDENCE, EVIDENCE_IDS, evidenceOf } from '../server/know/evidence';
import { evidenceFor, evidenceIn, studyFor, studyOfFault } from '../server/know/find';
import { buildPath, type RawPath } from '../server/goal/path';
import { savedPath } from '../server/goal/saved';
import { SKILLS } from '../server/goal/skills';
import { BROAD_TARGETS, type BroadFact } from '../src/learn/broad-targets';
import { answerFrom, question } from '../server/talk/coach';

const words = (s: string) => s.split(/\s+/).length;
const HEALTH = /injur|\bpains?\b|\bpainful|\bheal(s|ed|ing)?\b|prevent|\bsafe|cure|therap|\brisk|medical|doctor|disease/i;

describe('the table of studies', () => {
  it.each(EVIDENCE_IDS)('%s has a source and words we can say', (id) => {
    const e = evidenceOf(id);
    expect(e.source.length).toBeGreaterThan(20);
    expect(e.link).toMatch(/^https:\/\/\S+$/);
    expect(e.year).toBeGreaterThanOrEqual(2000);
    expect(e.year).toBeLessThanOrEqual(2026);
    expect(e.movement.length).toBeGreaterThan(0);
    for (const s of [e.say, e.drill, e.why, e.who, e.effect]) { expect(s).toMatch(/\S/); expect(s).not.toMatch(HEALTH); }
    // Said out loud across a room, so short. The coach may not say a number that nobody measured, so none in here.
    expect(words(e.say)).toBeLessThanOrEqual(12);
    expect(words(e.drill)).toBeLessThanOrEqual(18);
    expect(e.say + e.drill).not.toMatch(/\d/);
    expect(e.why.length).toBeLessThanOrEqual(60);
    expect(e.why).not.toMatch(/^[A-Z]|[.!]$/);
    for (const s of e.skills) expect(SKILLS).toHaveProperty(s);
  });
  it('says so when it is older than 2022 or tiny', () => {
    for (const e of Object.values(EVIDENCE)) if (/^(three|five|eight|ten)\b/i.test(e.who)) expect([e.source, e.sure]).toEqual([e.source, 'weak']);
  });
  it('has something for every movement', () => { for (const e of EXERCISES) expect([e, evidenceFor(e).length > 0]).toEqual([e, true]); });
});

describe('finding a study', () => {
  it('fits the movement and the fault', () => {
    expect(evidenceFor('broadjump', 'armSwing').map((e) => e.id)).toEqual(['arms-far']);
    expect(evidenceFor('highjump', 'armSwing').map((e) => e.id)).toEqual(['arms-high']);
    expect(evidenceFor('highjump', 'headTilt')).toEqual([]);
    expect(studyOfFault('squat', 'shake')).toBeNull();
    expect(studyOfFault('broadjump', 'landAngle')).toEqual({ id: 'land-soft', why: EVIDENCE['land-soft'].why, year: 2023, link: EVIDENCE['land-soft'].link });
  });
  it('takes the one the planner named', () => {
    expect(studyFor('broadjump', 'angle')!.id).toBe('far-target');
    expect(studyFor('broadjump', 'angle', ['flat-angle'])!.id).toBe('flat-angle');
    // Our leg lesson talks about the legs, which is what these two studies found no help in, so they may not stand behind it.
    expect(['far-target', 'no-body-talk']).not.toContain(studyFor('broadjump', 'legs')?.id);
    expect(studyFor('squat', 'squatSteady')).toBeNull();
    // It found that slow is no better, so it may not be the reason for a slow lesson. The coach still knows it.
    expect([studyFor('squat', 'squatSlow'), studyOfFault('pushup', 'downMs')]).toEqual([null, null]);
    expect(evidenceIn('should I do my squats slowly?').map((e) => e.id)).toContain('tempo-free');
  });
  it('fits a question, and stays quiet about anything else', () => {
    expect(evidenceIn('how many days a week should I train my broad jump?').every((e) => e.about === 'practice')).toBe(true);
    expect(evidenceIn('should I swing my arms to jump higher?').map((e) => e.id)).toEqual(['arms-high']);
    expect(evidenceIn('how do I get better?', 'pushup').length).toBeGreaterThan(0);
    for (const q of ['what is your name?', 'tell me a joke', '']) expect(evidenceIn(q)).toEqual([]);
  });
  it('lets the coach say a number from a study, only that one, and only as a study', () => {
    const said = (say: string, ask = 'how do I jump further with a broad jump, how many weeks?') => answerFrom({ say, act: 'none', ready: null, move: null, jump: null, goal: null }, [{ who: 'player', text: ask }], {}, 'astra')?.say ?? '';
    expect(said('In one study, boys gained 21 cm in 8 weeks.')).toBe('In one study, boys gained 21 cm in 8 weeks.');
    for (const no of ['You will gain 21 cm in 8 weeks.', 'In one study, boys gained 34 cm.', 'You jumped 21 cm further.']) expect(said(no), no).toBe('');
    expect(said('In one study, boys gained 21 cm in 8 weeks.', 'my knee hurts, how many weeks of broad jumps?')).not.toMatch(/21/);
    expect(said('In one study, boys gained 21 cm in 8 weeks.', 'tell me a joke')).toBe('');
  });
  it('reaches the coach, but never after pain', () => {
    const ask = (...t: string[]) => question(t.map((text) => ({ who: 'player' as const, text })), {});
    expect(ask('should I swing my arms to jump higher?')).toContain(EVIDENCE['arms-high'].say);
    expect(ask('my knee hurts', 'how do I jump higher?')).not.toContain('Studies say');
  });
});

describe('studies in a path', () => {
  const RAW: RawPath = { player: 'regular', exercise: 'broadjump', skills: ['arms', 'legs', 'angle'], testReps: 3, title: 'Jump further', reps: 40, restSeconds: 5, evidence: ['far-jumps-train-far', 'made-up', 'constructor', 'push-deep', 'far-target', 'far-target'] };
  it('throws away ids that are not in the table or not about this movement', () => {
    const { path, fixes } = buildPath(RAW, 'add 10 cm to my broad jump', 'p', true, 'codex')!;
    expect(path.evidence).toEqual(['far-jumps-train-far', 'far-target']);
    expect(fixes).toEqual(expect.arrayContaining(['dropped study made-up', 'dropped study constructor', 'dropped study push-deep']));
    expect(path.why).toContain(EVIDENCE['far-jumps-train-far'].say);
    expect(path.lessons.every((l) => l.spec.repsPerSet <= 5 && l.spec.restSeconds === 30)).toBe(true);
    expect(path.lessons[0]!.study).toBeDefined();
  });
  it('keeps the studies out of a path for someone in pain', () => {
    const { path } = buildPath({ ...RAW, exercise: 'squat', skills: ['squatHigh', 'squatSlow'], evidence: ['squat-deep'] }, 'my shoulder hurts', 'p', true, 'codex')!;
    expect([path.evidence, path.lessons.some((l) => l.study), path.lessons[0]!.spec.repsPerSet, path.lessons[0]!.spec.restSeconds]).toEqual([undefined, false, 3, 60]);
  });
  it('gives a saved path its studies too', () => expect(savedPath('jump further').lessons.some((l) => l.study)).toBe(true));
});

describe('the broad jump table', () => {
  it.each(Object.entries(BROAD_TARGETS) as [string, BroadFact][])('%s has a study for every number, or says that there is none', (_, f) => {
    expect(f.note).not.toMatch(HEALTH);
    if (f.study) { expect(evidenceOf(f.study).movement).toContain('broadjump'); expect(f.sure).toBe(evidenceOf(f.study).sure); }
    else { expect([f.target, f.gainCm, f.sure]).toEqual([null, null, null]); expect(f.note).toMatch(/^No (study|best|target)/); }
  });
});
