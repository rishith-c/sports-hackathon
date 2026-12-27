import { ACROSS, DOWN, GAP, movingBox, SIZE } from './shots';

/**
 * Keeps the last seconds of the camera as small JPEGs, in a thread of its own, and lays the ones that Astra gets on sheets.
 * sheets.ts talks to it. Nothing leaves this thread but finished sheets, and those only when they are asked for.
 */
export type ToSheets =
  | { k: 'picture'; picture: VideoFrame | ImageBitmap; t: number }
  /** The pictures closest to `at`, and the part of them to show, as shares of the picture. Without `box` it is the part where something moves. */
  | { k: 'cut'; id: number; at: number[]; box: Box | null }
  /** One repetition has counted: its two pictures stay here until the set is over, because a set takes longer than KEEP_MS. */
  | { k: 'hold'; n: number; first: Named; second: Named }
  /** All that are held, on sheets of their own. After that none is held. */
  | { k: 'set'; id: number }
  | { k: 'forget' }
  | { k: 'clear' };
export interface Box { x: number; y: number; w: number; h: number }
/** One moment, and the word that is written on its picture after the number. */
export interface Named { t: number; name: string }
export interface Cut { jpeg: Uint8Array<ArrayBuffer>; pictures: { t: number; /** Which repetition, on the sheets of a set. */ n?: number }[] }
export type FromSheets = { k: 'kept'; t: number; moved: number; bytes: number; ms: number } | { k: 'cut'; id: number; sheets: Cut[] | null };

const KEEP_MS = 7000, MAX_BYTES = 60 * 1024 * 1024;
/** Wide enough that a body which fills half of the picture still fills its place on the sheet. */
const WIDE = 960;
/** For seeing how much moves: a tiny grey picture, against the one about 130 ms before. */
const W = 48, H = 27, STEP_MS = 120, CHANGED = 18;
const SMALL = 160;
/** All sheets together fit into one question. */
const MAX_SHEET = 280 * 1024;
/** A set: two sheets with bigger pictures. A picture further away than this does not show the moment any more. */
const MAX_REPS = 12, SET_SIZE = 500, MAX_SET_SHEET = 390 * 1024, NEAR_MS = 200;

interface Kept { t: number; jpeg: Blob; gray: Uint8Array }
const kept: Kept[] = [];
let held: { n: number; p: Kept; name: string }[][] = [];
let bytes = 0, big: OffscreenCanvas | null = null, tiny: OffscreenCanvasRenderingContext2D | null = null;
const send = (m: FromSheets, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
const paper = (w: number, h: number, read = false) => new OffscreenCanvas(w, h).getContext('2d', { alpha: false, willReadFrequently: read })!;

function grayOf(c: OffscreenCanvasRenderingContext2D, w: number, h: number): Uint8Array {
  const { data } = c.getImageData(0, 0, w, h), out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 151 + data[i * 4 + 2] * 28) >> 8;
  return out;
}

async function keep(picture: VideoFrame | ImageBitmap, t: number) {
  const began = performance.now();
  let ctx: OffscreenCanvasRenderingContext2D;
  try {
    const pw = 'displayWidth' in picture ? picture.displayWidth : picture.width, ph = 'displayHeight' in picture ? picture.displayHeight : picture.height;
    const k = Math.min(1, WIDE / Math.max(pw, ph)), w = Math.round(pw * k), h = Math.round(ph * k);
    if (!big || big.width !== w || big.height !== h) big = new OffscreenCanvas(w, h);
    ctx = big.getContext('2d', { alpha: false })!;
    ctx.drawImage(picture, 0, 0, w, h);
  } finally { picture.close(); }
  tiny ??= paper(W, H, true);
  tiny.drawImage(big, 0, 0, W, H);
  const gray = grayOf(tiny, W, H), before = kept.filter((p) => p.t <= t - STEP_MS).at(-1)?.gray;
  let moved = 0;
  if (before) for (let i = 0; i < gray.length; i++) if (Math.abs(gray[i] - before[i]) > CHANGED) moved++;
  const jpeg = await big.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  kept.push({ t, jpeg, gray });
  bytes += jpeg.size;
  while (kept.length && (kept[0].t < t - KEEP_MS || bytes > MAX_BYTES)) bytes -= kept.shift()!.jpeg.size;
  send({ k: 'kept', t, moved: moved / gray.length, bytes, ms: performance.now() - began });
}

const nearest = (t: number) => kept.reduce<Kept | undefined>((best, p) => (!best || Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), undefined);

