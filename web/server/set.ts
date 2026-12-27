// One question to Astra about a whole set of push-ups or squats: two pictures of each repetition in, a verdict for each one out.
import type { AstraNote } from '../src/coach';
import { bad, check, films, fixIn, type Job, NAMES, tidy } from './astra';
import { listOf, lookAt, type SheetIn } from './look';
import { StoppedError } from './run';

/** Two sheets hold no more. */
const MAX_REPS = 12;
const MEASURED = ['lowAngle', 'lineOff', 'downMs', 'upMs'] as const;
export interface SetRep { n: number; numbers: Partial<Record<(typeof MEASURED)[number], number>> }
export type SetJob = Job & { reps: SetRep[] };

const words = (about: string, max: number) => ({ type: 'string', description: about, pattern: `^[^0-9]{0,${max}}$` });
const DONE = ['real', 'not real', 'cannot tell'] as const, IS = ['clean', 'not clean', 'cannot tell'] as const;
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clear', 'seen', 'reps', 'fix', 'cue', 'say', 'why', 'drill', 'good'],
  properties: {
    clear: { type: 'boolean' },
    seen: words('What the body really does in these pictures, and how the first ones differ from the last. Short notes, not shown to the player.', 400),
    reps: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['number', 'done', 'is', 'reason'],
        properties: { number: { type: 'integer', description: 'The number written on its two pictures.' }, done: { type: 'string', enum: [...DONE] }, is: { type: 'string', enum: [...IS] }, reason: words('Only when it is not real or not clean: what falls short, in at most eight words. Empty otherwise.', 70) },
      },
    },
    fix: words('The one thing to change, or a real compliment when nothing falls short.', 180),
    cue: words('At most six words, to say out loud.', 48),
    say: words('What you say out loud after this set. Two or three short sentences.', 330),
    why: words('Why that helps this goal.', 140),
    drill: words('One easy exercise that trains the fix.', 170),
    good: words('One thing done well.', 140),
  },
};

const CLEAN = {
  pushup: `- low: the elbows are well bent and the chest has come down towards the floor. About level upper arms are enough.
- both: the body is roughly one line from the shoulders to the heels, or to the knees in a push-up on the knees, which is just as good. A small bend is fine. It is not clean when the hips clearly hang down towards the floor or clearly stick up.
- top: the arms are about straight. The picture is taken while they come up, so nearly straight counts as straight.`,
  squat: `- low: the hips have come down until the thighs are close to level. A little above that is fine.
- low: the feet stand flat, and the chest is not folded down onto the thighs.
- top: the player stands up tall again. The picture is taken while they come up, so nearly straight counts as straight.`,
};

