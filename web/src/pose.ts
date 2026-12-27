import { FilesetResolver, PoseLandmarker, type NormalizedLandmark, type Landmark } from '@mediapipe/tasks-vision';
import { delegateFor } from './app/track';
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

/** How far the lens reaches, as a share of the picture's height. Phones and webcams lie between 1 and 1.7, and any of these works about as well. */
const LENS = 1.3;
/** The joints that say where the body is: the trunk, arms, legs and nose. */
const PLACED = [J.nose, J.leftShoulder, J.rightShoulder, J.leftElbow, J.rightElbow, J.leftWrist, J.rightWrist, J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle];

/**
 * The model gives each joint twice: a sharp place in the picture, and a rougher one in metres. This keeps the depth of the second
 * and moves every joint sideways and up or down to where the picture shows it. On 56 films of our own 3D people, whose joints are known, the elbows and
 * knees were then 10.7 degrees off in the middle case instead of 12.8.
 */
export function fromPicture(world: Landmark[], image: NormalizedLandmark[], aspect: number): Landmark[] {
  const ray = image.map((p) => [((p.x - 0.5) * aspect) / LENS, (p.y - 0.5) / LENS]);
  // Where the hips are in front of the lens, by least squares: (joint + hips) has to lie on the joint's ray.
  let n = 0, sx = 0, sy = 0, sr = 0, bx = 0, by = 0, bz = 0;
  for (const i of PLACED) {
    const w = (image[i].visibility ?? 1) + 0.05, [x, y] = ray[i], ex = x * world[i].z - world[i].x, ey = y * world[i].z - world[i].y;
    n += w; sx += w * x; sy += w * y; sr += w * (x * x + y * y); bx += w * ex; by += w * ey; bz -= w * (x * ex + y * ey);
  }
  const far = (bz + (sx * bx + sy * by) / n) / (sr - (sx * sx + sy * sy) / n), hx = (bx + sx * far) / n, hy = (by + sy * far) / n;
  if (!(far > 0.8 && far < 15)) return world;
  const out = world.map((p, i) => ({ ...p, x: ray[i][0] * (p.z + far) - hx, y: ray[i][1] * (p.z + far) - hy }));
  const x = (out[J.leftHip].x + out[J.rightHip].x) / 2, y = (out[J.leftHip].y + out[J.rightHip].y) / 2;
  for (const p of out) { p.x -= x; p.y -= y; }
  return out;
}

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

/** Anything the tracker can look at: the camera's video, or one picture of it in the tracker's own thread. */
type Picture = HTMLVideoElement | ImageBitmap;

/** The body, and the two answers of the model it was made from. */
export interface Read { frame: PoseFrame; world: Landmark[]; image: NormalizedLandmark[] }

export interface Reader { read(picture: Picture, t: number): Read | null; close(): void }
export interface ReaderSetup {
  /** The folder of the page. A thread of its own needs it, and needs the module kind of the tracker. */
  base?: string;
  thread?: boolean;
  /** The graphics chip or the processor. Which one is faster depends on the computer. */
  delegate?: 'GPU' | 'CPU';
  /** So that a new reader keeps the floor of the one before. */
  floor?: FloorTracker;
  /** Jump measurements already compensate for the lens and need raw world coordinates. */
  alignToImage?: boolean;
}

