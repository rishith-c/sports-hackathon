import './ui/tokens.css';
import './ui/play.css';
import { Place } from './cloud/place';
import { loadSplat } from './cloud/splat';
import { button, el, mount } from './ui/game';

/** The player's own room or field in 3D: a photo from the camera or a file, sent to our server on this Mac, and back as a place to jump in. */

/** Anything that shows a picture now: the page's camera, a canvas or an image. */
export type Picture = HTMLVideoElement | HTMLCanvasElement | HTMLImageElement;
export interface PlaceOptions {
  /** The camera's picture right now, or null when there is none. */
  picture(): Picture | null;
  /** The place is ready: give it to stage.show(). */
  onPlace(place: Place): void;
  onBack(): void;
  /** The true height of the camera above the floor in metres, when the page knows it. */
  eye?(): number | null;
}

/** SHARP looks at 1536 dots a side, so more than this is only slower. */
const SIDE = 2048;
const MAX_BYTES = 30 * 1024 * 1024;
const MISSING = 'The 3D model is not installed on this Mac, so this does not work here yet.';
const WHY: Record<string, string> = {
  'place-missing': MISSING,
  'too-big': 'This photo is too big. Pick one under 30 MB.',
  'bad-request': 'This picture could not be read. Use a JPEG or PNG.',
  busy: 'Another place is being made. Try again in a minute.',
  'too-slow': 'This Mac is too busy right now. Try again.',
};
const FAILED = 'That did not work this time. Try again, or take another photo.';

/** One still picture, as a JPEG. */
export async function still(from: Picture): Promise<Blob> {
  const [w, h] = from instanceof HTMLVideoElement ? [from.videoWidth, from.videoHeight] : from instanceof HTMLImageElement ? [from.naturalWidth, from.naturalHeight] : [from.width, from.height];
  if (!w || !h) throw new Error('bad-request');
  const k = Math.min(1, SIDE / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d')!.drawImage(from, 0, 0, c.width, c.height);
  return new Promise((done, no) => c.toBlob((b) => (b ? done(b) : no(new Error('bad-request'))), 'image/jpeg', 0.95));
}

/** true: the model is here. false: it is not. null: our server did not answer. */
export async function placeReady(): Promise<boolean | null> {
  try { const r = await fetch('/api/place'); return r.ok ? ((await r.json()) as { state?: unknown }).state === 'ready' : null; } catch { return null; }
}

/** Sends the photo to the server on this Mac and builds the place. Throws an Error with one of the reasons above, or another. */
export async function makePlace(photo: Blob, signal: AbortSignal, eye?: number): Promise<Place> {
  if (photo.size > MAX_BYTES) throw new Error('too-big');
  const r = await fetch('/api/place', { method: 'POST', body: photo, signal, headers: { 'content-type': 'application/octet-stream' } });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { why?: string } | null)?.why ?? 'failed');
  const url = URL.createObjectURL(await r.blob());
  try { const splat = await loadSplat(url); if (signal.aborted) { splat.dispose(); throw signal.reason; } return new Place(splat, eye); } finally { URL.revokeObjectURL(url); }
}

const CSS = `
.pl-shown { width: 100%; max-height: 34vh; margin-top: 24px; border-radius: var(--r-m); object-fit: cover; }
.pl-does { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
.so .pl-does .so-quiet { height: 64px; border-radius: 32px; padding: 0 26px; }
.pl-small { margin-top: 10px; color: var(--soft); font-size: 15px; }
.pl-bar { position: fixed; left: var(--edge); bottom: var(--edge); z-index: 2; display: flex; align-items: center; gap: 14px; padding: 14px 16px 14px 24px; }
.pl-bar small { display: block; color: var(--soft); font-size: 15px; }
`;
const CREDIT = 'Made with Apple’s SHARP research model.';
let styled = false;

/** The screen to make a place. It cleans up after itself when another screen takes its host. */
export function placeScreen(host: HTMLElement, opts: PlaceOptions): void {
  if (!styled) { styled = true; document.head.append(el('style', '', CSS)); }
  let work: AbortController | null = null, shown = '';
  const drop = () => { if (shown) URL.revokeObjectURL(shown); shown = ''; };
  const leave = () => { work?.abort(); work = null; drop(); opts.onBack(); };

  const ask = (note: string | null, works = true) => {
    const file = el('input'); Object.assign(file, { type: 'file', accept: 'image/jpeg,image/png,image/webp', hidden: true });
    file.onchange = () => { const f = file.files?.[0]; if (f) void make(f); };
    const now = opts.picture(), take = button('Take the photo', 'so-go', () => { const p = opts.picture(); if (p) still(p).then(make, () => ask(WHY['bad-request'])); });
    const pick = button('Choose a photo', now ? 'so-quiet' : 'so-go', () => file.click());
    take.disabled = pick.disabled = !works;
    const says = el('p', 'sp-note', note ?? ''); says.setAttribute('role', 'status'); says.hidden = !note;
    mount(host, el('section', 'so sp-side', el('div', 'so-glass sp-panel',
      button('Back', 'so-quiet sp-back', leave),
      el('h1', '', 'Jump in your own place'),
      el('p', 'sp-lead', 'One photo of your room or field, and your athlete jumps in it, in 3D.'),
      el('p', 'sp-note', 'Hold the camera level, show some free floor, and keep people out of the picture.'),
      ...(works ? [el('div', 'pl-does', ...(now ? [take] : []), pick, file)] : []), says,
      el('p', 'sp-note', 'The photo stays on this Mac.'), el('p', 'pl-small', CREDIT))));
  };

  const make = async (photo: Blob) => {
    const mine = work = new AbortController(), start = performance.now(), picture = el('img', 'pl-shown'), time = el('p', 'sp-note', '');
    drop(); shown = URL.createObjectURL(photo); picture.src = shown; picture.alt = 'Your photo'; time.setAttribute('role', 'timer');
    const tick = () => { time.textContent = `${Math.round((performance.now() - start) / 1000)} s. It usually takes about half a minute.`; };
    tick();
    const timer = setInterval(() => { if (time.isConnected) tick(); else { clearInterval(timer); mine.abort(); } }, 500);
    mount(host, el('section', 'so sp-side', el('div', 'so-glass sp-panel',
      button('Stop', 'so-quiet sp-back', () => { mine.abort(); ask(null); }), el('h1', '', 'Making it 3D'), picture, time, el('p', 'pl-small', CREDIT))));
    try {
      const place = await makePlace(photo, mine.signal, opts.eye?.() ?? undefined);
      drop(); done(place); opts.onPlace(place);
    } catch (e) {
      if (!mine.signal.aborted) ask(WHY[(e as Error).message] ?? FAILED, (e as Error).message !== 'place-missing');
    } finally { clearInterval(timer); }
  };

  const done = (place: Place) => mount(host, el('section', 'so', el('div', 'so-glass pl-bar',
    el('p', '', 'Your place, from one photo.', el('small', '', place.settled.floor.sure ? CREDIT : `No floor was found, so the height is a guess. ${CREDIT}`)),
    button('Another photo', 'so-quiet', () => ask(null)), button('Back', 'so-quiet', leave))));

  ask(null);
  void placeReady().then((ready) => { if (ready !== true && !work && host.querySelector('.sp-panel')) ask(ready === false ? MISSING : 'This only works on the Mac that runs Somatic.', false); });
}
