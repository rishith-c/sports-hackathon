import { appendFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const S = '/private/tmp/claude-501/s/381978212814/scratchpad/fight', BASE = process.env.BASE ?? 'http://localhost:5173/', QUERY = process.env.Q ?? '', NAME = QUERY.replace(/\W/g, '-') || '3d', LOG = `${S}/${NAME}.txt`, say = (...x: unknown[]) => appendFileSync(LOG, `${x.join(' ')}\n`);
/** Plays with the keys as a person would, and measures how long a key takes to be on the screen. The page may be loaded anew when somebody saves a file: one more try. */
it('the fight in the browser', { retry: 1, timeout: 200000 }, async () => {
  writeFileSync(LOG, '');
  const chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] });
  try {
    const page = await chrome.newPage({ viewport: { width: Number(process.env.W ?? 1440), height: Number(process.env.H ?? 900) } });
    page.on('pageerror', (e) => say('ERROR', e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) say('console', m.text().slice(0, 300)); });
    page.on('framenavigated', () => say('loaded', page.url()));
    // The dev server loads the page anew whenever somebody saves a file. Not in the middle of a fight.
    await page.routeWebSocket((u) => u.port === new URL(BASE).port, () => {});
    await page.goto(`${BASE}src/fight/_fight.html?${QUERY}`); await page.waitForFunction(() => 'lab' in window);
    const now = () => page.evaluate(() => { const { place, fight } = (window as any).lab.page.now, b = (f: any) => f && `${f.act} ${f.percent}% ${f.lives} at ${f.x.toFixed(2)} ${f.y.toFixed(2)}`; return { place, phase: fight?.phase, you: b(fight?.you), bot: b(fight?.bot), act: fight?.bot.act, words: document.querySelector<HTMLElement>('.fight')!.innerText.replace(/\s*\n\s*/g, ' / ') }; });
    const shot = async (n: string) => { say(n, JSON.stringify(await now())); await page.screenshot({ path: `${S}/${NAME}-${n}.jpg`, type: 'jpeg', quality: 84 }); };
    if (!QUERY.includes('flat')) await page.waitForFunction(() => !!(window as any).lab.page.view, null, { timeout: 30000 });
    await page.waitForTimeout(700); await shot('0-choose');
    for (let i = 0; i < Number(process.env.LEVEL ?? 0); i++) await page.keyboard.press('ArrowRight');
    await page.click('.so-go'); await page.waitForTimeout(500); await shot('1-count');
    // Every picture's time, and the moments worth a picture.
    await page.evaluate(() => { const w = window as any; w.lab.gaps = []; let was = performance.now(); const go = (t: number) => { w.lab.gaps.push(t - was); was = t; requestAnimationFrame(go); }; requestAnimationFrame(go); });
    await page.waitForTimeout(2700);
    const waits: number[] = [], seen = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const s = await now(); if (s.place === 'result') break;
      const what = ['windup', 'fly', 'fall', 'back', 'guard'].find((a) => s.act === a && !seen.has(a)) ?? (s.you?.startsWith('fly') && !seen.has('you fly') ? 'you fly' : i === 8 || i === 40 ? `turn ${i}` : null);
      if (what) { seen.add(what); await shot(`2-${what}`); }
      if (QUERY.includes('practice')) { await page.waitForTimeout(200); continue; }
      if (s.act === 'windup' && i % 3) { await page.keyboard.down('Space'); await page.waitForTimeout(500); await page.keyboard.up('Space'); continue; }
      waits.push(await page.evaluate((code) => new Promise<number>((done) => {
        const t = performance.now(), { fight } = (window as any).lab.page.now, key = (type: string) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
        if (!fight) return done(-1);
        key('keydown'); key('keyup');
        const look = () => { if (fight.you.act === 'punch' && fight.you.since > 0) done(performance.now() - t); else if (performance.now() - t > 250) done(-1); else requestAnimationFrame(look); }; requestAnimationFrame(look);
      }), ['KeyJ', 'KeyK', 'KeyL'][i % 3]));
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(1200); await shot('3-result');
    const w = waits.filter((x) => x >= 0).sort((a, b) => a - b), gaps = (await page.evaluate(() => (window as any).lab.gaps as number[])).sort((a, b) => a - b);
    say('key to picture, ms: middle', w[w.length >> 1]?.toFixed(0), 'most', w.at(-1)?.toFixed(0), 'of', w.length);
    say('pictures', gaps.length, 'middle', gaps[gaps.length >> 1].toFixed(1), 'p99', gaps[Math.floor(gaps.length * 0.99)].toFixed(1), 'most', gaps.at(-1)!.toFixed(0), 'ms');
    say(JSON.stringify(await page.evaluate(() => (window as any).lab.log)));
  } finally { await chrome.close(); }
});
