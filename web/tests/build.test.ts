import { writeFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { DEMOS, filmOf } from '../src/arena/demos';
import { DRILLS } from '../src/form/build/drills';
import { gradeOne, say } from '../src/form/grade';

describe('the movements of built paths', () => {
  const log: string[] = [];
  it.each(DRILLS.map((s) => [s.id, s] as const))('%s is found and graded as good by the app itself', (id, skill) => {
    const d = DEMOS[id];
    expect(d, 'a demonstration').toBeDefined();
    expect(skill.stats.reduce((sum, s) => sum + s.points, 0)).toBe(100);
    const rounds = d.long > 5 ? 3 : 4, film = filmOf(d, rounds, !/^Face/.test(skill.setup)), found = skill.find(film), graded = found.map((a) => gradeOne(a, skill.stats.filter((s) => s.points > 0)));
    log.push(`${id}: ${found.length} in ${rounds}, ${graded.map((g) => g.score).join(' ')} | ${skill.stats.map((s) => { const v = found[Math.min(1, found.length - 1)]?.values[s.id]; return `${s.id} ${v == null ? '-' : say(v, s.unit)} [${s.good}]`; }).join(', ')}`);
    writeFileSync('/tmp/w/drills-out.txt', log.join('\n'));
    expect(found.length, log.at(-1)).toBeGreaterThanOrEqual(1);
    for (const g of graded) expect(g.score, log.at(-1)).toBeGreaterThanOrEqual(95);
  });
});

vi.mock('../src/form/door.css', () => ({}));
const { aboutPath, buildPath, pathId, realOf } = await import('../src/form/build');
const { GENTLE, TOPICS } = await import('../src/form/build/topics');
const { COURSES } = await import('../src/form/courses');
const { skillOf } = await import('../src/form/skills');
const { FormSession } = await import('../src/form/session');
const { formDoor } = await import('../src/form/door');

describe('lessons for any goal', () => {
  it('every step of every topic is a real movement and a real check', () => {
    for (const topic of [...TOPICS, GENTLE]) {
      expect(topic.steps.length, topic.title).toBeGreaterThanOrEqual(5); expect(topic.steps.length, topic.title).toBeLessThanOrEqual(8);
      for (const step of topic.steps) {
        const [move, only] = step.split('|')[0].split('.'), skill = skillOf(move);
        expect(skill, step).not.toBeNull();
        for (const id of only?.split('+') ?? []) expect(skill!.stats.filter((s) => s.points > 0).map((s) => s.id), step).toContain(id);
      }
    }
  });
  it.each([
    ['qb throw', 'Quarterback'], ['QB form', 'Quarterback'], ['throw a football further', 'Quarterback'], ['catching form', 'Catching'], ['wide receiver', 'Catching'], ['handling', 'Handles'], ['ball handling', 'Handles'],
    ['pullups', 'Pull-ups'], ['my first pull-up', 'Pull-ups'], ['pull up form', 'Pull-ups'], ['golf swing', 'Golf swing'], ['soccer penalty', 'Soccer'], ['goalie saves', 'Goalkeeper'], ['volleyball serve', 'Volleyball'], ['tennis serve', 'Racket swing'],
    ['bowling', 'Underhand'], ['softball pitching', 'Underhand'], ['baseball pitching', 'Pitching and throwing'], ['hit a home run', 'Batting'], ['ground balls', 'Fielding'], ['hockey slap shot', 'Stick and ball'], ['shot put', 'Throwing far'],
    ['karate', 'Kicks and punches'], ['yoga', 'Balance and yoga'], ['touch my toes', 'Loose and long'], ['ballet', 'Dance'], ['swim faster', 'Swimming, on land'], ['archery', 'Archery'], ['skateboarding', 'Boards and blades'], ['run faster', 'Running form'],
    ['six pack', 'Strong middle'], ['bigger arms', 'Arms and shoulders'], ['handstand', 'Handstand and tumbling'], ['layups', 'Layup'], ['basketball defense', 'Defence'], ['rebounding', 'Rebounds'], ['lose weight', 'Get fit'], ['get stronger', 'Get strong'], ['rock climbing', 'Climbing'], ['fencing', 'Fencing'],
  ])('%s gets the lessons for %s', (goal, title) => { expect(buildPath(goal)).toMatchObject({ title, known: true }); });
  it('says so when there is nothing made for the goal, and never breaks on odd words', () => {
    for (const goal of ['', '   ', 'asdf', 'play the piano', '#$%&', 'go:go:x#3', '<img src=x onerror=alert(1)>', 'ゴルフ', 'a'.repeat(900), "dad's quidditch", '__proto__', 'constructor']) {
      const p = buildPath(goal);
      expect(p.lessons.length, goal).toBeGreaterThanOrEqual(5); expect(new Set(p.lessons.map((l) => l.id)).size).toBe(p.lessons.length); expect(p.title).not.toMatch(/[<>]/);
      for (const l of p.lessons) { expect(l.stats.reduce((n, s) => n + s.points, 0), l.title).toBe(100); expect(l.how.length, `${goal}: ${l.title}`).toBeGreaterThan(0); }
    }
    expect(buildPath('play the piano')).toMatchObject({ known: false }); expect(buildPath('play the piano').why).toContain('no lessons made just for');
    expect(buildPath('sumo squats for cornhole').known).toBe(true);
  });
  it('is gentle and has no jumps when something hurts or for older players', () => {
    for (const goal of ['qb throw but my shoulder hurts', 'I am 80 and want to move better', 'my knee hurts when I run']) {
      const p = buildPath(goal); expect(p.title).toBe('Gentle start'); expect(p.why).toContain('doctor');
      expect(p.lessons.map((l) => realOf(l.skill)).filter((id) => /jump|kick|run|climber|punch/.test(id))).toEqual([]);
    }
  });
  it('plays from the first to the last lesson: every lesson opens the next one, and back stays on the path', () => {
    const goal = 'qb throw', session = new FormSession({ save: () => true, tools: { open: async () => { throw new Error('no camera'); }, read: async () => ({ frames: [], film: null }) }, skill: pathId(goal) });
    const path = buildPath(goal).lessons, home = session.state;
    expect(home.phase === 'home' && home.path.map((p) => p.status)).toEqual(['open', ...path.slice(1).map(() => 'locked')]);
    expect(home.skill).toMatchObject({ name: 'Quarterback', total: path.length, done: 0 }); expect(aboutPath(home.skill.id)).toContain('not the ball');
    session.choose(path[0].id);
    for (const [i, l] of path.entries()) {
      const at = session.state; if (at.phase !== 'lesson') throw new Error(`lesson ${i + 1} is not open: ${at.phase}`);
      expect(at.lesson.title).toBe(l.title); expect(at.skill.name).toBe('Quarterback');
      const real = realOf(l.skill), demo = DEMOS[real]; session.grade(filmOf(demo, Math.max(5, Math.ceil(16 / demo.long)), !/^Face/.test(skillOf(real)!.setup)), null);
      const r = session.state; if (r.phase !== 'result') throw new Error('no result');
      expect(r.score, `${l.title} ${JSON.stringify(r.rows.map((x) => [x.stat.id, x.you]))}`).toBeGreaterThanOrEqual(60); expect(r.earned.stars).toBeGreaterThan(0); expect(r.next?.id ?? null).toBe(path[i + 1]?.id ?? null);
      session.next();
    }
    expect(session.state.phase).toBe('home'); expect(session.state.skill).toMatchObject({ name: 'Quarterback', done: path.length });
    session.choose(path[2].id); session.back(); expect(session.state).toMatchObject({ phase: 'home', skill: { name: 'Quarterback' } });
    session.check(false); expect(session.state).toMatchObject({ phase: 'lesson', lesson: { title: 'Grade my quarterback' } });
  });
  it('the goal box opens them', () => {
    for (const goal of ['qb throw', 'catching', 'pullups', 'golf swing', 'handling', 'soccer penalty', 'yoga', 'play the piano']) expect(formDoor(goal), goal).toBe(`app.html?skill=${encodeURIComponent('go:' + goal)}`);
    for (const goal of ['Push-ups', 'Squats', 'Boxing', 'Jump further', 'my knee hurts', '']) expect(formDoor(goal), goal).toBeNull();
    expect(new URL(formDoor('50% better & faster #1')!, 'https://x.y/').searchParams.get('skill')).toBe('go:50% better & faster #1');
  });
  it('no lesson of one path changes the courses that are always there', () => { expect(COURSES.throw[0].id).toBe('throw-1'); expect(Object.keys(COURSES).filter((k) => k.startsWith('go:')).length).toBeGreaterThan(5); });
});
