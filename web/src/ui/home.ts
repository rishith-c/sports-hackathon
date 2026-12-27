import type { TrailStep } from '../cloud/trail';
import { type Progress, type Unit, statusOf } from '../learn';
import type { DayPlan, Step } from '../learn/days';
import type { Climb } from '../course';
import { GOES } from '../goal';
import { pathData } from '../screens/learning';
import { formDoors } from '../form/door';
import { arrive } from './motion';
import { daysOnTrack, isOver } from './plan';
import type { PlanWorld } from './plan-world';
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
  /** While Astra writes: his own words, and the lessons that are there already. */
  writing?: { goal: string; lessons: string[] } | null;
  /** Who wrote the plan, and for which words. Small, under the title. */
  by?: string | null;
  onGoal(goal: string): void; onLesson(id: string): void;
  trail?: PathView | null;
  /** How far the player has come with the jump of this path, once one was measured. */
  climb?: Climb | null;
  /** The plan day by day. With it the caption is the next step of today, and the world shows the days instead of the lessons. */
  plan?: DayPlan | null; world?: PlanWorld | null;
  /** The black button: this step of today. A warm-up is done with it, a lesson starts. */
  onStep?(step: Step): void;
  /** The whole plan on one page. */
  onPlan?(): void;
  /** Now in the top bar. */
  onAvatar?(): void;
  /** The page to write with the coach. It does not listen, so the button is no microphone. */
  onTalk?(): void;
}

