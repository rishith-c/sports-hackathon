import { appendFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { chromium } from 'playwright-core';
import { expect, it } from 'vitest';
// @ts-expect-error: ws comes without types.
import { WebSocketServer } from 'ws';
import { Hitter } from '../src/madeup-hits';

/** The fight in the real app, from Sports to the winner and back, with no camera at all: a made-up bridge sends what one AirPod in the fist would, 25 times a second. No real AirPod. */
const PAGE = process.env.PAGE ?? 'http://localhost:5173/', SHOTS = process.env.SHOTS;
it('Sports, Boxing, Fight the bot: a whole fight to a winner, once more, and back to Sports', { retry: 1, timeout: 200_000 }, async () => {
  const say = (...x: unknown[]) => { const line = `${new Date().toLocaleTimeString()} ${x.join(' ')}`; console.log(line); if (SHOTS) appendFileSync(`${SHOTS}/way.txt`, `${line}\n`); };
  if (SHOTS) writeFileSync(`${SHOTS}/way.txt`, '');
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 }); await new Promise((r) => wss.once('listening', r));
  const send = (o: object) => wss.clients.forEach((c: { send(t: string): void }) => c.send(JSON.stringify(o))), h = new Hitter('punch'), t0 = Date.now();
  let n = 0;
  const motion = setInterval(() => send({
    type: 'motion', timestamp: 10 + n++ * 0.04, connected: true, sensorLocation: 'right', hz: 25, attitude: { pitch: 0, roll: 0, yaw: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 },
    rotationRate: { x: 0, y: 0, z: (h.air(Date.now() - t0, 'left').speed * Math.PI) / 180 }, userAcceleration: { x: 0, y: 0, z: 0 }, gravity: { x: 0, y: 0, z: -1 },
  }), 40), state = setInterval(() => send({ type: 'status', bridgeVersion: '1.2.0', airpodsConnected: true, motionAvailable: true, authStatus: 'authorized', clients: 1 }), 1000);
  const chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] });
  try {
    const page = await chrome.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = [];
    page.on('pageerror', (e) => { errors.push(e.message); say('ERROR', e.message); });
    // The dev server loads the page anew whenever somebody saves a file. Not in the middle of a fight.
    await page.routeWebSocket((u) => u.port === new URL(PAGE).port, () => {});
    // No camera on this Mac, as far as the page can tell. So no real one is ever opened.
    await page.addInitScript(() => {
      localStorage.setItem('somatic.height', '178');
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No camera', 'NotFoundError'));
      navigator.mediaDevices.enumerateDevices = () => Promise.resolve([]);
    });
    const now = () => page.evaluate(() => { const f = document.querySelector<HTMLElement>('.fight'); return { at: f?.dataset.at ?? null, words: f?.innerText.replace(/\s*\n\s*/g, ' / ') ?? '', buttons: f ? [...f.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent) : [], sports: !!document.querySelector('.sports-fight') }; });
    const picture = async (name: string) => { say(name, JSON.stringify(await now())); if (SHOTS) await page.screenshot({ path: `${SHOTS}/way-${name}.jpg`, type: 'jpeg', quality: 84 }); };
    const press = (name: string) => page.locator('.fight button', { hasText: new RegExp(`^${name}$`) }).click();
    const until = async (at: string, most: number) => { const from = Date.now(); while ((await now()).at !== at && Date.now() - from < most) await page.waitForTimeout(150); expect((await now()).at).toBe(at); return Math.round((Date.now() - from) / 1000); };
    const box = async (most: number) => { const from = Date.now(); let shots = 0; while ((await now()).at === 'fight' && Date.now() - from < most) { const t = Date.now() - t0; if (Date.now() - from > 3600 && t > h.end + 150) h.hit(t + 60, { speed: 900, beat: 700 }); if (++shots === 60) await picture('2-fight'); await page.waitForTimeout(60); } return Math.round((Date.now() - from) / 1000); };

    await page.goto(`${PAGE}?airpod=ws://127.0.0.1:${(wss.address() as AddressInfo).port}`);
    await page.click('.bar-sports', { timeout: 40_000 });
    // The word is only pointed at: a click on it opens the lesson.
    await page.hover('.sports-boxing'); await page.waitForTimeout(500);
    await page.click('.sports-fight', { timeout: 5000 });
    await until('choose', 5000); await page.waitForTimeout(2500); await picture('1-choose');
    expect((await now()).words).toContain('I feel your AirPod');
    await press('Fight'); await until('fight', 3000);
    const seconds = await box(120_000); await page.waitForTimeout(1200); await picture('3-end');
    const end = await now();
    say(`a winner after ${seconds} s, ${h.count} punches thrown`);
    expect(end.at).toBe('result');
    expect(end.words).toContain('You beat Rookie'); expect(end.words).toContain('XP');
    expect(end.buttons).toEqual(['Back', 'Fight again', 'Next opponent']);
    await press('Fight again'); await until('fight', 3000); await page.waitForTimeout(5500); await picture('4-again');
    await page.keyboard.press('Escape'); await until('choose', 3000);
    await press('Back'); await page.waitForTimeout(900);
    expect(await now()).toMatchObject({ at: null, sports: true });
    await picture('5-sports');
    expect(errors).toEqual([]);
  } finally { clearInterval(motion); clearInterval(state); wss.close(); await chrome.close(); }
});
