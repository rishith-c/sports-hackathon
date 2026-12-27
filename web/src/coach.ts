import { z } from 'zod';
import type { CutSheets } from './sheets';
import { isJump, METRICS, type CoachNote, type Exercise, type JumpClip, type Rep, type RepMetrics } from './contract';
import { AWAY } from './goal';

/** What Astra says about one try. Words only, checked on the server: no number in it is ever Astra's. */
export interface AstraNote extends CoachNote {
  /** One easy exercise at home for the fix. Empty when clear is false. */
  drill: string;
  /** What the coach says out loud about this try, two or three sentences. */
  say: string;
  /** What became of the advice from the try before. */
  better: 'first' | 'yes' | 'partly' | 'no';
  /** Only for a whole set: one verdict for each repetition she got. */
  reps?: RepVerdict[];
}

/** One repetition as Astra saw it. Null is what the pictures did not show: there our own judgement stays. */
export interface RepVerdict {
  /** Rep.n */
  n: number;
  /** False when nobody did one: our tracking was fooled, and it does not count. */
  real: boolean | null;
  clean: boolean | null;
  /** A few words on why it is not real or not clean, or empty. */
  reason: string;
}

/** One try at any movement we measure. ofJump and ofRep make it. */
export interface Try {
  exercise: Exercise;
  /** What the player wants, in their own words. */
  goal: string;
  /** What the lesson teaches, like lesson.teaches. */
  teaches?: string;
  /** On the page clock. A jump has bottom, takeoff, top and land; everything else start, bottom and end. */
  times: { start?: number; bottom?: number; takeoff?: number; top?: number; land?: number; end?: number };
  numbers: Partial<RepMetrics>;
  /** Which punch it was, when we know. */
  kind?: 'jab' | 'cross' | 'hook' | null;
  /** What the coach said about the tries before this one in the same lesson, the newest last. At most two are sent. */
  before?: { fix: string; cue: string }[];
  /** A whole set of push-ups, squats or punches. The sheets have two pictures of each one. */
  reps?: readonly Rep[];
}
export const ofJump = (clip: JumpClip, goal: string, teaches?: string): Try =>
  ({ exercise: clip.exercise, goal, teaches, times: { bottom: clip.rep.bottom, takeoff: clip.takeoff, top: clip.top, land: clip.land }, numbers: clip.rep });
/** One push-up, squat, pickleball shot or punch. The film should reach from half a second before rep.start to a second after rep.end. */
export function ofRep(exercise: Exclude<Exercise, JumpClip['exercise']>, rep: Rep & { punch?: Try['kind'] }, goal: string, teaches?: string): Try {
  // A punch reaches furthest just after the hand is at its fastest, and what counts then is the way back to the chin.
  const times = exercise === 'punch' ? { start: rep.start, bottom: rep.bottom + 80, end: rep.bottom + 400 } : { start: rep.start, bottom: rep.bottom, end: rep.end };
  return { exercise, goal, teaches, times, numbers: rep, kind: exercise === 'punch' ? rep.punch : null };
}

/** A film of one try, as film.ts keeps it. */
export interface JumpFilm {
  /** An MP4. */
  blob: Blob;
  /** The time of its first picture, on the same clock as JumpClip.takeoff. For a MediaRecorder that is the first camera picture after start() was called, not its start event. */
  start: number;
}

export type NoWhy = 'no-film' | 'too-big' | 'busy' | 'too-slow' | 'astra-off' | 'no-server' | 'failed';

/** Where one film is. It only moves forward, and ends once, in answered, no or cancelled. */
export type AskState =
  /** part is 0 to 1. Over in an instant, because the server is on this Mac. */
  | { k: 'sending'; part: number }
  /** Usually 5 to 8 seconds, longer when other films are waiting. The fix comes about two seconds before the rest: show it at once. */
  | { k: 'watching'; fix?: string }
  /**
   * Look at note.clear first. When it is false the film could not be judged: `why` says what was wrong with the film,
   * `fix` says how to film the next one, and good, cue and moments are empty. moments are on the clock of JumpClip.takeoff.
   */
  | { k: 'answered'; note: AstraNote }
  /** No note. Show `text`. `again` is true when asking about the same film again can work. */
  | { k: 'no'; why: NoWhy; text: string; again: boolean }
  | { k: 'cancelled' };

const MAX_FILM = 20 * 1024 * 1024;
/** The server answers within 50 s, with a note or with a reason. */
const WAIT_MS = 55_000;

