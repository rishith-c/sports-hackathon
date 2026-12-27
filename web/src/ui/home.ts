import type { TrailStep } from '../cloud/trail';
import { type Progress, type Unit, statusOf } from '../learn';
import type { Climb } from '../course';
import { formDoors } from '../form/door';
import { pathData } from '../screens/learning';
import { arrive } from './motion';
import './tokens.css';
import './home.css';

/** The part of the 3D lesson path that the home screen needs. */
export interface PathView {
  set(steps: TrailStep[]): void;
  labels(): { id: string; x: number; y: number; size: number; front: boolean }[];
  free: { left: number; right: number; top: number; bottom: number };
  hover(id: string | null): void;
}
export interface HomeOptions {
  units: Unit[]; progress: Progress; now: Date; busy: boolean; error?: string | null;
  onGoal(goal: string): void; onLesson(id: string): void;
  trail?: PathView | null;
  /** How far the player has come with the jump of this path, once one was measured. */
  climb?: Climb | null;
  /** Now in the top bar. */
  onAvatar?(): void;
  /** Say it out loud instead of typing. */
  onTalk?(): void;
}

const IDEAS = ['Shooting', 'Dribbling', 'Jump further', 'Jump higher', 'Push-ups', 'Throwing', 'Pickleball', 'Boxing'];
const ICONS = {
  flame: '<path d="M12.4 1.6c.9 4.6-3.7 6-3.7 10.3 0 1 .3 1.700.8 2.300-.1-2 1.300-3 2.500-4.500 3 2 5.600 4.500 5.600 8 0 3.200-2.500 5.200-5.700 5.200-3.900 0-6.900-2.700-6.900-6.800C5 10.200 11.300 7.600 12.400 1.600Z" fill="currentColor"/>',
  bolt: '<path d="M13.6 1.500 4.700 13.300h6l-1.300 9.200 9.900-12.600h-6.500l.8-8.400Z" fill="currentColor"/>',
  star: '<path d="m12 1.800 3 6.500 7.100.8-5.300 4.800 1.500 7-6.300-3.600-6.300 3.600 1.500-7L1.900 9.100l7.100-.8 3-6.500Z" fill="currentColor"/>',
  lock: '<path d="M7.500 10.500V7.300a4.500 4.500 0 0 1 9 0v3.200M5.800 10.500h12.400v10H5.800z" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/>',
  arrow: '<path d="M4 12h15.500M13 5.500l6.500 6.500-6.500 6.500" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/>',
  left: '<path d="m14.500 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>',
  right: '<path d="m9.500 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>',
  mic: '<rect x="8.700" y="2.500" width="6.600" height="12" rx="3.300" fill="currentColor"/><path d="M5 11.500a7 7 0 0 0 14 0M12 18.500v3" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"/>',
  visor: '<path d="M12 2.200c5 0 7.800 3.600 7.800 8.600 0 6-3.600 11-7.800 11s-7.800-5-7.800-11c0-5 2.800-8.600 7.800-8.600Z" fill="none" stroke="currentColor" stroke-width="2.100"/><path d="M12 6.300c3 0 4.500 1.700 4.500 4.600 0 3.500-2 6.300-4.500 6.300s-4.500-2.800-4.500-6.300c0-2.900 1.500-4.600 4.500-4.600Z" fill="currentColor"/>',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
function icon(name: keyof typeof ICONS) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', `so-i i-${name}`);
  s.innerHTML = ICONS[name]; // only the fixed drawings above, never words from a person or the AI
  return s;
}
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };

