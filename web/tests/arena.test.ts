import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEMOS, filmOf } from '../src/arena/demos';
import { gradeOne, say } from '../src/form/grade';
import { SKILLS } from '../src/form/skills';
import { J } from '../src/types';

const FEET = [J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
const BONES = [[J.leftHip, J.leftKnee], [J.rightHip, J.rightKnee], [J.leftKnee, J.leftAnkle], [J.rightKnee, J.rightAnkle], [J.leftShoulder, J.leftElbow], [J.rightShoulder, J.rightElbow], [J.leftElbow, J.leftWrist], [J.rightElbow, J.rightWrist]];

describe('demonstrations', () => {
  const log: string[] = [];
  it.each(SKILLS.filter((s) => s.id !== 'shot').map((s) => [s.id, s] as const))('%s is found and graded as good by the app itself', (id, skill) => {
    const d = DEMOS[id];
    expect(d, 'a demonstration').toBeDefined();
    const rounds = d.long > 5 ? 3 : 4, film = filmOf(d, rounds, !/^(Face|Stand at an angle)/.test(skill.setup)), found = skill.find(film, { height: 178 }), graded = found.map((a) => gradeOne(a, skill.stats.filter((s) => s.points > 0)));
    log.push(`${id}: ${found.length} found in ${rounds} rounds, ${graded.map((g) => g.score).join(' ')} | ${skill.stats.map((s) => { const v = found[Math.min(1, found.length - 1)]?.values[s.id]; return `${s.id} ${v == null ? '-' : say(v, s.unit)}`; }).join(', ')}`);
    writeFileSync('/tmp/demos-out.txt', log.join('\n'));
    expect(found.length).toBeGreaterThanOrEqual(1);
    for (const g of graded) expect(g.score, log.at(-1)).toBeGreaterThanOrEqual(95);
  });

  it.each(Object.entries(DEMOS))('%s keeps its bones, stays above the floor and runs round without a jump', (id, d) => {
    let last: number[] | null = null, lengths: number[] | null = null;
    for (let t = 0; t <= d.long; t += 1 / 120) {
      const { joints: p } = d.pose(t % d.long), long = BONES.map(([a, b]) => Math.hypot(...[0, 1, 2].map((k) => p[a * 3 + k] - p[b * 3 + k])));
      expect(p.every(Number.isFinite), `${id} at ${t}`).toBe(true);
      lengths ??= long;
      long.forEach((v, i) => expect(Math.abs(v - lengths![i]), `bone ${i} at ${t.toFixed(2)}`).toBeLessThan(0.02));
      for (const j of [...FEET, J.leftWrist, J.rightWrist, J.nose]) expect(p[j * 3 + 1], `joint ${j} at ${t.toFixed(2)}`).toBeGreaterThan(-0.03);
      if (last && t < d.long) for (let k = 0; k < 99; k++) expect(Math.abs(p[k] - last[k]), `joint ${Math.floor(k / 3)} at ${t.toFixed(3)}`).toBeLessThan(id === 'throw' ? 0.16 : 0.14);
      last = p;
    }
  });
});
