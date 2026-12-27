import { FilesetResolver, PoseLandmarker, type NormalizedLandmark, type Landmark } from '@mediapipe/tasks-vision';
import type { ToWorker } from './pose-worker';
import { J, sideJoints, type PoseFrame, type Side } from './types';

/**
 * True when the model really sees a leg. It also puts bodies on trees and ledges: then the shoulders still score high, but the
 * better leg gets 0.1 to 0.4. On eleven films of real people that leg got 0.68 or more once it was found.
 */
export function bodySeen(visibility: (joint: number) => number): boolean {
  const leg = (s: Side) => { const j = sideJoints(s); return (visibility(j.knee) + visibility(j.ankle)) / 2; };
  return Math.max(leg('left'), leg('right')) >= 0.5;
}

/** The joints this app uses. The rest are details of the face and hands. */
const BODY = Object.values(J);

/** In 0.3 seconds at the top of a jump the feet still fall and rise 11 cm. */
const LEVEL_MS = 300, LEVEL = 0.03;

/**
 * The model reports joints relative to the hips, so a jump would look like a crouch in mid-air.
 * This puts the body back on the floor by watching the lowest part of it in the picture.
 * That is a foot when someone stands or jumps, and a hand or a knee when they do push-ups.
 */
export class FloorTracker {
  private scale = 0;
  private ground = 0;
  private recent: { t: number; y: number }[] = [];

  place(t: number, world: Landmark[], image: NormalizedLandmark[], aspect: number): PoseFrame {
    const mid = <T extends { x: number; y: number }>(p: T[], a: number, b: number) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 });
    const ws = mid(world, J.leftShoulder, J.rightShoulder), wh = mid(world, J.leftHip, J.rightHip);
    const is = mid(image, J.leftShoulder, J.rightShoulder), ih = mid(image, J.leftHip, J.rightHip);
    const pixels = Math.hypot((is.x - ih.x) * aspect, is.y - ih.y);
    // A guess would teach it a wrong size and a wrong floor, and both stay wrong long after the player is found.
    const seen = bodySeen((i) => image[i].visibility ?? 1);
    if (seen && pixels > 0.02) {
      const now = Math.hypot(ws.x - wh.x, ws.y - wh.y) / pixels;
      this.scale = this.scale ? this.scale + (now - this.scale) * 0.05 : now;
    }

    const lowest = Math.max(...BODY.map((i) => image[i].y));
    if (seen) {
      // The floor follows the body down quickly and up slowly, so a jump does not drag it up.
      this.ground = this.ground ? this.ground + (lowest - this.ground) * (lowest > this.ground ? 0.3 : 0.004) : lowest;
      // Whoever steps back from the camera stands higher in the picture. Nothing in the air keeps its height for this long,
      // so feet that stay level are on the floor, wherever they are.
      this.recent.push({ t, y: lowest });
      while (this.recent[1]?.t <= t - LEVEL_MS) this.recent.shift();
      const ys = this.recent.map((r) => r.y), foot = Math.max(...ys), level = (foot - Math.min(...ys)) * this.scale < LEVEL;
      // Less than this counts as standing on the floor anyway (below), and moving it for less would blur the moment of take-off.
      if (t - this.recent[0].t >= LEVEL_MS && ys.length > 4 && level && Math.abs(foot - this.ground) * this.scale > LEVEL) this.ground = foot;
    }
    const raw = (this.ground - lowest) * this.scale;
    const footHeight = raw < 0.03 ? 0 : raw;

    const lift = footHeight + Math.max(...BODY.map((i) => world[i].y));
    const across = (ih.x - 0.5) * aspect * this.scale;
    const joints: number[] = [], picture: number[] = [];
    for (const p of world) joints.push(p.x + across, lift - p.y, -p.z);
    for (const p of image) picture.push(p.x * aspect, p.y, p.visibility ?? 1);
    return { t, joints, footHeight, picture };
  }
}

export async function createPoseReader(model: 'full' | 'lite') {
  const files = await FilesetResolver.forVisionTasks('./wasm');
  const landmarker = await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `./models/pose_landmarker_${model}.task`, delegate: 'GPU' },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  const floor = new FloorTracker();
  let last = 0;
  return (video: HTMLVideoElement, t: number): PoseFrame | null => {
    if (t <= last) return null;
    last = t;
    const r = landmarker.detectForVideo(video, t);
    if (!r.worldLandmarks[0] || !r.landmarks[0]) return null;
    return floor.place(t, r.worldLandmarks[0], r.landmarks[0], video.videoWidth / video.videoHeight);
  };
}

