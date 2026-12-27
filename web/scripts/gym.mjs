// Works out the gym's light and saves it: node scripts/gym.mjs, or only what the studio's metal mirrors: node scripts/gym.mjs studio, with the dev server running. Needs Chrome and cjpeg (brew install jpeg-turbo).
// Run it again after a change to gym-source.glb, gym-light.ts, gym-parts.ts, gym-mirror.ts or gym-bake.ts.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

export async function gym(page = 'http://localhost:5173/src/cloud/gym-bake.html', only = '', say = console.log) {
  const to = new URL('../src/cloud/assets/', import.meta.url).pathname, chrome = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
  // Red, green and blue are three separate lights here, so the file keeps them as they are: no mixing and no smaller colour.
  const jpeg = (name, m, quality) => { const f = execFileSync('cjpeg', ['-rgb', '-sample', '1x1', '-optimize', '-progressive', '-quality', `${quality}`], { input: Buffer.concat([Buffer.from(`P6 ${m.wide} ${m.high} 255\n`), Buffer.from(m.dots, 'base64')]), maxBuffer: 1e8 }); writeFileSync(to + name, f); say(`${name} ${Math.round(f.length / 1024)} kB, ${m.wide} x ${m.high}, ${m.note}`); };
  const run = async (what) => { const p = await chrome.newPage(); p.on('pageerror', (e) => say(String(e))); p.on('console', (m) => m.type() === 'error' && say(m.text())); await p.goto(page); await p.waitForFunction(() => window.light); const out = await p.evaluate((w) => window[w](), what); await p.close(); return out; };
  try {
    jpeg('studio-mirror.jpg', await run('studio'), 90); if (only === 'studio') return;
    const a = await run('light'); writeFileSync(to + 'gym-room.bin', Buffer.from(a.shapes, 'base64')); say(`gym-room.bin ${Math.round((a.shapes.length * 0.75) / 1024)} kB`); jpeg('gym-light.jpg', a, 72);
    jpeg('gym-mirror.jpg', await run('mirror'), 90);
  } finally { await chrome.close(); }
}
if (process.argv[1]?.endsWith('scripts/gym.mjs')) await gym(undefined, process.argv[2]);
