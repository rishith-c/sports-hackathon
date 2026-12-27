import { Looker } from './tracker-look';

/** The body tracker in a thread of its own, so it never holds up the 3D gym, and the gym never holds it up. See tracker.ts. */
const page = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent) => void) | null };
let looker: Looker | null = null;

page.onmessage = async ({ data }) => {
  if (data.open) {
    try { looker = await Looker.open(data.open.model, { base: data.open.base, thread: true }); page.postMessage({ ready: true }); }
    catch (e) { page.postMessage({ failed: String(e) }); }
    return;
  }
  const picture = data.picture as ImageBitmap;
  try { page.postMessage({ seen: looker?.look(picture, data.t) }); }
  catch (e) { page.postMessage({ problem: String(e) }); }
  finally { picture.close(); }
};
