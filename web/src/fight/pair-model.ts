import { FilesetResolver, PoseLandmarker, type Landmark, type NormalizedLandmark } from '@mediapipe/tasks-vision';

export type People = { world: Landmark[][]; image: NormalizedLandmark[][] };
/** One pass over a single shared camera. Never start the GPU path on WebKit. */
export async function pairModel(base: string, thread: boolean) {
  const files = await FilesetResolver.forVisionTasks(base + 'wasm', thread);
  const create = (delegate: 'GPU' | 'CPU') => PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: base + 'models/pose_landmarker_lite.task', delegate },
    runningMode: 'VIDEO', numPoses: 2, minPoseDetectionConfidence: 0.55,
    minPosePresenceConfidence: 0.55, minTrackingConfidence: 0.5,
  });
  const model = thread && navigator.userAgent.includes('Chrome/') ? await create('GPU').catch(() => create('CPU')) : await create('CPU');
  return {
    detect(picture: HTMLVideoElement | VideoFrame | ImageBitmap, t: number, send: (result: People) => void) {
      const r = model.detectForVideo(picture, t);
      try { send({ world: r.worldLandmarks, image: r.landmarks }); }
      finally { r.close(); }
    },
    close() { model.close(); },
  };
}
