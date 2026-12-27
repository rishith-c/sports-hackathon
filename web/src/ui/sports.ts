import type { Exercise } from '../contract';
import { type Lesson, type Progress, starsFor } from '../learn';
import './tokens.css';
import './sports.css';

/** The page where a player picks a sport. The athlete beside the list does the movement of the sport under the pointer. */
export type SportId = 'jump' | 'pushups' | 'squats' | 'pickleball' | 'boxing' | 'coach' | 'form';
export interface SportsState { progress: Progress; /** Every lesson there is, of all sports together. */ lessons: Lesson[] }
interface Sport { id: SportId; name: string; measures: string; with: string; exercises?: Exercise[] }

/** What the code measures today, and with what. Change a line here when that changes. */
const LIST: Sport[] = [
  { id: 'jump', name: 'Jump', measures: 'Distance, height and landing', with: 'Camera, AirPod optional', exercises: ['broadjump', 'highjump'] },
  { id: 'pushups', name: 'Push-ups', measures: 'Depth, straight body and tempo', with: 'Camera', exercises: ['pushup'] },
  { id: 'squats', name: 'Squats', measures: 'Depth, tempo and a still head', with: 'Camera, AirPods optional', exercises: ['squat'] },
  { id: 'pickleball', name: 'Pickleball', measures: 'Hand speed and beat', with: 'Camera or AirPod', exercises: ['dink'] },
  { id: 'boxing', name: 'Boxing', measures: 'Reach, guard and hand speed', with: 'Camera, AirPod optional', exercises: ['punch'] },
  { id: 'coach', name: 'Follow the coach', measures: 'Copy each move, in shape and in time', with: 'Camera or AirPod' },
  { id: 'form', name: 'Form studio', measures: 'Your shot, throw or jump, angle by angle', with: 'Camera, AirPod optional' },
];

/** The words of each row. A sport without lessons has no count. */
export function sportsView({ progress, lessons }: SportsState) {
  return LIST.map((s) => {
    const mine = new Map(lessons.filter((l) => !l.optional && s.exercises?.includes(l.spec.exercise)).map((l) => [l.id, starsFor(progress, l.id)]));
    const steps = [...mine.values()].map((stars) => stars > 0), total = steps.length, done = steps.filter(Boolean).length;
    const count = total ? `${done} of ${total} ${total === 1 ? 'lesson' : 'lessons'}` : '';
    return { id: s.id, name: s.name, line: s.measures, with: s.with, steps, count };
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15.5M13 5.5l6.5 6.5-6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** A pointer that only passes over a row does not start its movement. */
const REST = 140;
/** The sport that was looked at last, for when the player comes back to this page. */
let last: SportId = 'jump';

export function sportsScreen(host: HTMLElement, on: { look(id: SportId): void; open(id: SportId): void; back(): void }) {
  const rows = LIST.map((s) => {
    const steps = el('span', 'sports-steps'), count = el('span', 'sports-count');
    const row = el('button', `sports-row sports-${s.id}`, el('strong', '', s.name), el('span', 'sports-done', steps, count), el('span', 'sports-line', s.measures), el('span', 'sports-with', s.with));
    row.type = 'button'; row.onclick = () => { see(s.id); on.open(s.id); };
    row.onpointerenter = (e) => { if (e.pointerType !== 'touch') see(s.id, REST); };
    row.onfocus = () => see(s.id);
    return { id: s.id, row, steps, count };
  });
  const go = el('i', 'sports-go'); go.innerHTML = ARROW;
  const plate = el('div', 'sports-plate', go), list = el('div', 'sports-list', plate, ...rows.map((r) => r.row));
  const title = el('h1', '', 'Pick a sport'), view = el('section', 'so sports', el('div', 'sports-shade'), title, list);
  view.setAttribute('aria-label', 'Sports');

  let now: SportId | null = null, shown: SportId | null = null, timer = 0, key = '';
  function see(id: SportId, wait = 0) {
    clearTimeout(timer);
    if (id !== now) {
      now = last = id;
      const at = rows.findIndex((r) => r.id === id);
      rows.forEach((r, i) => r.row.classList.toggle('on', i === at));
      plate.style.transform = `translateY(${at * 100}%)`; // Every row is as high as the plate.
    }
    const tell = () => { if (shown !== id) { shown = id; on.look(id); } };
    if (wait) timer = window.setTimeout(tell, wait); else tell();
  }
  function keys(e: KeyboardEvent) {
    if (host.hidden || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const free = document.activeElement === document.body || view.contains(document.activeElement), by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'Escape') { e.preventDefault(); on.back(); }
    else if (free && by) { e.preventDefault(); rows[(rows.findIndex((r) => r.id === now) + by + rows.length) % rows.length].row.focus({ preventScroll: true }); }
    else if (e.key === 'Enter' && !e.repeat && document.activeElement === document.body && now) { e.preventDefault(); on.open(now); }
  }
  addEventListener('keydown', keys);
  host.replaceChildren(view); host.hidden = false;
  see(last);

  return {
    draw(s: SportsState) {
      const all = sportsView(s), k = JSON.stringify(all);
      if (k === key) return;
      key = k;
      all.forEach((v, i) => {
        const { row, steps, count } = rows[i];
        count.textContent = v.count;
        steps.replaceChildren(...v.steps.map((done) => el('i', done ? 'done' : '')));
        row.setAttribute('aria-label', [v.name, v.line, v.with, v.count].filter(Boolean).join('. '));
      });
    },
    leave() { clearTimeout(timer); removeEventListener('keydown', keys); view.remove(); },
  };
}
