import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { expect, it } from 'vitest';
// One change of page, frame by frame. DIST= a built folder (no server needed), or BASE= an address.
const DIST = process.env.DIST, BASE = process.env.BASE ?? (DIST ? 'http://localhost:5999/' : 'http://localhost:5190/'), OUT = process.env.OUT ?? '/private/tmp/claude-501/s/381978212814/scratchpad/look';
const KIND: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
type Row = { who: string; x: number; y: number; w: number; h: number; o: number };
const errors: string[] = [];

async function open(chrome: Awaited<ReturnType<typeof chromium.launch>>, calm = false) {
  const page = await chrome.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: calm ? 'reduce' : 'no-preference' });
  page.on('pageerror', (e) => errors.push(e.message));
  if (DIST) await page.route(`${BASE}**`, (r) => {
    const p = new URL(r.request().url()).pathname, f = join(DIST, p === '/' ? 'index.html' : p);
    return existsSync(f) && extname(f) ? r.fulfill({ body: readFileSync(f), contentType: KIND[extname(f)] ?? 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' });
  });
  await page.goto(`${BASE}?practice`);
  await page.waitForFunction(() => (window as any).somatic && document.querySelector('.home .so-go') && (window as any).somatic.stage.view, null, { timeout: 40000 });
  await page.waitForTimeout(3500);
  await page.evaluate(() => {
    const w = window as any;
    w.shifts = []; new PerformanceObserver((l) => l.getEntries().forEach((e: any) => w.shifts.push(e.value))).observe({ type: 'layout-shift', buffered: false });
    w.ours = () => document.getAnimations().filter((a: any) => a.effect?.target?.closest?.('#screens, .mo-exit'));
    // The panels and their lines, with a name that stays the same from frame to frame.
    w.look = () => {
      const rows: any[] = [], add = (who: string, e: Element) => { const r = e.getBoundingClientRect(); rows.push({ who, x: r.x, y: r.y, w: r.width, h: r.height, o: +getComputedStyle(e).opacity }); };
      for (const [side, root] of [['old', document.querySelector('.mo-exit')], ['new', document.querySelector('#screens')]] as const) {
        const glass = [...(root?.querySelectorAll('.so-glass') ?? [])].filter((e) => e.getClientRects().length);
        glass.forEach((g, i) => { add(`${side} ${i}`, g); [...g.children].filter((c) => c.getClientRects().length).forEach((c, k) => add(`${side} ${i}.${k}`, c)); });
      }
      for (const [side, css] of [['old', '.mo-exit .home-names'], ['new', '#screens .home-names']]) { const e = document.querySelector(css); if (e) add(`${side} names`, e); }
      add('stage', document.querySelector('#stage canvas')!);
      const bar = document.querySelector('header.bar'); if (bar) add('bar', bar);
      return rows;
    };
    w.start = (css: string) => { (document.querySelector(css) as HTMLElement).click(); const a = w.ours(); a.forEach((x: Animation) => x.pause()); w.held = a; return a.length; };
    w.at = (t: number) => { w.held.forEach((a: Animation) => { a.currentTime = t; }); return w.look(); };
  });
  return page;
}
const steps = async (page: Page, end = 720) => { const all: Row[][] = []; for (let t = 0; t <= end; t += 1000 / 60) all.push(await page.evaluate((t) => (window as any).at(t), t)); return all; };
const track = (all: Row[][], who: string) => all.map((f) => f.find((r) => r.who === who)!);

it('changes the page without a jump', async () => {
  const chrome = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--mute-audio'] });
  const said: string[] = [], say = (s: string) => { said.push(s); console.log(s); };
  try {
    const page = await open(chrome), before: Row[] = await page.evaluate(() => (window as any).look());
    const n = await page.evaluate(() => (window as any).start('#screens .home-next .so-go'));
    say(`home -> lesson: ${n} movements`);
    expect(n, 'the change of page is wired').toBeGreaterThan(5);
    const all = await steps(page), names = all[0].map((r) => r.who);
    // Where the old one stood is where it starts to leave.
    for (const r of before.filter((r) => r.who.startsWith('new'))) { const o = all[0].find((x) => x.who === r.who.replace('new', 'old'))!; expect(Math.abs(o.x - r.x) + Math.abs(o.y - r.y), `${r.who} starts where it stood`).toBeLessThan(0.6); expect(o.o).toBeCloseTo(r.o, 1); }
    let seen = 0, worstX = 0, worstO = 0;
    for (const who of names) {
      const t = track(all, who), side = who.slice(0, 3);
      for (let i = 1; i < t.length; i++) {
        const dx = Math.abs(t[i].x - t[i - 1].x), dy = Math.abs(t[i].y - t[i - 1].y), dO = t[i].o - t[i - 1].o;
        worstX = Math.max(worstX, dx); worstO = Math.max(worstO, Math.abs(dO));
        expect(dy, `${who} never moves up or down`).toBeLessThan(0.02);
        expect(Math.abs(t[i].w - t[i - 1].w) + Math.abs(t[i].h - t[i - 1].h), `${who} keeps its size`).toBeLessThan(0.02);
        if (side === 'old') expect(dO, `${who} only fades out`).toBeLessThan(0.001);
        if (side === 'new') expect(dO, `${who} only fades in`).toBeGreaterThan(-0.001);
        if (side === 'old' && t[i].o > 0.001 && t[i].o < 0.999) seen++;
      }
      if (side === 'new') { expect(t[0].o, `${who} starts unseen`).toBeLessThan(0.001); expect(t.at(-1)!.o).toBeGreaterThan(0.999); }
      if (side === 'old' && !who.includes('.')) expect(t.at(-1)!.o).toBeLessThan(0.001);
      if (who === 'stage' || who === 'bar') expect(Math.max(...t.map((r) => Math.abs(r.x - t[0].x) + Math.abs(r.y - t[0].y)))).toBe(0);
    }
    // After .2 s no word of the old page is left, also not the names on the path.
    for (const r of all[13]) if (/^old (\d+|names)$/.test(r.who)) expect.soft(r.o, `${r.who} after 217 ms`).toBeLessThan(0.001);
    expect(all[0].some((r) => r.who === 'old names'), 'the names on the path are looked at').toBe(true);
    const o0 = track(all, 'old 0'), n0 = track(all, 'new 0');
    say(`steps with the old panel half gone: ${seen}; biggest step ${worstX.toFixed(1)} px and ${worstO.toFixed(2)} opacity in one frame`);
    say(`old panel: ${o0.slice(0, 14).map((r) => r.o.toFixed(2)).join(' ')}`);
    say(`new panel: ${n0.slice(0, 28).map((r) => r.o.toFixed(2)).join(' ')}`);
    say(`new panel x: ${n0.slice(0, 28).map((r) => r.x.toFixed(0)).join(' ')}`);
    expect(seen).toBeGreaterThan(9);
    // Pictures of the held frames, and how bright the place of the words is in each: a flash would show here.
    const light: string[] = [];
    for (const t of [0, 33, 67, 100, 150, 200, 300, 450, 720]) {
      await page.evaluate((t) => (window as any).at(t), t);
      const shot = await page.screenshot({ type: 'jpeg', quality: 80 });
      writeFileSync(`${OUT}/motion-${String(t).padStart(3, '0')}.jpg`, shot);
      light.push(`${t}: ${await page.evaluate(async (b) => { const i = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b}`)).blob()), c = new OffscreenCanvas(150, 200), g = c.getContext('2d')!; g.drawImage(i, 30, 100, 600, 780, 0, 0, 150, 200); const d = g.getImageData(0, 0, 150, 200).data; let s = 0; for (let k = 0; k < d.length; k += 4) s += d[k] * 0.3 + d[k + 1] * 0.59 + d[k + 2] * 0.11; return (s / 30000).toFixed(1); }, shot.toString('base64'))}`);
    }
    say(`light behind the words, 0 to 255 at ms: ${light.join('  ')}`);
    // Afterwards nothing is left.
    await page.evaluate(() => (window as any).held.forEach((a: Animation) => a.finish()));
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => [document.querySelector('.mo-exit')?.childElementCount ?? 0, (window as any).ours().length])).toEqual([0, 0]);

    // Changed again in the middle: it goes on from where it is.
    await page.evaluate(() => { (window as any).start('.sp-back'); });
    const mid: Row[] = await page.evaluate(() => (window as any).at(80));
    await page.evaluate(() => (window as any).start('#screens .home-next .so-go'));
    const next: Row[] = await page.evaluate(() => (window as any).at(0));
    let gap = 0, gapO = 0;
    for (const r of mid.filter((r) => /^new \d+$/.test(r.who))) { const o = next.find((x) => x.who === r.who.replace('new', 'old'))!; gap = Math.max(gap, Math.abs(o.x - r.x)); gapO = Math.max(gapO, Math.abs(o.o - r.o)); }
    say(`turned round after 80 ms: a gap of ${gap.toFixed(2)} px and ${gapO.toFixed(3)} opacity`);
    expect(gap).toBeLessThan(0.6); expect(gapO).toBeLessThan(0.02);
    await page.evaluate(() => (window as any).held.forEach((a: Animation) => a.finish()));
    await page.waitForTimeout(300);

    // In real time, with the camera of the 3D gym beside it.
    const live = await page.evaluate(async () => {
      const w = window as any, cam = w.somatic.stage.camera, out: { t: number; x: number; y: number; z: number; off: number; o: number }[] = [];
      w.shifts.length = 0;
      (document.querySelector('.sp-back') as HTMLElement).click();
      const t0 = performance.now();
      await new Promise<void>((done) => { const f = () => { const t = performance.now() - t0; out.push({ t, x: cam.position.x, y: cam.position.y, z: cam.position.z, off: cam.view?.offsetX ?? 0, o: +getComputedStyle(document.querySelector('#screens .home-unit') ?? document.body).opacity }); if (t < 1500) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
      return { out, shifts: w.shifts.reduce((a: number, b: number) => a + b, 0), left: w.ours().length, exit: document.querySelector('.mo-exit')?.childElementCount };
    });
    const end = live.out.at(-1)!, far = (a: typeof end) => Math.hypot(a.x - end.x, a.y - end.y, a.z - end.z), jump = Math.max(...live.out.slice(1).map((a, i) => Math.hypot(a.x - live.out[i].x, a.y - live.out[i].y, a.z - live.out[i].z)));
    say(`real time: ${live.out.length} frames in 1.5 s, layout shift ${live.shifts.toFixed(4)}, ${live.left} movements and ${live.exit} old pages left`);
    say(`camera: ${far(live.out[0]).toFixed(2)} m to go, biggest step in one frame ${jump.toFixed(2)} m, there (5 cm) after ${(live.out.find((_, i) => live.out.slice(i).every((b) => far(b) < 0.05))?.t ?? NaN).toFixed(0)} ms; sideways step of the picture ${Math.max(...live.out.slice(1).map((a, i) => Math.abs(a.off - live.out[i].off))).toFixed(0)} px`);
    expect(live.left).toBe(0); expect(live.exit).toBe(0); expect(live.shifts).toBeLessThan(0.001);

    // Where the athlete stands, change by change: in the gym (metres) and in the picture (pixels), and small pictures of the 3D alone.
    for (const [name, css] of [['home-lesson', '#screens .home-next .so-go'], ['lesson-home', '.sp-back'], ['home-athlete', '.bar-athlete'], ['athlete-home', '.bar-learn']]) {
      const w = await page.evaluate(async (css) => {
        const st = (window as any).somatic.stage, seen = document.querySelector('#stage canvas') as HTMLCanvasElement, film = new OffscreenCanvas(1920, 900), g = film.getContext('2d')!;
        const out: { t: number; at: number[]; px: number; py: number }[] = []; let k = 0;
        const V = st.camera.position.constructor, look = (t: number) => { const p = st.hero.group.position, v = new V(p.x, p.y + 1, p.z).project(st.camera); out.push({ t, at: [p.x, p.y, p.z], px: (v.x + 1) * innerWidth / 2, py: (1 - v.y) * innerHeight / 2 }); };
        look(-1);
        const b = document.querySelector(css) as HTMLElement | null; if (!b) return null;
        b.click();
        const t0 = performance.now(), when = [0, 50, 100, 150, 200, 300, 450, 700, 1000, 1500, 2000, 2500];
        await new Promise<void>((done) => { const f = () => { const t = performance.now() - t0; look(t); if (k < 12 && t >= when[k]) { g.drawImage(seen, (k % 4) * 480, Math.floor(k / 4) * 300, 480, 300); k++; } if (t < 2700) requestAnimationFrame(f); else done(); }; requestAnimationFrame(f); });
        const blob = await film.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), bytes = new Uint8Array(await blob.arrayBuffer()); let str = ''; for (const c of bytes) str += String.fromCharCode(c);
        return { out, pic: btoa(str) };
      }, css);
      if (!w) { say(`${name}: no button ${css}`); continue; }
      writeFileSync(`${OUT}/motion-${name}.jpg`, Buffer.from(w.pic, 'base64'));
      const a = w.out[0], b = w.out.at(-1)!, big = w.out.slice(1).map((o, i) => ({ t: o.t, px: Math.hypot(o.px - w.out[i].px, o.py - w.out[i].py), m: Math.hypot(...o.at.map((v, j) => v - w.out[i].at[j])) })).sort((x, y) => y.px - x.px)[0];
      say(`${name}: athlete from ${a.at.map((v) => v.toFixed(2))} to ${b.at.map((v) => v.toFixed(2))} m, in the picture from ${a.px.toFixed(0)},${a.py.toFixed(0)} to ${b.px.toFixed(0)},${b.py.toFixed(0)}; biggest step in one frame ${big.px.toFixed(0)} px (${big.m.toFixed(2)} m in the gym) at ${big.t.toFixed(0)} ms, ${w.out.length} frames in 2.7 s`);
    }

    // With reduced motion nothing travels.
    const calm = await open(chrome, true);
    await calm.evaluate(() => (window as any).start('#screens .home-next .so-go'));
    const still = await steps(calm, 250);
    for (const who of still[0].map((r) => r.who)) { const t = track(still, who); expect(Math.max(...t.map((r) => Math.abs(r.x - t[0].x))), `${who} stands still`).toBeLessThan(0.02); }
    say('reduced motion: only fades');
    expect(errors).toEqual([]);
  } finally { await chrome.close(); writeFileSync(`${OUT}/motion.txt`, said.concat(errors).join('\n')); }
}, 150000);
