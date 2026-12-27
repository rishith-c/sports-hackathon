// Takes the small picture of every person for the start screen. Needs `npm run dev` and Chrome or Edge.
//   node blender/portraits.mjs [address]
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [address = 'http://localhost:5173'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.goto(`${address}/follow.html`);
await page.waitForFunction(() => window.follow);
for (const id of ['leo', 'maya', 'dev', 'nia', 'sam', 'ana', 'tane', 'rosa']) {
  const url = await page.evaluate((who) => window.follow.sitting(who), id);
  const file = new URL(`../public/people/${id}.webp`, import.meta.url), bytes = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(file, bytes);
  console.log(id, `${(bytes.length / 1000).toFixed(0)} kB`);
}
await browser.close();
