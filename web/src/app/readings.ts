import { z } from 'zod';
import type { AutoState } from '../auto';
import type { AstraNote } from '../coach';
import { METRICS, PUNCHES, type Rep } from '../contract';
import { MOVES } from '../moves/library';
import type { SessionState } from './types';

/** Course marks hold personal bests. This is the local record of individual attempts, including misses. */
const KEY = 'somatic.readings.v1', LIMIT = 300;
type Store = Pick<Storage, 'getItem' | 'setItem'>;
type Answer = Pick<AutoState, 'clip' | 'uncounted' | 'note'> & { firstRepN?: number };
const text = z.string().transform(t => t.slice(0, 500));
const number = z.number().nullable().catch(null);
const verdict = z.object({ n: z.number().int().positive(), clean: z.boolean().nullable(), real: z.boolean().nullable(), reason: text });
const reply = z.object({
  clear: z.boolean(), good: text, fix: text, why: text, cue: text, drill: text, say: text,
  better: z.enum(['first', 'yes', 'partly', 'no']), verdict: verdict.nullable(),
  moments: z.array(z.object({ t: z.number(), text })).max(20),
});

// An allowlist on both load and save. A clip or a new field on a tracker
// result must never cause a film, pictures or a skeleton to reach disk.
const metrics = Object.fromEntries(METRICS.map(k => [k, number.optional()])) as Record<typeof METRICS[number], z.ZodOptional<typeof number>>;
const rep = z.object({
  ...metrics, lowAngle: number, lineOff: number, downMs: number, upMs: number, shake: number, headTilt: number,
  n: z.number().int().positive(), start: z.number(), bottom: z.number(), end: z.number(),
  seenBy: z.enum(['airpods', 'camera', 'both']), hand: z.enum(['left', 'right']).nullish(), punch: z.enum(PUNCHES).nullish(), flaw: text.nullish(),
  front: z.object({ depth: number, left: number, right: number, flare: number, sag: z.null() }).optional(),
});
const row = z.object({
  id: text, at: z.iso.datetime(), lesson: text, title: text, exercise: text, move: text.nullable(), rep,
  jump: z.object({ takeoff: z.number(), top: z.number(), land: z.number(), heightError: number, distanceErrorCm: number,
    stepped: z.boolean().optional(), cut: z.boolean().optional() }).nullable(),
  astra: reply.nullable(), firstAstra: reply.optional(),
});
export type Reading = z.infer<typeof row>;

// A new navigation gets a new camera clock. Replays and repeated draws of the
// same performance.now() interval keep the same key.
const key = (r: Rep) => `${performance.timeOrigin}:${r.start}:${r.end}:${r.n}`;

export class Readings {
  private data = new Map<string, Reading>();
  private noted = new WeakSet<AstraNote>();
  private previous: Rep[] | undefined;
  private timer?: ReturnType<typeof setTimeout>;
  private dirty = false;
  failed = false;

  constructor(private readonly store?: Store) {
    try {
      const raw = (store ?? localStorage).getItem(KEY);
      if (!raw) return;
      const entries: unknown = JSON.parse(raw);
      if (Array.isArray(entries)) for (const entry of entries.slice(-LIMIT)) {
        const parsed = row.safeParse(entry);
        if (parsed.success) this.data.set(parsed.data.id, parsed.data);
      }
    } catch { this.failed = true; }
  }

  /** Oldest first. The latest 300 remain available even when storage is blocked. */
  get rows(): readonly Reading[] { return [...this.data.values()]; }

  /** Call after auto.phase on each draw. Session appends reps immutably. */
  observe(s: SessionState, a: Answer, practice: boolean) {
    if (practice || !('reps' in s) || s.madeUp || s.lastJump?.madeUp || !s.reps.length) return;
    if (s.reps !== this.previous) {
      this.previous = s.reps;
      const move = s.move?.name ?? null;
      const exercise = move ? Object.entries(MOVES).find(([, m]) => m.name === move)?.[0] ?? move : s.lesson.spec.exercise;
      for (const r of s.reps.slice(-LIMIT)) {
        const id = key(r);
        if (this.data.has(id)) continue;
        const jump = s.lastJump && key(s.lastJump.rep) === id ? s.lastJump : null;
        const parsed = row.safeParse({ id, at: new Date().toISOString(), exercise, move, lesson: s.lesson.id, title: s.lesson.title, rep: r, jump, astra: null });
        if (!parsed.success) continue;
        this.data.set(id, parsed.data);
        if (this.data.size > LIMIT) this.data.delete(this.data.keys().next().value!);
        this.schedule();
      }
    }
    const { note, clip } = a;
    if (!note || a.uncounted || clip?.madeUp || this.noted.has(note)) return;
    this.noted.add(note);
    // A late jump note belongs to that clip, never to the newest jump.
    // For whole sets Astra gives a verdict per Rep.n, across all sets.
    const attach = (r: Rep, v: unknown) => {
      const item = this.data.get(key(r));
      if (!item) return;
      const parsed = reply.safeParse({ ...note, moments: note.moments.slice(0, 20), verdict: v });
      if (!parsed.success) return;
      // Keep the individual correction when the set verdict replaces it.
      const firstAstra = v && item.astra && !item.astra.verdict ? item.astra : item.firstAstra;
      this.data.set(item.id, { ...item, firstAstra, astra: parsed.data });
      this.schedule();
    };
    if (clip) attach(clip.rep, null);
    else if (a.firstRepN || (!note.reps && note.clear && s.move?.name === MOVES.pushup.name)) {
      const first = s.reps.find(r => r.n === (a.firstRepN ?? 1) && r.seenBy !== 'airpods');
      if (first) attach(first, null);
    }
    else for (const v of note.reps ?? []) {
      const r = s.reps.find(x => x.n === v.n && x.seenBy !== 'airpods');
      if (r) attach(r, v);
    }
  }

  private schedule() {
    this.dirty = true;
    // Keep storage and serialization out of the camera callback.
    this.timer ??= setTimeout(() => this.flush(), 0);
  }

  /** Also call on pagehide so the last attempt survives immediate navigation. */
  flush(): boolean {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.dirty) return !this.failed;
    try {
      (this.store ?? localStorage).setItem(KEY, JSON.stringify(this.rows));
      this.failed = this.dirty = false;
      return true;
    } catch { this.failed = true; return false; }
  }
}
