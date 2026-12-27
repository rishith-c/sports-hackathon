import { type Progress, type Unit, statusOf } from '../learn';
import { goalBox, type GoalOptions } from './goal';
import { pathData, type PathData } from './learning';
import { brand, button, el, icon, mount, stars } from './ui';
import { mascot } from './mascot';
import './path.css';

export type PathOptions = GoalOptions & {
  units: Unit[];
  progress: Progress;
  now: Date;
  onLesson(id: string): void;
  onCompete?(): void;
};

function dailyStats(data: PathData, xp: number) {
  const row = el('div', 'sm-daily');
  const days = el('span', '', `${data.streak} day streak`);
  days.prepend(icon('fire'));
  const experience = el('span', '', `${xp} XP`);
  experience.prepend(icon('bolt'));
  const daily = el('span', 'sm-today', `${data.daily.xp}/${data.daily.goal} XP today`);
  const ring = el('span', 'sm-ring');
  ring.style.setProperty('--fraction', String(data.fraction));
  if (data.daily.reached) ring.append(icon('check'));
  daily.prepend(ring);
  row.append(days, experience, daily);
  return row;
}

type Steps = PathData['path'][number]['steps'];

/** Same points drive the responsive line and the accessible lesson buttons. */
function trail(steps: Steps, select: (id: string) => void) {
  const list = el('ol', 'sm-trail');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  line.setAttribute('viewBox', '0 0 1000 150');
  line.setAttribute('preserveAspectRatio', 'none');
  line.setAttribute('aria-hidden', 'true');
  const stops = steps.map((_, i) => {
    const t = i / Math.max(steps.length - 1, 1);
    return { x: 1000 * (i + .5) / steps.length, y: 104 - 74 * t - 16 * Math.sin(t * 2 * Math.PI) };
  });
  for (const [i, step] of steps.entries()) {
    const { lesson, stars: earned, current, status } = step;
    const { x, y } = stops[i];
    if (i) {
      const prev = stops[i - 1];
      const mid = (prev.x + x) / 2;
      const path = document.createElementNS(line.namespaceURI, 'path');
      path.setAttribute('d', `M${prev.x} ${prev.y} C${mid} ${prev.y} ${mid} ${y} ${x} ${y}`);
      if (status !== 'locked') path.setAttribute('class', 'sm-active-line');
      line.append(path);
    }
    const item = el('li', 'sm-point');
    item.dataset.status = status;
    item.style.setProperty('--x', x / 10 + '%');
    item.style.setProperty('--y', y + 'px');
    const action = button('', 'sm-step', () => select(lesson.id));
    action.disabled = status === 'locked';
    action.title = lesson.teaches;
    action.setAttribute('aria-label', [lesson.title, status, lesson.optional ? 'optional' : '',
      lesson.needs === 'airpods' ? 'needs AirPods' : '', earned ? `${earned} of 3 stars` : ''].filter(Boolean).join(', '));
    if (current) action.setAttribute('aria-current', 'step');
    const dot = el('span', 'sm-dot');
    dot.append(icon(status === 'locked' ? 'lock' : status === 'done' ? 'check' : step.trophy ? 'compete' : 'play'));
    const words = el('span', 'sm-point-text');
    words.append(el('span', 'sm-point-title', lesson.title));
    if (earned) words.append(stars(earned));
    if (lesson.optional) words.append(el('span', 'sm-optional', lesson.needs === 'airpods' ? 'Optional · Needs AirPods' : 'Optional'));
    if (current) {
      const start = el('span', 'sm-start', 'Start');
      start.append(icon('arrow'));
      words.append(start);
    }
    action.append(dot, words);
    item.append(action);
    list.append(item);
  }
  const track = el('div', 'sm-track-wrap');
  track.append(line, list);
  return track;
}

function unitList(data: PathData, select: (id: string) => void) {
  const units = el('div', 'sm-units');
  for (const [index, { unit, steps, completed }] of data.path.entries()) {
    const section = el('section', 'sm-unit');
    const head = el('div', 'sm-unit-head');
    const name = el('div');
    name.append(el('p', 'sm-unit-index', `Unit ${index + 1}`), el('h2', '', unit.title));
    head.append(name, el('span', '', `${completed} of ${steps.length} lessons`));
    section.append(head, trail(steps, select));
    units.append(section);
  }
  return units;
}

function profile(data: PathData, p: Progress) {
  const content = el('div', 'sm-profile');
  content.append(el('h1', '', 'Your progress'), dailyStats(data, p.xp));
  const rows = el('dl', 'sm-profile-stats');
  for (const [name, value] of [
    [`Level ${data.level.level}`, `${data.level.into} / ${data.level.needed} XP`],
    ['Lessons completed', `${data.completed} of ${data.total}`],
    ['Stars', String(data.stars)],
    ['Longest streak', `${p.bestStreak} ${p.bestStreak === 1 ? 'day' : 'days'}`],
  ]) rows.append(el('dt', '', name), el('dd', '', value));
  content.append(rows);
  return content;
}

function createPath(initial: PathOptions) {
  let opts = initial;
  const view = el('section', 'sm-page sm-home');
  const wrap = el('div', 'sm-wrap');
  const top = el('div', 'sm-home-top');
  const nav = el('nav', 'sm-nav');
  nav.setAttribute('aria-label', 'Main');
  const entry = goalBox();
  const learn = el('div', 'sm-learn-view');
  const body = el('div');
  const me = el('div');
  me.hidden = true;
  function toggle(profileOpen: boolean) {
    learn.hidden = profileOpen;
    me.hidden = !profileOpen;
    learnTab.setAttribute('aria-current', profileOpen ? 'false' : 'page');
    meTab.setAttribute('aria-current', profileOpen ? 'page' : 'false');
    view.parentElement?.scrollTo(0, 0);
  }
  const learnTab = button('Learn', '', () => toggle(false), 'learn');
  const competeTab = button('Compete', '', () => opts.onCompete?.(), 'compete');
  const meTab = button('Me', '', () => toggle(true), 'me');
  learnTab.setAttribute('aria-current', 'page');
  nav.append(learnTab, competeTab, meTab);
  top.append(brand(), nav);
  const goal = el('div', 'sm-home-goal');
  goal.append(mascot('idle'), entry.box);
  learn.append(goal, body);
  wrap.append(top, learn, me);
  view.append(wrap);

  function select(id: string) {
    const lessons = opts.units.flatMap(u => u.lessons);
    if (!opts.busy && statusOf(opts.progress, id, lessons) !== 'locked') opts.onLesson(id);
  }
  let previous = '';
  function update(next: PathOptions) {
    opts = next;
    entry.update(opts);
    competeTab.hidden = !opts.onCompete;
    body.inert = opts.busy;
    const data = pathData(opts.units, opts.progress, opts.now);
    const key = JSON.stringify([data, opts.progress.xp, opts.progress.bestStreak]);
    if (key === previous) return;
    previous = key;
    body.replaceChildren(dailyStats(data, opts.progress.xp), unitList(data, select));
    me.replaceChildren(profile(data, opts.progress));
  }
  return { view, update };
}

const paths = new WeakMap<HTMLElement, ReturnType<typeof createPath>>();

export function pathScreen(host: HTMLElement, opts: PathOptions): void {
  let screen = paths.get(host);
  if (!screen || screen.view.parentNode !== host) {
    screen = createPath(opts);
    paths.set(host, screen);
    mount(host, screen.view);
  }
  screen.update(opts);
  host.hidden = false;
}
