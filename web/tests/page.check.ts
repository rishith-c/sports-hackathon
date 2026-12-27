import { chromium, type Browser, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';

/**
 * Opens the real page in Chrome with Chrome's own fake camera, so no real camera is ever touched.
 * Start the page first, then: PAGE=http://127.0.0.1:5180 SHOTS=<folder> npx vitest run --config vitest.page.config.ts
 */
const PAGE = process.env.PAGE ?? 'http://127.0.0.1:5180', SHOTS = process.env.SHOTS;
let chrome: Browser;
beforeAll(async () => {
  chrome = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-angle=metal', '--enable-gpu'] });
});
afterAll(() => chrome.close());

/** Start, and the question that a lesson of a path asks the first time. */
async function start(page: Page) {
  await page.click('#screens .sm-primary');
  if (await page.locator('#screens .sp-answer').count()) { await page.keyboard.press('1'); await page.click('#screens .sm-primary'); }
}

/** From a page of the plan to the lesson of today. The warm-up comes first, and the player says when it is done. */
async function today(page: Page) {
  await page.click('#screens .plan-start');
  for (let i = 0; i < 3 && !(await page.locator('#screens .sp-lesson').count()); i++) { await page.waitForTimeout(900); await page.click('#screens .home-start'); }
  await page.waitForSelector('#screens .sp-lesson');
}

async function open(query: string, first = false) {
  const page = await chrome.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  // Somebody who has been here before, or the page asks its first questions.
  if (!first) await page.addInitScript(() => localStorage.setItem('somatic.height', '178'));
  await page.goto(`${PAGE}/${query}`);
  return { page, errors, shot: (name: string) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null) };
}

it('opens a camera, counts its frames and picks it up again after it drops out', async () => {
  const { page, errors, shot } = await open('');
  const state = () => page.evaluate(() => (window as any).somatic.camera.state);
  await page.waitForFunction(() => (window as any).somatic?.camera.state.arriving > 0, null, { timeout: 25000 });
  await page.waitForTimeout(7000);
  console.log('live', await state(), await page.textContent('#camera-status'));
  await shot('camera-live');
  expect((await state()).phase).toBe('live');
  await page.evaluate(() => { const c = (window as any).somatic.camera; c.stream.getTracks().forEach((t: MediaStreamTrack) => t.stop()); });
  await page.waitForFunction(() => (window as any).somatic.camera.state.phase === 'lost', null, { timeout: 5000 });
  console.log('lost', await page.textContent('#camera-status'));
  await page.waitForFunction(() => (window as any).somatic.camera.state.phase === 'live', null, { timeout: 10000 });
  console.log('back', await page.textContent('#camera-status'), 'errors', errors);
}, 60000);

/** FILM=<path to a film of a person>. The film stays where it is: only this test browser gets it. */
it.runIf(process.env.FILM)('tracks a person in a film and shows them in 3D', async () => {
  const film = process.env.FILM!, page = await chrome.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('page says', m.text().slice(0, 300)); });
  await page.route((u) => u.pathname === '/film', (r) => r.fulfill({ path: film, contentType: film.endsWith('webm') ? 'video/webm' : 'video/mp4' }));
  await page.goto(`${PAGE}/?video=/film`);
  await page.waitForFunction(() => (window as any).somatic?.bodies > 20, null, { timeout: 15000 }).catch(() => null);
  console.log(await page.evaluate(() => { const v = document.querySelector('video')!, s = (window as any).somatic; return { state: s?.camera.state, bodies: s?.bodies, ready: v.readyState, at: v.currentTime, error: v.error?.message, size: [v.videoWidth, v.videoHeight], prompt: document.getElementById('prompt')!.textContent }; }));
  for (let i = 0; i < 6; i++) { await page.waitForTimeout(700); if (SHOTS) await page.screenshot({ path: `${SHOTS}/film-${i}.png` }); }
  console.log(await page.textContent('#camera-status'), await page.evaluate(() => (window as any).somatic.bodies), errors);
  expect(errors).toEqual([]);
}, 60000);

