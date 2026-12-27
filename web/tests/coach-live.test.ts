import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Athlete, KEY, squat, type Pose } from '../../mobile/src/flow/athlete';
import { LiveCoach, SENTENCES, type Lesson, type Spoken } from '../src/coach-live';
import type { JumpClip, Rep, Rule } from '../src/contract';
import { BROAD_GAME, HIGH_GAME, PUSHUP_GAME, SQUAT_GAME } from '../src/fixtures';
import { STUDIO } from '../src/feel/studio-clips';
import { JumpWatcher } from '../src/jump';
import { MOVES, MoveCounter } from '../src/moves';
import type { PoseFrame } from '../src/types';
import { dice } from './flow-noise';
import { webFilm } from './web-camera';

/** From the picture to the tracked frame. The page takes about this long on this Mac. */
const TRACKER_MS = 60;
const WEB = { fps: 30, jitter: 0.02, drop: 0.03, strict: true };

const HEARD = new Set<string>();
interface Run { said: Spoken[]; print(name: string, moments?: [number, string][]): void }

/** Plays frames through the coach as the page would: framing, ready, and a jump or a repetition when the game measures one. */
function run(frames: PoseFrame[], lesson: Lesson, o: { readyAt?: number; height?: number } = {}): Run & { clips: JumpClip[]; reps: Rep[]; said: Spoken[] } {
  const said: Spoken[] = [], coach = new LiveCoach((l) => { said.push(l); if (l.text) HEARD.add(l.text); }), clips: JumpClip[] = [], reps: Rep[] = [];
  coach.begin(lesson);
  const jumping = lesson.exercise === 'broadjump' || lesson.exercise === 'highjump';
  const watcher = jumping ? new JumpWatcher({ exercise: lesson.exercise as 'broadjump', bodyHeightCm: o.height ?? 178 }) : null, counter = jumping ? null : new MoveCounter(MOVES[lesson.exercise as 'squat']);
  const start = frames[0].t, readyAt = o.readyAt ?? 1000;
  let ready = false;
  frames.forEach((f) => {
    const now = f.t + TRACKER_MS;
    if (!ready && f.t - start >= readyAt) { ready = true; coach.phase('ready'); watcher?.begin(f.t); }
    coach.frame(f, now);
    const clip = watcher?.push(f), rep = ready ? counter?.push(f) : null;
    if (clip) { clips.push(clip); coach.phase('replay'); coach.jump(clip); }
    else if (clips.length && f.t > clips[clips.length - 1].land + 4500) coach.phase('ready');
    if (rep) { reps.push(rep); coach.rep(rep); }
  });
  return {
    said, clips, reps,
    print(name, moments = []) {
      const rows: [number, string][] = [...moments.map(([t, s]) => [t, `body   ${s}`] as [number, string]), ...said.map((l) => [l.at, `COACH  ${l.text ? `"${l.text}"` : '(quiet)'}   ${Math.round(l.at - l.seen)} ms after: ${l.why}`] as [number, string])];
      if (process.env.SHOW) appendFileSync(process.env.SHOW, [`== ${name}`, ...rows.sort((a, b) => a[0] - b[0]).map(([t, s]) => `${((t - start) / 1000).toFixed(2).padStart(6)} s  ${s}`)].join('\n') + '\n\n');
    },
  };
}
/** A broad jump that meets every rule. */
const BROAD_GOOD = { ...BROAD_GAME.rules.reduce((all, x) => ({ ...all, [x.metric]: x.value + (x.is === 'atMost' ? -5 : 5) }), {}) } as Rep;
const words = (r: Run) => r.said.filter((l) => l.text).map((l) => l.text);
const during = (r: Run, from: number, to: number) => r.said.filter((l) => l.text && l.at > from && l.at < to).map((l) => l.text);

