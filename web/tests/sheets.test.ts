import { afterEach, expect, it, vi } from 'vitest';
import { SheetKeeper } from '../src/sheets';
import type { FromSheets, ToSheets } from '../src/sheets-worker';

afterEach(() => vi.unstubAllGlobals());

it('drains all ten pairs before clearing the camera on the last picture', async () => {
  const held: { n: number; t: number }[] = [];
  vi.stubGlobal('VideoFrame', class {});
  vi.stubGlobal('Worker', class {
    onmessage!: (e: { data: FromSheets }) => void;
    postMessage(m: ToSheets) {
      if (m.k === 'picture') this.onmessage({ data: { k: 'kept', t: m.t, ms: 2, bytes: 1, moved: 0 } });
      if (m.k === 'hold') held.push({ n: m.n, t: m.first.t }, { n: m.n, t: m.second.t });
      if (m.k === 'clear') held.length = 0;
      if (m.k === 'set') this.onmessage({ data: { k: 'cut', id: m.id, sheets: [held.slice(0, 12), held.slice(12)].map((pictures) => ({ pictures, jpeg: new Uint8Array(2) })) } });
    }
  });
  const k = new SheetKeeper();
  for (let n = 1; n <= 10; n++) {
    const t = 4500 * n;
    k.saw({ videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement, t);
    k.hold(n, { t: t - 1600, name: 'low' }, { t: t + (n === 10 ? 100 : 0), name: 'top' });
  }
  const result = k.cutSet();
  k.stop();
  const set = await result;
  expect(set?.reps).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(set?.sheets.map((s) => s.pictures.length)).toEqual([12, 8]);
  expect(held).toHaveLength(0);
});