const WHY: Record<NoWhy, [text: string, again: boolean]> = {
  'no-film': ['There is no film of this one.', false],
  'too-big': ['This film is too long to send.', false],
  busy: ['Astra has a line of films waiting. Try again in a minute.', true],
  'too-slow': ['Astra took too long this time. Try again.', true],
  'astra-off': [AWAY ? 'Astra is not there right now.' : 'Astra is not signed in on this Mac.', true],
  'no-server': [AWAY ? 'Astra is not there right now.' : 'Astra only works on the Mac that runs Somatic.', true],
  failed: ['Astra could not answer this time. Try again.', true],
};

const Answer = z.object({
  note: z.object({
    good: z.string(), fix: z.string(), why: z.string(), drill: z.string(), cue: z.string(), say: z.string(), better: z.enum(['first', 'yes', 'partly', 'no']),
    moments: z.array(z.object({ t: z.number(), text: z.string() })), clear: z.boolean(),
    reps: z.array(z.object({ n: z.number(), real: z.boolean().nullable(), clean: z.boolean().nullable(), reason: z.string() })).optional(),
  }) satisfies z.ZodType<AstraNote>,
});
const Early = z.object({ fix: z.string() });
const Refusal = z.object({ why: z.string() });

const parse = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

/** What goes with the pictures. Times count from the first one. */
export const tryJob = (start: number, { exercise, kind, goal, teaches = '', times, numbers, before = [] }: Try) => ({
  exercise, kind: kind ?? undefined, goal: goal.slice(0, 200), teaches: teaches.slice(0, 200), before: before.slice(-2).map((b) => ({ fix: b.fix.slice(0, 200), cue: b.cue.slice(0, 60) })),
  times: Object.fromEntries(Object.entries(times).map(([k, t]) => [k, t - start])),
  numbers: Object.fromEntries(METRICS.flatMap((k) => (Number.isFinite(numbers[k]) ? [[k, numbers[k]]] : []))),
});
/** The same as plain ASCII, because it travels as a header. */
export function tryHeader(film: JumpFilm, one: Try): string {
  return JSON.stringify(tryJob(film.start, one)).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

let stop: (() => void) | null = null;

/** The film of one jump. See askTry. */
export const ask = (film: JumpFilm | null, clip: JumpClip, goal: string, on: (s: AskState) => void, teaches?: string): (() => void) => askTry(film, ofJump(clip, goal, teaches), on);

/**
 * Shows Astra the film of one try at any movement. The film leaves this Mac here, as up to 36 small still pictures, so call it only when the player asks
 * for it, on a screen that says so. A new film cancels the one before. Never throws. Returns the function that cancels it.
 */
export function askTry(film: JumpFilm | null, one: Try, on: (s: AskState) => void): () => void {
  stop?.();
  if (!film?.blob.size || film.blob.size > MAX_FILM) {
    const why: NoWhy = film?.blob.size ? 'too-big' : 'no-film';
    on({ k: 'no', why, text: WHY[why][0], again: WHY[why][1] });
    return () => {};
  }
  let cancel: (() => void) | null = null;
  cancel = post('/api/note', { 'content-type': 'video/mp4', 'x-try': tryHeader(film, one) }, film.blob, film.start, isJump(one.exercise), (s) => {
    if (s.k !== 'sending' && s.k !== 'watching' && stop === cancel) stop = null;
    on(s);
  });
  stop = cancel;
  return cancel;
}

/** The same with sheets that the page has cut itself, for every browser. It cancels nothing: who asks says how many at a time. Never throws. */
export const askSheets = (cut: CutSheets, one: Try, on: (s: AskState) => void): (() => void) =>
  post(one.reps ? '/api/set' : '/api/look', { 'content-type': 'application/json' }, JSON.stringify({
    job: { ...tryJob(cut.start, one), reps: one.reps && cut.reps?.flatMap((n) => { const r = one.reps!.find((o) => o.n === n); return r ? [{ n, kind: r.punch ?? undefined, numbers: { lowAngle: r.lowAngle, lineOff: r.lineOff, downMs: r.downMs, upMs: r.upMs, elbowAngle: r.elbowAngle, guardMs: r.guardMs } }] : []; }) },
    sheets: cut.sheets,
  }), cut.start, isJump(one.exercise), on);

/** One question to our server. `start` is the time of the first picture, on the page clock. */
function post(to: string, headers: Record<string, string>, body: Blob | string, start: number, jump: boolean, on: (s: AskState) => void): () => void {
  // A dropped connection or a cold relay can fail immediately. Try once more
  // with the same pictures, never after a partial answer or a withdrawal.
  let retry: ReturnType<typeof setTimeout> | undefined, cancel: (() => void) | null = null;
  let finished = false, partial = false;
  const begin = (again: boolean) => {
    if (finished) return;
    const receive = (s: AskState, transient = false) => {
      if (finished) return;
      if (s.k === 'watching' && s.fix) partial = true;
      if (again && !partial && transient && s.k === 'no') {
        retry = setTimeout(() => begin(false), 450);
        return;
      }
      finished = s.k === 'answered' || s.k === 'cancelled' || s.k === 'no';
      on(s);
    };
    try { cancel = attempt(to, headers, body, start, jump, receive); }
    catch { receive({ k: 'no', why: 'no-server', text: WHY['no-server'][0], again: true }); }
  };
  begin(true);
  return () => {
    if (finished) return;
    finished = true;
    clearTimeout(retry);
    cancel?.();
    on({ k: 'cancelled' });
  };
}

function attempt(to: string, headers: Record<string, string>, body: Blob | string, start: number, jump: boolean, on: (s: AskState, transient?: boolean) => void): () => void {
  let over = false;
  const req = new XMLHttpRequest();
  const end = (s: AskState, transient = false) => {
    if (over) return;
    over = true;
    req.abort();
    on(s, transient);
  };
  const no = (why: NoWhy, transient = false) => end({ k: 'no', why, text: WHY[why][0], again: WHY[why][1] }, transient);
  const cancel = () => end({ k: 'cancelled' });

  // XMLHttpRequest and not fetch, because only this one says when the film has been sent.
  req.open('POST', to);
  req.timeout = WAIT_MS;
  for (const [k, v] of Object.entries(headers)) req.setRequestHeader(k, v);
  req.upload.onprogress = (e) => { if (!over && e.loaded < e.total) on({ k: 'sending', part: e.loaded / e.total }); };
  req.upload.onload = () => { if (!over) on({ k: 'watching' }); };
  req.ontimeout = () => no('too-slow');
  req.onerror = () => no('no-server', true);
  /** Whole lines only: the last one may still be on its way. */
  const lines = () => req.responseText.split('\n').slice(0, -1).map(parse);
  let fix: string | undefined;
  req.onprogress = () => {
    const early = req.status === 200 && !fix ? Early.safeParse(lines()[0]).data?.fix : undefined;
    if (early && !over) on({ k: 'watching', fix: fix = early });
  };
  req.onload = () => {
    // A relay may omit the last newline. At load the final line is complete.
    const body = parse(req.responseText.trim().split('\n').at(-1) ?? ''), answer = Answer.safeParse(body);
    if (req.status === 200 && answer.success) {
      const { note } = answer.data;
      return end({ k: 'answered', note: { ...note, moments: note.moments.map((m) => ({ ...m, t: m.t + start })) } });
    }
    const why = Refusal.safeParse(body).data?.why;
    if (why === 'bad-request') return end({ k: 'no', why: 'failed', text: `Astra could not read this film. Try the next ${jump ? 'jump' : 'one'}.`, again: false });
    const transient = [502, 503, 504].includes(req.status) && (!why || why === 'astra-off' || why === 'failed');
    no(why && Object.hasOwn(WHY, why) ? (why as NoWhy) : why ? 'failed' : 'no-server', transient);
  };
  on({ k: 'sending', part: 0 });
  req.send(body);
  return cancel;
}

const OFF: Record<string, string> = {
  'signed-out': 'Astra is off: run codex login on this Mac and choose ChatGPT.',
  'no-codex': 'Astra is off: the codex command is missing on this Mac.',
  'no-ffmpeg': 'Astra is off: ffmpeg is missing on this Mac.',
};

/** What /api/health says: on this Mac what is missing, and on the public page only whether Astra is there. */
const Health = z.union([z.object({ ready: z.boolean(), astra: z.string() }), z.object({ online: z.boolean() }).transform((h) => ({ ready: h.online, astra: '' }))]);
/** If Astra can be asked now, and if not, why. Asks nothing of Astra. Never throws. */
export async function astraReady(): Promise<{ ready: boolean; text: string | null }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(6500) });
      if (!response.ok && response.status >= 500) continue;
      if (!response.ok) break;
      const health = Health.parse(await response.json());
      return { ready: health.ready, text: health.ready ? null : OFF[health.astra] ?? WHY['astra-off'][0] };
    } catch { /* One fresh check when the first connection fails. */ }
  }
  return { ready: false, text: WHY['no-server'][0] };
}
