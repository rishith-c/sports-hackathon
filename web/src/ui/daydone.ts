import type { DayPlan } from '../learn/days';
import { arrive } from './motion';
import { daysOnTrack } from './plan';
import type { PlanWorld } from './plan-world';
import './tokens.css';
import './home.css';
import './daydone.css';

/** Every step of today is done: he jumps on to tomorrow's board, the streak grows by one, and one line says what tomorrow is. Under four seconds, and any key or click ends it. */
export interface DayDone {
  plan: DayPlan;
  /** The day that was just finished. */
  day: number;
  streak: { from: number; to: number };
  world?: PlanWorld | null;
  /** Home comes next. Called once, also after a skip. */
  onDone(): void;
}
/** LAND is when his feet touch the floor again: tests/plan-world.test.ts measures it. ALL leaves room for a slow computer, so that it stays under four seconds. */
const ALL = 3500, LAND = 2050;
const inDays = (n: number) => `${n} ${n === 1 ? 'day' : 'days'} in a row`;

export function dayDone(host: HTMLElement, { plan, day, streak, world, onDone }: DayDone): { leave(): void } {
  const el = (tag: string, cls: string, ...inside: (Node | string)[]) => { const e = document.createElement(tag); e.className = cls; e.append(...inside); return e; };
  const last = day >= plan.days.length, next = plan.today.tomorrow ?? plan.days[day] ?? null, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const count = el('p', 'done-streak', inDays(streak.from)), then = el('p', 'home-teaches', last ? 'You are at your goal line. Jump once more and see how far you came.' : next ? `Tomorrow: ${next.name}` : '');
  const column = el('div', 'home-foot done-foot', el('h1', '', last ? `${plan.days.length} days done` : `Day ${day} is done`), count, then);
  const view = el('section', 'so home day-done', column); view.setAttribute('role', 'status'); view.setAttribute('aria-label', 'Day done');
  let over = false; const timers: number[] = [];

  function leave() { if (over) return; over = true; timers.forEach(clearTimeout); removeEventListener('keydown', skip, true); if (world) world.high = false; view.remove(); }
  function end() { if (over) return; world?.finish(); leave(); onDone(); }
  function skip(e: Event) { if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey || e.repeat)) return; e.preventDefault(); e.stopPropagation(); end(); }

  host.classList.remove('somatic-screens'); host.replaceChildren(view); host.hidden = false;
  then.style.visibility = 'hidden';
  if (world) {
    world.wide = false; world.high = true; daysOnTrack(plan, world);
    // He starts on the day that was just done, whatever the plan already calls today.
    world.stand(day); Object.assign(world.free, { left: 40, right: 40, top: 84, bottom: innerHeight - column.getBoundingClientRect().top + 24 });
    void world.next(day + 1);
  }
  arrive([column.firstElementChild!, count]);
  timers.push(window.setTimeout(() => { count.textContent = inDays(streak.to); if (streak.to !== streak.from) arrive([count]); then.style.visibility = ''; arrive([then], 1, 120); }, calm ? 300 : LAND), window.setTimeout(end, calm ? 2200 : ALL));
  view.onclick = skip; addEventListener('keydown', skip, true);
  return { leave };
}
