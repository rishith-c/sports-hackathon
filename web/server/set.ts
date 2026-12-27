// One question to Astra about a whole set of push-ups, squats or punches: two pictures of each one in, a verdict for each one out.
import type { AstraNote } from '../src/coach';
import { bad, check, films, fixIn, type Job, KINDS, NAMES, tidy } from './astra';
import { lookAt, type SheetIn } from './look';
import { StoppedError } from './run';
import type { Effort } from './talk/codex';

/** Two sheets hold no more. */
const MAX_REPS = 12;
const MEASURED = ['lowAngle', 'lineOff', 'downMs', 'upMs', 'elbowAngle', 'guardMs'] as const;
export interface SetRep { n: number; /** Which punch our tracker took it for. */ kind?: (typeof KINDS)[number]; numbers: Partial<Record<(typeof MEASURED)[number], number>> }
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

interface Look { one: string; many: string; /** The names on the two pictures, and what they show. */ first: string; second: string; shows: string; none: string; clean: string }
const LOOK: Record<'pushup' | 'squat' | 'punch', Look> = {
  pushup: { one: 'push-up', many: 'push-ups', first: 'low', second: 'top', shows: '"low" at its lowest point and "top" when it is up again',
    none: 'the player sits, stands around, walks, kneels, lies down, gets into place or is not in the picture, or nothing has moved between the two',
    clean: `- low: the elbows are well bent and the chest has come down towards the floor. About level upper arms are enough.
- both: the body is roughly one line from the shoulders to the heels, or to the knees in a push-up on the knees, which is just as good. A small bend is fine. It is not clean when the hips clearly hang down towards the floor or clearly stick up.
- top: the arms are about straight. The picture is taken while they come up, so nearly straight counts as straight.
- A player who faces the camera hides the hips and legs behind the chest. Then the depth and the arms alone decide, and what is hidden is no fault.` },
  squat: { one: 'squat', many: 'squats', first: 'low', second: 'top', shows: '"low" at its lowest point and "top" when it is up again',
    none: 'the player sits, walks, bends over to reach something, gets into place or is not in the picture, or nothing has moved between the two',
    clean: `- low: the hips have come down until the thighs are close to level. A little above that is fine.
- low: the feet stand flat, and the chest is not folded down onto the thighs.
- top: the player stands up tall again. The picture is taken while they come up, so nearly straight counts as straight.` },
  punch: { one: 'punch', many: 'punches', first: 'before', second: 'reach', shows: '"before" as the hand leaves and "reach" when it is furthest out. The player punches into the air, towards the camera or past it',
    none: 'the player sits or stands still, walks, talks, or the hands stay down, rest, touch the face or the laptop, or are in neither picture. A punch brings one fist out in front of the shoulder, so in "reach" one arm is clearly further out than in "before", or its fist is much bigger because it comes towards the camera',
    clean: `- reach: the arm is long and nearly straight. For a hook the elbow stays bent and the fist comes round from the side.
- reach: the other hand is up near the chin or the cheek.
- reach: the player has not fallen forward after the punch, as far as the picture shows it.` },
};

