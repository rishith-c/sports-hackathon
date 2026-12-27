import type { PoseLandmarker } from '@mediapipe/tasks-vision';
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

  read(t: number, world: readonly { visibility: number }[]) {
    let total = 0;
    for (const i of body) {
      const v = world[i]?.visibility;
      if (Number.isFinite(v)) total += Math.min(1, Math.max(0, v));
    }
    const value = total / body.length;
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

/**
 * Attach to an already playing camera video. The caller owns its MediaStream.
 * Stop on disconnect, camera change, page hide or lesson end, even during setup.
 * Import from './app/track' directly to keep MediaPipe out of Session.
 */
export function trackCamera(video: HTMLVideoElement, onFrame: (frame: PoseFrame | null, framing: Framing) => void,
  onError: (error: unknown) => void, model: 'full' | 'lite' = 'full'): () => void {
  let stopped = false, cancel: (() => void) | undefined, detector: PoseLandmarker | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancel?.();
    detector?.close();
  };
  const fail = (error: unknown) => {
    if (!stopped) { stop(); onError(error); }
  };
  async function attach() {
    const [{ FilesetResolver, PoseLandmarker }, { FloorTracker }] = await Promise.all([
      import('@mediapipe/tasks-vision'), import('../pose'),
    ]);
    if (stopped) return;
    const files = await FilesetResolver.forVisionTasks('./wasm');
    if (stopped) return;
    const create = (delegate: 'CPU' | 'GPU') => PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `./models/pose_landmarker_${model}.task`, delegate },
      runningMode: 'VIDEO', numPoses: 1,
    });
    const delegate = delegateFor(navigator.userAgent);
    try { detector = await create(delegate); }
    catch (error) {
      if (stopped || delegate === 'CPU') throw error;
      detector = await create('CPU');
    }
    if (stopped) { detector.close(); return; }
    const floor = new FloorTracker();
    const visibility = new BodyVisibility();
    cancel = followVideo(video, t => {
      if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return onFrame(null, {});
      const result = detector!.detectForVideo(video, t);
      try {
        const world = result.worldLandmarks[0], image = result.landmarks[0];
        if (world?.length !== 33 || image?.length !== 33) {
          visibility.reset();
          return onFrame(null, { confidence: 0 });
        }
        const { confidence, skip } = visibility.read(t, world);
        if (skip) return;
        const bounds = { confidence, tooClose: tooClose(image) };
        if (bounds.tooClose || confidence < MIN_CONFIDENCE
            || world.some(p => !Number.isFinite(p.x + p.y + p.z))
            || image.some(p => !Number.isFinite(p.x + p.y))) return onFrame(null, bounds);
        onFrame(floor.place(t, world, image, video.videoWidth / video.videoHeight), bounds);
      } finally { result.close(); }
    }, fail);
  }
  void attach().catch(fail);
  return stop;
}
