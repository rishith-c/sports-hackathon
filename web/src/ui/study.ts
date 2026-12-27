import { loadAvatar } from '../cloud/avatar';
import type { View } from '../cloud/scene';
import { StudyView } from '../cloud/study-view';
import { AWAY } from '../goal';
import { askStudy, equal, furthest, type Found, type Part, PARTS, readFilm, readLive, type Skill, type Study } from '../study';
import { J, type PoseFrame } from '../types';
import { arrive, still } from './motion';
import './tokens.css';
import './study.css';

export interface StudyOptions {
  /** In centimetres, or null when nobody has typed it. */
  height(): number | null; onHeight(cm: number): void;
  /** The camera the app has open, for Record. Null: only a film from a file. */
  stream(): MediaStream | null;
  /** Asks for the camera, on the click on Record. Missing where there is none. */
  open?(): Promise<MediaStream | null>;
  /** The player said yes to pictures going to OpenAI. Without it the page asks once, before the first question. */
  astra?(): boolean; onAstra?(on: boolean): void;
  /** Opens the lesson that trains this. */
  onPractise(skill: Skill): void;
  onInset(): void;
  onBack(): void;
}
export interface Inset { top: number; bottom: number; left: number; right: number }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
const press = (cls: string, text: string, click: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = click; return b; };
const BONES = [[J.leftShoulder, J.rightShoulder], [J.leftHip, J.rightHip], [J.leftShoulder, J.leftHip], [J.rightShoulder, J.rightHip], [J.leftShoulder, J.leftElbow], [J.leftElbow, J.leftWrist], [J.rightShoulder, J.rightElbow], [J.rightElbow, J.rightWrist],
  [J.leftHip, J.leftKnee], [J.leftKnee, J.leftAnkle], [J.rightHip, J.rightKnee], [J.rightKnee, J.rightAnkle], [J.leftHeel, J.leftFoot], [J.rightHeel, J.rightFoot]] as const;
const DOTS = [...new Set(BONES.flat())];
const COUNT = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const list = (n: number[]) => n.map((i) => i + 1).join(', ').replace(/, (\d+)$/, ' and $1');
/** The film runs at this part of its speed when it stands beside the 3D. */
const SLOW = 0.3;