it('keeps its camera when a game starts at once, and looks for the best size only one time', async () => {
  const { page, errors } = await open('');
  const opened = () => page.evaluate(() => (window as any).opened as number);
  const count = () => { const m = navigator.mediaDevices, get = m.getUserMedia.bind(m); (window as any).opened = 0; m.getUserMedia = (c) => { (window as any).opened++; return get(c); }; };
  await page.addInitScript(count);
  await page.reload();
  await page.click('#screens .home-spot[aria-current]');
  await start(page);
  await page.waitForTimeout(9000);
  const inGame = await opened();
  await page.reload();
  await page.waitForTimeout(9000);
  const looked = await opened();
  await page.reload();
  await page.waitForTimeout(5000);
  console.log('cameras opened: in a game', inGame, 'looking', looked, 'known', await opened());
  expect(looked).toBeGreaterThan(await opened());
  expect(await opened()).toBeLessThanOrEqual(2);
  expect(inGame).toBeLessThanOrEqual(2);
  expect(errors).toEqual([]);
}, 60_000);

/**
 * CAMERA=<an .mjpeg of a person doing one standing jump, looped> and GOAL='jump higher' or 'jump further': the film becomes Chrome's camera, so everything runs as with a real one: camera,
 * tracking, recorder, jumps and the Astra button. Astra's answer is made up here: no picture leaves this Mac.
 */
it.runIf(process.env.CAMERA)('plays with a filmed person as the camera, and films the jump for Astra', async () => {
  const real = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${process.env.CAMERA}`, '--use-fake-ui-for-media-stream', '--use-angle=metal', '--enable-gpu'] });
  try {
    const page = await real.newPage({ viewport: { width: 1440, height: 900 } }), errors: string[] = [], sent: { job: any; film: Buffer }[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/note', async (r) => {
      sent.push({ job: JSON.parse(r.request().headers()['x-try']), film: r.request().postDataBuffer()! });
      await r.fulfill({ json: { note: { good: 'TEST good', fix: 'TEST fix', why: 'TEST why', cue: 'TEST cue', moments: [], clear: true } } });
    });
    await page.goto(PAGE);
    await page.click('#controls [aria-expanded]');
    await page.fill('#controls input', process.env.HEIGHT ?? '175');
    await page.click('#controls [aria-expanded]');
    await page.fill('#screens input', process.env.GOAL ?? 'jump further');
    const asked = Date.now();
    await page.click('#screens form button[type=submit]');
    await page.waitForFunction((kind) => { const { play } = (window as any).somatic; const first = play.session.lessons?.[0]; return first?.spec.exercise === kind && !first.id.startsWith('start-'); }, process.env.GOAL === 'jump higher' ? 'highjump' : 'broadjump', { timeout: 20_000 });
    console.log('goal answered in', Date.now() - asked, 'ms:', await page.textContent('#controls'));
    await today(page);
    await start(page);
    const seen: string[] = [], end = Date.now() + 80_000;
    console.log('game starts at', await page.evaluate(() => Math.round(performance.now())));
    const times: number[] = [], taken = new Set<string>();
    let pictures = 0;
    while (Date.now() < end) {
      const now = await page.evaluate(() => { const p = (window as any).somatic.play, s = p.session.state, j = s.lastJump; return [s.phase, s.message ?? '', p.missed ?? '', s.reps?.length ?? 0, p.replay ? 'replay' : '', j ? `${j.rep.distanceCm} +- ${j.distanceErrorCm} cm far, ${j.rep.heightCm} +- ${j.heightError} cm high, ${j.rep.flightMs} ms, knee ${j.rep.lowAngle}, arms ${j.rep.armSwing}, left the floor at ${Math.round(j.takeoff)}` : ''].join(' / '); });
      if (now !== seen.at(-1)) { seen.push(now); times.push(await page.evaluate(() => Math.round(performance.now()))); if (now.includes('replay') && pictures++ < 2) { await page.waitForTimeout(1500); if (SHOTS) await page.screenshot({ path: `${SHOTS}/person-${pictures}.png` }); } }
      const moment = now.split(' ')[0];
      if (SHOTS && !now.includes('replay') && !taken.has(moment)) { taken.add(moment); await page.waitForTimeout(500); await page.screenshot({ path: `${SHOTS}/person-${moment}.png` }); }
      if (now.startsWith('result') && !now.includes('replay')) break;
      await page.waitForTimeout(100);
    }
    console.log(seen.map((x, i) => `${times[i]} ${x}`).join('\n'));
    console.log('coach', await page.evaluate(() => (window as any).somatic.said));
    console.log(await page.textContent('#camera-status'), await page.textContent('#controls'));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/person-end.png` });
    const button = page.locator('#controls button', { hasText: 'Ask Astra' });
    expect(sent).toHaveLength(0);
    await button.click({ timeout: 5000 });
    await page.waitForFunction(() => document.querySelector('#controls')!.textContent!.includes('TEST good'));
    console.log('sent', JSON.stringify(sent[0].job), sent[0].film.length);
    if (SHOTS) { const { writeFileSync } = await import('node:fs'); writeFileSync(`${SHOTS}/sent.mp4`, sent[0].film); writeFileSync(`${SHOTS}/sent.json`, JSON.stringify(sent[0].job)); await page.screenshot({ path: `${SHOTS}/person-astra.png` }); }
    expect(errors).toEqual([]);
  } finally { await real.close(); }
}, 150_000);