export function promptSet({ exercise, goal, teaches, reps }: SetJob, sheets: SheetIn[]): string {
  const what = exercise === 'squat' ? 'squats' : 'push-ups';
  const ours = reps.map(({ n, numbers }) => `  ${n}: ${MEASURED.flatMap((k) => (numbers[k] === undefined ? [] : [`${NAMES[k]} ${Math.round(numbers[k])}`])).join('; ') || 'nothing'}`).join('\n');
  return `This time it is a whole set of ${what} and not one try. Every repetition has two pictures side by side: "low" at its lowest point and "top" when it is up again. Its number is written in the corner of both.
${listOf(sheets)}
The repetitions: ${reps.map((r) => r.n).join(', ')}.

First "reps": one entry for each number, in this order. Look at the two pictures of that repetition alone, as a fair coach who stands next to the player and counts out loud.
"done" comes first: did the player really do it? Our tracker counted it and can be fooled. "not real" when these two pictures show that nobody did one: the player sits, stands around, walks, gets into place or is not in the picture, or nothing has moved between the two. "cannot tell" when they do not show it. Bad form is still real.
"is" for a real one. "clean" is good form at normal speed:
${CLEAN[exercise === 'squat' ? 'squat' : 'pushup']}
"not clean" only when its own pictures plainly show the fault, so that everybody in the room would see it. Then "reason" says what falls short, like "hips hang down at the bottom".
"cannot tell" when its pictures do not show it: a body part that matters is hidden or outside, or the picture is blurred. When it is between clean and not clean, it is clean. For one that is not real it is "cannot tell", and "reason" says what the player did instead.
Loose clothes hang down from the body. Cloth below the belly, the hips or the legs is not the body: find the shoulders, the seat, the knees and the ankles, and judge the line between them.

What our tracker measured, in degrees and milliseconds:
${ours}
Loose clothes make its hip and knee points wrong, so these numbers can be wrong. The pictures decide. Never call a repetition not clean because of a number.

"clear" is false only when it is too dark or too blurred to see a person at all. When none of them is real it stays true: then "fix" says kindly what you saw instead and how to begin, and "good" is about what they can do next.
"fix": the one thing that would help most and that several of these pictures plainly show. When all of them are clean, it is a real compliment instead: the best thing you can see, so exact that the player knows you watched, and never a made-up fault. "cue" fits it, and "drill" is then one good next exercise.
"say": what you say right after the set. First what you saw over the whole set, also what changed from the first to the last ones. Then the fix or the compliment. Say no numbers and do not count: the app does.

<goal>${goal}</goal>
<lesson>${teaches}</lesson>`;
}

/** Which repetitions are on the sheets and what we measured. Two pictures each. Throws 'bad-request'. */
export function readReps(raw: unknown, sheets: SheetIn[]): SetRep[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_REPS || sheets.reduce((n, s) => n + s.pictures.length, 0) !== raw.length * 2) throw new Error('bad-request');
  let last = 0;
  return raw.map((r: { n?: unknown; numbers?: Record<string, unknown> } | null) => {
    const n = r?.n;
    if (typeof n !== 'number' || !Number.isInteger(n) || n <= last || n > 999) throw new Error('bad-request');
    last = n;
    return { n, numbers: Object.fromEntries(MEASURED.flatMap((k) => { const v = r?.numbers?.[k]; return typeof v === 'number' && Number.isFinite(v) ? [[k, v]] : []; })) };
  });
}

/** Turns Astra's answer into a note with one verdict for each repetition we sent, or says what is wrong with it. */
export function checkSet(raw: unknown, reps: SetRep[]): AstraNote {
  const note = check(raw, { measured: false, pictures: [], sheets: [] }), all = (raw as { reps?: unknown }).reps;
  const said = (Array.isArray(all) ? all : []) as ({ number?: unknown; done?: unknown; is?: unknown; reason?: unknown } | null)[];
  return { ...note, reps: reps.map(({ n }) => {
    const r = note.clear ? said.find((v) => v?.number === n) : null, real = r?.done === 'real' ? true : r?.done === 'not real' ? false : null;
    const clean = real === false ? null : r?.is === 'clean' ? true : r?.is === 'not clean' ? false : null;
    // Words we do not show cost this one its reason, not the whole answer.
    const reason = real === false || clean === false ? (tidy(r?.reason) ?? '').replace(/\.$/, '') : '';
    return { n, real, clean, reason: reason.length <= 90 && !bad(reason) ? reason : '' };
  }) };
}

/** Astra's note on a set, already checked. onFix gets the fix once, early. */
export async function astraOnSet(job: SetJob, sheets: SheetIn[], onFix: (fix: string) => void, signal: AbortSignal): Promise<AstraNote> {
  let told = false;
  const early = (half: string) => { const fix = told ? null : fixIn(half); if (fix) { told = true; onFix(fix); } };
  for (let left = 2; ; left--) {
    // A second try only when Astra's words broke a rule, never when the time is up.
    try { return checkSet(await lookAt(await films(), promptSet(job, sheets), SCHEMA, sheets, early, signal), job.reps); } catch (e) { if (left === 1 || signal.aborted || e instanceof StoppedError) throw e; }
  }
}
