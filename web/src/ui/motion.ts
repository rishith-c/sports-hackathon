import './motion.css';

/**
 * Every movement of the app, with one set of times and curves. Only transform and opacity move, nothing keeps running,
 * and with reduced motion things only fade.
 */
export const TIME = { press: 90, answer: 200, page: 450, line: 30, roll: 600 };
export const OUT = 'cubic-bezier(.2, .8, .2, 1)';
/** How far a page travels, and its lines a little less. */
const FAR = 28, NEAR = 14, LINES = 8;
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Direction = 1 | -1 | 0;
interface Piece { el: HTMLElement; ground: boolean }
interface Held { el: HTMLElement; ground: boolean; opacity: string; translate: string }

const isGlass = (e: Element) => e.matches('.so-glass, .sp-panel');
const shown = (e: HTMLElement) => !e.hidden && e.getClientRects().length > 0;
const children = (e: Element) => [...e.children].filter((c): c is HTMLElement => c instanceof HTMLElement && shown(c));

/**
 * What moves on a page. Glass has to fade by itself: when something around it is not fully there, the browser stops blurring behind it,
 * and the blur jumps in at the end. So the page never fades as a whole. What covers the whole page (a shade, the names on the path) only fades.
 */
function pieces(page: Element): Piece[] {
  return children(page).flatMap((el): Piece[] => {
    if (!isGlass(el) && [...el.querySelectorAll<HTMLElement>('.so-glass, .sp-panel')].some(shown)) return pieces(el);
    const r = el.getBoundingClientRect();
    return [{ el, ground: r.width > innerWidth * 0.95 && r.height > innerHeight * 0.9 }];
  });
}

const mine = new WeakMap<Element, Animation>();
function play(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
  mine.get(el)?.cancel();
  const a = el.animate(frames, options);
  mine.set(el, a);
  a.finished.then(() => { if (mine.get(el) === a) mine.delete(el); }, () => {});
  return a;
}
/** Always `translate`, never `transform`: a part that is centred with a transform keeps it. */
const moved = (x: number) => (x && !still() ? `${x}px 0` : 'none');

/** How a page stands now, also in the middle of a movement. */
const hold = (page: Element): Held[] => pieces(page).map((p) => { const s = getComputedStyle(p.el); return { ...p, opacity: s.opacity, translate: s.translate }; });

/** Only where it starts is given: it ends on whatever the page itself says. Things come in one after the other, 30 ms apart. For the lines of a panel that changes its words. */
export function arrive(lines: Iterable<Element>, direction: Direction = 1, from = 0) {
  [...lines].filter((l): l is HTMLElement => l instanceof HTMLElement).forEach((el, i) => play(el,
    [{ offset: 0, opacity: 0, translate: moved(direction * NEAR) }],
    { duration: still() ? TIME.answer : TIME.page, delay: still() ? 0 : from + Math.min(i, LINES) * TIME.line, easing: OUT, fill: 'backwards' }));
}

/** The pages that are leaving. They stand where they stood, and nobody can press them. */
let exit: HTMLElement | null = null;
function leave(page: HTMLElement, held: Held[], host: HTMLElement, direction: Direction) {
  exit ??= Object.assign(document.createElement('div'), { className: 'mo-exit', inert: true, ariaHidden: 'true' });
  if (exit.nextSibling !== host) host.before(exit);
  // Only one page leaves at a time: a very quick second change ends the first one.
  const top = page.scrollTop;
  exit.replaceChildren(page);
  page.scrollTop = top;
  const all = held.map(({ el, ground, opacity, translate }) => {
    // A shade behind the words goes slower, so the lamps do not flash up before the new glass is there. Words over the whole page, like the names on the path, go with the rest.
    const shade = ground && !el.textContent?.trim();
    return play(el, ground ? [{ opacity }, { opacity: 0 }] : [{ opacity, translate }, { opacity: 0, translate: moved(-direction * NEAR) }],
      { duration: shade ? TIME.page : TIME.answer, easing: shade ? 'linear' : OUT, fill: 'forwards' });
  });
  const gone = () => { if (page.parentNode === exit) page.remove(); all.forEach((a) => a.cancel()); };
  Promise.allSettled(all.map((a) => a.finished)).then(gone);
  if (!all.length) gone();
}

/** The change of page: `from` leaves in .2 s, `to` arrives in .45 s and its lines follow. Both must be the page's own element. */
export function turn(from: HTMLElement | null, to: HTMLElement | null, direction: Direction = 1, held = from?.isConnected ? hold(from) : []) {
  const host = to?.parentElement ?? null;
  if (from && host && from !== to) leave(from, held, host, direction);
  if (!to) return;
  // Everything is measured first and moved after, so the browser works out the page only once.
  const all = pieces(to).map((p) => ({ ...p, lines: isGlass(p.el) ? children(p.el) : [] }));
  for (const { el, ground, lines } of all) {
    play(el, [ground ? { offset: 0, opacity: 0 } : { offset: 0, opacity: 0, translate: moved(direction * FAR) }],
      { duration: still() ? TIME.answer : TIME.page, easing: OUT, fill: 'backwards' });
    arrive(lines, direction, TIME.line);
  }
}

