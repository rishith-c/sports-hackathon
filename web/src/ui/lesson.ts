import { isJump } from '../contract';
import { feel } from '../feel';
import type { Card, PathLesson } from '../goal';
import type { Lesson } from '../learn';
import { button, drawing, el, mount } from './game';
import { arrive } from './motion';
import { star } from './result';
import { fromFeet, readCm, toFeet } from './start';

/** `height` in cm, null when it is not known. onHeight gets every good height the player gives, and null when the field is empty or wrong. */
type LessonOptions = { onStart(): void; onBack(): void; height?: number | null; onHeight?(cm: number | null): void };
const WORN = { waist: 'on your waistband', wrist: 'on your wrist', ears: 'in your ears', ankle: 'in your sock', pocket: 'in your pocket' };

/** What the player reads after an answer. It is never a mark: it gives no XP, and the game starts either way. */
export const reply = (card: Card, picked: number) => (picked === card.right ? 'Right.' : `Not quite. It is number ${card.right + 1}.`);

/** Questions this visit has shown already. */
const asked = new Set<string>();

/** One quick question on the lesson's own panel, then `go`. The keys 1, 2 and 3 answer too. */
function question(panel: HTMLElement, back: Node, card: Card, go: () => void) {
  const ask = el('h1', 'sp-ask', card.ask), said = el('div', 'sp-reply'), keys = new AbortController();
  said.setAttribute('role', 'status');
  const foot = el('div', 'sp-after', said);
  const answers = card.answers.map(({ text }, i) => button(text, 'sp-answer', () => pick(i)));
  answers.forEach((b, i) => b.prepend(el('kbd', '', String(i + 1))));
  function pick(i: number) {
    if (keys.signal.aborted) return;
    keys.abort();
    answers.forEach((b, k) => { b.disabled = true; if (k === card.right) b.dataset.is = 'right'; else if (k === i) b.dataset.is = 'picked'; });
    answers[card.right].append(drawing('0 0 24 24', '<path d="m4 13 5 5L20 6"/>'));
    if (i === card.right) feel.right(); else feel.wrong();
    said.append(el('strong', '', reply(card, i)), el('p', '', card.because));
    const on = button('Go', 'so-go sm-primary', go);
    foot.append(on);
    arrive([said, on]);
    on.focus({ preventScroll: true });
  }
  addEventListener('keydown', (e) => {
    if (!panel.isConnected) keys.abort();
    else if (!(e.target as Element).closest?.('input, select, textarea') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && answers[Number(e.key) - 1]) pick(Number(e.key) - 1);
  }, { signal: keys.signal });
  panel.replaceChildren(back, ask, el('div', 'sp-answers', ...answers), foot);
  arrive([ask, ...answers]);
  // Not the first answer: the Enter that pressed Start must not answer too.
  ask.tabIndex = -1;
  ask.focus({ preventScroll: true });
}

/** "5 ft 10", "5'10" and "510" are all five feet ten. */
export const readFeet = (text: string) => { const [, feet, inches] = /^\s*(\d)\D*(\d{0,2})\D*$/.exec(text) ?? []; return feet ? fromFeet(Number(feet), Number(inches || 0)) : null; };
export const heightText = (cm: number, feet: boolean) => { const f = toFeet(cm); return feet ? `${f.feet}' ${f.inches}"` : String(cm); };

/** A broad jump is measured in body heights, so this asks for it right where it is needed. Start works without it. */
function askHeight(give: (cm: number | null) => void) {
  let cm: number | null = null, feet = false;
  const field = el('input'), note = el('small', '', 'You get a score, no distance'), unit = button('', 'so-quiet', () => { feet = !feet; draw(); });
  Object.assign(field, { type: 'text', inputMode: 'numeric', autocomplete: 'off', maxLength: 8 });
  field.setAttribute('aria-label', 'How tall are you?');
  const draw = (typed = false) => {
    if (!typed) field.value = cm ? heightText(cm, feet) : '';
    field.placeholder = feet ? `5' 7"` : '170';
    unit.textContent = feet ? 'ft / in' : 'cm';
    unit.setAttribute('aria-label', feet ? 'Feet and inches. Change to centimetres' : 'Centimetres. Change to feet and inches');
    note.style.visibility = cm ? 'hidden' : '';
  };
  const set = (n: number | null, typed = false) => { cm = n; give(n); draw(typed); };
  // The first press starts at the height in the field's grey hint.
  const step = (by: 1 | -1) => { const inches = cm ? Math.round(cm / 2.54) + by : 0; set(!cm ? 170 : (feet ? fromFeet(Math.floor(inches / 12), inches % 12) : readCm(String(cm + by))) ?? cm); };
  field.oninput = () => set(feet ? readFeet(field.value) : readCm(field.value), true);
  field.onblur = () => { if (cm) draw(); };
  field.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } };
  const press = (sign: string, name: string, by: 1 | -1) => { const b = button(sign, 'so-quiet', () => step(by)); b.setAttribute('aria-label', name); return b; };
  draw();
  return el('div', 'sp-tall', el('p', '', 'How tall are you?', note), press('−', 'Shorter', -1), field, press('+', 'Taller', 1), unit);
}

export function lessonScreen(host: HTMLElement, lesson: Lesson, opts: LessonOptions): void {
  const { spec } = lesson, type = isJump(spec.exercise) ? 'jumps' : 'reps';
  const steps = el('ol', '', ...lesson.how.map((line) => el('li', '', el('span', '', line))));
  const seats = el('span', 'sp-stars', star(true), star(true), star(true));
  seats.setAttribute('role', 'img');
  seats.setAttribute('aria-label', '3 stars');
  const back = button('Back', 'so-quiet sp-back', () => opts.onBack()), panel = el('div', 'so-glass sp-panel', back,
    el('h1', '', lesson.title), el('p', 'sp-lead', lesson.teaches), steps,
    el('p', 'sp-facts',
      el('span', '', el('b', '', `${spec.sets > 1 ? `${spec.sets} × ` : ''}${spec.repsPerSet}`), ` ${type}`),
      el('span', '', 'Win up to ', seats, ' and ', el('b', '', String(lesson.xp)), ' XP')));
  if (lesson.needs === 'airpods' || spec.airpods) panel.append(el('p', 'sp-note', `AirPods ${WORN[spec.airpods ?? 'ears']}${lesson.needs === 'airpods' ? '. This lesson needs them.' : ', if you have them.'}`));
  if (spec.exercise === 'broadjump' && opts.onHeight && !opts.height) panel.append(askHeight((cm) => opts.onHeight!(cm)));
  // The page checks find Start by sm-primary.
  panel.append(button('Start', 'so-go sm-primary', () => {
    // Only the lessons of a goal's path carry a question.
    const { card } = lesson as Partial<PathLesson>;
    if (!card || asked.has(card.ask)) return opts.onStart();
    asked.add(card.ask);
    question(panel, back, card, () => opts.onStart());
  }));
  mount(host, el('section', 'so sp-side sp-lesson', panel));
}
