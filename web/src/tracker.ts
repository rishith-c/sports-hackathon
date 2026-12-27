import { Looker, type Look } from './tracker-look';

/** The body, or null when nobody is in the picture, and how well it can be seen. */
export type OnBody = (frame: Look['frame'], framing: Look['framing']) => void;

export interface Tracker {
  /** Call it for every new picture of the camera, with the time it was filmed. */
  look(video: HTMLVideoElement, t: number): void;
  close(): void;
  /** False when this browser cannot run the tracker beside the page. It then runs in the page itself. */
  beside: boolean;
}

/** How long the tracker's thread may take to load before the page does it itself. The model is 9 MB, from this computer. */
const LOAD_MS = 20_000;

/**
 * Finds the body in the camera's pictures. It works in its own thread, and always takes the newest picture: one that arrives while it
 * is busy waits, and is thrown away when a newer one comes. So a slow computer sees fewer pictures, but never old ones.
 */
export async function openTracker(model: 'full' | 'lite', onBody: OnBody): Promise<Tracker> {
  try { return await besideThePage(model, onBody); } catch (e) { console.warn('The body tracker runs in the page:', e); }
  const looker = await Looker.open(model);
  let open = true;
  return { beside: false, close() { open = false; }, look(video, t) { if (!open) return; const { frame, framing } = looker.look(video, t); onBody(frame, framing); } };
}

async function besideThePage(model: 'full' | 'lite', onBody: OnBody): Promise<Tracker> {
  const worker = new Worker(new URL('./tracker.worker.ts', import.meta.url), { type: 'module' });
  await new Promise<void>((done, fail) => {
    const late = setTimeout(() => fail(new Error('It took too long to load.')), LOAD_MS);
    const end = (problem?: string) => { clearTimeout(late); if (problem) fail(new Error(problem)); else done(); };
    worker.onmessage = ({ data }) => end(data.failed);
    worker.onerror = (e) => end(e.message || 'It could not start.');
    worker.postMessage({ open: { model, base: new URL('.', document.baseURI).href.replace(/\/$/, '') } });
  }).catch((e) => { worker.terminate(); throw e; });

  let busy = false, waiting: { picture: ImageBitmap; t: number } | null = null, newest = -Infinity, open = true;
  const send = (picture: ImageBitmap, t: number) => { busy = true; worker.postMessage({ picture, t }, [picture]); };
  worker.onmessage = ({ data }) => {
    busy = false;
    if (waiting) { const w = waiting; waiting = null; send(w.picture, w.t); }
    if (data.problem) console.error(data.problem);
    if (data.seen && open) onBody(data.seen.frame, data.seen.framing);
  };
  return {
    beside: true,
    look(video, t) {
      newest = Math.max(newest, t);
      void createImageBitmap(video).then((picture) => {
        // Pictures can be copied out of order. Only the newest counts.
        if (!open || t < newest) { picture.close(); return; }
        if (!busy) { send(picture, t); return; }
        waiting?.picture.close();
        waiting = { picture, t };
      }, () => { /* The camera has just stopped. */ });
    },
    close() { open = false; waiting?.picture.close(); worker.terminate(); },
  };
}
