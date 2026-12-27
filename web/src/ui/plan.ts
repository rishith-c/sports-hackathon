import type { DayPlan, PlanDay, Step } from '../learn/days';
import { arrive } from './motion';
import type { PlanWorld } from './plan-world';
import './tokens.css';
import './plan.css';

/** The plan on one page. The runway is the plan: every day is a board, he stands at today, and the line at the far end is the goal. The words stand beside it. */
export interface PlanOptions {
  /** The next step of today. A warm-up has no lesson: home shows it. */
  onStart(step: Step): void;
  onBack(): void;
  world?: PlanWorld | null;
  /** Who wrote it, and for which words. Small, right under the title. */
  by?: string | null;
}

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 13 5.5 5.5L20 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };
export const metres = (cm: number) => `${(cm / 100).toFixed(2)} m`;
const full = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

const isDone = (plan: DayPlan, d: PlanDay) => d.state === 'done' || (plan.today.finished && d.n === plan.today.day?.n);
/** Every day is done. Without a day for today a plan can also be one that has not started yet. */
export const isOver = (plan: DayPlan) => !plan.today.day && plan.days.every((d) => d.state === 'done');
/** What the runway shows of this plan. With today done he stands at tomorrow, after the last day at the goal, and before the first one at the start. */
export function daysOnTrack(plan: DayPlan, world: PlanWorld) {
  const { day, finished } = plan.today;
  world.set(plan.days.map((d) => ({ n: d.n, done: isDone(plan, d), rest: d.rest })), day ? day.n + (finished ? 1 : 0) : isOver(plan) ? plan.days.length + 1 : 1);
}
/** The words of the black button. Null when there is nothing left to start today. */
export function startWords({ today }: DayPlan) {
  if (!today.day || !today.step) return null;
  return today.day.steps.some((s) => s.done) ? `Continue day ${today.day.n}` : `Start day ${today.day.n}`;
}
/** Only a lesson counts attempts. The warm-up is a demonstration, even for a jump goal. */
export function nextAction({ today }: DayPlan) {
  if (today.step?.kind !== 'warmup') return '';
  const next = today.day?.steps.find(s => !s.done && s.lesson);
  return next ? `Warm up with the demo. Tracking starts in “${next.name}”.` : 'Warm up with the demo. This step isn’t measured.';
}
/** The short words beside a day on the runway, when nobody points at it. */
export const besideDay = (plan: DayPlan, d: PlanDay) => (isDone(plan, d) ? (d.cm !== null ? metres(d.cm) : '') : d.state === 'today' ? 'Today' : '');

