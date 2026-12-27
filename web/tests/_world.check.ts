import { chromium } from 'playwright-core';
import { it } from 'vitest';
/**
 * Pictures and milliseconds of the world behind every page, at the size of Rishith's window. Start the page first, then:
 * SHOTS=<folder> [ONLY=home,jump] [PAGE=http://127.0.0.1:5197] npx vitest run --config vitest.page.config.ts tests/_world.check.ts
 */
const PAGE = process.env.PAGE ?? 'http://127.0.0.1:5197', OUT = process.env.SHOTS, ONLY = (process.env.ONLY ?? 'home,jump,pickleball,boxing,pushups,squats,lesson,game').split(',');
const has = (n: string) => ONLY.includes(n);
it('looks at the world', async () => {
  const b = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu'] });
  try {
    const p = await b.newPage({ viewport: { width: 1500, height: 860 }, deviceScaleFactor: 2, reducedMotion: process.env.STILL ? 'reduce' : 'no-preference' });
    p.on('pageerror', (e) => console.log('ERR', e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 900)); });
    await p.addInitScript(() => localStorage.setItem('somatic.height', '178'));
    await p.goto(`${PAGE}/?practice${process.env.QUERY ?? ''}`);
    await p.waitForFunction(() => (window as any).somatic?.stage?.hero && document.getElementById('stage')!.style.opacity === '', null, { timeout: 40000 });
    console.log('WORLD ready', JSON.stringify(await p.evaluate(() => ({ ms: Math.round(performance.now()), world: Math.round(performance.getEntriesByName('gym')[0]?.duration ?? -1) }))));
    await p.waitForTimeout(3200);
    /** The whole picture drawn many times and then waited for, so that the graphics chip's time counts too. */
    const time = async (n: string) => console.log('WORLD', n, JSON.stringify(await p.evaluate(async () => {
      const s = (window as any).somatic.stage, gl = s.renderer.getContext(), px = new Uint8Array(4), one = (k: number) => { const t = performance.now(); for (let i = 0; i < k; i++) s.composer.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t) / k; };
      const g: number[] = []; await new Promise<void>((ok) => { let l = 0, a = 0; const f = (t: number) => { a ||= t; if (l) g.push(t - l); l = t; if (t - a < 1500) requestAnimationFrame(f); else ok(); }; requestAnimationFrame(f); });
      const z = [...g].sort((x, y) => x - y); one(4); const r = [one(12), one(12), one(12), one(12), one(12)].sort((a, c) => a - c); return { fps: Math.round(g.length / 1.5), p95: +z[Math.floor(z.length * .95)].toFixed(1), ms: +r[2].toFixed(2), least: +r[0].toFixed(2), ratio: s.ratio, level: s.pace.level };
    })));
    const shot = async (n: string) => { if (OUT) await p.screenshot({ path: `${OUT}/${n}.png`, scale: 'css' }); await time(n); };
    const tab = (n: string) => p.evaluate((t) => [...document.querySelectorAll('button')].find((e) => e.textContent!.trim() === t)?.click(), n);
    const go = () => p.evaluate(() => ([...document.querySelectorAll('.so-go, .sm-primary')] as HTMLElement[]).find((e) => e.offsetParent)?.click());
    if (has('home')) await shot('home');
    const sports = ['jump', 'pickleball', 'boxing', 'pushups', 'squats'].filter(has);
    if (sports.length) {
      await tab('Sports'); await p.waitForTimeout(1200);
      for (const s of sports) { await p.hover(`.sports-${s}`); await p.waitForTimeout(1900); await shot(s); }
      await tab('Learn'); await p.waitForTimeout(1200);
    }
    for (const n of ['Progress', 'Athlete'].filter((n) => has(n.toLowerCase()))) { await tab(n); await p.waitForTimeout(2600); await shot(n.toLowerCase()); await tab('Learn'); await p.waitForTimeout(900); }
    if (has('lesson') || has('game')) {
      await p.evaluate(() => (document.querySelector('.home-start') as HTMLElement | null)?.click()); await p.waitForTimeout(2600);
      if (has('lesson')) await shot('lesson');
      if (has('game')) {
        await go(); await p.waitForTimeout(700);
        if (await p.locator('#screens .sp-answer').count()) { await p.locator('#screens .sp-answer').first().click(); await p.waitForTimeout(700); await go(); }
        await p.waitForTimeout(5200); await shot('game');
        for (const i of [2, 3, 4]) if (has(`game${i}`)) { await p.waitForTimeout(3500); await shot(`game${i}`); }
        if (has('result')) { await p.waitForFunction(() => (window as any).somatic.play.session.state.phase === 'result', null, { timeout: 40000 }); await p.waitForTimeout(3500); await shot('result'); }
      }
    }
  } finally { await b.close(); }
}, 150000);
