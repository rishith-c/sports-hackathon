import { chromium, type Page } from 'playwright-core';
import { expect, it } from 'vitest';

/** Astra after every try, on the real page with a filmed jumper as the camera (FILM, an mjpeg). Astra is played by this test: no picture leaves the Mac. */
const { PAGE = 'http://localhost:5173/', SHOTS, FILM, TALL = '175' } = process.env;
it.skipIf(!FILM)('asks once, sends nothing before a yes, says the advice, and stops with one click', async () => {
  const chrome = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${FILM}`, '--autoplay-policy=no-user-gesture-required'] });
  const asked: { t: number; sheets: number }[] = [], t0 = Date.now(), errors: string[] = [];
  const picture = (page: Page, name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/astra-${name}.png` }) : null);
  try {
    const page = await chrome.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript((cm) => localStorage.setItem('somatic.height', cm), TALL);
    await page.route('**/api/health', (r) => r.fulfill({ json: { ready: true, astra: 'ready' } }));
    await page.route('**/api/look', async (r) => {
      asked.push({ t: Date.now() - t0, sheets: r.request().postDataJSON().sheets.length });
      await new Promise((ok) => setTimeout(ok, 4000));
      const note = { good: 'Your arms go far back.', fix: 'Throw both hands at the far wall as you leave the floor.', why: 'They stop at your hips now.', drill: 'Five arm throws without a jump.', cue: 'Throw your hands at the wall', say: 'Your arms went far back this time. Now throw both hands at the far wall as you leave the floor.', better: 'first', moments: [], clear: true };
      await r.fulfill({ status: 200, body: `${JSON.stringify({ fix: note.fix })}\n${JSON.stringify({ note })}\n` }).catch(() => {});
    });
    const now = () => page.evaluate('(() => { const s = somatic.play.session.state; return { phase: s.phase, reps: s.reps ? s.reps.length : 0, words: document.querySelector(".sp-game")?.innerText ?? "" }; })()') as Promise<{ phase: string; reps: number; words: string }>;
    await page.goto(PAGE);
    await page.click('.home-start', { timeout: 30_000 });
    await page.waitForSelector('text=Let Astra watch your tries?');
    await picture(page, 'question');
    await page.click('.sp-let >> text=Yes');
    expect(asked).toEqual([]);
    for (let i = 0; i < 6 && (await now()).phase === 'lesson'; i++) {
      await page.click('#screens .sm-primary', { timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(500);
      if ((await now()).phase === 'lesson') { await page.keyboard.press('1'); await page.waitForTimeout(500); }
    }
    let waited = '', advised = '';
    const from = Date.now();
    while (Date.now() - from < 50_000 && !(waited && advised)) {
      const n = await now();
      if (!waited && /looking at it/.test(n.words)) { waited = n.words; await picture(page, 'waits'); }
      if (!advised && /at the wall|far wall/.test(n.words)) { advised = n.words; await picture(page, 'advice'); }
      await page.waitForTimeout(60);
    }
    await page.waitForFunction('somatic.said.some((t) => t.includes("Throw your hands at the wall"))', null, { timeout: 8000 });
    const said = await page.evaluate('somatic.said');
    console.log('#', JSON.stringify({ waited, advised, asked, said }));
    await page.waitForSelector('text=Astra watches your tries. Pictures go to OpenAI.');
    await page.click('#controls >> text=Turn off');
    const sent = asked.length;
    await page.waitForTimeout(9000);
    await picture(page, 'off');
    expect([!!waited, !!advised, asked.length, errors]).toEqual([true, true, sent, []]);
    expect(await page.locator('text=Astra watches your tries').isVisible()).toBe(false);
  } finally { await chrome.close(); }
}, 110_000);