/** Draws the next page into the host at once, and moves from the old one to it. When the page kept its element, nothing moves. */
export function change(host: HTMLElement, draw: () => void, direction: Direction = 1) {
  const from = host.hidden ? null : host.firstElementChild as HTMLElement | null, held = from ? hold(from) : [];
  draw();
  const to = host.firstElementChild as HTMLElement | null;
  if (to && to !== from) turn(from, to, direction, held);
}

// One clock for the numbers. It stops when the last one stands.
const rolling = new Map<HTMLElement, { from: number; to: number; at: number; text(n: number): string; done(): void }>();
let clock = 0;
const ease = (u: number) => 1 - (1 - u) ** 4;
function tick(now: number) {
  for (const [el, r] of rolling) {
    const u = Math.min(1, Math.max(0, (now - r.at) / TIME.roll)), text = r.text(Math.round(r.from + (r.to - r.from) * ease(u)));
    if (el.textContent !== text) el.textContent = text;
    if (u === 1 || !el.isConnected) { rolling.delete(el); r.done(); }
  }
  clock = rolling.size ? requestAnimationFrame(tick) : 0;
}
/** Where a rolling number is now, so that a new value goes on from there. */
const reached = new WeakMap<HTMLElement, number>();
/** A number rolls to its value. The room for the longest one is there from the start, so nothing beside it moves. */
export function count(el: HTMLElement, from: number, to: number, text: (n: number) => string = String) {
  if (rolling.has(el)) from = reached.get(el) ?? from;
  if (still() || from === to || !el.isConnected) { rolling.delete(el); el.style.minWidth = ''; el.textContent = text(to); return; }
  el.classList.add('mo-count');
  el.style.minWidth = '';
  const width = Math.max(...[from, to].map((n) => { el.textContent = text(n); return parseFloat(getComputedStyle(el).width) || 0; }));
  el.style.minWidth = `${width}px`;
  el.textContent = text(from);
  rolling.set(el, { from, to, at: performance.now(), text: (n) => { reached.set(el, n); return text(n); }, done() { el.style.minWidth = ''; el.textContent = text(to); } });
  clock ||= requestAnimationFrame(tick);
}

/** Progress from 0 to 1 in a track with the class mo-bar. The fill slides, so its round end stays round. */
export function bar(track: HTMLElement, from: number, to: number) {
  let fill = track.querySelector<HTMLElement>(':scope > i');
  if (!fill) track.append(fill = document.createElement('i'));
  const at = (n: number) => `translateX(${((Math.min(1, Math.max(0, n)) - 1) * 100).toFixed(2)}%)`;
  const now = mine.has(fill) ? getComputedStyle(fill).transform : at(from);
  fill.style.transform = at(to);
  if (!still()) play(fill, [{ transform: now }, { transform: at(to) }], { duration: TIME.page, easing: OUT });
}

/** Light and titanium sparks where a star lands (star) or where a path ends (path). It is gone after .7 or 1.1 s. */
export function burst(el: Element, kind: 'star' | 'path' = 'star', delay = 0) {
  if (still()) return;
  const r = el.getBoundingClientRect(), big = kind === 'path', n = big ? 26 : 12, reach = (big ? 2.1 : 1.15) * Math.max(56, Math.min(170, r.width)), ms = big ? 1100 : 700;
  const layer = document.createElement('div'), light = document.createElement('b');
  layer.className = 'mo-burst'; layer.ariaHidden = 'true';
  layer.style.left = `${r.left + r.width / 2}px`; layer.style.top = `${r.top + r.height / 2}px`;
  layer.append(light);
  document.body.append(layer);
  const all = [light.animate([{ opacity: 0, transform: `scale(${reach / 260})` }, { opacity: big ? 0.75 : 0.6, offset: 0.12 }, { opacity: 0, transform: `scale(${reach / 90})` }], { duration: ms * 0.8, delay, easing: OUT, fill: 'both' })];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i'), turned = (i * 360) / n + ((i * 137.5) % 17) - 8, a = (turned * Math.PI) / 180, far = reach * (0.55 + 0.45 * (((i * 61) % 100) / 100));
    const at = (k: number, fall: number) => `translate(${(Math.cos(a) * far * k).toFixed(1)}px, ${(Math.sin(a) * far * k + fall).toFixed(1)}px) rotate(${(turned + 90).toFixed(1)}deg)`;
    layer.append(s);
    all.push(s.animate([
      { opacity: 0, transform: `${at(0.3, 0)} scaleY(.5)` }, { opacity: 1, transform: `${at(0.62, 0)} scaleY(1.2)`, offset: 0.16 },
      { opacity: 0, transform: `${at(1, reach * 0.12)} scaleY(.3)` },
    ], { duration: ms * (0.7 + 0.3 * ((i * 29) % 10) / 10), delay, easing: OUT, fill: 'both' }));
  }
  Promise.allSettled(all.map((a) => a.finished)).then(() => layer.remove());
}

/** The same press on every button. The rules are in motion.css. Without this the buttons keep the ones they have. */
export function press() { document.documentElement.classList.add('mo-press'); }