/** How bright the 3D picture is, 0 to 255. A camera behind a wall gives 0. */
const light = (page: Page) => page.evaluate(() => {
  const { stage } = (window as any).somatic, o = document.createElement('canvas'), x = o.getContext('2d')!;
  o.width = 32; o.height = 20;
  stage.frame(performance.now());
  x.drawImage(document.querySelector('#stage canvas') as HTMLCanvasElement, 0, 0, 32, 20);
  return x.getImageData(0, 0, 32, 20).data.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + v), 0) / (32 * 20 * 3);
});

it('plays a whole jump game with the made-up player, from the goal to the stars', async () => {
  const { page, errors, shot } = await open('?practice');
  // No words go to an AI in a check. Then the path is a saved one.
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.waitForSelector('#screens form');
  await page.waitForTimeout(1500);
  await shot('play-home');
  await page.fill('#screens input', 'jump further');
  await page.click('#screens form button[type=submit]');
  await page.waitForFunction(() => document.querySelector('.plan')?.textContent?.includes('saved path'));
  await page.waitForTimeout(1500);
  await shot('play-path');
  await today(page);
  await page.waitForTimeout(1200);
  await shot('play-lesson');
  await start(page);
  const phase = () => page.evaluate(() => { const p = (window as any).somatic.play; return [p.session.state.phase, !!p.replay, p.session.state.reps?.length ?? 0].join(' '); });
  await page.waitForTimeout(1000);
  await shot('play-ready');
  const seen: string[] = [];
  let pictures = 0;
  let darkest = 255;
  for (const stop = Date.now() + 150_000; Date.now() < stop;) {
    darkest = Math.min(darkest, await light(page));
    const now = await phase();
    if (now !== seen.at(-1)) { seen.push(now); if (now.includes('true') && pictures < 2) { await page.waitForTimeout(2200); await shot(`play-replay-${pictures++}`); } }
    if (now.startsWith('result false')) break;
    await page.waitForTimeout(150);
  }
  console.log(seen.join(' | '), 'darkest', darkest, errors, await page.evaluate(() => (window as any).somatic.said));
  await page.waitForTimeout(500);
  await shot('play-result');
  expect(seen.at(-1)).toMatch(/^result false/);
  // The flight around the best jump is dark on purpose: points of light in a black room.
  expect(darkest).toBeGreaterThan(5);
  // Every replay really played, up to its last moment.
  expect(await page.evaluate(() => (window as any).somatic.moments.filter((m: string) => m === 'end').length)).toBe(3);
  // Home again: the next step of the same day, or the end of it.
  await page.click('#screens .sp-ways >> text=Home');
  await page.waitForTimeout(5000);
  await shot('play-next');
  expect(await page.textContent('#screens .home-caption h1')).toMatch(/^Day 1/);
  expect(await page.textContent('#screens .home-caption h1')).not.toContain('Warm up');
  expect(await page.textContent('#controls')).toContain('made-up player');
  expect(await page.evaluate(() => localStorage.getItem('somatic.progress'))).toBeNull();
  expect(errors.filter((e) => !e.includes('404'))).toEqual([]);
}, 200_000);

it('brings back the own path and the jumps after a reload, and goes to the coach and back', async () => {
  const { page, errors, shot } = await open('');
  // No server, as on the public page: then the path is a saved one.
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.fill('#screens input', 'jump 2 m far');
  await page.click('#screens form button[type=submit]');
  const path = () => page.evaluate(() => (window as any).somatic.play.session.lessons.map((l: any) => l.id));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('somatic.course') ?? '{}').path);
  const ids = await path();
  await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('somatic.course')!); c.marks = [{ day: '2026-12-26', exercise: 'broadjump', cm: 181, error: 11 }]; localStorage.setItem('somatic.course', JSON.stringify(c)); });
  await page.reload();
  await page.waitForSelector('#screens form');
  expect(await path()).toEqual(ids);
  await page.waitForTimeout(3000);
  await shot('home-again');
  await page.click('.bar-sports');
  await shot('sports');
  await page.click('#screens .sports-coach');
  await page.waitForSelector('#coach button', { timeout: 20_000 });
  await shot('follow');
  await page.click('a:has-text("Back to Somatic")');
  await page.waitForSelector('#screens form');
  expect(await path()).toEqual(ids);
  console.log('path', ids.length, errors);
}, 90_000);

