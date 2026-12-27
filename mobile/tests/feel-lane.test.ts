import { describe, expect, it } from 'vitest';
import { LEAD, Lane, type Line, RANK } from '../../mobile/src/feel/lane';

const MS: Record<string, number> = { one: 400, two: 400, three: 400, cue: 1200, cue2: 1200, last: 600, best: 1000, hundred: 700, go: 300 };

/** A clock that only moves when told, and a mouth that writes down what it said and when. */
function setup() {
  let t = 0;
  let jobs: { at: number; fn: () => void }[] = [];
  const said: [string, number][] = [];
  const music: [boolean, number][] = [];
  const cut: number[] = [];
  const lane = new Lane<string>({
    now: () => t,
    after(ms, fn) {
      const job = { at: t + ms, fn };
      jobs.push(job);
      return () => {
        jobs = jobs.filter((j) => j !== job);
      };
    },
    length: (c) => MS[c],
    load() {},
    play: (c) => said.push([c, t]),
    hush: () => cut.push(t),
    talking: (on) => music.push([on, t]),
  });
  const run = (to: number) => {
    for (;;) {
      const next = jobs.filter((j) => j.at <= to).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      jobs = jobs.filter((j) => j !== next);
      t = next.at;
      next.fn();
    }
    t = to;
  };
  return { lane, said, music, cut, run };
}
const number = (clip: string): Line<string> => ({ clip, rank: RANK.number, patience: 600 });
const cue = (clip = 'cue'): Line<string> => ({ clip, rank: RANK.cue, patience: 2500 });
const overlaps = (said: [string, number][]) => said.some(([c, at], i) => i + 1 < said.length && said[i + 1][1] < at + MS[c]);

describe('the coach speaks one line at a time', () => {
  it('says a number just after the hit', () => {
    const s = setup();
    s.lane.say(number('one'));
    s.run(5000);
    expect(s.said).toEqual([['one', LEAD]]);
  });

  it('lets a cue take the place of a number asked for in the same moment, in either order', () => {
    for (const order of [[number('two'), cue()], [cue(), number('two')]]) {
      const s = setup();
      order.forEach((l) => s.lane.say(l));
      s.run(5000);
      expect(s.said.map((x) => x[0])).toEqual(['cue']);
    }
  });

  it('drops a number that would come too late, and never talks over the cue', () => {
    const s = setup();
    s.lane.say(cue());
    s.run(300);
    s.lane.say(number('two'));
    s.run(5000);
    expect(s.said.map((x) => x[0])).toEqual(['cue']);
  });

  it('keeps one line waiting at most, the newest of equal weight', () => {
    const s = setup();
    s.lane.say(cue());
    s.run(200);
    s.lane.say(cue('cue2'));
    s.lane.say({ clip: 'best', rank: RANK.moment, patience: 5000 });
    s.lane.say(cue('cue2'));
    s.run(9000);
    expect(s.said.map((x) => x[0])).toEqual(['cue', 'best']);
    expect(overlaps(s.said)).toBe(false);
  });

  it('says a second part after the first, however long the first one is', () => {
    const s = setup();
    s.lane.say({ clip: 'hundred', rank: RANK.moment, patience: 200, then: { clip: 'best', rank: RANK.moment, patience: 1 } });
    s.run(9000);
    expect(s.said.map((x) => x[0])).toEqual(['hundred', 'best']);
    expect(overlaps(s.said)).toBe(false);
  });

  it('puts a countdown word on the beat, cutting off what was being said', () => {
    const s = setup();
    s.lane.say(cue());
    s.run(500);
    s.lane.cutIn({ clip: 'go', rank: RANK.moment, patience: 0 });
    s.run(9000);
    expect(s.said.at(-1)).toEqual(['go', 500]);
    expect(s.cut).toEqual([500]);
  });

  it('says nothing after stop, and gives the music back', () => {
    const s = setup();
    s.lane.say(cue());
    s.lane.stop();
    s.run(9000);
    expect(s.said).toEqual([]);
    expect(s.music.map((x) => x[0])).toEqual([true, false]);
  });

  it('lowers the music for words, not for counting, and gives it back once', () => {
    const s = setup();
    for (let i = 0; i < 5; i++) {
      s.lane.say(number('one'));
      s.run((i + 1) * 1500);
    }
    expect(s.music).toEqual([]);
    s.lane.say(cue());
    s.run(8000);
    s.lane.say(cue('cue2'));
    s.run(20000);
    expect(s.music.map((x) => x[0])).toEqual([true, false]);
    const [last, at] = s.said.at(-1)!;
    expect(s.music[1][1]).toBeGreaterThanOrEqual(at + MS[last]);
  });

  it('never overlaps in ten thousand random calls', () => {
    const s = setup();
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const clips = Object.keys(MS);
    let t = 0;
    for (let i = 0; i < 10000; i++) {
      s.run((t += Math.round(rnd() * 700)));
      const rank = 1 + Math.floor(rnd() * 4);
      s.lane.say({ clip: clips[Math.floor(rnd() * clips.length)], rank, patience: [600, 900, 2500, 5000][rank - 1] });
    }
    s.run(t + 20000);
    expect(s.said.length).toBeGreaterThan(1000);
    expect(overlaps(s.said)).toBe(false);
    expect(s.music.at(-1)![0]).toBe(false);
  });
});
