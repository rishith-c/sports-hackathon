import { describe, expect, it } from 'vitest';
import type { GameState, Rep } from '../src/contract';
import { FAKE_REPS, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { assess, bestStreak, feedback, formatMetric, measurements, progress } from '../src/screens/stats';

import type { SkillInfo, Stat } from '../src/form/types';
import { bestAttempt, matchingSkills, measured, quantity, target, timeLabel } from '../src/screens/formStats';

const good = FAKE_REPS[0];
const unseen: Rep = { ...FAKE_REPS[4], downMs: null };
const playing: GameState = {
  phase: 'playing', set: 1, rep: 1, score: 100, streak: 1, form: 1, last: good, cue: null,
};

describe('rep feedback and streaks', () => {
  it('uses the rules of the chosen game, including equality at both thresholds', () => {
    expect(FAKE_REPS.map(r => assess(PUSHUP_GAME.rules, r).points)).toEqual([100, 50, 70, 80, 20]);
    expect(assess(SQUAT_GAME.rules, { ...good, lowAngle: 100, downMs: 1000 }).points).toBe(100);
    expect(bestStreak(PUSHUP_GAME, FAKE_REPS)).toBe(3);
    expect(bestStreak(SQUAT_GAME, [good, FAKE_REPS[2]])).toBe(2);
  });

  it('skips unseen reps without awarding a success or breaking a streak', () => {
    expect(bestStreak(PUSHUP_GAME, [good, unseen, good, unseen])).toBe(2);
    expect(bestStreak(PUSHUP_GAME, [unseen])).toBe(0);
    expect(bestStreak(PUSHUP_GAME, [])).toBe(0);
    expect(bestStreak(PUSHUP_GAME, [good, good, FAKE_REPS[1], good])).toBe(2);
    expect(assess(PUSHUP_GAME.rules, { ...unseen, lowAngle: 121 }).outcome).toBe('retry');
  });

  it('uses one cue, respecting the engine and clearing stale feedback for the next set', () => {
    expect(feedback(PUSHUP_GAME, playing).tone).toBe('good');
    expect(feedback(PUSHUP_GAME, { ...playing, last: FAKE_REPS[1] }).text).toBe('Go lower');
    expect(feedback(PUSHUP_GAME, { ...playing, last: FAKE_REPS[1], cue: 'Try this' }).text).toBe('Try this');
    expect(feedback(PUSHUP_GAME, { ...playing, last: unseen }).tone).toBe('unseen');
    expect(feedback(PUSHUP_GAME, { ...playing, set: 2, rep: 0 }).tone).toBe('ready');
    expect(feedback(PUSHUP_GAME, { ...playing, phase: 'rest' }).detail).toContain('30 seconds');
    expect(feedback(PUSHUP_GAME, { ...playing, phase: 'ready' }).detail).toBe(PUSHUP_GAME.why);
  });
});

describe('game progress', () => {
  it('keeps set progress during rest and when the rep counter resets', () => {
    expect(progress(PUSHUP_GAME, { phase: 'ready', set: 1, rep: 0 }).fraction).toBe(0);
    expect(progress(PUSHUP_GAME, { phase: 'rest', set: 1, rep: 5 }).fraction).toBe(0.5);
    expect(progress(PUSHUP_GAME, { phase: 'playing', set: 2, rep: 0 }).fraction).toBe(0.5);
    expect(progress(SQUAT_GAME, { phase: 'playing', set: 2, rep: 3 }).fraction).toBe(0.75);
    expect(progress(SQUAT_GAME, { phase: 'done', set: 2, rep: 6 }).fraction).toBe(1);
    expect(progress(PUSHUP_GAME, { phase: 'playing', set: 3, rep: 9 }).fraction).toBe(1);
  });
});

describe('measured results', () => {
  it('uses only observed values, counts misses and shows the corresponding target', () => {
    const rows = measurements(PUSHUP_GAME, FAKE_REPS);
    expect(rows[0]).toMatchObject({ name: 'Elbow angle', average: '96.3°', target: '95° or less', missed: 1 });
    expect(rows[1]).toMatchObject({ average: '11.3°', missed: 1 });
    expect(rows[2]).toMatchObject({ average: '0.96 s', target: '0.9 s or more', missed: 0 });
    expect(measurements(PUSHUP_GAME, [unseen]).every(r => r.average === 'Not seen')).toBe(true);
    expect(measurements(PUSHUP_GAME, [])[0].average).toBe('Not seen');
  });

  it('shows game metrics in rule order, with no push-up hip angle for squats', () => {
    expect(measurements(SQUAT_GAME, FAKE_REPS).map(r => r.name)).toEqual(['Knee angle', 'Time down']);
    const extra = { ...PUSHUP_GAME.rules[0], is: 'atLeast' as const, value: 80 };
    const rows = measurements({ ...PUSHUP_GAME, rules: [...PUSHUP_GAME.rules, extra] }, [good]);
    expect(rows).toHaveLength(3);
    expect(rows[0].target).toBe('95° or less · 80° or more');
  });

  it('distinguishes zero from missed readings and keeps time and acceleration units', () => {
    expect(formatMetric('lowAngle', null)).toBe('Not seen');
    expect(formatMetric('headTilt', 0)).toBe('0°');
    expect(formatMetric('upMs', 800)).toBe('0.8 s');
    expect(formatMetric('downMs', 420)).toBe('0.42 s');
    expect(formatMetric('shake', 0.04)).toBe('0.04 g');
  });
});

import { BROAD_GAME, FAKE_JUMPS, HIGH_GAME } from '../src/fixtures';
import { finishLesson, LESSONS, newProgress, UNITS } from '../src/learn';
import { pathData, rewards } from '../src/screens/learning';
import { sampleMove } from '../src/screens/sample';
import { bestJump, detailMetrics, lastJump, repKey } from '../src/screens/stats';

describe('learning screens', () => {
  const now = new Date(2026, 11, 27, 12);
  it('uses the supplied order, lets optional lessons be skipped and keeps future lessons locked', () => {
    const [first, extra, next] = LESSONS;
    const units = [{ ...UNITS[0], lessons: [first, { ...extra, optional: true }, next] }];
    const start = pathData(units, newProgress(), now);
    expect(start.path[0].steps.map(s => s.status)).toEqual(['open', 'locked', 'locked']);
    const p = newProgress();
    p.lessons[first.id] = { stars: 2, best: 230, xp: 10, times: 1, lastDay: null };
    const middle = pathData(units, p, now);
    expect(middle.current?.id).toBe(next.id);
    expect(middle.path[0].steps.map(s => s.status)).toEqual(['done', 'open', 'open']);
    expect(middle.stars).toBe(2);
    p.lessons[next.id] = p.lessons[first.id];
    expect(pathData(units, p, now).current).toBeNull();
  });

  it('does not turn a missed game into a bad form score or invent XP', () => {
    const item = LESSONS[0];
    const missed = finishLesson(newProgress(), item, { ...playing, phase: 'done' }, [], now);
    expect(rewards(item.spec, [], missed.earned)).toMatchObject({ measured: false, best: null, quality: null, xp: 0 });
    expect(rewards(PUSHUP_GAME, [good])).toMatchObject({ measured: true, quality: 100, xp: null });
    expect(rewards(PUSHUP_GAME, [{ ...good, lowAngle: 170, downMs: 5, lineOff: 90 }]).quality).toBe(0);
  });

  it('keeps jump distance separate from height and ignores missing data', () => {
    expect(bestJump(BROAD_GAME.exercise, FAKE_JUMPS)).toBeNull();
    expect(bestJump(HIGH_GAME.exercise, FAKE_JUMPS)).toBe(38);
    expect(bestJump('broadjump', [...FAKE_JUMPS, { ...good, distanceCm: 164 }])).toBe(164);
    expect(lastJump('highjump', { ...playing, last: FAKE_JUMPS[1] })).toBe(31);
    expect(lastJump('highjump', { ...playing, last: FAKE_JUMPS[1], rep: 0 })).toBeNull();
    expect(formatMetric('heightCm', undefined)).toBe('Not seen');
    expect(formatMetric('flightMs', 557)).toBe('0.56 s');
    expect(detailMetrics(PUSHUP_GAME, [good])).not.toContain('heightCm');
    expect(detailMetrics(BROAD_GAME, FAKE_JUMPS)).toContain('distanceCm');
    expect(repKey(playing)).not.toBe(repKey({ ...playing, set: 2 }));
  });

  it('shows a flight and a landing for both sample jumps', () => {
    for (const exercise of ['highjump', 'broadjump'] as const) {
      const air = sampleMove(exercise, 1158);
      expect(air.footHeight).toBeCloseTo(.38, 2);
      expect(air.joints.every(Number.isFinite)).toBe(true);
      expect(sampleMove(exercise, 1800).footHeight).toBe(0);
    }
  });
});


describe('Somatic review controls', () => {
  const angle: Stat = {
    id: 'knee', label: 'Knee', unit: '°', good: [90, 132], points: 100,
    low: { title: 'Low', cue: 'Less', how: [] }, high: { title: 'High', cue: 'More', how: [] },
  };
  it('uses the same first highest measured attempt as the court, even for a zero', () => {
    const which = (...scores: (number | null)[]) => bestAttempt(scores.map(score => ({score})));
    expect(which()).toBe(-1);
    expect(which(null, null)).toBe(0);
    expect(which(null, 0, null)).toBe(1);
    expect(which(10, 94, null, 94)).toBe(1);
  });
  it('keeps missing values distinct from zero and hides ungraded thresholds', () => {
    for (const x of [null, undefined, NaN, Infinity]) expect(measured(x,angle)).toBe('Not seen');
    expect(measured(0,angle)).toBe('0°');
    expect(measured(.91,{...angle,unit:'s'})).toBe('0.9 s');
    expect(target(angle)).toBe('90° to 132°');
    expect(target({...angle,low:undefined})).toBe('132° or less');
    expect(target({...angle,high:undefined})).toBe('90° or more');
    expect(target({...angle,low:undefined,high:undefined,points:0})).toBe('—');
  });
  it('labels actual attempts and elapsed time', () => {
    const skill: Pick<SkillInfo,'noun'> = {noun:['jump','jumps']};
    expect(quantity(1,skill)).toBe('1 jump');
    expect(quantity(2,skill)).toBe('2 jumps');
    expect(quantity(0,{noun:['shot','shots']})).toBe('0 shots');
    expect(timeLabel(0)).toBe('0:00');
    expect(timeLabel(9.9)).toBe('0:09');
    expect(timeLabel(60)).toBe('1:00');
  });
  it('matches names, plurals, groups and IDs, keeping the supplied order', () => {
    const list: SkillInfo[] = [
      {id:'pushup', name:'Push-up', group:'Strength', noun:['rep','reps'], setup:'', done:0,total:4,best:null},
      {id:'pullup', name:'Pull-up', group:'Strength', noun:['rep','reps'], setup:'', done:0,total:4,best:null},
      {id:'highjump', name:'Vertical jump', group:'Jumps', noun:['jump','jumps'],setup:'', done:0,total:5,best:null},
    ];
    for (const term of ['push ups', 'Push-up', 'PUSHUPS', 'improve my push-ups']) expect(matchingSkills(list,term)).toEqual([list[0]]);
    expect(matchingSkills(list,'strength')).toEqual(list.slice(0,2));
    expect(matchingSkills(list,'high jump')).toEqual([list[2]]);
    expect(matchingSkills(list,'unlisted')).toEqual([]);
    expect(matchingSkills(list,'')).toEqual(list);
  });
});

import { coaching, teacherKey, referenceValue, type Comparison } from '../src/screens/compare';
import { demoTrack } from '../src/arena/tracks';
import { skillOf } from '../src/form/skills';
import { gradeOne } from '../src/form/grade';
import type { Attempt } from '../src/form/types';

describe('side-by-side lesson replay', () => {
  const coach: Comparison = { key: 'demo', label: '3D coach', beside: 'demo', column: 'Coach', demoSkill: 'pushup' };
  const alone: Comparison = { key:'', label:'Just me', beside:null };
  const shot: Comparison = { key: 'steph', label:'Steph', beside:'steph', column:'Steph' };
  const skill = skillOf('pushup')!;
  const attempt: Attempt = { skill: 'pushup', side:'left', frames:[], values:{ range:145, line:4, tempo:1.2 },
    moments:[{label:'Lowest',t:612}] };
  it('keeps a coach beside the player, including after changing sports', () => {
    expect(teacherKey([alone,coach],null,'steph')).toBe('demo');
    expect(teacherKey([alone,coach,shot],null,'steph')).toBe('steph');
    expect(teacherKey([alone,coach,shot],null,null)).toBe('steph');
  });
  it('reads the displayed coach movement and explains a visible match and miss', () => {
    demoTrack('pushup',skill);
    const depth = skill.stats.find(s => s.id === 'range')!;
    expect(referenceValue(depth, coach)).toBeGreaterThan(70);
    expect(referenceValue(depth, coach)).toBeLessThan(100);
    const result = coaching(gradeOne(attempt,skill.stats),coach);
    expect(result.mark?.t).toBe(612);
    expect(result.right).toContain('Coach');
    expect(result.difference).toContain('145°');
    expect(result.pairCard).toMatchObject({you:'145°',teacher:'Coach'});
    expect(result.pairCard?.example).toMatch(/^\d+°$/);
    expect(result.cue).toBeTruthy();
    expect(referenceValue(depth,shot)).toBeNull();
  });
  it('does not turn missing joints into a match or a correction', () => {
    const g = gradeOne({...attempt, values:{}},skill.stats);
    expect(coaching(g,coach)).toMatchObject({right:null, difference:null, pairCard:null});
    expect(coaching(g,coach).cue).toBeFalsy();
  });
});

it('compares the selected shot model and pauses on the arm correction, not the earlier dip', () => {
  const release = skillOf('shot')!.stats.find(s => s.id === 'releaseElbow')!;
  const demo: Comparison = { key:'steph', label:'Steph', column:'Steph', beside:'steph', demoSkill:'shot' };
  const a: Attempt = { skill:'shot', frames:[], side:'right', values:{ releaseElbow:122 },
    moments:[{label:'Dip',t:300},{label:'Release',t:810}] };
  const result = coaching(gradeOne(a,[release]),demo);
  expect(result.mark?.t).toBe(810);
  expect(result.difference).toContain('Steph');
  expect(referenceValue(release,demo)).toBeGreaterThan(140);
  expect(referenceValue(release,{...demo,beside:'unknown'})).toBeNull();
});
