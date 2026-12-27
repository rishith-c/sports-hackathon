import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilmKeeper } from '../src/film';

/** A stand-in for the browser's recorder. The real one was checked in a browser with a drawn clock, see the report. */
class Recorder {
  static all: Recorder[] = [];
  static mp4 = true;
  static isTypeSupported = (t: string) => Recorder.mp4 && t === 'video/mp4;codecs=avc1';
  state = 'inactive';
  onstop?: () => void; ondataavailable?: (e: { data: Blob }) => void;
  constructor(_: unknown, readonly set: { mimeType: string }) { Recorder.all.push(this); }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable?.({ data: new Blob(['film']) }); this.onstop?.(); }, 20); }
}
const camera = { getVideoTracks: () => [{}] } as unknown as MediaStream;
const running = () => Recorder.all.filter((r) => r.state === 'recording').length;

describe('FilmKeeper', () => {
  let film: FilmKeeper;
  /** The camera runs for this long, 30 frames a second. */
  const run = async (ms: number) => { for (let t = 0; t < ms; t += 33) { await vi.advanceTimersByTimeAsync(33); film.saw(performance.now()); } };
  beforeEach(() => { vi.useFakeTimers(); Recorder.all = []; Recorder.mp4 = true; vi.stubGlobal('MediaRecorder', Recorder); vi.stubGlobal('MediaStream', class {}); film = new FilmKeeper(); });
  afterEach(() => { film.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('has any jump of the last seconds on film, and says when that film starts', async () => {
    expect(film.start(camera)).toBe(true);
    // A jump never starts before the film of the last one ended, so at least 3.5 s pass.
    for (const wait of [4000, 3700, 7300, 3600, 12_000]) {
      await run(wait);
      const now = performance.now(), ask = film.clip(now - 3500, now + 300);
      await run(700);
      const f = (await ask)!;
      expect(f.type).toBe('video/mp4');
      expect(f.blob.size).toBeGreaterThan(0);
      expect(f.startMs).toBeLessThanOrEqual(now - 3500);
      expect(now - f.startMs).toBeLessThan(13_000);
    }
  });

  it('never keeps more than a few recordings, however long nobody jumps', async () => {
    film.start(camera);
    await run(60_000);
    expect(running()).toBeLessThanOrEqual(2);
    film.stop();
    expect(running()).toBe(0);
  });

  it('gives null and never throws when there is no such film', async () => {
    expect(await film.clip(0, 1)).toBeNull();
    film.start(camera);
    await run(1000);
    const now = performance.now(), early = film.clip(now - 5000, now), never = film.clip(now - 500, now + 60_000);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await early).toBeNull();
    expect(await never).toBeNull();
  });

  it('says so when the browser cannot record MP4', () => {
    Recorder.mp4 = false;
    expect(film.start(camera)).toBe(false);
    vi.stubGlobal('MediaRecorder', undefined);
    expect(film.start(camera)).toBe(false);
  });
});