/**
 * How long the model may take to load (23 MB, over the Wi-Fi of a full room), and for its first picture. After that, four seconds without
 * an answer look broken: a busy computer can take longer than one.
 */
const LOAD_MS = 45_000, FIRST_MS = 8000, SILENT_MS = 4000;

/**
 * Like createPoseReader, but the model runs in a thread of its own, so the page keeps drawing while it works. The answer comes later, through `on`.
 * One picture is worked on at a time. The newest one waits, and an older one that waited is left out.
 * When the browser cannot do this, or it breaks, the page reads the pictures itself, as before.
 */
export async function createPoseWatcher(model: 'full' | 'lite', on: (f: PoseFrame | null) => void): Promise<(video: HTMLVideoElement, t: number) => void> {
  type Picture = { picture: VideoFrame | ImageBitmap; t: number; aspect: number };
  let worker: Worker | null = null, read: Awaited<ReturnType<typeof createPoseReader>> | null = null, busy: Picture | null = null, next: Picture | null = null, last = 0, timer = 0, answered = false;
  const floor = new FloorTracker();
  /** The reader in the page itself: loaded once, and kept for the next time the thread is only slow. */
  let spare: ReturnType<typeof createPoseReader> | null = null;
  const alone = async (why: unknown, silent?: Picture) => {
    const own = await (spare ??= createPoseReader(model)).catch((e) => { spare = null; throw e; });
    // It may have answered while this loaded: then it was only slow.
    if (!worker || (silent && busy !== silent)) return;
    console.warn('pose: tracking in the page itself.', why);
    worker.terminate();
    worker = null;
    next?.picture.close();
    busy = next = null;
    read = own;
  };
  const wait = (p: Picture) => {
    clearTimeout(timer);
    // When the page itself stood still, the answer may be here and not read yet. So it gets one more moment.
    timer = window.setTimeout(() => { timer = window.setTimeout(() => void alone('No answer.', p), 50); }, answered ? SILENT_MS : FIRST_MS);
  };
  const send = (p: Picture) => { busy = p; wait(p); worker!.postMessage({ picture: p.picture, t: p.t } satisfies ToWorker, [p.picture]); };
  try {
    if (typeof VideoFrame === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('No VideoFrame or OffscreenCanvas.');
    const w = (worker = new Worker(new URL('./pose-worker.ts', import.meta.url), { type: 'module' }));
    await new Promise<void>((ready, failed) => {
      timer = window.setTimeout(() => failed('It did not start.'), LOAD_MS);
      w.onerror = (e) => failed(e.message || 'The worker did not load.');
      w.onmessage = ({ data }) => (data === 'ready' ? ready() : failed(data.error));
      w.postMessage({ base: new URL('./', document.baseURI).href, model } satisfies ToWorker);
    });
    clearTimeout(timer);
    w.onerror = (e) => void alone(e.message);
    w.onmessage = ({ data }) => {
      const p = busy;
      if (data.error || !p) return void alone(data.error);
      clearTimeout(timer);
      answered = true;
      busy = null;
      if (next) { const n = next; next = null; send(n); }
      on(data.world && data.image ? floor.place(p.t, data.world, data.image, p.aspect) : null);
    };
  } catch (e) {
    console.warn('pose: tracking in the page itself.', e);
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    read = await createPoseReader(model);
  }
  return (video, t) => {
    if (read) return on(read(video, t));
    if (!worker || t <= last || !video.videoWidth) return;
    last = t;
    const p = { picture: new VideoFrame(video, { timestamp: Math.round(t * 1000) }), t, aspect: video.videoWidth / video.videoHeight };
    if (!busy) return send(p);
    next?.picture.close();
    next = p;
  };
}

/** Calls back once per new video frame, with the time the frame was captured when the browser knows it. */
export function onEachFrame(video: HTMLVideoElement, run: (t: number) => void) {
  const next = () => video.requestVideoFrameCallback((now, meta) => {
    run(meta.captureTime ?? now);
    next();
  });
  next();
}
