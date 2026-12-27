import type { Attempt, Fix, Graded, Stat, StatRow, Tip } from './types';

const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const seen = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);

/** 1 inside the good range. Outside it falls to 0 over a fifth of the number, so nearly right still counts for something. */
function worth(v: number, [a, b]: Stat['good']) {
  const off = v < a ? a - v : v > b ? v - b : 0, room = Math.max(1e-6, Math.abs(v < a ? a : b) * 0.2);
  return Math.max(0, 1 - off / room);
}
const tipFor = (s: Stat, v: number): Tip => (v < s.good[0] ? s.low ?? s.high : s.high ?? s.low) ?? { cue: s.label, title: s.label, how: [] };

/** A grade needs this share of its checks in view. From behind, an arm alone would otherwise score 100. */
const ENOUGH = 0.6;

export function gradeOne(attempt: Attempt, stats: Stat[]): Graded & { won: number; seen: number } {
  let won = 0, total = 0, worst = 0, cue: string | null = null;
  const all = stats.reduce((sum, s) => sum + s.points, 0);
  const checks = stats.map((stat) => {
    const value = attempt.values[stat.id];
    if (!seen(value)) return { stat, value: null, ok: null };
    const part = worth(value, stat.good), lost = stat.points * (1 - part);
    won += stat.points * part; total += stat.points;
    if (lost > worst) { worst = lost; cue = tipFor(stat, value).cue; }
    return { stat, value, ok: value >= stat.good[0] && value <= stat.good[1] };
  });
  const enough = total > 0 && total >= all * ENOUGH;
  return { attempt, checks, cue, won: enough ? won : 0, seen: enough ? total : 0, score: enough ? Math.round((won / total) * 100) : null };
}

/** A number as it is shown and said. */
export function say(v: number, unit: Stat['unit']): string {
  const n = unit === 's' ? v.toFixed(v < 10 ? 1 : 0) : unit === '×' || unit === 'g' ? v.toFixed(1) : String(Math.round(v));
  return unit === '°' ? `${n}°` : unit === '×' ? `${n} body lengths` : unit === '°/s' ? `${n}° a second` : unit === '/min' ? `${n} a minute` : `${n} ${unit}`;
}
export function sayRange(s: Stat): string {
  const [a, b] = s.good;
  return !s.low ? `${say(b, s.unit)} or less` : !s.high ? `${say(a, s.unit)} or more` : `${say(a, s.unit)} to ${say(b, s.unit)}`;
}

/** The whole set: the table, the one thing to fix and the best thing. Every sentence is built from measured numbers. */
export function gradeSet(attempts: Attempt[], stats: Stat[], all: Stat[]) {
  const graded = attempts.map((a) => gradeOne(a, stats));
  const extra = all.filter((s) => !stats.some((x) => x.id === s.id)).map((s) => ({ ...s, points: 0 }));
  // An AirPod that was not worn leaves no empty line in the table.
  const rows: StatRow[] = [...stats, ...extra].filter((s) => s.from !== 'airpods' || attempts.some((a) => seen(a.values[s.id]))).map((stat) => {
    const v = attempts.map((a) => a.values[stat.id]).filter(seen);
    if (!v.length) return { stat, you: null, ok: null, spread: null };
    const you = middle(v), mean = v.reduce((a, b) => a + b, 0) / v.length;
    return { stat, you, ok: you >= stat.good[0] && you <= stat.good[1], spread: v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) : null };
  });
  let fix: Fix | null = null, good: string | null = null, most = 0, best = 0;
  for (const { stat, you } of rows) {
    if (you === null || !stat.points) continue;
    const measured = attempts.map(a => a.values[stat.id]).filter(seen);
    const [low, high] = stat.good;
    // A shallow attempt and a deep one can average to a perfect bend. Only cite
    // attempts that lost points in the direction the cue actually addresses.
    const scored = graded.filter(g => g.score !== null).map(g => g.attempt.values[stat.id]).filter(seen);
    for (const off of [scored.filter(v => v < low), scored.filter(v => v > high)]) {
      const lost = off.reduce((sum, v) => sum + stat.points * (1 - worth(v, stat.good)), 0);
      if (lost <= most) continue;
      most = lost;
      const value = middle(off), below = value < low, edge = say(below ? low : high, stat.unit);
      let shown = say(value, stat.unit);
      if (shown === edge) shown = `${below ? 'under' : 'over'} ${edge}`;
      fix = { stat, ...tipFor(stat, value), fact: `${stat.label}: ${shown}${off.length < measured.length ? ` in ${off.length} of ${measured.length}` : ''}. Good is ${sayRange(stat)}.` };
    }
    // A cropped landing says nothing about consistency. Praise only a
    // check that was visible and in range across the whole set.
    if (scored.length && measured.length === attempts.length && measured.every(v => v >= low && v <= high) && stat.points > best) {
      best = stat.points;
      good = `${stat.label}: ${say(you, stat.unit)}, right where it should be${measured.length > 1 ? ' every time' : ''}.`;
    }
  }
  const points = graded.map((g) => ({ won: g.won, seen: g.seen })), won = points.reduce((a, x) => a + x.won, 0), of = points.reduce((a, x) => a + x.seen, 0);
  return { graded: graded as Graded[], points, score: of ? Math.round((won / of) * 100) : null, rows, fix, good };
}
