// Looks at the film study page with a real film. The film and the pictures stay in the scratch folder.
import { appendFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const OUT = '/private/tmp/claude-501/s/381978212814/scratchpad/study', AT = process.env.AT ?? 'http://localhost:5173', FILM = process.env.FILM ?? '/Users/rishith/Developer/motion-remix/media/somatic/jump-140752.webm', Q = process.env.Q ?? 'tall=172';
const log = (...a: unknown[]) => { console.log(...a); appendFileSync(`${OUT}/log.txt`, `${a.join(' ')}\n`); };
it('study', { timeout: 200000 }, async () => {
  writeFileSync(`${OUT}/log.txt`, '');
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  // Saving a file must not reload the page in the middle.
  await p.routeWebSocket(/.*/, () => {});
  p.on('pageerror', (e) => log('PAGE ERROR', e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log(m.type(), m.text().slice(0, 300)); });
  const shot = (n: string) => p.screenshot({ path: `${OUT}/${n}.jpg`, type: 'jpeg', quality: 88 }), at = () => p.evaluate(() => (document.querySelector('.study') as HTMLElement)?.dataset.at);
  const fps = () => p.evaluate(async () => { let k = 0, on = true, worst = 0, last = performance.now(); const f = (t: number) => { k++; worst = Math.max(worst, t - last); last = t; if (on) requestAnimationFrame(f); }; requestAnimationFrame(f); await new Promise((z) => setTimeout(z, 2500)); on = false; return `${Math.round(k / 2.5)} pictures a second, worst ${Math.round(worst)} ms`; });
  await p.goto(`${AT}/src/ui/_study.html?${Q}`); await p.waitForSelector('.study-main'); await p.waitForTimeout(3500); await shot('a-start');
  const began = Date.now();
  await p.setInputFiles('.study input[type=file]', FILM);
  for (let i = 0; i < 400 && (await at()) === 'read'; i++) { await p.waitForTimeout(250); if (i === 24) await shot('b-read'); if ((await p.locator('.study-strip b').count()) >= 3 && i % 4 === 0) await shot('c-read'); }
  log(`film read in ${((Date.now() - began) / 1000).toFixed(1)} s`, await p.evaluate(() => JSON.stringify([{ ...(document.querySelector('.study') as HTMLElement).dataset }])), await p.locator('.study h1').innerText());
  if ((await at()) !== 'all') { await shot('x-failed'); await b.close(); return; }
  await p.waitForFunction(() => !(window as any).view.waits, null, { timeout: 20000 });
  const show = fps(); await p.waitForTimeout(1300); log('all at once:', await show);
  await p.waitForTimeout(3500); await shot('d-stand'); log(await p.locator('.study-chips').innerText().catch(() => ''));
  if (Q.includes('astra')) { await p.waitForFunction(() => /best/.test(document.querySelector('.study h1')!.textContent!) || !document.querySelector('.study-say')!.hasAttribute('data-busy'), null, { timeout: 60000 }); log(`Astra after ${((Date.now() - began) / 1000).toFixed(1)} s`, await p.locator('.study-foot').innerText()); await p.waitForTimeout(900); await shot('e-best'); }
  for (const [n, t] of [["f-dip", -260], ["g-off", 60], ["h-air", 250]] as const) { await p.evaluate((t) => { const v = (window as any).view; v.replay(); v.t = t; v.paused = true; }, t); await p.waitForTimeout(1200); await shot(n); }
  await p.evaluate(() => { const v = (window as any).view; v.paused = false; v.finish(); });
  if (await p.locator('.study-chip').count()) { await p.locator('.study-chip').last().click(); await p.waitForTimeout(3200); await shot('i-alone'); await p.waitForTimeout(900); await shot('j-alone'); log('alone:', await fps(), await p.locator('.study-foot').innerText()); }
  await b.close();
});