export function promptSet({ exercise, goal, teaches, reps }: SetJob, sheets: SheetIn[]): string {
  const l = LOOK[exercise === 'squat' || exercise === 'punch' ? exercise : 'pushup'], names = reps.flatMap((r) => [`${r.n} ${l.first}`, `${r.n} ${l.second}`]);
  let from = 0;
  const list = sheets.map((s, k) => `Sheet ${k + 1}, left to right, top row first: ${names.slice(from, from += s.pictures.length).join(', ')}`).join('\n');
  const ours = reps.map(({ n, kind, numbers }) => `  ${n}: ${[...(kind ? [kind] : []), ...MEASURED.flatMap((k) => (numbers[k] === undefined ? [] : [`${NAMES[k]} ${Math.round(numbers[k])}`]))].join('; ') || 'nothing'}`).join('\n');
  return `This time it is a whole set of ${l.many} and not one try. Every ${l.one} has two pictures side by side: ${l.shows}. Its number is written in the corner of both.
${list}

First "reps": one entry for each number, in this order. Look at the two pictures of that one alone, as a fair coach who stands next to the player and counts out loud.
"done" comes first: did the player really do it? Our tracker counted it and can be fooled. "not real" when these two pictures show that there was none: ${l.none}. "cannot tell" when they do not show it. Bad form is still real.
"is" for a real one. "clean" is good form at normal speed:
${l.clean}
"not clean" only when its own pictures plainly show the fault, so that everybody in the room would see it. Then "reason" says what falls short, like "${exercise === 'punch' ? 'other hand drops to the chest' : 'hips hang down at the bottom'}".
"cannot tell" when its pictures do not show it: a body part that matters is hidden or outside, or the picture is blurred. When it is between clean and not clean, it is clean. For one that is not real it is "cannot tell", and "reason" says what the player did instead.
Loose clothes hang down from the body. Cloth below the belly, the hips, the arms or the legs is not the body: find the shoulders, the seat, the elbows, the knees and the ankles, and judge the line between them.

What our tracker took them for and measured, in degrees and milliseconds:
${ours}
Loose clothes make its points wrong, so all of this can be wrong. The pictures decide. Never call one not clean because of a number.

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
  return raw.map((r: { n?: unknown; kind?: unknown; numbers?: Record<string, unknown> } | null) => {
    const n = r?.n;
    if (typeof n !== 'number' || !Number.isInteger(n) || n <= last || n > 999) throw new Error('bad-request');
    last = n;
    const kind = KINDS.find((k) => k === r?.kind);
    return { n, ...(kind && { kind }), numbers: Object.fromEntries(MEASURED.flatMap((k) => { const v = r?.numbers?.[k]; return typeof v === 'number' && Number.isFinite(v) ? [[k, v]] : []; })) };
  });
}

/** Turns Astra's answer into a note with one verdict for each repetition we sent, or says what is wrong with it. */
export function checkSet(raw: unknown, reps: SetRep[]): AstraNote {
  const a = (raw ?? {}) as Record<string, unknown>, say = tidy(a.say);
  // One word that we do not say costs the long sentence, not the verdicts and not another quarter of a minute. Then the good thing and the fix are said.
  const note = check(a.clear === true && say && bad(say) ? { ...a, say: `${a.good} ${a.fix}` } : raw, { measured: false, pictures: [], sheets: [] }), all = a.reps;
  const said = (Array.isArray(all) ? all : []) as ({ number?: unknown; done?: unknown; is?: unknown; reason?: unknown } | null)[];
  return { ...note, reps: reps.map(({ n }) => {
    const r = note.clear ? said.find((v) => v?.number === n) : null, real = r?.done === 'real' ? true : r?.done === 'not real' ? false : null;
    const clean = real === false ? null : r?.is === 'clean' ? true : r?.is === 'not clean' ? false : null;
    // Words we do not show cost this one its reason, not the whole answer.
    const reason = real === false || clean === false ? (tidy(r?.reason) ?? '').replace(/\.$/, '') : '';
    return { n, real, clean, reason: reason.length <= 90 && !bad(reason) ? reason : '' };
  }) };
}

/** Astra's note on a set, already checked. onFix gets the fix once, early. A set gets more thought than a jump: about 16 s instead of 7. Measured for twelve push-ups: low 12.5 s, high 15.6 s, max 21.4 s. */
export async function astraOnSet(job: SetJob, sheets: SheetIn[], onFix: (fix: string) => void, signal: AbortSignal, effort: Effort = 'high'): Promise<AstraNote> {
  let told = false;
  const early = (half: string) => { const fix = told ? null : fixIn(half); if (fix) { told = true; onFix(fix); } };
  for (let left = 2; ; left--) {
    // A second try only when Astra's words broke a rule, never when the time is up.
    try { return checkSet(await lookAt(await films(), promptSet(job, sheets), SCHEMA, sheets, early, signal, effort), job.reps); } catch (e) { if (left === 1 || signal.aborted || e instanceof StoppedError) throw e; }
  }
}
