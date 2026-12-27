import type { Landmark, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { J, type PoseFrame } from '../types';
import { MIN_CONFIDENCE, type Framing } from './sensors';

const edges = [J.leftShoulder, J.rightShoulder, J.leftHip, J.rightHip, J.leftAnkle, J.rightAnkle];
const body = [...edges, J.leftKnee, J.rightKnee];

// The GPU detector hangs on the first frame in the app's WebKit view.
export const delegateFor = (ua: string) => ua.includes('Chrome/') ? 'GPU' : 'CPU';

export function tooClose(points: readonly { x: number; y: number }[]) {
  return edges.some(i => {
    const p = points[i];
    return p && (p.x < .02 || p.x > .98 || p.y < .02 || p.y > .98);
  });
}

/** Average world visibility over half a second, independently of video frame rate.
 * Skip a single uncertain frame. Sustained low confidence interrupts the rep. */
export class BodyVisibility {
  private recent: { t: number; value: number }[] = [];

  reset() { this.recent.length = 0; }

  /** Joints outside of the picture can be left out, as long as shoulders and hips are in it. */
  read(t: number, world: readonly { visibility: number }[], outside: readonly number[] = []) {
    let total = 0;
    const inside = body.filter(i => !outside.includes(i));
    for (const i of inside) {
      const v = world[i]?.visibility;
      if (Number.isFinite(v)) total += Math.min(1, Math.max(0, v));
    }
    return this.smooth(t, inside.length < 4 ? 0 : total / inside.length);
  }

  /** A front push-up often hides the legs and hands. Require both shoulders
   * and a visible elbow, or one complete arm for the side view. */
  pushup(t: number, world: Landmark[], image: NormalizedLandmark[]) {
    const score = (i: number) => {
      const p = image[i], confidence = Math.min(world[i].visibility, p.visibility ?? 1);
      return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && Number.isFinite(confidence)
        ? Math.max(0, Math.min(1, confidence)) : 0;
    };
    const left = score(J.leftShoulder), right = score(J.rightShoulder);
    const l = score(J.leftElbow), r = score(J.rightElbow);
    return this.smooth(t, Math.max(
      Math.min(left, right, Math.max(l, r)),
      Math.min(left, l, score(J.leftWrist)), Math.min(right, r, score(J.rightWrist)),
    ));
  }

  private smooth(t: number, value: number) {
    while (this.recent.length && this.recent[0].t < t - 500) this.recent.shift();
    this.recent.push({ t, value });
    const confidence = this.recent.reduce((sum, s) => sum + s.value, 0) / this.recent.length;
    return { confidence, skip: value < MIN_CONFIDENCE && confidence >= MIN_CONFIDENCE };
  }
}

type VideoClock = Pick<HTMLVideoElement, 'requestVideoFrameCallback' | 'cancelVideoFrameCallback'>;

/** Only request another frame after synchronous detection has returned. */
export function followVideo(video: VideoClock, read: (t: number) => void, fail: (error: unknown) => void) {
  let stopped = false, last = -Infinity;
  const frame: VideoFrameRequestCallback = (now, meta) => {
    if (stopped) return;
    const t = meta.captureTime ?? now;
    try {
      if (Number.isFinite(t) && t > last) {
        last = t;
        read(t);
      }
      if (!stopped) handle = video.requestVideoFrameCallback(frame);
    } catch (error) { stopped = true; fail(error); }
  };
  let handle = video.requestVideoFrameCallback(frame);
  return () => { stopped = true; video.cancelVideoFrameCallback(handle); };
}

export interface Seen {
  /** null: nobody there. Missing: one uncertain picture between good ones, leave it out. */
  frame?: PoseFrame | null;
  framing: Framing;
  /** Joints that lie outside of the picture. The tracker only guesses those. */
  hidden: number[];
}
/** Turns pictures into bodies: the tracker, the floor, and the check that somebody is really there. */
export interface Body {
  /** `t` has to grow with every picture. With `whole` false a picture that cuts off the legs still counts. */
  read(picture: HTMLVideoElement, t: number, whole?: boolean | 'pushup'): Seen;
  /** Another camera or film: forget where the floor was. */
  reset(): void;
  close(): void;
}

/** Evaluate landmarks on the page for both the camera worker and the synchronous detector. */
export async function bodyFrames() {
  const { FloorTracker } = await import('../pose');
  const visibility = new BodyVisibility();
  let floor = new FloorTracker();
  return {
    read(t: number, aspect: number, world?: Landmark[], image?: NormalizedLandmark[], whole: boolean | 'pushup' = true): Seen {
      if (world?.length !== 33 || image?.length !== 33) {
        visibility.reset();
        return { frame: null, framing: { confidence: 0 }, hidden: [] };
      }
      const hidden = whole === true ? [] : image.flatMap((p, i) => p.x < -.02 || p.x > 1.02 || p.y < -.02 || p.y > 1.02 ? [i] : []);
      const { confidence, skip } = whole === 'pushup' ? visibility.pushup(t, world, image) : visibility.read(t, world, hidden);
      if (skip) return { framing: { confidence }, hidden };
      const framing = { confidence, tooClose: whole === 'pushup' ? false : tooClose(image) };
      if ((whole && framing.tooClose) || confidence < MIN_CONFIDENCE
          || world.some(p => !Number.isFinite(p.x + p.y + p.z))
          || image.some(p => !Number.isFinite(p.x + p.y))) return { frame: null, framing, hidden };
      return { frame: floor.place(t, world, image, aspect), framing, hidden };
    },
    reset() { floor = new FloorTracker(); visibility.reset(); },
  };
}

/** Loads the tracker. Import from './app/track' directly to keep MediaPipe out of Session. */
export async function openBody(model: 'full' | 'lite' = 'full'): Promise<Body> {
  const [{ FilesetResolver, PoseLandmarker }, frames] = await Promise.all([
    import('@mediapipe/tasks-vision'), bodyFrames(),
  ]);
  const files = await FilesetResolver.forVisionTasks('./wasm');
  const create = (delegate: 'CPU' | 'GPU') => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `./models/pose_landmarker_${model}.task`, delegate },
    runningMode: 'VIDEO', numPoses: 1,
  });
  const delegate = delegateFor(navigator.userAgent);
  const detector = await create(delegate).catch((error: unknown) => { if (delegate === 'CPU') throw error; return create('CPU'); });
  let closed = false;
  return {
    read(video, t, whole = true) {
      if (closed || !video.videoWidth || !video.videoHeight || video.readyState < 2) return { frame: null, framing: {}, hidden: [] };
      const result = detector.detectForVideo(video, t);
      try {
        return frames.read(t, video.videoWidth / video.videoHeight, result.worldLandmarks[0], result.landmarks[0], whole);
      } finally { result.close(); }
    },
    reset: frames.reset,
    close() { if (!closed) { closed = true; detector.close(); } },
  };
}

/**
 * Attach to an already playing camera video. The caller owns its MediaStream.
 * Stop on disconnect, camera change, page hide or lesson end, even during setup.
 */
export function trackCamera(video: HTMLVideoElement, onFrame: (frame: PoseFrame | null, framing: Framing) => void,
  onError: (error: unknown) => void, model: 'full' | 'lite' = 'full'): () => void {
  let stopped = false, cancel: (() => void) | undefined, body: Body | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancel?.();
    body?.close();
  };
  const fail = (error: unknown) => {
    if (!stopped) { stop(); onError(error); }
  };
  void openBody(model).then(opened => {
    if (stopped) return opened.close();
    body = opened;
    cancel = followVideo(video, t => {
      const { frame, framing } = opened.read(video, t);
      if (frame !== undefined) onFrame(frame, framing);
    }, fail);
  }).catch(fail);
  return stop;
}
