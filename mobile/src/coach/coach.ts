import { z } from 'zod';
import type { CoachNote, JumpClip } from '../../../web/src/contract';
import type { CoachState, NoReason, PairResult } from './types';

/** What the phone does for the coach. index.ts makes the real one, so this file runs anywhere. */
export interface Phone {
  /** Size of a film in bytes. 0 when it is not there. */
  size(uri: string): number;
  /** Rejects when the Mac cannot be reached or the signal fires. Any answer from the Mac resolves. */
  upload(uri: string, url: string, headers: Record<string, string>, onPart: (part: number) => void, signal: AbortSignal): Promise<{ status: number; body: string }>;
  store: { getItem(key: string): Promise<string | null>; setItem(key: string, value: string): Promise<unknown>; removeItem(key: string): Promise<unknown> };
}

const KEY = 'somatic.coach';
const PORT = 8791;
const MAX_FILM = 20 * 1024 * 1024;
/** Nothing more could be sent for this long. */
const STUCK_MS = 15_000;
/** The Mac answers within 50 s, with a note or with a reason. */
const WATCH_MS = 55_000;
/** The first time, iOS asks if the app may use the local network, and calls fail until the player says yes. */
const PAIR_MS = 15_000;

const WHY: Record<NoReason, [text: string, again: boolean]> = {
  'not-paired': ['Connect your Mac in settings to ask Astra.', false],
  'no-film': ['This jump has no film.', false],
  'too-big': ['This film is too big to send. Film a shorter one.', false],
  'no-server': ['Your Mac did not answer. Check that the coach is running and that both are on the same network.', true],
  'wrong-code': ['The code on your Mac has changed. Connect again in settings.', true],
  busy: ['Astra has a line of films waiting. Try again in a minute.', true],
  'too-slow': ['Astra took too long this time. Try again.', true],
  'astra-off': ['Astra is not signed in on your Mac.', true],
  failed: ['Astra could not answer this time. Try again.', true],
};

const NO_PAIR = {
  'bad-address': 'That address does not look right. Copy it from the window on your Mac.',
  'bad-code': 'The code has six digits. Copy it from the window on your Mac.',
  'no-server': 'No answer from your Mac. Check that the coach is running, that both are on the same network, and that Local Network is on for Somatic in iPhone settings.',
  'wrong-code': 'That code does not match the one on your Mac.',
  'too-many': 'Too many wrong codes. Wait a minute, then try again.',
  'astra-off': 'Your Mac answered, but Astra is not signed in there.',
} as const;

const Pair = z.object({ address: z.string(), code: z.string() });
const Health = z.object({ app: z.literal('somatic-coach'), ready: z.boolean() });
const Note = z.object({
  good: z.string(), fix: z.string(), why: z.string(), cue: z.string(),
  moments: z.array(z.object({ t: z.number(), text: z.string() })), clear: z.boolean(),
}) satisfies z.ZodType<CoachNote>;
const Refusal = z.object({ why: z.string() });

const parse = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };

