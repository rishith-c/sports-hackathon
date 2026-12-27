import type { Lesson } from '../learn';
import { isJump } from '../contract';
import { button, el, icon, mount } from './ui';
import { mascot } from './mascot';
import './path.css';

type LessonOptions = { onStart(): void; onBack(): void };

export function lessonScreen(host: HTMLElement, lesson: Lesson, opts: LessonOptions): void {
  const view = el('section', 'sm-page sm-lesson');
  const wrap = el('div', 'sm-wrap');
  const back = button('Back', 'sm-secondary', () => opts.onBack(), 'back');
  const { spec } = lesson;
  const intro = el('div', 'sm-instructions');
  const type = isJump(spec.exercise) ? 'jumps' : 'reps';
  const sets = spec.sets > 1 ? `${spec.sets} sets of ` : '';
  const meta = el('p', 'sm-meta', `${sets}${spec.repsPerSet} ${type} · Up to ${lesson.xp} XP`);
  const list = el('ol');
  for (const line of lesson.how) list.append(el('li', '', line));
  intro.append(mascot('coach'), meta, el('h1', '', lesson.title), el('h2', '', lesson.teaches), list);
  const placement = { waist: 'waistband', wrist: 'wrist', ears: 'ears', ankle: 'sock', pocket: 'pocket' };
  if (lesson.needs === 'airpods' || spec.airpods) {
    const required = lesson.needs === 'airpods' ? 'AirPods required' : 'AirPods';
    intro.append(el('p', 'sm-sensor', `${required} · ${placement[spec.airpods ?? 'ears']}`));
  }
  const start = button('Start', 'sm-primary', () => opts.onStart());
  start.append(icon('arrow'));
  intro.append(start);
  wrap.append(back, intro);
  view.append(wrap);
  mount(host, view);
}
