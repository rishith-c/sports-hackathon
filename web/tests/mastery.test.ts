import { describe, expect, it } from 'vitest';
import { COURSES } from '../src/form/courses';
import { gradeOne } from '../src/form/grade';
import { mastery } from '../src/form/mastery';
import { playersFor } from '../src/form/players';
import { SKILLS, skillOf } from '../src/form/skills';
import type { Attempt } from '../src/form/types';
import { currentLesson, newProgress, passOver, statusOf } from '../src/learn';

const original = (id: string) => COURSES[id].filter(l => !l.id.startsWith(id + '-mastery-'));

describe('follow-up drills', () => {
  for (const skill of SKILLS) it(`adds usable, measurable drills to ${skill.name}`, () => {
    const course = original(skill.id), before = structuredClone(course);
    const added = mastery(skill, course), path = [...course, ...added];
    expect(COURSES[skill.id]).toEqual(path);
    expect(added.length).toBeGreaterThanOrEqual(1);
    expect(added.length).toBeLessThanOrEqual(2);
    expect(course).toEqual(before);
    expect(mastery(skill, path)).toEqual([]);
    expect(mastery(skill, course)).toEqual(added);
    expect(new Set(path.map(l => l.id)).size).toBe(path.length);
    expect(new Set(path.map(l => l.title)).size).toBe(path.length);

    let progress = newProgress();
    for (const lesson of added) expect(statusOf(progress, lesson.id, path)).toBe('locked');
    for (const lesson of course) progress = passOver(progress, lesson.id);
    for (const lesson of added) {
      expect(currentLesson(progress, path)?.id).toBe(lesson.id);
      expect(statusOf(progress, lesson.id, path)).toBe('open');
      progress = passOver(progress, lesson.id);
      expect(lesson.skill).toBe(skill.id);
      expect(lesson.needs).toBe('camera');
      expect(lesson.attempts).toBe(course[0].attempts);
      expect(lesson.spec).toMatchObject({ title: lesson.title, goal: lesson.teaches, repsPerSet: lesson.attempts });
      expect(lesson.how.length).toBeGreaterThanOrEqual(2);
      expect(lesson.how.length).toBeLessThanOrEqual(3);
      if (playersFor(skill.id).length) expect(playersFor(skill.id).some(p => p.id === lesson.pro)).toBe(true);
      else expect(lesson.pro).toBeNull();

      expect(lesson.stats.reduce((total, s) => total + s.points, 0)).toBe(100);
      expect(lesson.xp).toBe(lesson.stats.length > 1 ? 40 : 20);
      const attempt: Attempt = { skill: skill.id, side: 'right', frames: [], moments: [], values: {} };
      for (const stat of lesson.stats) {
        const source = skill.stats.find(s => s.id === stat.id)!;
        expect(source.points).toBeGreaterThan(0);
        expect(source.from).not.toBe('airpods');
        expect(stat).toEqual({ ...source, points: stat.points });
        attempt.values[stat.id] = (stat.good[0] + stat.good[1]) / 2;
      }
      expect(gradeOne(attempt, lesson.stats).score).toBe(100);
      attempt.values[lesson.stats[0].id] = null;
      expect(gradeOne(attempt, lesson.stats).score).toBeNull();
    }
  });

  it('keeps existing lesson IDs when an earlier drill cannot be measured', () => {
    const skill = skillOf('shot')!, originalPath = original('shot');
    const [, finish] = mastery(skill, originalPath);
    const noElbow = { ...skill, stats: skill.stats.filter(s => s.id !== 'setElbow') };
    expect(mastery(noElbow, originalPath)).toEqual([finish]);
    expect(mastery(skill, [])).toEqual([]);
  });

  it('pairs the timing of three hand pushes with face direction, without grading a ball', () => {
    for (const skill of SKILLS.filter(s => s.group === 'Handles')) {
      const [control, rhythm] = mastery(skill, original(skill.id));
      expect(control.stats.map(s => s.id)).toEqual(['kneeBend', 'handTop']);
      expect(rhythm.stats.map(s => s.id)).toEqual(['faceDown', 'variation']);
      expect(rhythm.attempts).toBeGreaterThanOrEqual(3);
    }
  });
});
