import { expect, it } from 'vitest';
import type { Feel } from '../src/feel';
import { HeadReader } from '../src/head';
import { newProgress } from '../src/learn';
import { Hitter } from '../src/madeup-hits';
import { Play } from '../src/play';
import { assess } from '../src/screens/stats';
import { SPORTS } from '../src/sports';
import { dice } from './flow-noise';

/**
 * Boxing with one AirPod held in the punching hand and no camera at all: from the lesson to the stars, through the messages
 * that bridge/AirPodsBridge.swift sends, 25 a second as real AirPods do. The punches are made up. No real AirPod was used.
 */
const message = (s: number, speed: number) => JSON.stringify({
  type: 'motion', timestamp: s, connected: true, sensorLocation: 'right', hz: 25, attitude: { pitch: 0, roll: 0, yaw: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 },
  rotationRate: { x: 0, y: 0, z: (speed * Math.PI) / 180 }, userAcceleration: { x: 0, y: 0, z: 0 }, gravity: { x: 0, y: 0, z: -1 },
});

for (const [n, lesson] of SPORTS.find((u) => u.id === 'boxing')!.lessons.entries()) for (const slow of [false, true]) it(`${lesson.title}, ${slow ? 'too slow' : 'good'}`, () => {
  const said: string[] = [], late = { sound: [] as number[], count: [] as number[] }, calls: string[] = [], r = dice(n + 1), reader = new HeadReader(), h = new Hitter('punch');
  let now = 50_000, reps = 0;
  const near = (t: number) => Math.min(...h.truth.map((x) => t - x.at).filter((d) => d > -60));
  const sound = new Proxy({}, { get: (_, k) => () => { said.push(String(k)); } }) as unknown as Feel;
  const play = new Play({ stage() {}, sound, height: () => null, save: () => true, draw() {}, onHit: () => late.sound.push(near(now)), onCall: (c) => { calls.push(c.words); let at = c.t + (slow ? 1500 : 350); for (let i = 0; i < (c.words === 'Punch twice' ? 2 : 1); i++) { h.hit(at, { speed: slow ? 360 : 800, beat: 600 }); at = h.end; } } });
  // The other boxing lessons are still locked for a new player.
  const progress = newProgress(); SPORTS.find((u) => u.id === 'boxing')!.lessons.slice(0, n).forEach((l) => { progress.lessons[l.id] = { stars: 1, best: 1, xp: 1, times: 1, lastDay: null }; });
  play.open(progress, SPORTS.find((u) => u.id === 'boxing')!.lessons);
  play.tick(now);
  play.session.choose(lesson.id);
  play.session.start();
  const queue: { due: number; text: string }[] = [], begun = now;
  let sensor = 10;
  for (; now < begun + 120_000 && play.session.state.phase !== 'result'; now += 5) {
    const s = play.session.state;
    if (s.phase === 'playing' && !lesson.spec.calls && now > h.end) h.hit(now, { speed: slow ? 360 : 800, beat: slow ? 1300 : 700 });
    if ((now - begun) % 40 === 0) { queue.push({ due: now + 60 + r.next() * 50, text: message(sensor, Math.max(0, h.air(now, 'left').speed + r.normal() * 6)) }); sensor += 0.04; }
    while (queue.length && queue[0].due <= now) { const x = reader.read(queue.shift()!.text, now); if (x) play.air(x); }
    // The page does both ten times a second while there is no camera.
    if ((now - begun) % 100 === 0) { play.session.cameraLost(); play.tick(now); }
    const next = play.session.state;
    if ('reps' in next && next.reps.length > reps) { reps = next.reps.length; late.count.push(near(now)); }
    if (next.phase === 'getReady' || next.phase === 'playing') expect(play.stuck).toBeNull();
  }
  const s = play.session.state;
  if (s.phase !== 'result') throw new Error(`${s.phase}: ${s.message}`);
  const { rules } = lesson.spec, cues = s.reps.map((x) => assess(rules, x).cue).filter(Boolean);
  console.log(`${lesson.title}${slow ? ', slow' : ''}: ${s.reps.length} counted of ${h.count}, ${s.earned.stars} stars, sound ${Math.round(Math.min(...late.sound))} to ${Math.round(Math.max(...late.sound))} ms, count ${Math.round(Math.min(...late.count))} to ${Math.round(Math.max(...late.count))} ms, speed ${Math.round(s.reps[2].handSpeed!)}, cues ${[...new Set(cues)]}, calls ${[...new Set(calls)]}`);
  expect(h.count - s.reps.length).toBeLessThanOrEqual(1);
  expect(s.nothing).toBeNull();
  expect(s.reps.every((x) => x.seenBy === 'airpods' && x.punch === null && x.hand === null && x.rightPunch === null)).toBe(true);
  expect(Math.max(...late.count)).toBeLessThanOrEqual(240);
  if (slow) expect(cues.length).toBeGreaterThan(0); else expect([s.earned.stars, cues]).toEqual([3, []]);
});