export function studyScreen(host: HTMLElement, o: StudyOptions): { view: View; inset(): Inset; leave(): void } {
  type At = 'start' | 'record' | 'read' | 'all' | 'one';
  let at: At = 'start', jumps: Found[] = [], study: Study | null = null, asking = false, yes = o.astra?.() ?? false, one = 0, seen: PoseFrame | null = null, landed = false, work = new AbortController(), url = '', tape: MediaRecorder | null = null;
  const view = new StudyView({ landed() { landed = true; say(); } });
  StudyView.warm(4);

  const root = el('section', 'so study'), video = el('video'), over = el('canvas'), film = el('div', 'study-film', video, over), foot = el('div', 'study-foot'), strip = el('div', 'study-strip'), pick = el('input');
  Object.assign(video, { muted: true, playsInline: true, disablePictureInPicture: true });
  Object.assign(pick, { type: 'file', accept: 'video/*,.webm,.mov,.mp4', hidden: true }); pick.onchange = () => { const f = pick.files?.[0]; pick.value = ''; if (f) void read(f); };
  strip.setAttribute('aria-hidden', 'true');
  root.append(film, strip, foot, pick); host.replaceChildren(root);

  // ---- A film can be dropped anywhere on the page, at any time.
  const drop = new AbortController(), files = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); root.toggleAttribute('data-over', true); } }, { signal: drop.signal });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) root.removeAttribute('data-over'); }, { signal: drop.signal });
  addEventListener('drop', (e) => { if (!files(e)) return; e.preventDefault(); root.removeAttribute('data-over'); const f = [...e.dataTransfer!.files].find((x) => x.type.startsWith('video/') || /\.(webm|mov|mp4|m4v)$/i.test(x.name)); if (f) void read(f); else start('That is not a film. Drop in a video file.'); }, { signal: drop.signal });
  addEventListener('keydown', (e) => {
    if ((e.target as Element | null)?.closest?.('input')) return;
    const n = Number(e.key) - 1;
    if ((at === 'all' || at === 'one') && n >= 0 && n < jumps.length) show(n); else if (at === 'one' && (e.key === 'Escape' || e.key === '0')) show(null);
    else if (at === 'one' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) show((one + (e.key === 'ArrowRight' ? 1 : jumps.length - 1)) % jumps.length); else return;
    e.preventDefault(); e.stopPropagation();
  }, { signal: drop.signal, capture: true });

  const go = (to: At) => { at = to; root.dataset.at = to; view.empty = to === 'read' || to === 'record'; o.onInset(); };
  const put = (...lines: (Node | null)[]) => { const l = lines.filter((x): x is HTMLElement => !!x); foot.replaceChildren(...l); arrive(l); };
  const row = (...b: (Node | null)[]) => el('div', 'study-row', ...b.filter((x): x is Node => !!x));
  const note = (text: string) => el('p', 'study-note', text);

  // ---- The words for a length: centimetres when the height is known, else body heights.
  const h = () => o.height(), off = (j: Found) => (h() ? `${Math.ceil(j.off * h()!)}` : j.off.toFixed(2));
  const far = (j: Found) => (j.length === null ? 'not measured' : h() ? `${Math.round(j.length * h()!)} cm` : `${j.length.toFixed(2)} × your height`);
  const place = () => {
    view.set(jumps.map((j) => { const tall = h() ?? 175; return { clip: j.clip, far: j.length === null ? null : (j.length * tall) / 100, off: (j.off * tall) / 100, words: h() ? `${Math.round((j.length ?? 0) * tall)} cm` : `${(j.length ?? 0).toFixed(2)} ×`, small: `± ${off(j)}` }; }), loadAvatar(), h() !== null);
  };
  /** Everybody is solid until it is known who was best. Then the others turn white. */
  const solid = () => { const all = jumps.map((_, i) => i), top = study ? [study.best] : asking || jumps.length < 2 ? all : furthest(jumps); view.solid = new Set(top.length ? top : all); };

  // ---- 1. The film goes in.
  function start(trouble = '') {
    stop(); go('start'); jumps = []; study = null; view.set([], loadAvatar());
    // The camera often opens a moment after this page.
    const live = press('study-more', 'Record', () => void record()), look = () => { live.hidden = !o.open && !o.stream(); }, every = setInterval(() => { if (at === 'start' && live.isConnected) look(); else clearInterval(every); }, 500); look();
    put(el('h1', '', 'Drop in a film of your jumps'), el('p', 'study-say', trouble || 'Filmed from the side, with your feet in the picture. Somatic finds every jump, and you see them all at once.'),
      row(press('study-main', 'Choose a film', () => pick.click()), live),
      yes && !AWAY ? el('p', 'study-note', 'The film stays on this Mac. Small pictures of each jump go to Astra at OpenAI. ', press('study-off', 'Turn off', () => { yes = false; o.onAstra?.(false); start(); })) : note(AWAY ? 'The film never leaves this page.' : 'The film stays on this Mac.'));
  }
  /** The jumps are measured while they happen, so nobody waits when the recording stops. */
  async function record() {
    const stream = o.stream() ?? (await o.open?.()) ?? null;
    if (!root.isConnected) return;
    if (!stream) return start('The camera is not open. Choose a film.');
    stop(); const { signal } = work; jumps = []; study = null; landed = false; view.set([], loadAvatar()); go('record'); strip.replaceChildren(el('i'));
    const type = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)), parts: Blob[] = [], mine = (tape = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12e6 }));
    const head = el('h1', '', 'Getting ready'), end = press('study-main', 'Stop', () => { end.disabled = true; setTimeout(() => { if (tape === mine) mine.stop(); }, 800); });
    end.disabled = true;
    put(head, el('p', 'study-say', 'Jump two to six times, always the same way across the picture. Stand still for a second after each landing.'), row(end));
    video.onloadedmetadata = size; video.srcObject = stream;
    try {
      await video.play(); size();
      const live = await readLive(video, h(), { frame(f) { seen = f; paint(); }, at() {}, jump: (j) => found(j, head) }, signal);
      mine.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      mine.onstop = () => {
        if (tape !== mine) return;
        live.end(); tape = null; work.abort(); work = new AbortController(); seen = null; video.srcObject = null;
        if (!jumps.length) return start('No jump was found. Stand side on, with your whole body in the picture.');
        done(URL.createObjectURL(new Blob(parts, { type: mine.mimeType })));
      };
      mine.onstart = () => { end.disabled = false; if (!jumps.length) head.textContent = 'Recording. Jump'; };
      // The film begins here. The recorder's own start event can come more than half a second later.
      live.begin(performance.now()); mine.start(500);
    } catch (e) { if (!signal.aborted) { console.warn('study:', e); start('The camera could not be recorded. Choose a film.'); } }
  }
  function found(j: Found, head: HTMLElement) { jumps.push(j); head.textContent = `${COUNT[jumps.length]} jump${jumps.length > 1 ? 's' : ''} found`; fall(j, jumps.length); StudyView.warm(jumps.length); }
  /** Every jump is known. Astra starts looking, and nobody waits for that. */
  function done(film: string) { url = film; if (video.src !== film) video.src = film; if (yes && !AWAY) ask(); together(); }

  // ---- 2. The film is read. Every number here is counted, nothing is pretended.
  async function read(blob: Blob) {
    stop(); const { signal } = work; jumps = []; study = null; landed = false; view.set([], loadAvatar()); go('read');
    strip.replaceChildren(el('i'));
    const head = el('h1', '', 'Looking for your jumps'), line = el('p', 'study-say', 'Opening the film'), bar = el('i'), track = el('div', 'study-bar', bar); put(head, line, track);
    video.onloadedmetadata = size;
    try {
      const got = await readFilm(video, blob, h(), {
        frame(f, picture) { seen = f; paint(picture); },
        at(part, now, whole) { bar.style.transform = `scaleX(${part})`; line.textContent = `${Math.floor(now)} of ${Math.round(whole)} seconds of film`; },
        jump: (j) => found(j, head),
      }, signal);
      Object.assign(root.dataset, { ms: Math.round(got.ms), pictures: got.pictures, missed: got.missed, way: got.way });
    } catch (e) { if (!signal.aborted) { console.warn('study:', e); start('This film could not be read. Try another one.'); } return; }
    if (signal.aborted) return;
    if (!jumps.length) return start('No jump was found. Film from the side, with your whole body in the picture.');
    done(video.src);
  }
  /** A found jump falls onto the line, where it landed. */
  function fall(j: Found, n: number) {
    const b = el('b', '', String(n), el('span', '', far(j))), x = Math.min(1, (j.length ?? 0) / 1.6);
    b.style.left = `${x * 100}%`;
    const near = [...strip.querySelectorAll<HTMLElement>('b')].filter((e) => Math.abs(parseFloat(e.style.left) - x * 100) < 11).length;
    b.style.bottom = `${near * 46}px`; strip.append(b);
    if (!still()) b.animate([{ transform: 'translate(-50%, -190px)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'translate(-50%, 0)', easing: 'cubic-bezier(.3, 0, .6, 1)', offset: 0.62 }, { transform: 'translate(-50%, -13px)', offset: 0.78 }, { transform: 'translate(-50%, 0)' }], { duration: 620, easing: 'cubic-bezier(.5, 0, 1, .7)' });
  }

  // ---- The film and the points on it.
  function size() { root.style.setProperty('--film', `${(video.videoWidth || 16) / (video.videoHeight || 9)}`); }
  function paint(picture?: CanvasImageSource) {
    const w = over.clientWidth * devicePixelRatio, hh = over.clientHeight * devicePixelRatio, g = over.getContext('2d')!;
    if (over.width !== Math.round(w) || over.height !== Math.round(hh)) { over.width = Math.round(w); over.height = Math.round(hh); }
    if (picture) g.drawImage(picture, 0, 0, over.width, over.height); else g.clearRect(0, 0, over.width, over.height);
    const p = seen?.picture; if (!p) return;
    const k = over.height, sure = (i: number) => p[i * 3 + 2] > 0.4;
    g.lineCap = 'round'; g.lineWidth = Math.max(2, k * 0.0045); g.strokeStyle = 'rgb(255 255 255 / .92)'; g.fillStyle = '#fff';
    g.beginPath(); for (const [a, b] of BONES) if (sure(a) && sure(b)) { g.moveTo(p[a * 3] * k, p[a * 3 + 1] * k); g.lineTo(p[b * 3] * k, p[b * 3 + 1] * k); } g.stroke();
    for (const i of DOTS) if (sure(i)) { g.beginPath(); g.arc(p[i * 3] * k, p[i * 3 + 1] * k, k * 0.0075, 0, 7); g.fill(); }
  }

  // ---- 3. All jumps at once.
  function together() { place(); solid(); go('all'); say(); }
  function ask() {
    asking = true; const { signal } = work;
    void askStudy(jumps, signal).then((s) => { if (signal.aborted) return; asking = false; study = s; if (!s) noAstra = true; solid(); if (at === 'all' || at === 'one') say(); });
  }
  let noAstra = false;
  /** What the measuring alone says. */
  function measured(): string {
    const top = furthest(jumps);
    return !top.length ? 'No distance could be measured' : jumps.length === 1 ? `You jumped ${far(jumps[0])}` : top.length === 1 ? `Jump ${top[0] + 1} went furthest` : top.length === jumps.length ? 'They all went equally far' : `Jumps ${list(top)} went equally far`;
  }
  const chips = () => el('div', 'study-chips', ...(jumps.length > 1 ? [...jumps.map((j, i) => { const b = press('study-chip', '', () => show(at === 'one' && one === i ? null : i)); b.append(el('b', '', String(i + 1)), el('span', '', far(j)), el('small', '', j.length === null ? '' : `± ${off(j)}`)); b.setAttribute('aria-pressed', String(at === 'one' && one === i)); b.toggleAttribute('data-best', study?.best === i); b.setAttribute('aria-label', `Jump ${i + 1}, ${far(j)}`); return b; })] : []));
  /** Only when nobody has typed a height: then lengths stand in body heights. */
  function tall() {
    if (h()) return null;
    const i = el('input'); Object.assign(i, { type: 'number', min: '100', max: '230', placeholder: '172', inputMode: 'numeric' }); i.setAttribute('aria-label', 'Your height in centimetres');
    i.onkeydown = (e) => e.stopPropagation();
    i.onchange = () => { const v = Number(i.value); if (v >= 100 && v <= 230) { o.onHeight(v); place(); solid(); view.finish(); say(); } };
    return el('label', 'study-tall', 'Your height gives centimetres', i, 'cm');
  }
  function say() {
    if (at === 'one') return tell();
    if (at !== 'all') return;
    if (!landed) return put(el('h1', '', jumps.length > 1 ? `${COUNT[jumps.length]} jumps, one line` : 'Your jump'), el('p', 'study-say', 'In slow motion'));
    if (study) {
      const top = furthest(jumps), best = study.best, truth = jumps.length < 2 ? '' : !top.length ? '' : top.includes(best) ? (top.length > 1 ? ` Measured, jumps ${list(top)} went equally far.` : ' Measured, it also went furthest.') : ` Measured, jump ${top[0] + 1} went further.`;
      return put(el('h1', '', jumps.length > 1 ? `Jump ${best + 1} was your best` : 'Your jump'), el('p', 'study-say', study.why), el('p', 'study-change', study.change), el('p', 'study-cue', `“${study.cue.replace(/[.!”“"]+$/, '')}”`),
        row(press('study-main', 'Practise this', () => o.onPractise(PARTS[study!.part].skill)), press('study-more', 'See it again', again), press('study-more', 'New film', () => start())), chips(), tall(), note(`Technique is Astra’s opinion from still pictures.${truth}`));
    }
    put(el('h1', '', measured()), el('p', 'study-say', asking ? 'Astra is looking at every jump' : noAstra ? 'Astra did not answer. The distances are measured in the film.' : AWAY ? 'Measured in the film, on this page.' : 'Measured in the film. Astra can say which one was best, and why.'),
      row(!asking && !noAstra && !AWAY ? press('study-main', 'Ask Astra', () => { yes = true; o.onAstra?.(true); ask(); say(); }) : null, press('study-more', 'See it again', again), asking ? null : press('study-more', 'New film', () => start())), chips(), tall(), AWAY || noAstra ? null : note('Small still pictures of each jump go to OpenAI.'));
    foot.querySelector('.study-say')!.toggleAttribute('data-busy', asking);
  }
  function again() { landed = false; view.replay(); say(); }

  // ---- One jump: the film and the 3D side by side, at the same moment.
  let beat = 0;
  function show(i: number | null) {
    cancelVideo();
    if (i === null) { view.clock = null; view.show(null); landed = true; go('all'); return say(); }
    one = i; view.show(i); go('one'); size(); tell();
    const { clip } = jumps[i], [from, to] = view.span(i), sec = (t: number) => (t - 1) / 1000;
    let shownAt = from, when = performance.now(), held = 0;
    // The film is the clock. Between two of its pictures the 3D goes on by itself, but never further than one picture.
    view.clock = () => Math.min(to, shownAt + (video.paused ? 0 : Math.min(40, (performance.now() - when) * SLOW)));
    const back = () => { video.pause(); video.currentTime = sec(from); void video.play().catch(() => {}); };
    const each = (_: number, m: VideoFrameCallbackMetadata) => {
      if (at !== 'one') return;
      shownAt = m.mediaTime * 1000 + 1; when = performance.now();
      seen = clip.frames.reduce((a, b) => (Math.abs(b.t - shownAt) < Math.abs(a.t - shownAt) ? b : a)); paint();
      if (shownAt >= to && !held) { video.pause(); held = window.setTimeout(() => { held = 0; if (at === 'one' && one === i) back(); }, 1000); timers.push(held); }
      beat = video.requestVideoFrameCallback(each);
    };
    if (video.src !== url) video.src = url;
    video.playbackRate = SLOW; video.currentTime = sec(from); beat = video.requestVideoFrameCallback(each); void video.play().catch(() => {});
  }
  const timers: number[] = [];
  function cancelVideo() { if (beat) video.cancelVideoFrameCallback(beat); beat = 0; timers.splice(0).forEach(clearTimeout); video.pause(); }
  function tell() {
    const j = jumps[one], r = j.clip.rep, tops = furthest(jumps), same = jumps.flatMap((x, i) => (i !== one && equal(x, j) ? [i] : []));
    const facts = [j.length === null ? 'The distance could not be measured' : `${far(j)}, give or take ${off(j)}${h() ? '' : ' of your height'}`, r.flightMs ? `${(r.flightMs / 1000).toFixed(2)} seconds in the air` : ''].filter(Boolean).join('. ');
    const marks = study && el('dl', 'study-marks', ...(Object.keys(PARTS) as Part[]).flatMap((p) => { const v = study!.marks[one][p], d = el('dd', '', ...Array.from({ length: 4 }, (_, k) => el('i', k < v ? 'on' : ''))); d.setAttribute('aria-label', `${v} of 4`); return [el('div', p === study!.part ? 'is-it' : '', el('dt', '', PARTS[p].name), d)]; }));
    put(el('h1', '', study?.best === one && jumps.length > 1 ? `Jump ${one + 1}, your best` : `Jump ${one + 1}`), el('p', 'study-say', `Measured: ${facts}.${same.length && j.length !== null ? ` As far as jump${same.length > 1 ? 's' : ''} ${list(same)}.` : tops.length === 1 && tops[0] === one && jumps.length > 1 ? ' Your furthest.' : ''}`),
      marks, row(jumps.length > 1 ? press('study-main', 'All jumps', () => show(null)) : null, study ? press('study-more', 'Practise this', () => o.onPractise(PARTS[study!.part].skill)) : null), chips(), study ? note('The marks are Astra’s opinion from still pictures. Nothing in them is measured.') : null);
  }

  function stop() {
    work.abort(); work = new AbortController(); asking = noAstra = false; seen = null; cancelVideo(); view.clock = null;
    if (tape) { const t = tape; tape = null; t.stop(); }
    video.srcObject = null; video.playbackRate = 1;
    if (video.src) { URL.revokeObjectURL(video.src); video.removeAttribute('src'); video.load(); }
    paint();
  }
  addEventListener('resize', () => { o.onInset(); paint(); }, { signal: drop.signal });
  start();
  return {
    view,
    inset: () => at === 'one' ? { top: 84, bottom: 330, left: innerWidth * 0.5, right: 24 } : { top: 70, bottom: at === 'all' ? 330 : 240, left: 0, right: 0 },
    leave() { drop.abort(); stop(); work.abort(); },
  };
}