function hold(n: number, first: Named, second: Named) {
  const a = nearest(first.t), b = nearest(second.t);
  // Without both of its pictures nobody can judge it.
  if (!a || !b || b.t <= a.t || Math.abs(a.t - first.t) > NEAR_MS || Math.abs(b.t - second.t) > NEAR_MS) return;
  held = [...held, [{ n, p: a, name: `${n} ${first.name}` }, { n, p: b, name: `${n} ${second.name}` }]].slice(-MAX_REPS);
}

async function cutSet(): Promise<Cut[] | null> {
  const all = held.flat();
  held = [];
  // The whole picture: a tracker that loses the feet in loose trousers would cut them off.
  return all.length ? lay(all.map((h) => h.p), { x: 0, y: 0, w: 1, h: 1 }, SET_SIZE, MAX_SET_SHEET, all) : null;
}

async function cut(at: number[], box: Box | null): Promise<Cut[] | null> {
  const all = [...new Set(at.flatMap((t) => nearest(t) ?? []))].sort((a, b) => a.t - b.t);
  // Fewer do not show a movement.
  return all.length < 5 ? null : lay(all, box, SIZE, MAX_SHEET);
}

/** Four across and three down. Without `box` it is the part where something moves. */
async function lay(all: Kept[], box: Box | null, size: number, most: number, names?: { n: number; name: string }[]): Promise<Cut[]> {
  const pictures = await Promise.all(all.map((p) => createImageBitmap(p.jpeg)));
  try {
    if (!box) {
      const c = paper(SMALL, SMALL, true), gray = new Uint8Array(SMALL * SMALL * all.length);
      pictures.forEach((p, i) => { c.drawImage(p, 0, 0, SMALL, SMALL); gray.set(grayOf(c, SMALL, SMALL), i * SMALL * SMALL); });
      box = movingBox(gray, SMALL, SMALL, all.length);
    }
    const sx = box.x * pictures[0].width, sy = box.y * pictures[0].height, sw = box.w * pictures[0].width, sh = box.h * pictures[0].height;
    const k = size / Math.max(sw, sh), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k)), sheets: Cut[] = [];
    for (let from = 0; from < all.length; from += ACROSS * DOWN) {
      const mine = all.slice(from, from + ACROSS * DOWN), c = paper(ACROSS * w + (ACROSS - 1) * GAP, DOWN * h + (DOWN - 1) * GAP);
      c.fillStyle = '#fff';
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
      c.imageSmoothingQuality = 'high';
      c.font = '600 30px sans-serif';
      c.textBaseline = 'top';
      mine.forEach((_, i) => {
        const x = (i % ACROSS) * (w + GAP), y = Math.floor(i / ACROSS) * (h + GAP), name = names?.[from + i].name;
        c.drawImage(pictures[from + i], sx, sy, sw, sh, x, y, w, h);
        if (!name) return;
        c.fillStyle = '#000';
        c.fillRect(x, y, c.measureText(name).width + 20, 42);
        c.fillStyle = '#fff';
        c.fillText(name, x + 10, y + 7);
      });
      let jpeg: Blob;
      for (let quality = 0.86; ; quality -= 0.12) { jpeg = await c.canvas.convertToBlob({ type: 'image/jpeg', quality }); if (jpeg.size <= most || quality < 0.4) break; }
      sheets.push({ jpeg: new Uint8Array(await jpeg.arrayBuffer()), pictures: mine.map(({ t }, i) => (names ? { t, n: names[from + i].n } : { t })) });
    }
    return sheets;
  } finally { pictures.forEach((p) => p.close()); }
}

/** One after the other, so that a cut sees every picture that came before it. */
let line: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToSheets>) => {
  if (data.k === 'picture') line = line.then(() => keep(data.picture, data.t)).catch((e) => { send({ k: 'kept', t: data.t, moved: 0, bytes, ms: -1 }); console.warn('sheets: a picture was left out.', e); });
  else if (data.k === 'cut') line = line.then(() => cut(data.at, data.box)).catch(() => null).then((sheets) => send({ k: 'cut', id: data.id, sheets }, sheets?.map((s) => s.jpeg.buffer)));
  else if (data.k === 'set') line = line.then(cutSet).catch(() => null).then((sheets) => send({ k: 'cut', id: data.id, sheets }, sheets?.map((s) => s.jpeg.buffer)));
  else if (data.k === 'hold') line = line.then(() => hold(data.n, data.first, data.second));
  else if (data.k === 'forget') line = line.then(() => { held = []; });
  else line = line.then(() => { kept.length = 0; bytes = 0; held = []; });
};
