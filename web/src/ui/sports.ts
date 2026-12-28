import type { Exercise } from '../contract';
import { type Lesson, type Progress, starsFor } from '../learn';
import { arrive } from './motion';
import './tokens.css';
import './sports.css';

/** The page where a player picks a sport: large words at the left, and in the world the athlete doing it, with one line and Start under him. */
export type SportId = 'jump' | 'pushups' | 'squats' | 'boxing' | 'coach' | 'form';
/** Taught by the form coach: app.html?skill= takes these words. */
export type BallSkill = 'shot' | 'pound' | 'throw';
export interface SportsState { progress: Progress; /** Every lesson there is, of all sports together. */ lessons: Lesson[] }
export interface SportsOptions {
  /** The athlete does this movement now. */
  look(id: SportId): void;
  open(id: SportId): void;
  back(): void;
  compete?(): void;
  /** A check goes directly to recording or uploading, leaving the lesson path intact. */
  check?(skill: 'broadjump' | 'highjump' | BallSkill): void;
  /** Shooting, dribbling and throwing are in the list only with this. */
  ball?: { look(skill: BallSkill): void; open(skill: BallSkill): void };
  /** Opens the film study. It is the first in the list, and only there with this. */
  study?(): void;
  /** Opens the page that names and measures any movement. It comes after the film study, and only with this. */
  any?(): void;
  /** Opens the boxing match. Boxing offers a fight alongside the regular lessons. */
  fight?(): void;
}
/** Rows that are there only when the page can open them. */
type Extra = 'ball' | 'study' | 'any';
type Has = Partial<Record<Extra | 'fight', unknown>>;
interface Sport { id: SportId | BallSkill | 'study' | 'any'; name: string; trains: string; exercises?: Exercise[]; needs?: Extra }

/** What each one trains, as far as the code measures it today. */
const LIST: Sport[] = [
  { id: 'study', name: 'Film study', trains: 'Drop in a film and see which jump was your best', needs: 'study' },
  { id: 'any', name: 'Do anything', trains: 'Any move you like: it gets a name and its numbers', needs: 'any' },
  { id: 'jump', name: 'Jump', trains: 'Distance, height and a soft landing', exercises: ['broadjump', 'highjump'] },
  { id: 'pushups', name: 'Push-ups', trains: 'Depth, a straight body and tempo', exercises: ['pushup'] },
  { id: 'squats', name: 'Squats', trains: 'Depth and tempo, and a still head with AirPods in', exercises: ['squat'] },
  { id: 'boxing', name: 'Boxing', trains: 'Reach, guard and hand speed', exercises: ['punch'] },
  { id: 'shot', name: 'Shooting', trains: 'Your jump shot, angle by angle', needs: 'ball' },
  { id: 'pound', name: 'Dribbling', trains: 'Handles, from the pound dribble on', needs: 'ball' },
  { id: 'throw', name: 'Throwing', trains: 'Elbow, step and reach', needs: 'ball' },
  { id: 'coach', name: 'Follow the coach', trains: 'Copy each move, in shape and in time' },
  { id: 'form', name: 'Form studio', trains: 'Film a move and see it angle by angle' },
];

/** The free part of the world, in pixels from each side: beside the words and over the line and the button. The line stands under its middle. */
export const sportsRoom = () => ({ left: 320, right: Math.min(320, Math.max(24, innerWidth - 1120)), top: 92, bottom: 168 });

