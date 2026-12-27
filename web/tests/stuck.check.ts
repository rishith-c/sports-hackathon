import { type Browser, chromium } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

/** The game with an empty room in front of the camera. Only Chrome's own test picture is filmed, so no real camera is ever touched. */
const PAGE = process.env.PAGE ?? 'http://localhost:5173/', SHOTS = process.env.SHOTS;
let chrome: Browser;
beforeAll(async () => { chrome = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=metal', '--enable-gpu'] }); });
afterAll(() => chrome?.close());

it('a player who is not seen always gets on: a made-up jump that says so, and the next lesson at once', async () => {
  const page = await chrome.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('somatic.height', '178'));
  type Now = { phase: string; title?: string; exercise?: string; madeUp: boolean; stuck: string | null; xp: number };
  const now = () => page.evaluate('(() => { const s = somatic.play.session.state, k = somatic.play.stuck; return { phase: s.phase, title: s.lesson?.title, exercise: s.lesson?.spec.exercise, madeUp: !!s.madeUp, stuck: k && k.why, xp: s.progress.xp }; })()') as Promise<Now>;
  const picture = (name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/stuck-${name}.png` }) : null);
  /** Through the lesson, with any question it asks, until the game waits for a body. */
  const play = async () => {
    for (let i = 0; i < 5 && (await now()).phase === 'lesson'; i++) {
      await page.click('#screens .sm-primary', { timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(700);
      if ((await now()).phase === 'lesson') { await page.keyboard.press('1'); await page.waitForTimeout(700); }
    }
    await page.waitForSelector('.sp-help', { timeout: 30_000 });
  };
  await page.goto(PAGE);
  await page.click('.home-start', { timeout: 30_000 });
  await page.waitForSelector('.sp-lesson');
  const first = (await now()).title;
  await play();
  expect((await now()).stuck).toBe('nobody');
  await picture('help');

  await page.keyboard.press('Space');
  await page.waitForTimeout(3500);
  expect((await now()).madeUp).toBe(true);
  expect(await page.isVisible('.made-up')).toBe(true);
  expect(await page.isVisible('.sp-help')).toBe(false);
  await picture('sample');
  await page.waitForSelector('.sp-result', { timeout: 45_000 });
  await page.waitForTimeout(700);
  expect(await page.textContent('.sp-result')).toContain('This was not you');
  expect((await now()).xp).toBe(0);
  await picture('result');

  await page.click('.sp-result .sm-primary');
  // The next lesson starts at once, without its page in between.
  await page.waitForFunction((t) => { const s = (window as never as { somatic: { play: { session: { state: { phase: string; lesson?: { title: string } } } } } }).somatic.play.session.state; return s.phase === 'getReady' && s.lesson?.title !== t; }, first);
  const second = (await now()).title;
  await page.waitForSelector('.sp-help', { timeout: 30_000 });
  await picture('next');
  await page.keyboard.press('s');
  await page.waitForFunction('somatic.play.session.state.phase === "lesson"');
  expect((await now()).title).not.toBe(second);
  expect(errors).toEqual([]);
}, 180_000);
