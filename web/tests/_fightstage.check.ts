import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
// Pictures of the fight. RUN="name|javascript that returns a canvas;..."  OUT=folder  QUERY=?look=...
it('draws the fight', async () => {
  const chrome = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] });
  try {
    const page = await chrome.newPage({ viewport: { width: 1440, height: 900 } });
    page.on('pageerror', (e) => console.log('ERROR', e.message)); page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 600)); });
    await page.goto(`${process.env.BASE ?? 'http://localhost:5173'}/src/fight/_stage.html?still&once${process.env.QUERY ?? ''}`); await page.waitForFunction('window.ready', null, { timeout: 40000 });
    for (const one of process.env.RUN!.split(';;')) { const [name, code] = one.split('|'), v = await page.evaluate(`(async () => { const r = await (${code}); return r instanceof HTMLCanvasElement ? r.toDataURL('image/jpeg', .9) : String(r); })()`) as string; if (v.startsWith('data:')) writeFileSync(`${process.env.OUT}/${name}.jpg`, Buffer.from(v.split(',')[1], 'base64')); else console.log(name, v); }
  } finally { await chrome.close(); }
}, 240000);
