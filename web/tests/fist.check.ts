import type { AddressInfo } from 'node:net';
import { type Browser, chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
// @ts-expect-error: ws comes without types.
import { WebSocketServer } from 'ws';
import { Hitter } from '../src/madeup-hits';

/** Boxing on the real page with no camera at all: a made-up bridge sends what one AirPod in the fist would, 25 times a second. No real AirPod. */
const PAGE = process.env.PAGE ?? 'http://localhost:5173/', SHOTS = process.env.SHOTS;
let chrome: Browser;
beforeAll(async () => { chrome = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] }); });
afterAll(() => chrome?.close());

it('Sports, Boxing, Start: counts every punch without a camera, and ends with stars', async () => {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 }); await new Promise((r) => wss.once('listening', r));
  const send = (o: object) => wss.clients.forEach((c: { send(t: string): void }) => c.send(JSON.stringify(o)));
  const h = new Hitter('punch'), t0 = Date.now();
  let n = 0;
  const motion = setInterval(() => send({
    type: 'motion', timestamp: 10 + n++ * 0.04, connected: true, sensorLocation: 'right', hz: 25, attitude: { pitch: 0, roll: 0, yaw: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 },
    rotationRate: { x: 0, y: 0, z: (h.air(Date.now() - t0, 'left').speed * Math.PI) / 180 }, userAcceleration: { x: 0, y: 0, z: 0 }, gravity: { x: 0, y: 0, z: -1 },
  }), 40);
  const state = setInterval(() => send({ type: 'status', bridgeVersion: '1.2.0', airpodsConnected: true, motionAvailable: true, authStatus: 'authorized', clients: 1 }), 1000);
  try {
    const page = await chrome.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // No camera on this Mac, as far as the page can tell. So no real one is ever opened.
    await page.addInitScript(() => {
      localStorage.setItem('somatic.height', '178');
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No camera', 'NotFoundError'));
      navigator.mediaDevices.enumerateDevices = () => Promise.resolve([]);
    });
    type Now = { phase: string; exercise?: string; message: string | null; stuck: unknown; reps: number; stars?: number; nothing?: unknown; cue?: string };
    const now = () => page.evaluate('(() => { const s = somatic.play.session.state; return { phase: s.phase, exercise: s.lesson?.spec.exercise, message: s.message, stuck: somatic.play.stuck, reps: s.reps?.length ?? 0, stars: s.earned?.stars, nothing: s.nothing }; })()') as Promise<Now>;
    const picture = (name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/fist-${name}.png` }) : null);
    await page.goto(`${PAGE}?airpod=ws://127.0.0.1:${(wss.address() as AddressInfo).port}`);
    await page.click('.bar-sports', { timeout: 30_000 });
    await page.click('.sports-boxing');
    // A click on the word opens the lesson.
    await page.waitForFunction('somatic.play.session.state.phase === "lesson"');
    await page.waitForTimeout(600);
    await picture('lesson');
    for (let i = 0; i < 6 && (await now()).phase === 'lesson'; i++) {
      await page.click('#screens .sm-primary', { timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(500);
      if ((await now()).phase === 'lesson') { await page.keyboard.press('1'); await page.waitForTimeout(500); }
    }
    const ready = await now();
    expect([ready.exercise, ready.phase === 'getReady' || ready.phase === 'playing', ready.stuck]).toEqual(['punch', true, null]);
    await picture('ready');
    // The page writes down when it counted each punch, on the clock of this Mac.
    await page.evaluate('window.counted = []; setInterval(() => { const r = somatic.play.session.state.reps; while (r && window.counted.length < r.length) window.counted.push(Date.now()); }, 5); 0');
    const start = Date.now();
    while ((await now()).phase !== 'result' && Date.now() - start < 40_000) {
      if (Date.now() - t0 > h.end + 200) h.hit(Date.now() - t0 + 100, { speed: 800, beat: 800 });
      if (h.count === 4) await picture('play');
      await page.waitForTimeout(60);
    }
    await page.waitForTimeout(900);
    await picture('result');
    const end = await now(), counted = await page.evaluate('window.counted') as number[], late = counted.map((c) => Math.min(...h.truth.map((x) => c - t0 - x.at).filter((d) => d > -60)));
    console.log(JSON.stringify({ ready, end, thrown: h.count, late: late.map(Math.round), errors, words: (await page.textContent('#screens'))?.replace(/\s+/g, ' ').slice(0, 600) }));
    expect(end.phase).toBe('result');
    expect(end.nothing).toBeNull();
    expect(end.stars).toBeGreaterThan(0);
    expect(h.count - end.reps).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  } finally { clearInterval(motion); clearInterval(state); wss.close(); }
}, 120_000);
