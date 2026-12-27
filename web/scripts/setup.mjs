// Puts the pose model and its runtime in public/, so the app works with the wifi off.
import { cp, mkdir, readdir, stat, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const wasmFrom = new URL('node_modules/@mediapipe/tasks-vision/wasm/', root);
const wasmTo = new URL('public/wasm/', root);
const models = new URL('public/models/', root);
await mkdir(wasmTo, { recursive: true });
await mkdir(models, { recursive: true });

for (const name of await readdir(wasmFrom)) {
  if (name.startsWith('vision_')) await cp(new URL(name, wasmFrom), new URL(name, wasmTo));
}

for (const [repo, file] of [['Full', 'pose_landmarker_full.task'], ['Lite', 'pose_landmarker_lite.task']]) {
  const to = new URL(file, models);
  const size = await stat(to).then((s) => s.size, () => 0);
  if (size > 1_000_000) continue;
  const res = await fetch(`https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-${repo}/resolve/main/${file}`);
  if (!res.ok) throw new Error(`Could not download ${file}: ${res.status}. Check the wifi and run "npm run setup".`);
  await writeFile(to, Buffer.from(await res.arrayBuffer()));
}
console.log('Pose model and runtime are ready.');
