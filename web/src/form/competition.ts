import type { Graded } from './types';

/** Only compare values the form finder can actually observe. */
export const EVENTS = [
  { id: 'highjump', title: 'Vertical jump', stat: 'height', error: 'heightError', unit: 'cm', goal: 'Highest jump', tip: 'Keep both feet visible through landing.' },
  { id: 'broadjump', title: 'Long jump', stat: 'distance', error: 'distanceErrorCm', unit: 'cm', goal: 'Longest standing jump', tip: 'Enter your own height. Film side-on and hold the landing.' },
  { id: 'throw', title: 'Throwing', stat: 'handSpeed', error: null, unit: 'm/s', goal: 'Fastest wrist at release', tip: 'Throw across the picture. The camera measures your hand, not the ball.' },
  { id: 'shot', title: 'Shooting', stat: 'score', error: null, unit: 'pts', goal: 'Best shooting form', tip: 'Film from the side. Points reflect form, not baskets made.' },
  { id: 'pound', title: 'Handles', stat: 'score', error: null, unit: 'pts', goal: 'Best dribbling form', tip: 'Show both hands and your hips. We track hand pushes.' },
  { id: 'pushup', title: 'Push-ups', stat: 'score', error: null, unit: 'pts', goal: 'Best push-up form', tip: 'Film from the side with your shoulders and feet in view.' },
  { id: 'squat', title: 'Squats', stat: 'score', error: null, unit: 'pts', goal: 'Best squat form', tip: 'Stand sideways and keep your knees and ankles in view.' },
] as const;
export type Contest = typeof EVENTS[number];
type Player = 0 | 1;
export type Mark = { value: number; error: number | null; index: number };
export interface Match {
  event: Contest;
  round: number;
  player: Player;
  points: [number, number];
  marks: [Mark | null, Mark | null];
  outcome: 'tie' | Player | null;
}

export function newMatch(id: string): Match | null {
  const event = EVENTS.find(e => e.id === id);
  return event ? { event, player: 0, round: 1, points: [0, 0], marks: [null, null], outcome: null } : null;
}

export function bestMark(event: Contest, attempts: Graded[]): Mark | null {
  let best: Mark | null = null;
  for (const [index, { attempt, score }] of attempts.slice(0, 3).entries()) {
    if (attempt.skill !== event.id) continue;
    const raw = event.stat === 'score' ? score : attempt.values[event.stat];
    if (raw == null || !Number.isFinite(raw) || raw < 0 || (raw === 0 && event.stat !== 'score')) continue;
    const margin = event.error ? attempt.values[event.error] : null;
    const error = margin != null && Number.isFinite(margin) && margin >= 0 ? Math.ceil(margin) : null;
    const value = event.unit === 'm/s' ? Math.round(raw * 10) / 10 : Math.round(raw);
    if (!best || value > best.value) best = { value, error, index };
  }
  return best;
}

export const finished = (m: Match) => m.points.some(n => n >= 2);

/** Players alternate who goes first. A miss never hands a point to the other player. */
export function scoreTurn(match: Match, attempts: Graded[]): Match {
  if (match.marks[match.player] || match.outcome !== null) return match;
  const mark = bestMark(match.event, attempts);
  if (!mark) return match;
  const marks: Match['marks'] = [...match.marks];
  marks[match.player] = mark;
  const [a,b] = marks;
  if (!a || !b) return { ...match, marks };
  const points: Match['points'] = [...match.points];
  // Measurements that overlap within the camera's error are too close to call.
  const tolerance = (a.error ?? 0) + (b.error ?? 0);
  const outcome = Math.abs(a.value - b.value) <= tolerance ? 'tie' : a.value > b.value ? 0 : 1;
  if (outcome !== 'tie') points[outcome]++;
  return { ...match, marks, points, outcome };
}

export function nextTurn(m: Match): Match {
  if (!m.marks[m.player] || finished(m)) return m;
  if (m.outcome === null) return { ...m, player: m.player === 0 ? 1 : 0 };
  return { ...m, player: m.round % 2 === 0 ? 0 : 1, round: m.round + 1, marks: [null, null], outcome: null };
}
