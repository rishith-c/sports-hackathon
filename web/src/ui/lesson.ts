import { isJump } from '../contract';
import type { Lesson } from '../learn';
import { button, el, mount } from './game';
import { star } from './result';

type LessonOptions = { onStart(): void; onBack(): void };
const WORN = { waist: 'on your waistband', wrist: 'on your wrist', ears: 'in your ears', ankle: 'in your sock', pocket: 'in your pocket' };

export function lessonScreen(host: HTMLElement, lesson: Lesson, opts: LessonOptions): void {
  const { spec } = lesson, type = isJump(spec.exercise) ? 'jumps' : 'reps';
  const steps = el('ol', '', ...lesson.how.map((line) => el('li', '', el('span', '', line))));
  const seats = el('span', 'sp-stars', star(true), star(true), star(true));
  seats.setAttribute('role', 'img');
  seats.setAttribute('aria-label', '3 stars');
  const panel = el('div', 'so-glass sp-panel',
    button('Back', 'so-quiet sp-back', () => opts.onBack()),
    el('h1', '', lesson.title), el('p', 'sp-lead', lesson.teaches), steps,
    el('p', 'sp-facts',
      el('span', '', el('b', '', `${spec.sets > 1 ? `${spec.sets} × ` : ''}${spec.repsPerSet}`), ` ${type}`),
      el('span', '', 'Win up to ', seats, ' and ', el('b', '', String(lesson.xp)), ' XP')));
  if (lesson.needs === 'airpods' || spec.airpods) panel.append(el('p', 'sp-note', `AirPods ${WORN[spec.airpods ?? 'ears']}${lesson.needs === 'airpods' ? '. This lesson needs them.' : ', if you have them.'}`));
  // The page checks find Start by sm-primary.
  panel.append(button('Start', 'so-go sm-primary', () => opts.onStart()));
  mount(host, el('section', 'so sp-side sp-lesson', panel));
}