function build(host: HTMLElement, first: HomeOptions) {
  let opts = first, at = -1, key = '', sent = '', open = -1;
  const view = el('section', 'so home');

  // Left: the goal.
  const input = el('input'); Object.assign(input, { type: 'text', required: true, autocomplete: 'off', maxLength: 200, placeholder: 'Add 10 cm to my broad jump' });
  input.setAttribute('aria-label', 'Your training goal'); input.onkeydown = (e) => e.stopPropagation();
  const talk = press('home-talk', () => opts.onTalk?.(), icon('mic')); talk.setAttribute('aria-label', 'Say your goal');
  const label = el('span', '', 'Build my path'), go = el('button', 'home-build', label, icon('arrow')); go.type = 'submit';
  const form = el('form', 'home-goal so-glass', input, talk, go);
  form.onsubmit = (e) => { e.preventDefault(); const g = input.value.trim(); if (g && !opts.busy) opts.onGoal(g); };
  const ideas = el('div', 'home-ideas', ...IDEAS.map((t) => press('so-quiet', () => { if (opts.busy) return; input.value = t; opts.onGoal(t); }, t)));
  const status = el('p', 'home-status'); status.setAttribute('role', 'status');
  const ask = el('div', 'home-ask', el('h1', '', 'What do you want to get better at?'), form, ideas, formDoors(), status);

  // Bottom left: the unit and the next lesson.
  const title = el('h2'), count = el('span', 'home-count'), parts = el('div', 'home-parts');
  const back = press('home-turn', () => turn(-1), icon('left')), next = press('home-turn', () => turn(1), icon('right'));
  back.setAttribute('aria-label', 'Unit before'); next.setAttribute('aria-label', 'Next unit');
  const far = el('p', 'home-far'), lesson = el('strong'), teaches = el('p'), start = press('so-go', () => { if (start.value) opts.onLesson(start.value); }, 'Start', icon('arrow'));
  const unit = el('section', 'home-unit so-glass', el('div', 'home-unit-top', el('div', '', title, count), el('div', 'home-turns', back, next)), parts, far, el('div', 'home-next', el('div', '', lesson, teaches), start));

  const names = el('ol', 'home-names');
  const column = el('div', 'home-left', ask, unit);
  view.append(el('div', 'home-shade'), names, column);

  const spots = new Map<string, HTMLElement>();
  function turn(by: number) { at = Math.min(opts.units.length - 1, Math.max(0, at + by)); key = ''; update(opts); arrive([title.parentElement!, parts, lesson.parentElement!], by > 0 ? 1 : -1); names.animate([{ opacity: 0 }, { opacity: 1 }], 200); }

  function update(o: HomeOptions) {
    opts = o;
    view.classList.toggle('busy', o.busy); form.setAttribute('aria-busy', String(o.busy)); input.readOnly = go.disabled = o.busy;
    write(label, o.busy ? 'Building' : 'Build my path'); write(status, o.busy ? 'Astra is writing your lessons' : o.error ?? '');
    talk.hidden = !o.onTalk;
    const data = pathData(o.units, o.progress, o.now), ids = o.units.map((u) => u.id).join();
    // Where the player is: the unit with the next lesson. It turns there by itself when a unit is finished.
    const here = data.path.findIndex((u) => u.steps.some((s) => s.current));
    if (ids !== sent || (here >= 0 && here !== open)) { sent = ids; at = Math.max(0, here); key = ''; }
    if (here >= 0) open = here;
    const k = JSON.stringify([data, at, o.climb, !!o.trail]);
    if (k === key) return;
    key = k;
    const { unit: u, steps, completed } = data.path[at];
    write(title, u.title); write(count, `${completed} of ${steps.length} lessons`);
    parts.replaceChildren(...steps.map((s) => el('i', s.status === 'done' ? 'done' : s.current ? 'now' : '')));
    back.hidden = next.hidden = o.units.length < 2; back.disabled = !at; next.disabled = at === o.units.length - 1;
    // With every lesson done, the one with the fewest stars is what to do next.
    const done = completed === steps.length && steps.length > 0, weakest = done ? steps.reduce((a, b) => (b.stars < a.stars ? b : a)) : undefined;
    const now = weakest ?? steps.find((s) => s.current) ?? steps.find((s) => s.status !== 'locked');
    if (done) write(count, `Path finished, ${steps.reduce((n, s) => n + s.stars, 0)} of ${steps.length * 3} stars`);
    write(lesson, now ? now.lesson.title : 'Not open yet');
    write(teaches, !now ? 'Finish the unit before this one.' : weakest ? (weakest.stars < 3 ? `${weakest.stars} of 3 stars. Win the rest.` : 'Every star won. Beat your best.') : now.lesson.teaches);
    start.hidden = !now; start.value = now?.lesson.id ?? ''; write(start.firstChild!, now?.status === 'done' ? 'Play again' : 'Start');
    const c = o.climb && steps.some((s) => s.lesson.spec.exercise === o.climb!.exercise) ? o.climb : null;
    far.hidden = !c;
    if (c) far.replaceChildren('Best ', el('b', '', `${c.best} cm`), c.own ? (c.reached ? `, your goal of ${c.to} is reached` : `, ${c.to - c.best} cm to your goal`) : `, next mark ${c.to}`);

    spots.clear();
    names.replaceChildren(...steps.map((s) => {
      const b = press('home-spot', () => { if (!opts.busy && statusOf(opts.progress, s.lesson.id, opts.units.flatMap((x) => x.lessons)) !== 'locked') opts.onLesson(s.lesson.id); }, el('span', '', s.lesson.title));
      b.disabled = s.status === 'locked'; b.dataset.is = s.current ? 'now' : s.status; if (s.current) b.setAttribute('aria-current', 'step');
      b.setAttribute('aria-label', [s.lesson.title, s.status, s.lesson.optional ? 'optional' : '', s.lesson.needs === 'airpods' ? 'needs AirPods' : '', s.stars ? `${s.stars} of 3 stars` : ''].filter(Boolean).join(', '));
      if (s.status === 'locked') b.prepend(icon('lock'));
      else if (s.stars) b.append(el('span', 'home-stars', ...[1, 2, 3].map((n) => { const i = icon('star'); if (n > s.stars) i.classList.add('off'); return i; })));
      b.onpointerenter = b.onfocus = () => opts.trail?.hover(s.lesson.id); b.onpointerleave = b.onblur = () => opts.trail?.hover(null);
      const li = el('li', '', b); spots.set(s.lesson.id, li); return li;
    }));
    names.classList.toggle('flat', !o.trail);
    o.trail?.set(steps.map((s) => ({ id: s.lesson.id, status: s.status, stars: s.stars, current: s.current, test: s.trophy })));
  }

  /** The names stay under their plates while the camera moves. */
  function follow() {
    if (!view.isConnected) return;
    if (opts.trail && !host.hidden) {
      const left = column.offsetLeft + column.offsetWidth + 24; // where it will stand, also while it is still coming in
      Object.assign(opts.trail.free, { left, right: 24, top: 96, bottom: 84 });
      for (const l of opts.trail.labels()) {
        const s = spots.get(l.id);
        if (s) { s.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, 0) scale(${Math.min(1.15, Math.max(0.72, l.size)).toFixed(3)})`; s.style.opacity = l.front ? '1' : '0'; }
      }
    }
    requestAnimationFrame(follow);
  }
  return { view, update, follow };
}

const homes = new WeakMap<HTMLElement, ReturnType<typeof build>>();
export function homeScreen(host: HTMLElement, opts: HomeOptions): void {
  let h = homes.get(host);
  if (!h || h.view.parentNode !== host) { h = build(host, opts); homes.set(host, h); host.classList.remove('somatic-screens'); host.replaceChildren(h.view); h.follow(); }
  h.update(opts);
  host.hidden = false;
}
