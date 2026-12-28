import { bodyFrames, delegateFor, openBody, type Body, type Seen } from '../app/track';
import type { ToWorker } from '../pose-worker';

type Tell = (seen: Seen) => void;
// true retains the front push-up fallback. Partial views keep the hidden-joint mask.
type Mode = boolean | 'partial';
const framing = (mode: Mode) => mode === 'partial' ? false : mode ? 'pushup' : true;
export interface LiveTracker {
  read(video: HTMLVideoElement, t: number, tell: Tell, mode?: Mode): void;
  reset(): void;
  close(): void;
}

const START_MS = 12_000, FIRST_MS = 5_000, FRAME_MS = 1_500;

/** The camera clock owns this loop. Transfer at most one picture, dropping busy
 * frames before allocating them. The film reader still seeks every picture. */
export async function liveTracker(): Promise<LiveTracker> {
  let worker: Worker | null = null, local: Body | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined, retryAt = Infinity;
  let closed = false, first = true, version = 0, last = -Infinity;
  let pending: { t: number; aspect: number; version: number; mode: Mode; tell: Tell } | null = null;
  let checks: Awaited<ReturnType<typeof bodyFrames>> | undefined;

  function stopWorker() {
    clearTimeout(timer);
    pending = null;
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
  }

  function recover() {
    if (closed) return;
    stopWorker();
    retryAt = Infinity;
    // Do not run two detectors, or apply a fresh reading to a stale timestamp.
    void openBody().then(body => {
      if (closed) body.close(); else local = body;
    }, () => { retryAt = performance.now() + 3000; });
  }

  if (typeof Worker !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof OffscreenCanvas !== 'undefined') {
    try {
      checks = await bodyFrames();
      const w = worker = new Worker(new URL('../pose-worker.ts', import.meta.url), { type: 'module' });
      await new Promise<void>((resolve, reject) => {
        timer = setTimeout(reject, START_MS);
        w.onerror = w.onmessageerror = reject;
        w.onmessage = ({ data }) => data === 'ready' ? resolve() : reject();
        w.postMessage({ base: new URL('./', document.baseURI).href, model: 'full', delegate: delegateFor(navigator.userAgent) } satisfies ToWorker);
      });
      clearTimeout(timer);
      w.onerror = w.onmessageerror = () => { if (worker === w) recover(); };
      w.onmessage = ({ data }) => {
        if (w !== worker) return;
        if (!data || data.error) return recover();
        const p = pending;
        clearTimeout(timer);
        pending = null;
        first = false;
        if (p && p.version === version && !document.hidden) p.tell(checks!.read(p.t, p.aspect, data.world, data.image, framing(p.mode)));
      };
    } catch { stopWorker(); }
  }
  if (!worker) local = await openBody();

  function reset() {
    // Let the old reply drain before posting another picture. Replies have no ID.
    version++;
    checks?.reset();
    local?.reset();
  }
  function onVisibility() {
    reset();
    // Browsers can suspend the worker and keep the page timer running.
    if (!pending) return;
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(recover, first ? FIRST_MS : FRAME_MS);
  }
  globalThis.document?.addEventListener?.('visibilitychange', onVisibility);
  return {
    reset,
    read(video, t, tell, mode = false) {
      if (closed || pending || globalThis.document?.hidden || !Number.isFinite(t) || t <= last
          || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;
      last = t;
      if (local) {
        let seen: Seen;
        try { seen = mode ? local.read(video, t, framing(mode)) : local.read(video, t); }
        catch {
          local.close(); local = null;
          retryAt = performance.now() + 3000;
          seen = { frame: null, framing: {}, hidden: [] };
        }
        return tell(seen);
      }
      if (!worker) {
        if (performance.now() >= retryAt) recover();
        return;
      }
      let picture: VideoFrame | undefined;
      try {
        picture = new VideoFrame(video, { timestamp: Math.round(t * 1000) });
        pending = { t, aspect: video.videoWidth / video.videoHeight, version, mode, tell };
        timer = setTimeout(recover, first ? FIRST_MS : FRAME_MS);
        worker.postMessage({ picture, t } satisfies ToWorker, [picture]);
      } catch { picture?.close(); recover(); }
    },
    close() {
      if (closed) return;
      closed = true;
      globalThis.document?.removeEventListener?.('visibilitychange', onVisibility);
      stopWorker();
      local?.close();
    },
  };
}
