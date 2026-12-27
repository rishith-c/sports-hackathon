// The whole film through the page's own reader, without the 3D: how long it takes, and every tracked picture, kept in the scratch folder.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const OUT = '/private/tmp/claude-501/s/381978212814/scratchpad/study', FILM = process.env.FILM ?? '/Users/rishith/Developer/motion-remix/media/somatic/jump-140752.webm';
it('track', { timeout: 280000 }, async () => {
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  for (const way of (process.env.WAYS ?? 'every,played').split(',')) {
    const p = await b.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message.slice(0, 200))); p.on('console', (m) => { if (m.type() !== 'log' && m.type() !== 'info') console.log(way, m.text().slice(0, 200)); });
    await p.route('**/__film', (r) => r.fulfill({ body: readFileSync(FILM), contentType: 'video/webm' }));
    await p.route('**/__empty', (r) => r.fulfill({ body: '<!doctype html><title>x</title><video></video>', contentType: 'text/html' }));
    await p.goto(`${process.env.AT ?? 'http://localhost:5173'}/__empty`);
    const got: any = await p.evaluate(`(async () => {
      if (${JSON.stringify(way)} === 'played') delete window.VideoDecoder;
      const { readFilm } = await import('/src/study.ts'), blob = await (await fetch('/__film')).blob(), frames = [], jumps = [];
      const r = await readFilm(document.querySelector('video'), blob, 172, { frame(f) { if (f) frames.push(f); }, at() {}, jump(j) { jumps.push({ cm: j.clip.rep.distanceCm, off: j.clip.distanceErrorCm, up: j.clip.takeoff, down: j.clip.land }); } }, new AbortController().signal);
      return { r, jumps, frames };
    })()`);
    writeFileSync(`${OUT}/frames-${way}.json`, JSON.stringify(got.frames)); console.log(way, JSON.stringify(got.r), got.frames.length, JSON.stringify(got.jumps));
    await p.close();
  }
  await b.close();
});
