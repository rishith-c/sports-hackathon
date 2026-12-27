// Does making a sentence (VoiceStudio) hold up the camera's pictures, or the body tracking of the app? FILM, OUT=<file>, [AT], [APP=1 the app itself with its tracker, else a bare page], [CPU=1 the tracker on the processor instead of the graphics chip]
import { appendFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const { FILM = '', OUT = '', AT = 'http://localhost:5190', APP, CPU } = process.env;
it.runIf(FILM && OUT)('camera and voice', { timeout: 120_000 }, async () => {
  writeFileSync(OUT, `${new Date().toLocaleTimeString()}\n`); const log = (s: string) => appendFileSync(OUT, `${s}\n`);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${FILM}`, '--use-angle=metal', '--enable-gpu', '--mute-audio'] });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    if (APP) await p.addInitScript(() => { localStorage.setItem('somatic.height', '172'); sessionStorage.setItem('somatic.astra', 'no'); });
    if (CPU) await p.route('**/pose-worker*.js', async (r) => { const a = await r.fetch(), t = await a.text(), to = t.replace(/delegate:(["'`])GPU\1/, 'delegate:"CPU"'); log(`the tracker's file: ${to === t ? 'NOT changed' : 'changed to CPU'}`); await r.fulfill({ response: a, body: to }); });
    await p.goto(APP ? AT : `${AT}/api/health`);
    if (APP) {
      await p.click('#screens .home-start', { timeout: 20_000 }); await p.click('#screens .sm-primary'); await p.waitForTimeout(500);
      if (await p.locator('#screens .sp-answer').count()) { await p.keyboard.press('1'); await p.click('#screens .sm-primary'); }
      await p.waitForFunction(() => (window as any).somatic.play.session.state.phase !== 'lesson', null, { timeout: 10_000 }); await p.waitForTimeout(6000);
    }
    log(await p.evaluate(async (stamp) => {
      const app = (window as any).somatic, bodies: number[] = [], at: number[] = [], raf: number[] = [];
      if (app) { const was = app.play.body.bind(app.play); app.play.body = (...a: any[]) => { bodies.push(performance.now()); return was(...a); }; }
      else document.body.innerHTML = '<video muted playsinline></video>';
      const v = document.querySelector<HTMLVideoElement>(app ? '#video' : 'video')!;
      if (!app) { v.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } }); await v.play(); }
      const see = () => { at.push(performance.now()); v.requestVideoFrameCallback(see); }; v.requestVideoFrameCallback(see); const tick = () => { raf.push(performance.now()); requestAnimationFrame(tick); }; tick();
      const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms)), out: string[] = [];
      const part = async (name: string, run: () => Promise<unknown>) => { const a = performance.now(); const said = await run(); const z = performance.now(), gaps = (l: number[]) => { const x = l.filter((t) => t >= a && t <= z), d = x.slice(1).map((t, i) => t - x[i]); return `${(x.length / (z - a) * 1000).toFixed(1)} a second, longest gap ${Math.round(Math.max(0, ...d))} ms`; }; out.push(`${name}: ${Math.round(z - a)} ms, camera ${gaps(at)}, page ${gaps(raf)}${app ? `, bodies ${gaps(bodies)}` : ''}${said ? `, ${said}` : ''}`); };
      const say = async (text: string) => { const r = await fetch('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }); return `${r.status} ${(await r.arrayBuffer()).byteLength} B`; };
      await fetch('/api/say'); await wait(3000);
      for (let i = 0; i < 3; i++) {
        await part(`quiet ${i}`, () => wait(5000));
        await part(`two sentences ${i}`, async () => (await Promise.all([say(`Your hands were already back beside your thighs at the bottom of dip ${stamp + i}.`), say(`Next time, reach back toward the windows as you sink, then swing your arms forward for jump ${stamp + i}.`)])).join(' and '));
      }
      return out.join('\n');
    }, Math.floor(Date.now() / 1000) % 900));
  } finally { await b.close(); }
});