it('asks a new player five questions, shows the path and opens its plan', async () => {
  const { page, errors, shot } = await open('', true);
  await page.route('**/api/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.waitForSelector('#screens .st');
  await page.waitForTimeout(2500);
  await shot('start');
  expect(await page.evaluate(() => (window as any).somatic.camera.state.phase)).not.toBe('live');
  await page.keyboard.type('jump 2 m far');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.click('#screens .st-unit:has-text("cm")');
  await page.fill('#screens .st-body input[type=text]:visible', '181');
  for (let i = 0; i < 4; i++) { await page.waitForTimeout(500); if (i) await page.keyboard.press('1'); await page.keyboard.press('Enter'); }
  await page.waitForTimeout(3000);
  await shot('start-path');
  await page.click('#screens .st-go');
  await page.waitForSelector('#screens .plan-start');
  await page.waitForTimeout(1500);
  await shot('start-plan');
  expect(await page.evaluate(() => [localStorage.getItem('somatic.height'), !!JSON.parse(localStorage.getItem('somatic.course')!).path])).toEqual(['181', true]);
  await page.reload();
  await page.waitForSelector('#screens .home-goal');
  // The same with the made-up player: the page loads again and goes on with the first lesson.
  await page.goto(`${PAGE}/?start`);
  await page.waitForSelector('#screens .st');
  await page.click('#screens .st-idea:has-text("Boxing")');
  await page.keyboard.press('Enter');
  for (const key of ['', '1', '1', '3']) { await page.waitForTimeout(500); if (key) await page.keyboard.press(key); else await page.click('#screens .st-skip'); if (key) await page.keyboard.press('Enter'); }
  await page.waitForTimeout(700);
  await page.click('#screens .st-go');
  await page.waitForURL('**/?practice');
  await page.waitForSelector('#screens .sp-lesson');
  expect(await page.textContent('#screens h1')).toBe('Straight jab');
  console.log('first visit', errors);
}, 90_000);

it('opens the locker and the talk from the home page, and plays what the coach offers', async () => {
  const { page, errors, shot } = await open('?practice');
  // No words go to an AI in a check.
  let sent: any = null;
  const move = { name: 'Pistol squat', kind: 'reps', position: 'standing', joint: 'knee', rest: 170, turn: 80, first: 'down', sides: 'either', view: 'side', straight: false, cue: 'Sit lower', how: ['Stand on one leg.'] };
  await page.route('**/api/talk', (r) => { sent = r.request().postDataJSON(); return r.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ talk: { say: 'TEST Try this one.', act: { kind: 'move', move }, source: 'on-device' } })}\n` }); });
  await page.waitForFunction(() => (window as any).somatic?.stage.view);
  await page.click('.bar-athlete');
  await page.waitForTimeout(1500);
  await page.click('#screens .locker-choice[data-is=cobalt]');
  await page.waitForTimeout(1500);
  await shot('locker');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('somatic.avatar')!).shell)).toBe('cobalt');
  await page.click('#screens .locker-panel .so-go');
  await page.waitForTimeout(900);
  await page.click('#screens .locker-card .so-go');
  await page.waitForTimeout(1200);
  await shot('home-cobalt');
  await page.click('#screens .home-talk');
  await page.fill('#screens .talk-form input', 'pistol squats');
  await page.click('#screens .talk-form button');
  await page.waitForSelector('#screens .talk-list .so-go');
  await shot('talk');
  await page.click('#screens .talk-list .so-go');
  await page.waitForSelector('#screens .sp-lesson');
  await page.waitForTimeout(1000);
  await shot('talk-lesson');
  expect(sent.messages.at(-1).text).toBe('pistol squats');
  expect(sent.now).toEqual({});
  expect(await page.evaluate(() => (window as any).somatic.play.session.state.move.name)).toBe('Pistol squat');
  expect(errors).toEqual([]);
}, 60_000);
