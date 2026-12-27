import { ACROSS, DOWN, GAP, movingBox, SIZE } from './shots';

/**
 * Keeps the last seconds of the camera as small JPEGs, in a thread of its own, and lays the ones that Astra gets on sheets.
 * sheets.ts talks to it. Nothing leaves this thread but finished sheets, and those only when they are asked for.
 */
export type ToSheets =
  | { k: 'picture'; picture: VideoFrame | ImageBitmap; t: number }
  /** The pictures closest to `at`, and the part of them to show, as shares of the picture. Without `box` it is the part where something moves. */
  | { k: 'cut'; id: number; at: number[]; box: Box | null }
  | { k: 'clear' };
export interface Box { x: number; y: number; w: number; h: number }
export interface Cut { jpeg: Uint8Array<ArrayBuffer>; pictures: { t: number }[] }
export type FromSheets = { k: 'kept'; t: number; moved: number; bytes: number; ms: number } | { k: 'cut'; id: number; sheets: Cut[] | null };

const KEEP_MS = 7000, MAX_BYTES = 60 * 1024 * 1024;
/** Wide enough that a body which fills half of the picture still fills its place on the sheet. */
const WIDE = 960;
/** For seeing how much moves: a tiny grey picture, against the one about 130 ms before. */
const W = 48, H = 27, STEP_MS = 120, CHANGED = 18;
const SMALL = 160;
/** All sheets together fit into one question. */
const MAX_SHEET = 280 * 1024;

const kept: { t: number; jpeg: Blob; gray: Uint8Array }[] = [];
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

async function cut(at: number[], box: Box | null): Promise<Cut[] | null> {
  const chosen = new Set<(typeof kept)[number]>();
  for (const t of at) {
    let best = kept[0];
    for (const p of kept) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    if (best) chosen.add(best);
  }
  const all = [...chosen].sort((a, b) => a.t - b.t);
  // Fewer do not show a movement.
  if (all.length < 5) return null;
  const pictures = await Promise.all(all.map((p) => createImageBitmap(p.jpeg)));
  try {
    if (!box) {
      const c = paper(SMALL, SMALL, true), gray = new Uint8Array(SMALL * SMALL * all.length);
      pictures.forEach((p, i) => { c.drawImage(p, 0, 0, SMALL, SMALL); gray.set(grayOf(c, SMALL, SMALL), i * SMALL * SMALL); });
      box = movingBox(gray, SMALL, SMALL, all.length);
    }
    const sx = box.x * pictures[0].width, sy = box.y * pictures[0].height, sw = box.w * pictures[0].width, sh = box.h * pictures[0].height;
    const k = SIZE / Math.max(sw, sh), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k)), sheets: Cut[] = [];
    for (let from = 0; from < all.length; from += ACROSS * DOWN) {
      const mine = all.slice(from, from + ACROSS * DOWN), c = paper(ACROSS * w + (ACROSS - 1) * GAP, DOWN * h + (DOWN - 1) * GAP);
      c.fillStyle = '#fff';
      c.fillRect(0, 0, c.canvas.width, c.canvas.height);
      c.imageSmoothingQuality = 'high';
      mine.forEach((_, i) => c.drawImage(pictures[from + i], sx, sy, sw, sh, (i % ACROSS) * (w + GAP), Math.floor(i / ACROSS) * (h + GAP), w, h));
      let jpeg: Blob;
      for (let quality = 0.86; ; quality -= 0.12) { jpeg = await c.canvas.convertToBlob({ type: 'image/jpeg', quality }); if (jpeg.size <= MAX_SHEET || quality < 0.4) break; }
      sheets.push({ jpeg: new Uint8Array(await jpeg.arrayBuffer()), pictures: mine.map(({ t }) => ({ t })) });
    }
    return sheets;
  } finally { pictures.forEach((p) => p.close()); }
}

/** One after the other, so that a cut sees every picture that came before it. */
let line: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToSheets>) => {
  if (data.k === 'picture') line = line.then(() => keep(data.picture, data.t)).catch((e) => { send({ k: 'kept', t: data.t, moved: 0, bytes, ms: -1 }); console.warn('sheets: a picture was left out.', e); });
  else if (data.k === 'cut') line = line.then(() => cut(data.at, data.box)).catch(() => null).then((sheets) => send({ k: 'cut', id: data.id, sheets }, sheets?.map((s) => s.jpeg.buffer)));
  else line = line.then(() => { kept.length = 0; bytes = 0; });
};