/** Arms swung this far behind the back, on any pose. */
function armsBack(p: Pose, deg: number): Pose {
  const lean = Math.atan2(p.shoulder[0] - p.hip[0], p.shoulder[1] - p.hip[1]), a = -(deg * Math.PI) / 180 - lean;
  const elbow: [number, number] = [p.shoulder[0] + 0.29 * Math.sin(a), p.shoulder[1] - 0.29 * Math.cos(a)];
  return { ...p, elbow, wrist: [elbow[0] + 0.26 * Math.sin(a), elbow[1] - 0.26 * Math.cos(a)] };
}

describe('before a jump', () => {
  it('builds up in time with a player who follows the coach', () => {
    const a = new Athlete('highjump', 0, KEY.stand), m: [number, string][] = [], note = (s: string) => m.push([a.end, s]);
    a.to(null, 2600); note('swings the arms back');
    a.to(armsBack(KEY.stand, 55), 500).to(null, 700); note('goes down a little');
    a.to(armsBack(squat(140), 58), 500); note('stops too high'); a.to(null, 700); note('goes lower');
    a.to(armsBack(squat(98), 60), 700); note('is deep'); a.to(null, 500);
    const r = run(webFilm(a, a.end, WEB, dice(3)), { exercise: 'highjump', rules: HIGH_GAME.rules });
    r.print('a player who follows the coach', m);
    expect(words(r).slice(1)).toEqual(['Arms back', 'Lower', 'A little lower', 'Good, now go']);
    // Every word answers something the body did, and soon.
    for (const l of r.said.slice(2)) expect(l.at - l.seen).toBeLessThan(500);
  });

  it('leaves a jumper with their own rhythm alone, and is silent from the dip to the number', () => {
    for (const exercise of ['highjump', 'broadjump'] as const) for (let seed = 1; seed <= 12; seed++) {
      const a = new Athlete(exercise, 0, KEY.stand);
      // Told apart from the invitation, which comes half a second after the player stands still.
      for (let i = 0; i < 3; i++) a.to(null, 4300).jump(seed % 2 ? { arms: 20 } : {}).to(null, 3700);
      const r = run(webFilm(a, a.end, { ...WEB, far: 9 }, dice(seed)), { exercise, rules: (exercise === 'highjump' ? HIGH_GAME : BROAD_GAME).rules });
      if (seed < 5) r.print(`${exercise}${seed % 2 ? ', arms too short' : ''}`, a.jumps.flatMap((j) => [[j.start, 'starts the dip'], [j.bottom, 'lowest'], [j.takeoff, 'leaves the floor'], [j.landed, 'lands']] as [number, string][]));
      for (const j of a.jumps) expect(during(r, j.start + 130, j.landed + 300), `${exercise} ${seed}`).toEqual([]);
      expect(r.clips.length).toBe(3);
      for (const c of r.clips) {
        const cm = Math.round((exercise === 'highjump' ? c.rep.heightCm : c.rep.distanceCm) ?? 0);
        expect(words(r).filter((w) => w.startsWith(`${cm}.`)).length).toBeGreaterThan(0);
      }
      // The same words never twice in a row.
      const after = words(r).filter((w) => /^\d/.test(w)).map((w) => w.replace(/^\d+\. (Give or take \d+\. )?/, ''));
      expect(new Set(after).size).toBe(after.length);
    }
  }, 120_000);

  it('gets the player into place, one thing at a time, and says it once they are', () => {
    // Two metres away the feet are cut off. Then the player walks back.
    const a = new Athlete('highjump', 0, KEY.stand).to(null, 12000), near = webFilm(a, 3000, { ...WEB, far: 1.4 }, dice(6)), far = webFilm(a, a.end, WEB, dice(8)).filter((f) => f.t > 3400);
    const r = run([...near, ...far], { exercise: 'highjump', rules: HIGH_GAME.rules }, { readyAt: 20000 });
    r.print('too close, then in place', [[far[0].t, 'all of the body is in the picture']]);
    expect(words(r)).toEqual(['Step back a little', 'I see all of you. Hold still']);
  });

  it('never tells a jumper who waits in the dip to stand up or to come closer, but does tell someone on the floor', () => {
    const STAND = ['Stand up tall', 'Stand up straight'], FAR = ['Come a little closer', 'One step closer'];
    const sit = { ...KEY.kneel, ankle: [-0.1, 0.09], knee: [-0.42, 0.4], hip: [-0.75, 0.12], toe: [0.1, 0.06] } as Pose;
    for (const [pose, far, wants] of [[squat(84), 3.5, []], [squat(70), 4.3, []], [KEY.kneel, 3, STAND], [sit, 3, STAND]] as [Pose, number, string[]][]) {
      const a = new Athlete('highjump', 0, KEY.stand).to(null, 1500).to(pose, 600).to(null, 6000);
      const said = words(run(webFilm(a, a.end, { ...WEB, far }, dice(5)), { exercise: 'highjump', rules: HIGH_GAME.rules }, { readyAt: 20000 })).flatMap((w) => w.split('. '));
      expect(said.filter((w) => FAR.includes(w))).toEqual([]);
      expect(said.some((w) => STAND.includes(w))).toBe(wants.length > 0);
    }
  });

  it('never calls a change smaller than the measuring error better or worse, and tells the error once', () => {
    const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); }), rep = { ...BROAD_GOOD };
    coach.begin({ exercise: 'broadjump', rules: BROAD_GAME.rules });
    for (const cm of [180, 185, 176, 195, 181, 193]) coach.jump({ exercise: 'broadjump', rep: { ...rep, distanceCm: cm }, distanceErrorCm: 7 });
    if (process.env.SHOW) appendFileSync(process.env.SHOW, `== distances that can be 7 cm off\n${said.join('\n')}\n\n`);
    expect(said[0]).toBe('180. Give or take 7. One to beat. All on target');
    expect(said[1]).toMatch(/^185\. About the same as last time\./);
    expect(said[2]).toMatch(/^176\. 9 less than last time\./);
    expect(said[3]).toMatch(/^195\. Your best, by 10\./);
    expect(said.filter((l) => l.includes('Give or take'))).toHaveLength(1);
    said.forEach((l, i) => i && expect(l.split('. ').slice(1).some((x) => said[i - 1].split('. ').includes(x))).toBe(false));
  });

  it('praises what got better, when it was measured', () => {
    const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); });
    coach.begin({ exercise: 'broadjump', rules: BROAD_GAME.rules });
    coach.jump({ exercise: 'broadjump', rep: { ...BROAD_GOOD, distanceCm: 180, landAngle: 150, armSwing: 20 } });
    coach.jump({ exercise: 'broadjump', rep: { ...BROAD_GOOD, distanceCm: 181, armSwing: 60 } });
    coach.jump({ exercise: 'broadjump', rep: { ...BROAD_GOOD, distanceCm: 182, landAngle: null, armSwing: 20 } });
    expect(said.slice(0, 2)).toEqual(['180. One to beat. Land softer, bend your knees', '181. Softer landing']);
    // The landing was not seen in the third one, and the camera is not sure enough of an arm swing: nothing about either, and no praise for the whole.
    expect(said[2]).not.toMatch(/arm|land|target/i);
  });

  it('begins with the name of the lesson, ends with the next one, and waits with that until the last jump is talked about', () => {
    const said: string[] = [], busy = { voice: false }, coach = new LiveCoach((l) => { if (busy.voice) return 0; if (l.text) { said.push(l.text); HEARD.add(l.text); } return 1000; });
    const from = (t: number, ms: number) => { for (let i = 0; i < ms; i += 100) coach.tick(t + i); return t + ms; };
    coach.begin({ exercise: 'broadjump', rules: [], title: 'Best jump' });
    let t = from(0, 2000);
    coach.phase('replay'); coach.jump({ exercise: 'broadjump', rep: { ...BROAD_GOOD } });
    const jump = said.length;
    coach.phase('done', 'Next: Load your legs');
    expect(said).toHaveLength(jump);
    busy.voice = true; t = from(t, 5000);
    busy.voice = false; t = from(t, 3000);
    expect([said[0], ...said.slice(jump)]).toEqual(['Here we go. Best jump', "That's the lesson. Good work. Next up. Load your legs"]);
    // He just heard the name, so it does not come twice.
    coach.begin({ exercise: 'broadjump', rules: [], title: 'Load your legs' });
    coach.phase('done', 'Once more: Load your legs');
    from(t, 3000);
    expect(said.slice(jump + 1)).toEqual(["Done. Good work. Let's go again"]);
  });

  it('says nothing about a dip to someone who has not stood still in place yet, or who walks', () => {
    const low = /ower|deep|Arms|Swing|go$/, dips = (far: number | ((t: number) => number), still: number) => {
      const a = new Athlete('highjump', 0, KEY.stand).to(null, still).to(squat(128), 900).to(null, 2500);
      return words(run(webFilm(a, a.end, { ...WEB, far }, dice(4)), { exercise: 'highjump', rules: HIGH_GAME.rules }, { readyAt: 100 })).filter((w) => low.test(w));
    };
    expect(dips(3.5, 200)).toEqual([]);
    expect(dips(3.5, 2500)).toContain('Lower');
  });

  it('says so when nobody is there, and does not nag', () => {
    const said: string[] = [], coach = new LiveCoach((l) => { said.push(l.text); }), a = new Athlete('highjump', 0, KEY.stand).to(null, 2000);
    coach.begin({ exercise: 'highjump', rules: [] });
    for (const f of webFilm(a, a.end, WEB, dice(7))) coach.frame(f, f.t);
    for (let t = 2000; t < 32000; t += 100) coach.tick(t);
    expect(said.slice(1)).toEqual(["I can't see you. Move back a little", 'Step into the picture', "I can't see you. Move back a little"]);
  });
});

