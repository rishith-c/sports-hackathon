// Plays the first broad-jump lesson as the real player does, with a real film as Chrome's camera. Not in the normal tests. The film stays on this Mac.
// FILM=<.mjpeg with the time code of scratchpad/realfilm/code.py> TIMES=<true times> OUT=<folder> [AT=a running server] [DIST=<a built page, shown instead of the server's own>] [FIRST=1 the first visit] [SECONDS=100]
// [ASTRA=1 lets it send, at most twice for each jump in all] [SAVED=<folder with answer-1.txt, answer-2.txt> nothing is sent, Astra's old answers come back after 6 s] [SPORT=pushups or boxing: that sport's first lesson]
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { it } from 'vitest';
const { FILM = '', OUT = '', AT = 'http://localhost:5190', DIST = '', ASTRA, FIRST, SAVED = '', SPORT = '', SECONDS = '95', TIMES = '' } = process.env;
const LEDGER = `${OUT}/../astra-ledger.txt`;
it.runIf(FILM && OUT)('a lesson with the real film', { timeout: 175_000 }, async () => {
  mkdirSync(OUT, { recursive: true });
  const T: { takeoff: number; land: number }[] = JSON.parse(readFileSync(TIMES, 'utf8'));
  const log = (s: string) => appendFileSync(`${OUT}/log.txt`, `${s}\n`); writeFileSync(`${OUT}/log.txt`, `${new Date().toLocaleTimeString()} ${AT}${DIST ? `, page from ${DIST}, built ${statSync(join(DIST, 'index.html')).mtime.toLocaleTimeString()}` : ''}\n`);
  const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${FILM}`, '--use-angle=metal', '--enable-gpu', '--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.on('pageerror', (e) => log(`PAGE ERROR ${e.message.slice(0, 300)}`)); p.on('console', (m) => { if (m.type() === 'error') log(`console error: ${m.text().slice(0, 200)}`); });
    // What leaves the page. Pictures go on only with ASTRA=1, and never more than twice for one jump.
    let film = -1;
    await p.route('**/api/**', async (r) => {
      const q = r.request(), url = q.url().replace(AT, ''), size = q.postDataBuffer()?.length ?? 0;
      // Only these go on by themselves. Everything else asks an AI somewhere: pictures, films or words.
      if (/^\/api\/(health|say|airpods)$/.test(url)) { if (q.method() === 'POST') log(`f${film} request ${url} ${size} B`); return r.continue().catch(() => {}); }
      const n = T.filter((x) => film >= x.takeoff).length - 1, key = `jump ${n + 1}`, used = existsSync(LEDGER) ? readFileSync(LEDGER, 'utf8').split('\n').filter((l) => l.startsWith(key)).length : 0, send = !!ASTRA && !SAVED && url === '/api/look' && n >= 0 && used < 2;
      log(`f${film} PICTURES ${url} ${Math.round(size / 1024)} KB, ${key}, ${SAVED && url === '/api/look' ? 'answered from the file' : `${used} times before, ${send ? 'sent' : 'stopped here'}`}`);
      if (SAVED && url === '/api/look') { const f = `${SAVED}/answer-${(saved++ % 2) + 1}.txt`; await new Promise((ok) => setTimeout(ok, 6000)); return r.fulfill({ status: 200, contentType: 'application/x-ndjson', body: readFileSync(f, 'utf8') }).catch(() => {}); }
      if (!send) return r.abort().catch(() => {});
      appendFileSync(LEDGER, `${key} ${new Date().toLocaleTimeString()} ${url}\n`);
      return r.continue().catch(() => {});
    });
    if (DIST) await p.route((u) => u.origin === AT && !u.pathname.startsWith('/api/'), (r) => { const path = decodeURIComponent(new URL(r.request().url()).pathname), file = join(DIST, path === '/' ? 'index.html' : path); return existsSync(file) ? r.fulfill({ path: file }) : (log(`not in the built page: ${path}`), r.fulfill({ status: 404 })); });
    let answers = 0, saved = 0; const on = !!ASTRA || !!SAVED;
    p.on('response', (r) => { if (/api\/look/.test(r.url())) void r.text().then((t) => { writeFileSync(`${OUT}/answer-${++answers}.txt`, t); log(`f${film} ANSWER ${answers}: ${t.replace(/\n/g, ' // ').slice(0, 1500)}`); }, () => {}); });
    await p.addInitScript(({ first, astra }) => {
      if (!first) localStorage.setItem('somatic.height', '172');
      if (!astra) sessionStorage.setItem('somatic.astra', 'no');
    }, { first: !!FIRST, astra: on });
    // What the voice is asked to say, also when nothing can be heard here.
    await p.addInitScript(() => { const w = window as any; w.spoken = []; const S = w.speechSynthesis; if (S) { const s = S.speak.bind(S); S.speak = (u: any) => { w.spoken.push([Math.round(performance.now()), 'system voice', u.text]); return s(u); }; } const st = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a: any[]) { w.spoken.push([Math.round(performance.now()), 'sound', `${this.buffer?.duration.toFixed(2)} s`, (a as number[]).map((x) => Math.round((x ?? 0) * 100) / 100).join(' ')]); return st.apply(this, a as any); }; const pl = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (this.id !== 'video') w.spoken.push([Math.round(performance.now()), 'media', this.currentSrc.slice(-60)]); return pl.call(this); }; });
    await p.goto(AT); await p.waitForFunction(() => (window as any).somatic?.play, null, { timeout: 20_000 });
    await p.evaluate(`(() => {
      const s = window.somatic, v = document.querySelector('#video'), R = window.__r = { at: [], figure: [], tracked: [], gaps: [], replays: [] };
      // The time code: a white square, ten bits, a black square. 1023 is the calm beginning.
      const c = document.createElement('canvas'); c.width = 12; c.height = 1; const g = c.getContext('2d', { willReadFrequently: true });
      window.film = () => { if (v.readyState < 2) return -1; const k = v.videoWidth / 1280; g.drawImage(v, 0, 3 * k, 144 * k, 6 * k, 0, 0, 12, 1); const d = g.getImageData(0, 0, 12, 1).data; if (d[0] < 128) return -2; let n = 0; for (let i = 0; i < 10; i++) if (d[(i + 1) * 4] > 128) n |= 1 << i; return n; };
      const see = (now, m) => { R.at.push([now, film(), m.presentedFrames]); v.requestVideoFrameCallback(see); }; v.requestVideoFrameCallback(see);
      let last = performance.now(); const tick = (now) => { R.gaps.push([now, now - last]); last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
      const body = s.play.body.bind(s.play); s.play.body = (f, ...a) => { const q = f.picture ?? []; R.tracked.push({ t: f.t, now: performance.now(), j: [...f.joints], hx: (q[69] + q[72]) / 2, hy: (q[70] + q[73]) / 2, nose: q[1], ankle: q[82], see: q[83], f: JSON.parse(JSON.stringify(f)), seen: a[0] ?? null, figure: a[1] ? JSON.parse(JSON.stringify(a[1])) : null }); return body(f, ...a); };
      const take = s.stage.take.bind(s.stage); s.stage.take = (m) => { if (m.k === 'pose') R.figure.push({ t: m.f.t, now: performance.now(), j: [...m.f.joints] }); if (m.k === 'replay') R.replays.push(performance.now()); return take(m); };
    })()`);
    const shot = (name: string) => p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 55, scale: 'css' }).catch(() => {});
    const words = () => p.evaluate(() => { const see = (e: Element) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.width > 0; };
      const out: string[] = []; for (const root of document.querySelectorAll('#screens, #controls, .cp, .cp-line, .lens-say')) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const t = w.currentNode.textContent!.trim(); let e = w.currentNode.parentElement; if (!t || e!.closest('style')) continue; let ok = true; for (; e && e !== document.body; e = e.parentElement) if (!see(e)) { ok = false; break; } if (ok) out.push(t); } }
      return out.join(' | '); });
    if (FIRST) {
      await p.click('.st-idea:has-text("Jump further")'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
      await p.click('#screens .st-unit:has-text("cm")'); await p.locator('.st-big:not([hidden]) input').first().fill('172'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
      for (const k of ['2', '2', '2']) { await p.keyboard.press(k); await p.waitForTimeout(150); await p.keyboard.press('Enter'); await p.waitForTimeout(500); }
      await shot('00-start'); await p.waitForFunction(() => !(document.querySelector('.st-go') as HTMLButtonElement)?.disabled, null, { timeout: 25_000 }); await p.click('.st-go');
    } else { if (on) { await p.waitForResponse((r) => r.url().includes('/api/health'), { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(400); } await shot('00-home');
      if (SPORT) { await p.click('.bar-sports'); await p.click(`.sports-${SPORT}`); await p.waitForSelector('#screens .home-start, #screens .sm-primary', { timeout: 15_000 }); }
      if (!SPORT || !await p.locator('#screens .sm-primary').count()) await p.click('#screens .home-start', { timeout: 15_000 }); }
    await p.waitForSelector('#screens .sm-primary'); await p.waitForTimeout(500); await shot('01-lesson'); log(`lesson: ${await words()}`);
    log(`spec ${await p.evaluate(() => JSON.stringify((window as any).somatic.play.session.state.lesson))}`);
    if (on) { const yes = p.locator('#screens button', { hasText: /^Yes/ }).first(); if (await yes.count()) { await yes.click(); log(`said Yes: ${await words()}`); await shot('01-yes'); } else log('NO question about Astra on the lesson'); }
    // He presses Start while he still kneels at the laptop, and walks back.
    await p.waitForFunction(() => { const f = (window as any).film(); return f >= 12 && f < 400; }, null, { timeout: 20_000, polling: 30 }).catch(async () => { log(`film never started: ${await p.evaluate('window.film()')} ${await p.evaluate(`(() => { const v = document.querySelector('#video'), c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; const g = c.getContext('2d'); g.drawImage(v, 0, 0); window.pic = c.toDataURL('image/jpeg', .6); return JSON.stringify([v.videoWidth, v.videoHeight, v.readyState, [...g.getImageData(6, 6, 1, 1).data], somatic.camera.state]); })()`)}`); writeFileSync(`${OUT}/video.jpg`, Buffer.from((await p.evaluate('window.pic') as string).split(',')[1], 'base64')); throw new Error('no film'); });
    await p.click('#screens .sm-primary');
    if (await p.locator('#screens .sp-answer').count()) { await shot('02-question'); await p.keyboard.press('1'); await p.click('#screens .sm-primary'); }
    const from = await p.evaluate(() => [performance.now(), (window as any).film()]); log(`started at film ${from[1]}, page ${Math.round(from[0])}`);
    let was = '', counted = 0, k = 3, spoken = 0, shots = 0; const near = new Set<string>(), end = Date.now() + Number(SECONDS) * 1000; let over = 0;
    while (Date.now() < end && !(over && Date.now() - over > 9000)) {
      const s = await p.evaluate(() => { const { play, said, camera, bodies } = (window as any).somatic, s = play.session.state, j = s.lastJump; return { film: (window as any).film(), now: Math.round(performance.now()), phase: s.phase, reps: s.reps?.length ?? 0, last: s.reps?.length ? JSON.stringify(s.reps.at(-1)).slice(0, 260) : '', replay: !!play.replay, stuck: play.stuck?.why ?? '', missed: play.missed ?? '', msg: s.message ?? '', nothing: s.nothing ?? '', said: [...said], cam: `${camera.state.phase} ${camera.state.arriving}/${camera.state.read}`, bodies,
        jump: j ? { cm: j.rep.distanceCm, err: j.distanceErrorCm, takeoff: Math.round(j.takeoff), land: Math.round(j.land), start: Math.round(j.rep.start), bottom: Math.round(j.rep.bottom), low: j.rep.lowAngle, arms: j.rep.armSwing, landAngle: j.rep.landAngle, flight: j.rep.flightMs } : null }; });
      film = s.film >= 0 && s.film < 1023 ? Math.round(s.film / 30 * 1000) : film;
      const w = await words(), key = [s.phase, s.reps, s.replay, s.stuck, s.missed, w].join('/');
      for (; spoken < s.said.length; spoken++) log(`f${film} t${s.now} SAYS "${s.said[spoken]}"`);
      T.forEach((x, i) => { if (film >= x.takeoff - 250 && film < x.land && !near.has(`${i}`)) { near.add(`${i}`); log(`f${film} t${s.now} TAKE-OFF of jump ${i + 1}: ${s.phase}, replay ${s.replay}, stuck ${s.stuck || 'no'}, missed ${s.missed || 'no'}, ${s.cam}`); void shot(`jump${i + 1}-off`); } });
      if (s.reps !== counted) { counted = s.reps; if (SPORT) log(`f${film} t${s.now} REP ${s.reps}: ${s.last}`); }
      if (key !== was) { was = key; log(`f${film} t${s.now} [${s.phase}${s.replay ? ' replay' : ''} reps ${s.reps}${s.stuck ? ` stuck ${s.stuck}` : ''}${s.missed ? ` missed "${s.missed}"` : ''}${s.nothing ? ` nothing ${s.nothing}` : ''} ${s.cam}] ${w}${s.replay && s.jump ? ` JUMP ${JSON.stringify(s.jump)}` : ''}`); if (shots++ < 45) await shot(`${String(k++).padStart(2, '0')}-f${film}-${s.phase}${s.replay ? '-replay' : ''}`); }
      if (s.phase === 'result' && !s.replay && !over) over = Date.now();
      await p.waitForTimeout(70);
    }
    await shot('99-end'); log(`end: ${await words()}`);
    log(`voice: ${await p.evaluate(() => JSON.stringify((window as any).spoken))}`); writeFileSync(`${OUT}/raw.json`, JSON.stringify(await p.evaluate('window.__r')));
  } finally { await b.close(); }
});
