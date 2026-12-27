// The same question to Astra as for a film, but the page has cut the sheets itself. So it works in every browser, without ffmpeg.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AstraNote } from '../src/coach';
import { ACROSS, DOWN } from '../src/shots';
import { askAstra, check, type Job, shotsFor } from './astra';
import type { CutFilm, Picture } from './cut';
import { StoppedError } from './run';
import type { Codex, Effort } from './talk/codex';

/** One sheet, four pictures across and three down. `t` is in ms from the start of the clip. */
export interface SheetIn { jpeg: Buffer; pictures: { t: number }[] }

/** Base64 and all, for the whole question. */
export const MAX_LOOK = 1.2 * 1024 * 1024;
const MAX_SHEETS = 3, EACH = ACROSS * DOWN, MAX_JPEG = 400 * 1024, MAX_SIDE = 2048, MAX_MS = 60_000, MAX_SET_MS = 900_000;
/** api.ts sweeps away what a server that was cut off left behind. */
const TEMP = 'somatic-coach-';

/** Width and height as written in the picture itself, or null when it is no JPEG. */
export function sizeOf(b: Buffer): { w: number; h: number } | null {
  if (b.length < 200 || b.readUInt16BE(0) !== 0xffd8 || b.readUInt16BE(b.length - 2) !== 0xffd9) return null;
  for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const kind = b[i + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

/** What a page sent, checked. Throws 'bad-request' or 'too-big'. A set can take minutes, and in fast punches the next one begins before the last one is all the way out. */
export function readSheets(raw: unknown, set = false): SheetIn[] {
  const bad = () => new Error('bad-request');
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_SHEETS) throw bad();
  let last = -1;
  return raw.map((s: { jpeg?: unknown; pictures?: unknown } | null) => {
    if (typeof s?.jpeg !== 'string' || !Array.isArray(s.pictures) || !s.pictures.length || s.pictures.length > EACH) throw bad();
    if (s.jpeg.length > MAX_JPEG * 1.4) throw new Error('too-big');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s.jpeg)) throw bad();
    const jpeg = Buffer.from(s.jpeg, 'base64'), size = sizeOf(jpeg);
    if (!size || !size.w || !size.h) throw bad();
    if (jpeg.length > MAX_JPEG || Math.max(size.w, size.h) > MAX_SIDE) throw new Error('too-big');
    const pictures = s.pictures.map((p: { t?: unknown } | null) => {
      const t = p?.t;
      if (typeof t !== 'number' || !(t > (set ? -1 : last)) || t > (set ? MAX_SET_MS : MAX_MS)) throw bad();
      return { t: last = t };
    });
    return { jpeg, pictures };
  });
}

/** What is on the sheets, in words. The names of the moments come from the times we measured, never from the page. */
function described(sheets: SheetIn[], files: string[], job?: Job): CutFilm {
  const all = sheets.flatMap((s) => s.pictures), what = new Map<number, string>();
  const { measured, shots } = job ? shotsFor(job, all.at(-1)!.t + 1) : { measured: false, shots: [] };
  for (const s of shots) {
    if (!s.what) continue;
    let n = 0;
    for (let i = 1; i < all.length; i++) if (Math.abs(all[i].t - s.t) < Math.abs(all[n].t - s.t)) n = i;
    // A picture that is further away does not show this moment.
    if (Math.abs(all[n].t - s.t) <= 60 && !what.has(n)) what.set(n, s.what);
  }
  const pictures: Picture[] = all.map((p, n) => ({ n, t: Math.round(p.t), what: what.get(n) ?? '' }));
  let from = 0;
  return { measured, pictures, sheets: sheets.map((s, k) => ({ file: files[k], pictures: pictures.slice(from, from += s.pictures.length) })) };
}

/** Which picture is when, for a question of your own. */
export function listOf(sheets: SheetIn[]): string {
  let n = 0;
  return sheets.map((s, k) => `Sheet ${k + 1}, left to right, top row first:\n${s.pictures.map((p) => `  picture ${++n}: ${(p.t / 1000).toFixed(2)} s`).join('\n')}`).join('\n');
}

/** Codex reads pictures from files. They are gone as soon as the answer is there. */
async function withFiles<T>(sheets: SheetIn[], work: (files: string[]) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), TEMP));
  try {
    const files = sheets.map((_, k) => join(dir, `sheet${k + 1}.jpg`));
    await Promise.all(sheets.map((s, k) => writeFile(files[k], s.jpeg)));
    return await work(files);
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/** Astra's note on one try, already checked. onFix gets the fix once, about two seconds early. */
export function astraOnSheets(job: Job, sheets: SheetIn[], onFix: (fix: string) => void, signal: AbortSignal): Promise<AstraNote> {
  return withFiles(sheets, async (files) => {
    const film = described(sheets, files, job);
    for (let left = 2; ; left--) {
      // A second try only when Astra's words broke a rule, never when the time is up.
      try { return check(await askAstra(job, film, left === 2 ? onFix : () => {}, signal), film); } catch (e) { if (left === 1 || signal.aborted || e instanceof StoppedError) throw e; }
    }
  });
}

/** Any other question about sheets, to a Codex of your own. Gives back what Astra said as JSON, not checked. */
export function lookAt(codex: Codex, text: string, schema: unknown, sheets: SheetIn[], onText: (half: string) => void, signal: AbortSignal, effort?: Effort): Promise<unknown> {
  return withFiles(sheets, async (files) => JSON.parse(await codex.ask(text, schema, onText, signal, files, effort)));
}