/** Films of real people that this Mac tracked with the page's own tracker. They are not in the repo, so this runs only where they are. */
const FILMS = '/private/tmp/claude-501/s/381978212814/scratchpad/tracker/out';
describe.runIf(existsSync(FILMS))('filmed jumps of real people', () => {
  it.each(['cut0', 'frog1', 'opat', 'pow1', 'pow2', 'stg0', 'stg1', 'stg2a', 'stg3', 'stg4'])('%s', (name) => {
    const { out } = JSON.parse(readFileSync(`${FILMS}/${name}-30.json`, 'utf8')) as { out: { frame: PoseFrame; img: [number, number][]; vis: number[] }[] };
    const frames = out.map(({ frame, img, vis }) => ({ ...frame, picture: img.flatMap(([x, y], i) => [(x * 16) / 9, y, vis[i]]) }));
    const r = run(frames, { exercise: 'broadjump', rules: BROAD_GAME.rules }, { readyAt: 300 });
    r.print(name, r.clips.flatMap((c) => [[c.rep.bottom, 'lowest'], [c.takeoff, 'leaves the floor'], [c.land, 'lands']] as [number, string][]));
    for (const c of r.clips) expect(during(r, c.takeoff - 100, c.land)).toEqual([]);
    expect(words(r).length).toBeLessThan(4);
  });
});

