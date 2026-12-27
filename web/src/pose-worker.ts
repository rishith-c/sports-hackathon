import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { Chooser, type Way } from './chooser';

/**
 * The body model in a thread of its own. It waits for the graphics card after every picture, and in the page that wait stops the 3D athlete.
 * pose.ts talks to it: first where the model is, then one picture at a time. Same model and same settings as createPoseReader.
 * On a computer where that is too slow it changes to a faster way by itself. The old one goes on until the new one is ready.
 */
export type ToWorker = ({ base: string } & Way) | { picture: VideoFrame | ImageBitmap; t: number };

let landmarker: PoseLandmarker | null = null, chooser: Chooser | null = null, base = '', opened = 0, changing = false;

async function open({ model, delegate }: Way) {
  const files = await FilesetResolver.forVisionTasks(`${base}wasm`, true);
  // A module runs only once per address, and the tracker uses up what it leaves behind. So every later one needs an address of its own.
  if (opened++) files.wasmLoaderPath += `?reader=${opened}`;
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${base}models/pose_landmarker_${model}.task`, delegate },
    runningMode: 'VIDEO', numPoses: 1, minPoseDetectionConfidence: 0.5, minTrackingConfidence: 0.5,
  });
}

async function change(way: Way) {
  changing = true;
  try {
    const next = await open(way);
    landmarker?.close();
    landmarker = next;
    console.info(`Body tracking: ${way.model} model on the ${way.delegate === 'CPU' ? 'processor' : 'graphics chip'}`);
  } catch (e) { console.warn('The body tracker stays as it is:', e); }
  changing = false;
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if ('base' in data) {
    base = data.base;
    landmarker = await open(data);
    chooser = new Chooser({ model: data.model, delegate: data.delegate });
    return postMessage('ready');
  }
  const from = performance.now();
  try {
    const r = landmarker!.detectForVideo(data.picture, data.t);
    postMessage({ world: r.worldLandmarks[0], image: r.landmarks[0] });
  } finally { data.picture.close(); }
  const now = performance.now(), way = changing ? null : chooser!.timed(now - from, now);
  if (way) void change(way);
};
// A failed promise does not reach the page by itself.
self.addEventListener('unhandledrejection', (e) => postMessage({ error: String(e.reason) }));