export function planScreen(host: HTMLElement, first: DayPlan, options: PlanOptions) {
  let plan = first, opts = options, seen: number | null = null, key = '', live = true, shown = 0;
  const goal = el('h1'), by = el('p', 'plan-by'), line = el('p', 'plan-line'), saw = el('div', 'plan-saw'), name = el('h2'), purpose = el('p', 'plan-purpose'), steps = el('ol', 'plan-steps');
  const start = press('plan-start', () => { if (plan.today.step) opts.onStart(plan.today.step); });
  const back = press('plan-back', () => opts.onBack(), 'Back');
  const hint = el('p', 'plan-hint');
  const day = el('div', 'plan-day', name, purpose, steps); day.setAttribute('aria-live', 'polite');
  const marks = el('ol', 'plan-marks'), end = el('p', 'plan-end');
  const top = el('div', 'plan-top', goal, by, line, saw);
  const copy = el('div', 'plan-copy', el('div', 'plan-scroll', top, day), hint, el('div', 'plan-actions', start, back));
  const view = el('section', 'so plan', copy, marks, end);
  view.setAttribute('aria-label', 'Your plan');
  const spots = new Map<number, HTMLElement>();
  const now = () => plan.today.day?.n ?? (isOver(plan) ? plan.days.length : 1);

  /** The words of one day. null: today. */
  function see(n: number | null) {
    if (n === now()) n = null;
    if (n === seen) return;
    const by = (n ?? now()) - (seen ?? now()); seen = n; tell(); opts.world?.hover(n);
    clearTimeout(shown); shown = window.setTimeout(act, n === null ? 0 : 160);
    arrive([name, purpose, steps], by > 0 ? 1 : -1);
  }
  /** He shows the move of the day that is looked at. On a day of rest, and today, he stands. */
  function act() { const d = seen === null ? null : plan.days[seen - 1], s = d?.steps.find((x) => x.kind !== 'warmup') ?? d?.steps[0]; opts.world?.show(s?.exercise ?? null); }

  function tell() {
    const d = plan.days[(seen ?? now()) - 1], today = plan.today;
    write(name, `Day ${d.n}. ${d.name}`);
    write(purpose, seen === null && (!today.step || d.rest) ? today.line : d.purpose);
    steps.replaceChildren(...d.steps.map((s) => {
      const li = el('li', '', el('span', '', s.name), el('small', '', s.done ? '' : `${s.minutes} min`));
      if (s.done) { li.className = 'done'; li.lastElementChild!.innerHTML = CHECK; li.setAttribute('aria-label', `${s.name}, done`); } else if (seen === null && s.id === today.step?.id) li.setAttribute('aria-current', 'step');
      return li;
    }));
    plan.days.forEach((x) => { const b = spots.get(x.n)!; write(b.firstElementChild!, x.n === seen ? x.name : besideDay(plan, x)); b.tabIndex = x.n === (seen ?? now()) ? 0 : -1; if (x.n === (seen ?? now())) b.setAttribute('aria-current', 'date'); else b.removeAttribute('aria-current'); });
  }

  /** The words have the left side, and the runway all the rest. */
  function measure() {
    const w = opts.world, right = copy.getBoundingClientRect().right; if (!w || !copy.offsetWidth) return;
    Object.assign(w.free, { left: right, right: 0, top: 84, bottom: 0 });
  }

  function draw(next: DayPlan, o: PlanOptions) {
    const late = o.world && o.world !== opts.world;
    plan = next; opts = o;
    if (o.world) { o.world.wide = true; daysOnTrack(plan, o.world); if (late) measure(); }
    write(by, o.by ?? ''); by.hidden = !o.by;
    const k = JSON.stringify(plan); if (k === key) return; key = k;
    write(goal, plan.goal);
    write(line, [plan.goalLine, plan.madeUp ? 'Made-up player' : null].filter(Boolean).map((s) => full(s!)).join(' ')); line.hidden = !line.textContent;
    saw.replaceChildren(...plan.saw.map((s) => el('p', '', full(s))), el('small', '', plan.why));
    day.style.setProperty('--rows', String(Math.max(2, ...plan.days.map((d) => d.steps.length))));
    spots.clear();
    marks.replaceChildren(...plan.days.map((d) => {
      const b = press('', () => see(d.n), el('span')); b.onfocus = () => see(d.n);
      b.onpointerenter = () => see(d.n); b.onpointerleave = () => see(null);
      b.setAttribute('aria-label', [`Day ${d.n}`, d.name, d.state === 'ahead' ? '' : d.state, d.cm !== null ? metres(d.cm) : ''].filter(Boolean).join(', '));
      const li = el('li', '', b); li.dataset.n = String(d.n); spots.set(d.n, b); return li;
    }));
    write(end, plan.goalCm !== null ? metres(plan.goalCm) : 'Your goal');
    write(hint, nextAction(plan)); hint.hidden = !hint.textContent;
    const words = startWords(plan); start.hidden = !words; if (words) write(start, words);
    tell();
  }

  function keys(e: KeyboardEvent) {
    if (host.hidden || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || (e.target as Element).matches?.('input, textarea, select')) return;
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (by) { e.preventDefault(); const n = Math.min(plan.days.length, Math.max(1, (seen ?? now()) + by)); see(n); if (marks.contains(document.activeElement)) spots.get(n)!.focus({ preventScroll: true }); }
    else if (e.key === 'Enter' && !e.repeat && document.activeElement === document.body && !start.hidden) { e.preventDefault(); start.click(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (seen !== null) see(null); else opts.onBack(); }
  }

  /** The words stay beside their boards while the camera moves. */
  function follow() {
    if (!live) return;
    // Far down the runway the lines come close together: the goal, today and the day that is looked at go first.
    const all = host.hidden || !opts.world ? [] : opts.world.labels(), first = all.filter((l) => [0, now(), seen].includes(l.n));
    for (const l of all) {
      const e = l.n ? spots.get(l.n)?.parentElement : end; if (!e) continue;
      // Invisible labels must not sit over the lesson button while the runway turns.
      if (l.n) e.style.visibility = l.front ? 'visible' : 'hidden';
      e.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translateY(-50%)`; e.style.opacity = l.front && (first.includes(l) || !first.some((f) => Math.abs(f.y - l.y) < 18)) ? '1' : '0';
    }
    requestAnimationFrame(follow);
  }

  host.classList.remove('somatic-screens'); host.replaceChildren(view); host.hidden = false;
  draw(first, options); measure(); follow(); addEventListener('keydown', keys); addEventListener('resize', measure);
  (document.activeElement as HTMLElement | null)?.blur?.(); // the keys belong to this page now, not to the bar
  return {
    draw,
    /** The pointer is over this day on the runway. Give it to `over` of the world. */
    over: see,
    leave() { live = false; clearTimeout(shown); removeEventListener('keydown', keys); removeEventListener('resize', measure); opts.world?.show(null); opts.world?.hover(null); if (opts.world) opts.world.wide = false; view.remove(); },
  };
}