/** "172.20.10.2", "my-mac.local" or a whole http address, as host:port. null when it is none of these. */
export function hostOf(address: string): string | null {
  const m = /^(?:http:\/\/)?([a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?\/?$/i.exec(address.trim());
  return m ? `${m[1].toLowerCase()}:${m[2] ?? PORT}` : null;
}

const NUMBERS = ['heightCm', 'distanceCm', 'flightMs', 'lowAngle', 'extendAngle', 'armSwing', 'takeoffAngle', 'landAngle', 'downMs', 'upMs', 'impact'] as const;

/** What goes with the film. Times count from its first picture. Plain ASCII, because it travels as a header. */
export function jumpHeader(clip: JumpClip, goal: string): string {
  const first = clip.frames[0]?.t ?? NaN, from = (t: number) => t - first;
  return JSON.stringify({
    exercise: clip.exercise, goal: goal.slice(0, 200),
    times: { bottom: from(clip.rep.bottom), takeoff: from(clip.takeoff), top: from(clip.top), land: from(clip.land) },
    numbers: Object.fromEntries(NUMBERS.map((k) => [k, clip.rep[k] ?? null])),
  }).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function makeCoach(phone: Phone) {
  let stop: (() => void) | null = null;

  const saved = async () => {
    const p = Pair.safeParse(parse((await phone.store.getItem(KEY).catch(() => null)) ?? ''));
    return p.success ? p.data : null;
  };

  /** Checks the address and the code with the Mac, and keeps them on this phone when both are right. Never throws. */
  async function pair(address: string, code: string): Promise<PairResult> {
    const no = (why: keyof typeof NO_PAIR): PairResult => ({ ok: false, why, text: NO_PAIR[why] });
    const host = hostOf(address), digits = code.replace(/\s/g, '');
    if (!host) return no('bad-address');
    if (!/^\d{6}$/.test(digits)) return no('bad-code');
    for (const until = Date.now() + PAIR_MS; ;) {
      const limit = new AbortController(), timer = setTimeout(() => limit.abort(), 5000);
      try {
        const res = await fetch(`http://${host}/health`, { headers: { 'x-code': digits }, signal: limit.signal });
        if (res.status === 401) return no('wrong-code');
        if (res.status === 429) return no('too-many');
        const health = Health.safeParse(parse(await res.text()));
        if (!health.success) return no('no-server');
        if (!health.data.ready) return no('astra-off');
        await phone.store.setItem(KEY, JSON.stringify({ address: host, code: digits }));
        return { ok: true };
      } catch {
        if (Date.now() > until) return no('no-server');
        await new Promise((r) => setTimeout(r, 1000));
      } finally { clearTimeout(timer); }
    }
  }

  /**
   * Sends one film to the player's own Mac, where Astra looks at it. Call it only when the player taps to send.
   * onState always ends with note, none or cancelled. A new film cancels the one before. Never throws.
   * Returns the function that cancels this one.
   */
  function send(clip: JumpClip, goal: string, onState: (s: CoachState) => void): () => void {
    stop?.();
    const cut = new AbortController();
    let over = false, late: NoReason = 'no-server', timer: ReturnType<typeof setTimeout> | undefined;
    const end = (s: CoachState) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (stop === cancelThis) stop = null;
      onState(s);
      cut.abort();
    };
    const none = (why: NoReason) => end({ k: 'none', why, text: WHY[why][0], again: WHY[why][1] });
    const wait = (ms: number, why: NoReason) => { clearTimeout(timer); late = why; timer = setTimeout(() => none(late), ms); };
    const cancelThis = () => end({ k: 'cancelled' });
    stop = cancelThis;

    void (async () => {
      const mac = await saved();
      if (over) return;
      if (!mac) return none('not-paired');
      const size = clip.video ? phone.size(clip.video) : 0;
      if (!clip.video || !size) return none('no-film');
      if (size > MAX_FILM) return none('too-big');
      onState({ k: 'sending', part: 0 });
      wait(STUCK_MS, 'no-server');
      let sent = false;
      const res = await phone.upload(clip.video, `http://${mac.address}/clip`, { 'x-code': mac.code, 'x-jump': jumpHeader(clip, goal), 'content-type': 'video/mp4' }, (part) => {
        if (over || sent) return;
        sent = part >= 1;
        onState(sent ? { k: 'watching' } : { k: 'sending', part });
        wait(sent ? WATCH_MS : STUCK_MS, sent ? 'too-slow' : 'no-server');
      }, cut.signal);
      const body = parse(res.body);
      if (res.status === 200) {
        const note = z.object({ note: Note }).safeParse(body);
        return note.success ? end({ k: 'note', note: note.data.note }) : none('failed');
      }
      const why = Refusal.safeParse(body).data?.why;
      if (why === 'bad-request') return end({ k: 'none', why: 'failed', text: 'Astra could not read this film. Try the next jump.', again: false });
      none(why === 'too-many' ? 'wrong-code' : why && why in WHY ? (why as NoReason) : 'failed');
    })().catch(() => none('no-server'));
    return cancelThis;
  }

  return {
    pair,
    /** The Mac's address when one is connected, or null. */
    paired: async () => (await saved())?.address ?? null,
    /** Forgets the Mac, and stops a film on its way there. */
    forget: async () => { stop?.(); await phone.store.removeItem(KEY).catch(() => {}); },
    send,
    /** Stops the film on its way, if there is one. The Mac deletes it too. */
    cancel: () => stop?.(),
  };
}
