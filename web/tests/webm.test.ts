import { expect, it } from 'vitest';
import { openWebm } from '../src/webm';

/** A recording as Chrome writes it: the film and its groups do not know their own length. */
const el = (id: number[], ...data: number[]) => [...id, 0x80 | data.length, ...data], open = (id: number[]) => [...id, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const HEAD = [0x1a, 0x45, 0xdf, 0xa3], SEGMENT = [0x18, 0x53, 0x80, 0x67], CLUSTER = [0x1f, 0x43, 0xb6, 0x75], text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const track = (n: number, type: number, codec: string) => { const inside = [...el([0xd7], n), ...el([0x83], type), ...el([0x86], ...text(codec))]; return el([0xae], ...inside); };
const film = (codec = 'V_VP8') => new Uint8Array([...el(HEAD, ...el([0x42, 0x82], ...text('webm'))), ...open(SEGMENT), ...el([0x15, 0x49, 0xa9, 0x66], ...el([0x2a, 0xd7, 0xb1], 0x0f, 0x42, 0x40)), ...el([0x16, 0x54, 0xae, 0x6b], ...track(1, 2, 'A_OPUS'), ...track(2, 1, codec)),
  ...open(CLUSTER), ...el([0xe7], 0), ...el([0xa3], 0x82, 0, 0, 0x80, 7, 7), ...el([0xa3], 0x81, 0, 5, 0x80, 1), ...el([0xa3], 0x82, 0, 33, 0, 8),
  ...open(CLUSTER), ...el([0xe7], 0x03, 0xe8), ...el([0xa3], 0x82, 0xff, 0xfe, 0, 9), ...el([0xa0], ...el([0xa1], 0x82, 0, 31, 0, 10))]);

it('finds every picture and its time, and leaves the sound out', () => {
  const f = openWebm(film())!;
  expect(f.codec).toBe('vp8');
  expect(f.pictures.map((p) => [p.ms, p.key, [...p.data]])).toEqual([[0, true, [7, 7]], [33, false, [8]], [998, false, [9]], [1031, false, [10]]]);
});
it('says no to a film it cannot read, and stops at the end of one that was cut off', () => {
  expect(openWebm(new Uint8Array(100))).toBeNull();
  expect(openWebm(film('V_MPEG4/ISO/AVC'))).toBeNull();
  expect(openWebm(film().subarray(0, -3))!.pictures).toHaveLength(3);
});
