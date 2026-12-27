import { afterEach, expect, it, vi } from 'vitest';
import { createPoseReader, createPoseWatcher } from '../src/pose';
import type { ToWorker } from '../src/pose-worker';

const create = vi.hoisted(() => vi.fn(async (_files: unknown, _options: unknown) => ({})));
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: async () => ({}) },
  PoseLandmarker: { createFromOptions: create },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  create.mockClear();
});

it.each([
  ['Macintosh AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', 'CPU'],
  ['iPhone AppleWebKit/605.1.15 CriOS/134 Mobile/15E148', 'CPU'],
  ['Macintosh AppleWebKit/537.36 Chrome/138.0.0.0 Safari/537.36', 'GPU'],
])('uses the same delegate in the worker and fallback for %s', async (userAgent, delegate) => {
  vi.stubGlobal('navigator', { userAgent });
  vi.stubGlobal('document', { baseURI: 'https://somatic-topaz.vercel.app/index.html' });
  vi.stubGlobal('window', { setTimeout });
  vi.stubGlobal('VideoFrame', class {});
  vi.stubGlobal('OffscreenCanvas', class {});

  // Run the actual worker's startup handler with an in-memory message channel.
  const scope = { addEventListener: vi.fn(), onmessage: null as null | ((event: { data: ToWorker }) => void) };
  vi.stubGlobal('self', scope);
  await import('../src/pose-worker');
  vi.stubGlobal('Worker', class {
    onmessage?: (event: { data: unknown }) => void;
    postMessage(data: ToWorker) {
      vi.stubGlobal('postMessage', (answer: unknown) => this.onmessage?.({ data: answer }));
      scope.onmessage!({ data });
    }
  });

  await createPoseWatcher('full', () => {});
  await createPoseReader('lite');
  expect(create.mock.calls.map(([, options]) => options)).toMatchObject([
    { baseOptions: { delegate, modelAssetPath: 'https://somatic-topaz.vercel.app/models/pose_landmarker_full.task' } },
    { baseOptions: { delegate, modelAssetPath: './models/pose_landmarker_lite.task' } },
  ]);
});