let opened = 0;
export async function createReader(model: 'full' | 'lite', setup: ReaderSetup = {}): Promise<Reader> {
  const { base = '.', thread = false, floor = new FloorTracker(), alignToImage = true } = setup;
  const files = await FilesetResolver.forVisionTasks(`${base}/wasm`, thread);
  // A module runs only once per address, and the tracker uses up what it leaves behind. So every later one in a thread needs an address of its own.
  const fresh = () => (thread && opened++ ? { ...files, wasmLoaderPath: `${files.wasmLoaderPath}?reader=${opened}` } : files);
  const create = (delegate: 'CPU' | 'GPU') => PoseLandmarker.createFromOptions(fresh(), {
    baseOptions: { modelAssetPath: `${base}/models/pose_landmarker_${model}.task`, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  // An adaptive tracker may ask for GPU again after trying CPU. Never start
  // GPU detection on WebKit, where even the first frame can freeze the page.
  const delegate = setup.delegate === 'CPU' ? 'CPU' : delegateFor(navigator.userAgent);
  const landmarker = await create(delegate).catch((error: unknown) => {
    if (delegate === 'CPU') throw error;
    return create('CPU');
  });
  let last = -Infinity, closed = false;
  const read = (picture: Picture, t: number): Read | null => {
    if (closed || !Number.isFinite(t) || t <= last) return null;
    const [w, h] = 'videoWidth' in picture ? [picture.videoWidth, picture.videoHeight] : [picture.width, picture.height];
    if (!w || !h) return null;
    last = t;
    const r = landmarker.detectForVideo(picture, t);
    try {
      const world = r.worldLandmarks[0], image = r.landmarks[0];
      if (world?.length !== 33 || image?.length !== 33) return null;
      // The follow tracker uses image-aligned joints. JumpWatcher instead
      // corrects the original world coordinates for the lens in viewOf().
      const joints = alignToImage ? fromPicture(world, image, w / h) : world;
      return { frame: floor.place(t, joints, image, w / h), world, image };
    } finally { r.close(); }
  };
  return { read, close() { if (!closed) { closed = true; landmarker.close(); } } };
}

/** Only the body. It reads in the page itself: tracker.ts does the same in a thread of its own. */
export async function createPoseReader(model: 'full' | 'lite') {
  const reader = await createReader(model, { alignToImage: false });
  return Object.assign((video: HTMLVideoElement, t: number): PoseFrame | null => reader.read(video, t)?.frame ?? null, { close: reader.close });
}

/**
 * How long the model may take to load, for its first picture, and for any other. A slow laptop was seen to need more than a second when a
 * lesson starts, and the thread needs some time to change to a faster way. Giving up too early is worse than waiting: a page that reads the
 * pictures itself drew 9 times a second, for good.
 */
const LOAD_MS = 12_000, FIRST_MS = 8000, SILENT_MS = 5000;

/**
 * Like createPoseReader, but the model runs in a thread of its own, so the page keeps drawing while it works. The answer comes later, through `on`.
 * One picture is worked on at a time. The newest one waits, and an older one that waited is left out.
 * When the browser cannot do this, or it breaks, the page reads the pictures itself, as before.
 */
export async function createPoseWatcher(model: 'full' | 'lite', on: (f: PoseFrame | null) => void): Promise<((video: HTMLVideoElement, t: number) => void) & { close(): void }> {
  type Picture = { picture: VideoFrame | ImageBitmap; t: number; aspect: number };
  let worker: Worker | null = null, read: Awaited<ReturnType<typeof createPoseReader>> | null = null, busy: Picture | null = null, next: Picture | null = null, last = -Infinity, timer = 0, answered = false, closed = false, loading = false;
  const floor = new FloorTracker();
  const stopWorker = () => {
    clearTimeout(timer);
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
    next?.picture.close();
    busy = next = null;
  };
  const alone = async (why: unknown, silent?: Picture) => {
    if (closed || !worker || loading) return;
    loading = true;
    try {
      const own = await createPoseReader(model);
      // It may have answered while this loaded: then it was only slow.
      if (closed || !worker || (silent && busy !== silent)) return own.close();
      console.warn('pose: tracking in the page itself.', why);
      stopWorker();
      read = own;
    } catch (e) {
      if (!closed) console.warn('pose: fallback failed.', e);
    } finally { loading = false; }
  };
  const wait = (p: Picture) => {
    clearTimeout(timer);
    // When the page itself stood still, the answer may be here and not read yet. So it gets one more moment.
    timer = window.setTimeout(() => { timer = window.setTimeout(() => void alone('No answer.', p), 50); }, answered ? SILENT_MS : FIRST_MS);
  };
  const send = (p: Picture) => {
    busy = p;
    wait(p);
    try { worker!.postMessage({ picture: p.picture, t: p.t } satisfies ToWorker, [p.picture]); }
    catch (e) { p.picture.close(); void alone(e); }
  };
  try {
    if (typeof VideoFrame === 'undefined' || typeof OffscreenCanvas === 'undefined') throw new Error('No VideoFrame or OffscreenCanvas.');
    const w = (worker = new Worker(new URL('./pose-worker.ts', import.meta.url), { type: 'module' }));
    await new Promise<void>((ready, failed) => {
      timer = window.setTimeout(() => failed('It did not start.'), LOAD_MS);
      w.onerror = (e) => failed(e.message || 'The worker did not load.');
      w.onmessage = ({ data }) => (data === 'ready' ? ready() : failed(data.error));
      // Keep the worker and its in-page fallback on the same backend. GPU detection can freeze WebKit.
      w.postMessage({ base: new URL('./', document.baseURI).href, model, delegate: delegateFor(navigator.userAgent) } satisfies ToWorker);
    });
    clearTimeout(timer);
    w.onerror = (e) => void alone(e.message);
    w.onmessageerror = () => void alone('Unreadable worker response.');
    w.onmessage = ({ data }) => {
      if (closed || worker !== w) return;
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
    stopWorker();
    read = await createPoseReader(model);
  }
  const watch = (video: HTMLVideoElement, t: number) => {
    if (closed || !Number.isFinite(t) || t <= last || !video.videoWidth || !video.videoHeight) return;
    last = t;
    if (read) return on(read(video, t));
    if (!worker) return;
    let picture: VideoFrame;
    try { picture = new VideoFrame(video, { timestamp: Math.round(t * 1000) }); }
    catch (e) { void alone(e); return; }
    const p = { picture, t, aspect: video.videoWidth / video.videoHeight };
    if (!busy) return send(p);
    next?.picture.close();
    next = p;
  };
  return Object.assign(watch, { close() {
    if (closed) return;
    closed = true;
    stopWorker();
    read?.close();
  } });
}

/** Calls back once per new video frame, with the time the frame was captured when the browser knows it. */
export function onEachFrame(video: HTMLVideoElement, run: (t: number) => void) {
  const next = () => video.requestVideoFrameCallback((now, meta) => {
    run(meta.captureTime ?? now);
    next();
  });
  next();
}
