import { isJump } from '../contract';
import { feel } from '../feel';
import type { Card, PathLesson } from '../goal';
import type { Lesson } from '../learn';
import { button, drawing, el, mount } from './game';
import { arrive } from './motion';
import { star } from './result';

type LessonOptions = { onStart(): void; onBack(): void };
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
