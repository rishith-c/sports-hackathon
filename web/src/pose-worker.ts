import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';

/**
 * The body model in a thread of its own. It waits for the graphics card after every picture, and in the page that wait stops the 3D athlete.
 * pose.ts talks to it: first where the model is, then one picture at a time. Same model and same settings as createPoseReader.
 */
export type ToWorker = { base: string; model: 'full' | 'lite'; delegate: 'CPU' | 'GPU' } | { picture: VideoFrame | ImageBitmap; t: number };

let landmarker: PoseLandmarker | null = null;
self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if ('base' in data) {
    const files = await FilesetResolver.forVisionTasks(`${data.base}wasm`, true);
    landmarker = await PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${data.base}models/pose_landmarker_${data.model}.task`, delegate: data.delegate },
      runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
    });
    return postMessage('ready');
  }
  try {
    const r = landmarker!.detectForVideo(data.picture, data.t);
    postMessage({ world: r.worldLandmarks[0], image: r.landmarks[0] });
  } finally { data.picture.close(); }
};
// A failed promise does not reach the page by itself.
self.addEventListener('unhandledrejection', (e) => postMessage({ error: String(e.reason) }));
