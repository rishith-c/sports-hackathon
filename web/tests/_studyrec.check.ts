// Records on the film study page: a real film plays as if it were the camera. Then the recording is read once more from its file, which shows
// how far the clock of the recording is from the clock of the measuring. The film and the pictures stay in the scratch folder.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const OUT = '/private/tmp/claude-501/s/381978212814/scratchpad/study', AT = process.env.AT ?? 'http://localhost:5173', FILM = process.env.FILM ?? '/Users/rishith/Developer/motion-remix/media/somatic/jump-140752.webm';
const log = (...a: unknown[]) => { console.log(...a); appendFileSync(`${OUT}/rec.txt`, `${a.join(' ')}\n`); };
it('record', { timeout: 200000 }, async () => {
  writeFileSync(`${OUT}/rec.txt`, '');
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', (e) => log('PAGE ERROR', e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log(m.type(), m.text().slice(0, 300)); });
  await p.route('**/__film', (r) => r.fulfill({ body: readFileSync(FILM), contentType: 'video/webm' }));
  await p.addInitScript(() => {
    (window as any).camera = (async () => {
      const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(await (await fetch('/__film')).blob());
      await new Promise((done) => { v.onloadeddata = done; });
      (window as any).source = v; return (v as any).captureStream();
    })();
  });
  const shot = (n: string) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 88 }), h1 = () => p.locator('.study h1').innerText();
  await p.goto(`${AT}/src/ui/_study.html?tall=172`); await p.waitForSelector('.study-more'); await p.waitForTimeout(2500);
  await p.evaluate(() => (window as any).source.play()); await p.locator('.study-more', { hasText: 'Record' }).click();
  await p.waitForFunction(() => /Recording|found/.test(document.querySelector('.study h1')!.textContent!), null, { timeout: 20000 });
  log('recording since second', (await p.evaluate(() => (window as any).source.currentTime)).toFixed(1), 'of the film'); await shot('r1-record');
  await p.waitForFunction(() => /Two/.test(document.querySelector('.study h1')!.textContent!), null, { timeout: 40000 });
  await shot('r2-found'); log(await h1()); await p.locator('.study-main', { hasText: 'Stop' }).click();
  await p.waitForFunction(() => (document.querySelector('.study') as HTMLElement).dataset.at === 'all', null, { timeout: 20000 });
  await p.waitForTimeout(6500); await shot('r3-all'); log(await p.locator('.study-foot').innerText());
  await p.locator('.study-chip').last().click(); await p.waitForTimeout(3600); await shot('r4-alone');
  const clocks = await p.evaluate(`(async () => {
    const { readFilm } = await import('/src/study.ts'), live = window.view.runs.map((r) => r.clip.takeoff), blob = await (await fetch(document.querySelector('.study-film video').src)).blob(), file = [];
    const r = await readFilm(document.createElement('video'), blob, 172, { frame() {}, at() {}, jump(j) { file.push(j.clip.takeoff); } }, new AbortController().signal);
    return { size: blob.size, type: blob.type, r, live, file };
  })()`);
  log(JSON.stringify(clocks));
  await b.close();
});