describe('the words', () => {
  it('tell the player what to do, never that something could not be measured', () => {
    const excuse = /could ?n.?t measure|no number|did ?n.?t/i;
    expect([...SENTENCES, ...Object.keys(STUDIO)].filter((l) => excuse.test(l))).toEqual([]);
  });

  it('are all in the list that the voice gets ready', () => {
    const known = new Set(SENTENCES.map((l) => l.replace('#', '0')));
    const cues = [...HIGH_GAME.rules, ...BROAD_GAME.rules].map((x) => x.cue.replace(/\.$/, ''));
    for (const l of [...HEARD]) for (const part of l.split('. ')) if (!/^\d+$/.test(part) && !['Best jump', 'Load your legs'].includes(part)) expect(known.has(part.replace(/\d+/, '0')) || cues.includes(part), part).toBe(true);
    expect(HEARD.size).toBeGreaterThan(20);
  });
});

describe('repetitions', () => {
  it('asks to go lower only when the player is about to stop short, and early enough', () => {
    const d = dice(11);
    for (const [exercise, goal] of [['squat', 100], ['pushup', 95]] as const) for (const shape of ['swing', 'smooth', 'steady'] as const) {
      let good = 0, wrong = 0, short = 0, asked = 0, counted = 0, n = 0;
      const lead: number[] = [], beat: number[] = [], one = [{ metric: 'lowAngle', is: 'atMost', value: goal, cue: 'Go lower', points: 100 }] as Rule[];
      for (let i = 0; i < 50; i++) {
        const low = i % 2 ? d.between(goal - 25, goal - 8) : d.between(goal + 12, goal + 35), a = new Athlete(exercise, 0, KEY.stand).intoPosition().to(null, 1500);
        a.rep({ low, downMs: d.between(700, 1700), upMs: d.between(600, 1200), shape }).to(null, 800);
        const r = run(webFilm(a, a.end, WEB, d), { exercise, rules: one }, { readyAt: exercise === 'pushup' ? 3500 : 1200 }), [j] = a.truths, cue = r.said.find((l) => /ower/.test(l.text)), num = r.said.find((l) => /^1/.test(l.text));
        n++;
        if (low < goal) { good++; if (cue) wrong++; } else { short++; if (cue) { asked++; lead.push(j.bottom - cue.at); } }
        if (num) { counted++; beat.push(num.at - j.end); }
      }
      const mid = (v: number[]) => Math.round([...v].sort((a, b) => a - b)[v.length >> 1]);
      if (process.env.SHOW) appendFileSync(process.env.SHOW, `${exercise} ${shape}: good ${good}, told to go lower ${wrong}; short ${short}, told ${asked}, ${mid(lead)} ms before the lowest point (least ${Math.round(Math.min(...lead))}); counted ${counted} of ${n}, ${mid(beat)} ms from the top\n`);
      expect(wrong).toBeLessThanOrEqual(1);
      expect(counted).toBeGreaterThanOrEqual(n - 1);
      expect(Math.abs(mid(beat))).toBeLessThan(200);
    }
  }, 120_000);
  it('counts squats and push-ups', () => {
    for (const [exercise, game] of [['squat', SQUAT_GAME], ['pushup', PUSHUP_GAME]] as const) {
      const a = new Athlete(exercise, 0, KEY.stand).intoPosition().to(null, 1500);
      a.rep().rep({ low: 125 }).rep({ low: 125 }).rep().rep({ downMs: 550 }).rep().rep({ line: 30 }).rep();
      const r = run(webFilm(a, a.end, WEB, dice(5)), { exercise, rules: game.rules, repsPerSet: 8 }, { readyAt: exercise === 'pushup' ? 3800 : 1500 });
      r.print(exercise, a.truths.flatMap((j, i) => [[j.start, `rep ${i + 1} starts, to ${j.low}, ${j.downMs} ms down, line ${j.line}`], [j.bottom, 'lowest'], [j.end, 'top']] as [number, string][]));
      expect(words(r).filter((w) => /^\d/.test(w)).map((w) => parseInt(w))).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      // Speed is corrected only in the lesson about it.
      expect(words(r)).not.toContain('Slower');
      expect(words(r)).toContain('7. Last one');
    }
    const a = new Athlete('squat', 0, KEY.stand).to(null, 1500).rep({ downMs: 550 }).rep().rep();
    expect(words(run(webFilm(a, a.end, WEB, dice(5)), { exercise: 'squat', rules: SQUAT_GAME.rules.filter((x) => x.metric === 'downMs'), repsPerSet: 8 }, { readyAt: 1500 }))).toContain('Slower');
  });
});
