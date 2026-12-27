// Asks Astra which jump of a film is the best one, and the one thing to change. The page cuts the pictures itself.
import type { Part, Study } from '../src/study';
import { bad, tidy } from './astra';
import { type SheetIn, listOf, lookAt, readSheets } from './look';
import { StoppedError } from './run';
import { Codex } from './talk/codex';

export interface StudyJump { times: Partial<Record<(typeof MOMENTS)[number][0], number>>; sheets: SheetIn[] }

const MOST = 6;
/** Six jumps with three sheets each. */
export const MAX_STUDY = 7 * 1024 * 1024;
const MOMENTS = [['bottom', 'bottom of the dip'], ['takeoff', 'leaving the ground'], ['top', 'top'], ['land', 'landing']] as const;
const PARTS: Part[] = ['arms', 'dip', 'takeoff', 'air', 'landing'];

/** What a page sent, checked. Throws 'bad-request' or 'too-big'. */
export function readStudy(raw: unknown): StudyJump[] {
  const jumps = (raw as { jumps?: unknown } | null)?.jumps;
  if (!Array.isArray(jumps) || !jumps.length || jumps.length > MOST) throw new Error('bad-request');
  return jumps.map((j: { times?: Record<string, unknown>; sheets?: unknown } | null) => ({
    sheets: readSheets(j?.sheets),
    times: Object.fromEntries(MOMENTS.flatMap(([k]) => { const t = j?.times?.[k]; return typeof t === 'number' && t >= 0 && t < 60_000 ? [[k, t]] : []; })),
  }));
}

const INSTRUCTIONS = `You judge standing broad jumps from still pictures, by what sports science says makes a jump go further. Be exact and honest: say only what the pictures show. Use no tools.
Talk like a friend who coaches, to "you": short, warm, plain words, one sentence each. Never write a number, a measurement, a score, a time or which jump you mean, not in words either: the app shows that itself. Never speak about injury, pain, safety or health, or about the person's looks, body or age.`;

export function question(jumps: StudyJump[]): string {
  const list = jumps.map((j, i) => `Jump ${i + 1}, ${j.sheets.length} sheet${j.sheets.length > 1 ? 's' : ''}. ${listOf(j.sheets)}\n  Worked out by the app, a few hundredths of a second off: ${MOMENTS.flatMap(([k, what]) => (j.times[k] === undefined ? [] : [`${what} at ${(j.times[k] / 1000).toFixed(2)} s`])).join(', ')}.`).join('\n\n');
  return `The same person does ${jumps.length} standing broad jump${jumps.length > 1 ? 's' : ''} in one film. The sheets come in this order:

${list}

For each jump, "seen" first: short notes on what the body really does. Then 0 to 4 for each part, 0 missing, 2 half, 4 as good as it gets:
- arms: swing from far behind the hips, then up and forward with the push
- dip: quick, hips back, not too shallow and not too deep
- takeoff: hips, knees and ankles straight, leaning forward
- air: knees up, then feet far out in front
- landing: feet together, moving forward over the feet, no step back or fall

Then "best": the number of the jump with the best technique. "why": one sentence on what makes that jump the best one, without saying which jump it is.
"part" and "change": the one thing to change that would add most distance next time, and which part it belongs to. Say plainly what to do.
"drill": one easy exercise at home that trains exactly this, without how many or how long. "cue": what you would shout just before the next jump, at most six words, about the same thing.`;
}

export function schema(n: number) {
  const words = (max: number) => ({ type: 'string', pattern: `^[^0-9]{1,${max}}$` }), mark = { type: 'integer', minimum: 0, maximum: 4 };
  return {
    type: 'object', additionalProperties: false, required: ['jumps', 'best', 'why', 'part', 'change', 'drill', 'cue'],
    properties: {
      jumps: { type: 'array', minItems: n, maxItems: n, items: { type: 'object', additionalProperties: false, required: ['seen', ...PARTS], properties: { seen: { type: 'string', maxLength: 240 }, ...Object.fromEntries(PARTS.map((p) => [p, mark])) } } },
      best: { type: 'integer', minimum: 1, maximum: n }, why: words(170), part: { type: 'string', enum: PARTS }, change: words(170), drill: words(170), cue: words(48),
    },
  };
}

/** Turns Astra's answer into a study, or says what is wrong with it. */
export function checkStudy(raw: unknown, n: number): Study {
  const a = raw as Record<string, unknown> | null, whole = (v: unknown, from: number, to: number) => { if (!Number.isInteger(v) || (v as number) < from || (v as number) > to) throw new Error('not an answer'); return v as number; };
  if (!a || !Array.isArray(a.jumps) || a.jumps.length !== n) throw new Error('not an answer');
  const marks = a.jumps.map((j: Record<string, unknown> | null) => Object.fromEntries(PARTS.map((p) => [p, whole(j?.[p], 0, 4)])) as Record<Part, number>);
  const [why, change, drill, cue] = [a.why, a.change, a.drill, a.cue].map((s) => { const t = tidy(s); if (!t || t.length > 200 || bad(t)) throw new Error('words we do not show'); return t; });
  const part = PARTS.find((p) => p === a.part);
  if (!part) throw new Error('not an answer');
  return { marks, best: whole(a.best, 1, n) - 1, why, change, part, drill, cue };
}

/** One Codex stays open for this too. Kept on globalThis, so a restart of the dev server does not leave the old one running. */
const kept = globalThis as { somaticStudy?: Promise<Codex> };
async function codex(): Promise<Codex> {
  const now = kept.somaticStudy, c = await now?.catch(() => null);
  if (c && !c.dead) return c;
  if (kept.somaticStudy === now) kept.somaticStudy = Codex.open(INSTRUCTIONS);
  return kept.somaticStudy!;
}

export async function astraOnStudy(jumps: StudyJump[], signal: AbortSignal): Promise<Study> {
  const sheets = jumps.flatMap((j) => j.sheets), n = jumps.length;
  for (let left = 2; ; left--) {
    // A second try only when Astra's words broke a rule, never when the time is up.
    try { return checkStudy(await lookAt(await codex(), question(jumps), schema(n), sheets, () => {}, signal), n); } catch (e) { if (left === 1 || signal.aborted || e instanceof StoppedError) throw e; }
  }
}
