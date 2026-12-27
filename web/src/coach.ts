import { z } from 'zod';
import type { CoachNote, JumpClip } from './contract';

/** A film of one jump, as film.ts keeps it. */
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
  /** Usually 6 to 12 seconds, longer when other films are waiting. */
  | { k: 'watching' }
  /**
   * Look at note.clear first. When it is false the film could not be judged: `why` says what was wrong with the film,
   * `fix` says how to film the next one, and good, cue and moments are empty. moments are on the clock of JumpClip.takeoff.
   */
  | { k: 'answered'; note: CoachNote }
  /** No note. Show `text`. `again` is true when asking about the same film again can work. */
  | { k: 'no'; why: NoWhy; text: string; again: boolean }
  | { k: 'cancelled' };

const MAX_FILM = 20 * 1024 * 1024;
/** The server answers within 50 s, with a note or with a reason. */
const WAIT_MS = 55_000;

const WHY: Record<NoWhy, [text: string, again: boolean]> = {
  'no-film': ['This jump has no film.', false],
  'too-big': ['This film is too long to send.', false],
  busy: ['Astra has a line of films waiting. Try again in a minute.', true],
  'too-slow': ['Astra took too long this time. Try again.', true],
  'astra-off': ['Astra is not signed in on this Mac.', true],
  'no-server': ['Astra only works on the Mac that runs Somatic.', true],
  failed: ['Astra could not answer this time. Try again.', true],
};

const Answer = z.object({
  note: z.object({
    good: z.string(), fix: z.string(), why: z.string(), cue: z.string(),
    moments: z.array(z.object({ t: z.number(), text: z.string() })), clear: z.boolean(),
  }) satisfies z.ZodType<CoachNote>,
});
const Refusal = z.object({ why: z.string() });

const parse = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

const NUMBERS = ['heightCm', 'distanceCm', 'flightMs', 'lowAngle', 'extendAngle', 'armSwing', 'takeoffAngle', 'landAngle', 'downMs', 'upMs', 'impact'] as const;

/** What goes with the film. Times count from its first picture. Plain ASCII, because it travels as a header. */
export function jumpHeader(film: JumpFilm, clip: JumpClip, goal: string): string {
  const from = (t: number) => t - film.start;
  return JSON.stringify({
    exercise: clip.exercise, goal: goal.slice(0, 200),
    times: { bottom: from(clip.rep.bottom), takeoff: from(clip.takeoff), top: from(clip.top), land: from(clip.land) },
    numbers: Object.fromEntries(NUMBERS.map((k) => [k, clip.rep[k] ?? null])),
  }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

let stop: (() => void) | null = null;

/**
 * Shows Astra the film of one jump. The film leaves this Mac here, as 14 still pictures, so call it only when the player asks
 * for it, on a screen that says so. A new film cancels the one before. Never throws. Returns the function that cancels it.
 */
export function ask(film: JumpFilm | null, clip: JumpClip, goal: string, on: (s: AskState) => void): () => void {
  stop?.();
  let over = false;
  const req = new XMLHttpRequest();
  const end = (s: AskState) => {
    if (over) return;
    over = true;
    if (stop === cancel) stop = null;
    req.abort();
    on(s);
  };
  const no = (why: NoWhy) => end({ k: 'no', why, text: WHY[why][0], again: WHY[why][1] });
  const cancel = () => end({ k: 'cancelled' });
  if (!film?.blob.size) { no('no-film'); return cancel; }
  if (film.blob.size > MAX_FILM) { no('too-big'); return cancel; }
  stop = cancel;

  // XMLHttpRequest and not fetch, because only this one says when the film has been sent.
  req.open('POST', '/api/note');
  req.timeout = WAIT_MS;
  req.setRequestHeader('content-type', 'video/mp4');
  req.setRequestHeader('x-jump', jumpHeader(film, clip, goal));
  req.upload.onprogress = (e) => { if (!over && e.loaded < e.total) on({ k: 'sending', part: e.loaded / e.total }); };
  req.upload.onload = () => { if (!over) on({ k: 'watching' }); };
  req.ontimeout = () => no('too-slow');
  req.onerror = () => no('no-server');
  req.onload = () => {
    const body = parse(req.responseText), answer = Answer.safeParse(body);
    if (req.status === 200 && answer.success) {
      const { note } = answer.data;
      return end({ k: 'answered', note: { ...note, moments: note.moments.map((m) => ({ ...m, t: m.t + film.start })) } });
    }
    const why = Refusal.safeParse(body).data?.why;
    if (why === 'bad-request') return end({ k: 'no', why: 'failed', text: 'Astra could not read this film. Try the next jump.', again: false });
    no(why && why in WHY ? (why as NoWhy) : why ? 'failed' : 'no-server');
  };
  on({ k: 'sending', part: 0 });
  req.send(film.blob);
  return cancel;
}

const OFF: Record<string, string> = {
  'signed-out': 'Astra is off: run codex login on this Mac and choose ChatGPT.',
  'no-codex': 'Astra is off: the codex command is missing on this Mac.',
  'no-ffmpeg': 'Astra is off: ffmpeg is missing on this Mac.',
};

/** If Astra can be asked now, and if not, why. Asks nothing of Astra. Never throws. */
export async function astraReady(): Promise<{ ready: boolean; text: string | null }> {
  try {
    const health = z.object({ ready: z.boolean(), astra: z.string() }).parse(await (await fetch('/api/health')).json());
    return { ready: health.ready, text: health.ready ? null : OFF[health.astra] ?? WHY['astra-off'][0] };
  } catch { return { ready: false, text: WHY['no-server'][0] }; }
}