const shown = (has: Has) => LIST.filter((s) => !s.needs || has[s.needs]);
/** The words of each sport, and whether it has the second button. One without lessons has no count. */
export function sportsView({ progress, lessons }: SportsState, has: Has = {}) {
  return shown(has).map((s) => {
    const ids = [...new Set(lessons.filter((l) => !l.optional && s.exercises?.includes(l.spec.exercise)).map((l) => l.id))], done = ids.filter((id) => starsFor(progress, id) > 0).length;
    return { id: s.id, name: s.name, trains: s.trains, fight: s.id === 'boxing' && !!has.fight, count: ids.length ? `${done} of ${ids.length} ${ids.length === 1 ? 'lesson' : 'lessons'}` : '' };
  });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
/** A pointer that only passes over a word does not start its movement. */
const REST = 140;
/** The sport that was looked at last, for when the player comes back to this page. */
let last: Sport['id'] = 'jump';

export function sportsScreen(host: HTMLElement, on: SportsOptions) {
  const list = shown(on);
  /** The film study and any movement have none of their own to show: the athlete jumps. */
  function tell(what: 'look' | 'open', s: Sport) {
    if (s.id === 'study' || s.id === 'any') { if (what === 'open') on[s.id]!(); else on.look('jump'); }
    else if (s.needs === 'ball') on.ball![what](s.id as BallSkill);
    else on[what](s.id as SportId);
  }
  const rows = list.map((s) => {
    const row = el('button', `sports-row sports-${s.id}`, s.name);
    row.type = 'button'; row.onclick = () => { see(s); if (s.id === 'boxing' && on.fight) start.focus({ preventScroll: true }); else tell('open', s); };
    row.onpointerenter = (e) => { if (e.pointerType !== 'touch') timer = window.setTimeout(see, REST, s); };
    row.onpointerleave = () => clearTimeout(timer);
    row.onfocus = () => see(s);
    return row;
  });
  const trains = el('p', 'sports-trains'), start = el('button', 'sports-start', 'Start'), count = el('span', 'sports-count'), drills = el('button', 'so-quiet sports-fight', 'Boxing drills');
  drills.type = 'button'; drills.hidden = true; drills.onclick = () => on.open('boxing');
  start.type = 'button'; start.onclick = () => { if (now?.id === 'boxing' && on.fight) on.fight(); else if (now) tell('open', now); };
  const broad = el('button', 'so-quiet sports-fight', 'Broad jump');
  const vertical = el('button', 'so-quiet sports-vertical', 'Vertical jump');
  const check = el('button', 'so-quiet sports-fight', 'Check my form');
  for (const button of [broad, vertical, check]) { button.type = 'button'; button.hidden = true; }
  broad.onclick = () => on.check?.('broadjump');
  vertical.onclick = () => on.check?.('highjump');
  check.onclick = () => { if (now?.needs === 'ball') on.check?.(now.id as BallSkill); };
  const listBox = el('div', 'sports-list', ...rows);
  if (on.compete) {
    const play = el('button', 'sports-row sports-compete', 'Compete');
    play.type = 'button';
    play.onclick = on.compete;
    listBox.append(play);
  }
  const view = el('section', 'so sports', listBox, el('div', 'sports-foot', trains, el('div', 'sports-do', drills, broad, check, start, vertical, count)));
  view.setAttribute('aria-label', 'Sports');

  let now: Sport | null = null, timer = 0, words: ReturnType<typeof sportsView> = [];
  function write() {
    const w = words.find((v) => v.id === now?.id);
    trains.textContent = now!.trains; count.textContent = w?.count ?? ''; drills.hidden = !w?.fight;
    const jumps = now!.id === 'jump' && !!on.check;
    broad.hidden = vertical.hidden = !jumps;
    count.hidden = jumps;
    check.hidden = now!.needs !== 'ball' || !on.check;
    start.textContent = w?.fight ? 'Fight the bot' : jumps ? 'Jump lessons' : 'Start';
    start.setAttribute('aria-label', w?.fight ? 'Fight the bot' : jumps ? 'Jump lessons' : `Start ${now!.name}`);
  }
  function see(s: Sport) {
    clearTimeout(timer);
    if (s === now) return;
    const from = now ? list.indexOf(now) : -1, to = list.indexOf(s);
    now = s; last = s.id;
    rows.forEach((r, i) => { if (i === to) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); });
    write();
    if (from >= 0) arrive([trains, count, drills], to > from ? 1 : -1);
    tell('look', s);
  }
  function keys(e: KeyboardEvent) {
    if (host.hidden || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const at = document.activeElement as HTMLElement | null, free = at === document.body || rows.includes(at as HTMLButtonElement), by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'Escape') { e.preventDefault(); on.back(); }
    else if (by && !at?.matches('input, textarea, select')) { e.preventDefault(); rows[(list.indexOf(now!) + by + rows.length) % rows.length].focus({ preventScroll: true }); }
    // The black word is opened, also when the pointer chose it after the keys.
    else if (e.key === 'Enter' && !e.repeat && free && now) { e.preventDefault(); start.click(); }
  }
  addEventListener('keydown', keys);
  host.replaceChildren(view); host.hidden = false;
  see(list.find((s) => s.id === last) ?? list[0]);
  rows[list.indexOf(now!)].focus({ preventScroll: true }); // Else the keys would still belong to the bar.

  let key = '';
  return {
    draw(s: SportsState) {
      const all = sportsView(s, on), k = JSON.stringify(all);
      if (k === key) return;
      key = k; words = all; write();
      all.forEach((v, i) => rows[i].setAttribute('aria-label', [v.name, v.trains, v.count].filter(Boolean).join('. ')));
    },
    leave() { clearTimeout(timer); removeEventListener('keydown', keys); view.remove(); },
  };
}
