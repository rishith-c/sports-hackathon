import { FilesetResolver, PoseLandmarker, type NormalizedLandmark, type Landmark } from '@mediapipe/tasks-vision';
import { J, type PoseFrame } from './types';

/**
 * The model reports joints relative to the hips, so a jump would look like a crouch in mid-air.
 * This puts the body back on the floor by watching where the feet are in the picture.
 */
export class FloorTracker {
  private scale = 0;
  private ground = 0;

  place(t: number, world: Landmark[], image: NormalizedLandmark[], aspect: number): PoseFrame {
    const mid = <T extends { x: number; y: number }>(p: T[], a: number, b: number) => ({ x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 });
    const ws = mid(world, J.leftShoulder, J.rightShoulder), wh = mid(world, J.leftHip, J.rightHip);
    const is = mid(image, J.leftShoulder, J.rightShoulder), ih = mid(image, J.leftHip, J.rightHip);
    const pixels = Math.hypot((is.x - ih.x) * aspect, is.y - ih.y);
    if (pixels > 0.02) {
      const now = Math.hypot(ws.x - wh.x, ws.y - wh.y) / pixels;
      this.scale = this.scale ? this.scale + (now - this.scale) * 0.05 : now;
    }

    const feet = [J.leftHeel, J.rightHeel, J.leftFoot, J.rightFoot];
    const lowest = Math.max(...feet.map((i) => image[i].y));
    // The floor follows a lower foot quickly and a higher foot slowly, so a jump does not drag it up.
    this.ground = this.ground ? this.ground + (lowest - this.ground) * (lowest > this.ground ? 0.3 : 0.004) : lowest;
    const raw = (this.ground - lowest) * this.scale;
    const footHeight = raw < 0.03 ? 0 : raw;

    const lift = footHeight + Math.max(...feet.map((i) => world[i].y));
    const across = (ih.x - 0.5) * aspect * this.scale;
    const joints: number[] = [];
    for (const p of world) joints.push(p.x + across, lift - p.y, -p.z);
    return { t, joints, footHeight };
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

/** Calls back once per new video frame, with the time the frame was captured when the browser knows it. */
export function onEachFrame(video: HTMLVideoElement, run: (t: number) => void) {
  const next = () => video.requestVideoFrameCallback((now, meta) => {
    run(meta.captureTime ?? now);
    next();
  });
  next();
}
