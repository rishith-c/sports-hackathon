import { FilesetResolver, PoseLandmarker, type NormalizedLandmark, type Landmark } from '@mediapipe/tasks-vision';
import { J, type PoseFrame } from './types';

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

  place(t: number, rough: Landmark[], image: NormalizedLandmark[], aspect: number): PoseFrame {
    const world = fromPicture(rough, image, aspect);
    const mid = <T extends { x: number; y: number }>(p: T[], a: number, b: number) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 });
    const ws = mid(world, J.leftShoulder, J.rightShoulder), wh = mid(world, J.leftHip, J.rightHip);
    const is = mid(image, J.leftShoulder, J.rightShoulder), ih = mid(image, J.leftHip, J.rightHip);
    const pixels = Math.hypot((is.x - ih.x) * aspect, is.y - ih.y);
    if (pixels > 0.02) {
      const now = Math.hypot(ws.x - wh.x, ws.y - wh.y) / pixels;
      this.scale = this.scale ? this.scale + (now - this.scale) * 0.05 : now;
    }

    const lowest = Math.max(...BODY.map((i) => image[i].y));
    // The floor follows the body down quickly and up slowly, so a jump does not drag it up.
    this.ground = this.ground ? this.ground + (lowest - this.ground) * (lowest > this.ground ? 0.3 : 0.004) : lowest;
    // Whoever steps back from the camera stands higher in the picture. Nothing in the air keeps its height for this long,
    // so feet that stay level are on the floor, wherever they are.
    this.recent.push({ t, y: lowest });
    while (this.recent[1]?.t <= t - LEVEL_MS) this.recent.shift();
    const ys = this.recent.map((r) => r.y);
    if (t - this.recent[0].t >= LEVEL_MS && ys.length > 4 && (Math.max(...ys) - Math.min(...ys)) * this.scale < LEVEL) this.ground = Math.max(...ys);
    const raw = (this.ground - lowest) * this.scale;
    const footHeight = raw < 0.03 ? 0 : raw;

    const lift = footHeight + Math.max(...BODY.map((i) => world[i].y));
    const across = (ih.x - 0.5) * aspect * this.scale;
    const joints: number[] = [];
    for (const p of world) joints.push(p.x + across, lift - p.y, -p.z);
    return { t, joints, footHeight };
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
}

let opened = 0;
export async function createReader(model: 'full' | 'lite', { base = '.', thread = false, delegate = 'GPU', floor = new FloorTracker() }: ReaderSetup = {}): Promise<Reader> {
  const files = await FilesetResolver.forVisionTasks(`${base}/wasm`, thread);
  // A module runs only once per address, and the tracker uses up what it leaves behind. So every reader in a thread needs an address of its own.
  if (thread) files.wasmLoaderPath += `?reader=${++opened}`;
  const landmarker = await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base}/models/pose_landmarker_${model}.task`, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  let last = 0;
  return { close: () => landmarker.close(), read(picture, t) {
    if (t <= last) return null;
    last = t;
    const r = landmarker.detectForVideo(picture, t);
    const world = r.worldLandmarks[0], image = r.landmarks[0];
    if (!world || !image) return null;
    const [w, h] = 'videoWidth' in picture ? [picture.videoWidth, picture.videoHeight] : [picture.width, picture.height];
    return { frame: floor.place(t, world, image, w / h), world, image };
  } };
}

/** Only the body. It reads in the page itself: tracker.ts does the same in a thread of its own. */
export async function createPoseReader(model: 'full' | 'lite') {
  const reader = await createReader(model);
  return (video: HTMLVideoElement, t: number): PoseFrame | null => reader.read(video, t)?.frame ?? null;
}

/** Calls back once per new video frame, with the time the frame was captured when the browser knows it. */
export function onEachFrame(video: HTMLVideoElement, run: (t: number) => void) {
  const next = () => video.requestVideoFrameCallback((now, meta) => {
    run(meta.captureTime ?? now);
    next();
  });
  next();
}
