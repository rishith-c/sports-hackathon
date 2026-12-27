// The coach's voice for new sentences (Kokoro 82M, Apache 2.0): node scripts/voice.mjs. Downloads 326 MB once, into public/voice/,
// which stays out of git. Without it the game still speaks: its own lines are recorded, and the Mac's voice says the rest.
import { cp, mkdir, stat, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url), to = new URL('public/voice/', root), size = (f) => stat(f).then((s) => s.size, () => 0);
for (const dir of ['ort/', 'kokoro/onnx/', 'kokoro/voices/']) await mkdir(new URL(dir, to), { recursive: true });
for (const f of ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) await cp(new URL(`node_modules/onnxruntime-web/dist/${f}`, root), new URL(`ort/${f}`, to));
await cp(new URL('node_modules/kokoro-js/voices/am_michael.bin', root), new URL('kokoro/voices/am_michael.bin', to));

for (const [f, bytes] of [['config.json', 44], ['tokenizer.json', 3497], ['tokenizer_config.json', 113], ['onnx/model.onnx', 325532232]]) {
  const file = new URL(`kokoro/${f}`, to);
  if (await size(file) === bytes) continue;
  const res = await fetch(`https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/${f}`);
  if (!res.ok) throw new Error(`Could not download ${f}: ${res.status}. Check the wifi and run it again.`);
  await writeFile(file, res.body);
  if (await size(file) !== bytes) throw new Error(`${f} did not arrive whole. Run it again.`);
}
console.log('The voice is ready.');