const IDEAS = ['Shooting', 'Dribbling', 'Jump further', 'Jump higher', 'Push-ups', 'Throwing', 'Boxing'], ASK = 'What do you want to get better at?';
const ICONS = {
  flame: '<path d="M12.4 1.6c.9 4.6-3.7 6-3.7 10.3 0 1 .3 1.700.8 2.300-.1-2 1.300-3 2.500-4.500 3 2 5.600 4.500 5.600 8 0 3.200-2.500 5.200-5.700 5.200-3.900 0-6.900-2.700-6.900-6.800C5 10.200 11.300 7.600 12.400 1.600Z" fill="currentColor"/>',
  bolt: '<path d="M13.6 1.500 4.700 13.300h6l-1.300 9.200 9.900-12.600h-6.500l.8-8.400Z" fill="currentColor"/>',
  star: '<path d="m12 1.800 3 6.500 7.100.8-5.300 4.800 1.500 7-6.300-3.600-6.300 3.600 1.500-7L1.900 9.100l7.100-.8 3-6.500Z" fill="currentColor"/>',
  lock: '<path d="M7.500 10.500V7.300a4.500 4.500 0 0 1 9 0v3.200M5.800 10.500h12.400v10H5.800z" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/>',
  arrow: '<path d="M4 12h15.500M13 5.500l6.500 6.500-6.500 6.500" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/>',
  left: '<path d="m14.500 5-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>',
  right: '<path d="m9.500 5 7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round"/>',
  chat: '<path d="M4 5h16v11.500h-8L7.500 20.500v-4H4Z" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/>',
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

  // One dock at the bottom: say or type a goal. The ideas come up while you are in it.
  const input = el('input'); Object.assign(input, { type: 'text', required: true, autocomplete: 'off', maxLength: 200, placeholder: ASK });
  input.setAttribute('aria-label', 'Your training goal'); input.onkeydown = (e) => e.stopPropagation();
  const talk = press('home-talk', () => opts.onTalk?.(), icon('chat')); talk.setAttribute('aria-label', talk.title = 'Ask your coach');
  const go = el('button', 'home-send', icon('arrow')); go.type = 'submit'; go.setAttribute('aria-label', 'Build my path');
  const form = el('form', 'home-goal', talk, input, go);
  form.onsubmit = (e) => { e.preventDefault(); const g = input.value.trim(); if (!g) { input.value = ''; form.reportValidity(); } else if (!opts.busy) { input.blur(); opts.onGoal(g); } };
  const ideas = el('div', 'home-ideas', ...IDEAS.map((t) => press('', () => { if (opts.busy) return; input.value = t; input.blur(); opts.onGoal(t); }, t)), el('small', '', GOES));
  // A click on an idea must not close them before it counts.
  ideas.onpointerdown = (e) => e.preventDefault();
  const status = el('p', 'home-status'); status.setAttribute('role', 'status');

  // Above it, like a caption in a film: the next lesson.
  const lesson = el('h1'), teaches = el('p', 'home-teaches'), far = el('p', 'home-far'), plan = press('home-plan', () => opts.onPlan?.(), 'Your plan'), start = press('home-start', () => { if (opts.busy) return; const t = opts.plan?.today; if (t) { if (t.step) opts.onStep?.(t.step); else opts.onPlan?.(); } else if (start.value) opts.onLesson(start.value); }, 'Start');
  const title = el('span'), count = el('span', 'home-count');
  const back = press('home-turn', () => turn(-1), icon('left')), next = press('home-turn', () => turn(1), icon('right'));
  back.setAttribute('aria-label', 'Unit before'); next.setAttribute('aria-label', 'Next unit');
  const caption = el('div', 'home-caption', lesson, teaches, far), unit = el('div', 'home-unit', back, el('div', '', title, count), next), row = el('div', 'home-row', start, plan, unit);

  const said = el('h1'), wrote = el('ol'), doing = el('p', '', 'Astra is writing your lessons'), making = el('div', 'home-making', said, doing, wrote);
  doing.setAttribute('role', 'status');

  const names = el('ol', 'home-names');
  const column = el('div', 'home-foot', caption, row, making, el('div', 'home-dock', ideas, form, status));
  view.append(names, column, formDoors());

  const spots = new Map<string, HTMLElement>();
  function turn(by: number) { at = Math.min(opts.units.length - 1, Math.max(0, at + by)); key = ''; update(opts); arrive([title.parentElement!, caption], by > 0 ? 1 : -1); names.animate([{ opacity: 0 }, { opacity: 1 }], 200); }

  function update(o: HomeOptions) {
    opts = o;
    view.classList.toggle('busy', o.busy); form.setAttribute('aria-busy', String(o.busy)); input.readOnly = go.disabled = start.disabled = plan.disabled = o.busy;
    view.classList.toggle('writing', !!o.writing); making.hidden = !o.writing;
    if (o.writing) {
      write(said, `“${o.writing.goal}”`);
      // Each lesson comes in once, when it is written.
      o.writing.lessons.forEach((t, i) => { const li = wrote.children[i]; if (li) write(li, t); else wrote.append(el('li', '', t)); });
      while (wrote.children.length > o.writing.lessons.length) wrote.lastElementChild!.remove();
    }
    write(status, o.writing ? '' : o.busy ? 'Astra is writing your lessons' : o.error ?? '');
    talk.hidden = !o.onTalk; plan.hidden = !o.onPlan || !o.plan; unit.hidden = names.hidden = !!o.plan;
    if (o.plan) return today(o.plan);
    const data = pathData(o.units, o.progress, o.now), ids = o.units.map((u) => u.id).join();
    // Where the player is: the unit with the next lesson. It turns there by itself when a unit is finished.
    const here = data.path.findIndex((u) => u.steps.some((s) => s.current));
    if (ids !== sent || (here >= 0 && here !== open)) { sent = ids; at = Math.max(0, here); key = ''; }
    if (here >= 0) open = here;
    const k = JSON.stringify([data, at, o.climb, !!o.trail]);
    if (k === key) return;
    key = k;
    const { unit: u, steps, completed } = data.path[at];
    write(title, u.title); write(count, `${completed} of ${steps.length}`);
    back.hidden = next.hidden = o.units.length < 2; back.disabled = !at; next.disabled = at === o.units.length - 1;
    // With every lesson done, the one with the fewest stars is what to do next.
    const done = completed === steps.length && steps.length > 0, weakest = done ? steps.reduce((a, b) => (b.stars < a.stars ? b : a)) : undefined;
    const now = weakest ?? steps.find((s) => s.current) ?? steps.find((s) => s.status !== 'locked');
    if (done) write(count, `finished, ${steps.reduce((n, s) => n + s.stars, 0)} of ${steps.length * 3} stars`);
    write(lesson, now ? now.lesson.title : 'Not open yet');
    write(teaches, !now ? 'Finish the unit before this one.' : weakest ? (weakest.stars < 3 ? `${weakest.stars} of 3 stars. Win the rest.` : 'Every star won. Beat your best.') : now.lesson.teaches);
    start.hidden = !now; start.value = now?.lesson.id ?? ''; write(start, now?.status === 'done' ? 'Play again' : 'Start');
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

  /** The next step of today. It is always clear what comes next. */
  function today(p: DayPlan) {
    const { day, step, line, finished } = p.today, warm = step?.kind === 'warmup';
    // No camera on this screen. Repeating the lesson demo here looks like a stuck live session.
    if (opts.world) { opts.world.wide = false; daysOnTrack(p, opts.world); opts.world.show(null); }
    write(lesson, !day ? (isOver(p) ? `${p.days.length} days done` : p.title) : finished ? `Day ${day.n} is done` : `Day ${day.n}. ${step ? step.name : day.name}`);
    write(teaches, warm && step.how.length ? step.how.map((h) => (/[.!?]$/.test(h) ? h : `${h}.`)).join(' ') : line);
    const note = [warm && 'Tracking starts in the lesson.', opts.by].filter(Boolean).join(' ');
    write(far, note); far.hidden = !note; start.hidden = !step && !opts.onPlan; plan.hidden ||= !step; key = '';
    write(start, !step ? 'Your plan' : warm ? 'I’m warmed up · Continue' : 'Start');
  }

  // The world has the whole window. Only the caption at the bottom stays free. It is measured when its size changes, not in every picture.
  const room = { left: 40, right: 40, top: 84, bottom: 0 }, measure = () => { if (column.offsetHeight) room.bottom = innerHeight - column.getBoundingClientRect().top + 24; };
  const size = new ResizeObserver(measure);
  size.observe(column); addEventListener('resize', measure);

  /** The names stay beside their boards while the camera moves. */
  function follow() {
    // A fading screen stays connected briefly, but must relinquish the runway immediately.
    if (!view.isConnected || view.parentNode !== host) {
      size.disconnect(); removeEventListener('resize', measure); return;
    }
    if (!host.hidden && room.bottom) Object.assign((opts.plan && opts.world ? opts.world : opts.trail)?.free ?? {}, room);
    if (opts.trail && !opts.plan && !host.hidden) {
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
