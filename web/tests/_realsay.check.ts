// Does making a sentence (VoiceStudio) slow down the camera or the body tracking? The film plays twice. A part of it that has a sentence in
// the making the first time has none the second time, so both are compared on the same film seconds. Every answer of the tracker counts, also "nobody".
// FILM=<coded.mjpeg, 45 s> OUT=<file> [DIST=<a built page, else the page of AT>] [AT] [CPU=1 the tracker on the processor] [NONE=1 never a sentence: how much two passes differ by themselves]
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const { FILM = '', OUT = '', AT = 'http://localhost:5173', DIST, CPU, NONE } = process.env;
const LOOP = 45, PARTS = 5;
it.runIf(FILM && OUT)('camera, tracker and voice', { timeout: 190_000 }, async () => {
  writeFileSync(OUT, ''); const log = (s: string) => appendFileSync(OUT, `${s}\n`);
  log(`${new Date().toLocaleTimeString()}, page from ${DIST ?? AT}, voice from ${AT}${NONE ? ', never used' : ''}, load ${loadavg().map(Math.round)}`);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${FILM}`, '--use-angle=metal', '--enable-gpu', '--mute-audio'] });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.on('console', (m) => { if (m.text().startsWith('pose:')) log(`page says: ${m.text().slice(0, 160)}`); });
    if (DIST) await p.route((u) => u.origin === AT && !u.pathname.startsWith('/api/'), async (r) => {
      const path = decodeURIComponent(new URL(r.request().url()).pathname), file = join(DIST, path === '/' ? 'index.html' : path);
      if (!existsSync(file)) return r.fulfill({ status: 404 });
      if (!CPU || !/pose-worker/.test(path)) return r.fulfill({ path: file });
      const was = readFileSync(file, 'utf8'), now = was.replace(/delegate:(["'`])GPU\1/g, 'delegate:"CPU"');
      log(`tracker's file: ${now === was ? 'NOT CHANGED, this run is worth nothing' : 'now on the processor'}`);
      return r.fulfill({ body: now, contentType: 'text/javascript' });
    });
    await p.addInitScript(() => {
      localStorage.setItem('somatic.height', '172'); sessionStorage.setItem('somatic.astra', 'no');
      const R = (window as any).R = { answers: [] as [number, boolean][], frames: [] as [number, number][], draws: [] as number[], says: [] as [number, number][], ready: 0 };
      const W = window.Worker, F = window.fetch;
      window.Worker = class extends W { constructor(u: string | URL, o?: WorkerOptions) { super(u, o); if (String(u).includes('pose-worker')) this.addEventListener('message', ({ data }) => { if (data === 'ready') R.ready = performance.now(); else R.answers.push([performance.now(), !!data?.world]); }); } };
      window.fetch = async (...a: Parameters<typeof fetch>) => {
        const say = String((a[0] as Request).url ?? a[0]).includes('/api/say') && a[1]?.method === 'POST', one: [number, number] = [performance.now(), Infinity];
        if (say) R.says.push(one);
        try { return await F(...a); } finally { one[1] = performance.now(); }
      };
    });
    await p.goto(AT);
    await p.click('#screens .home-start', { timeout: 20_000 }); await p.click('#screens .sm-primary'); await p.waitForTimeout(500);
    if (await p.locator('#screens .sp-answer').count()) { await p.keyboard.press('1'); await p.click('#screens .sm-primary'); }
    await p.waitForFunction(() => (window as any).somatic.play.session.state.phase !== 'lesson' && (window as any).R.answers.length > 30, null, { timeout: 40_000 });
    const R = await p.evaluate(async ({ LOOP, PARTS, NONE, stamp }) => {
      const R = (window as any).R, app = (window as any).somatic, v = document.querySelector<HTMLVideoElement>('#video')!, c = document.createElement('canvas'); c.width = 12; c.height = 1; const g = c.getContext('2d', { willReadFrequently: true })!;
      // The game stands still, so the page does the same work in both passes. The tracker goes on.
      app.play.body = () => {};
      const film = () => { const k = v.videoWidth / 1280; g.drawImage(v, 0, 3 * k, 144 * k, 6 * k, 0, 0, 12, 1); const d = g.getImageData(0, 0, 12, 1).data; if (d[0] < 128) return -2; let n = 0; for (let i = 0; i < 10; i++) if (d[(i + 1) * 4] > 128) n |= 1 << i; return n; };
      const see = (now: number) => { R.frames.push([now, film()]); v.requestVideoFrameCallback(see); }; v.requestVideoFrameCallback(see);
      const draw = () => { R.draws.push(performance.now()); requestAnimationFrame(draw); }; draw();
      const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms)), from = performance.now(), words = ['Reach back toward window', 'Push off like jump', 'Swing past try'];
      for (let i = 0; i < 2 * PARTS; i++) {
        if (i % 2 === 0 && !NONE) void fetch('/api/say', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: `${words[i % 3]} ${stamp + i}.` }) }).then((r) => r.arrayBuffer());
        await wait(from + ((i + 1) * LOOP * 1000) / PARTS - performance.now());
      }
      return { ...R, from, to: performance.now(), state: app.play.session.state.phase };
    }, { LOOP, PARTS, NONE: !!NONE, stamp: Math.floor(Date.now() / 1000) % 700 }) as { answers: [number, boolean][]; frames: [number, number][]; draws: number[]; says: [number, number][]; from: number; to: number; state: string };
    writeFileSync(`${OUT}.json`, JSON.stringify(R));
    log(`load at the end ${loadavg().map(Math.round)}, game stood in ${R.state}, sentences took ${R.says.filter((s) => s[1] > R.from).map((s) => (Math.min(s[1], R.to) - s[0]) / 1000).map((s) => s.toFixed(1)).join(', ') || '-'} s`);
    // Quarter seconds of the film: was a sentence in the making or not, and what came in that time?
    const STEP = 250, half = (LOOP * 1000) / STEP, busy = (t: number) => R.says.some((s) => s[0] < t + STEP && s[1] > t), cells = new Map<number, { on: number[][]; off: number[][] }>();
    const count = (l: number[], t: number) => l.filter((x) => x >= t && x < t + STEP).length, all = R.answers.map((a) => a[0]), seen = R.answers.filter((a) => a[1]).map((a) => a[0]), cam = R.frames.map((f) => f[0]);
    // With NONE the same parts are called "on", so a difference there is the error of this check.
    for (let k = 0; k < 2 * half; k++) { const t = R.from + k * STEP, at = k % half, cell = cells.get(at) ?? { on: [], off: [] }; (NONE ? Math.floor((k * STEP) / ((LOOP * 1000) / PARTS)) % 2 === 0 : busy(t)) ? cell.on.push([count(cam, t), count(all, t), count(seen, t)]) : cell.off.push([count(cam, t), count(all, t), count(seen, t)]); cells.set(at, cell); }
    const both = [...cells.values()].filter((x) => x.on.length && x.off.length), mean = (l: number[][], i: number) => l.reduce((s, x) => s + x[i], 0) / l.length, rate = (k: 'on' | 'off', i: number) => ((both.reduce((s, x) => s + mean(x[k], i), 0) / both.length) * 1000) / STEP;
    log(`${both.length * STEP / 1000} s of the film seen both ways`);
    for (const [i, name] of ['camera pictures', 'tracker answers', 'bodies found'].entries()) log(`${name} a second: ${rate('off', i).toFixed(1)} without, ${rate('on', i).toFixed(1)} with a sentence in the making`);
    const holes = (l: number[], on: boolean) => { const d = l.slice(1).map((t, i) => [l[i], t - l[i]]).filter(([t]) => t >= R.from && t < R.to && R.says.some((s) => s[0] < t + 1 && s[1] > t) === on).map((x) => x[1]).sort((a, b) => b - a); return `over 100 ms: ${d.filter((x) => x > 100).length}, longest ${Math.round(d[0] ?? 0)} ms`; };
    for (const [name, l] of [['camera', cam], ['tracker', all]] as const) log(`holes in ${name}: without ${holes(l, false)}; with ${holes(l, true)}`);
  } finally { await b.close(); }
});
