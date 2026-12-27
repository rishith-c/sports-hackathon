import { isJump, type GameSpec, type GameState, type Rep } from '../contract';
import type { Earned } from '../learn';
import { rewards } from './learning';
import { bestJump, detailMetrics, formatMetric, measurements, metricName } from './stats';
import { brand, button, el, icon, mount, stars } from './ui';
import { mascot } from './mascot';

function stat(symbol: 'star' | 'fire' | 'reps', label: string, value: number | string) {
  const box = el('div');
  const name = el('dt', '', label);
  name.prepend(icon(symbol));
  box.append(name, el('dd', '', String(value)));
  return box;
}


function breakdown(spec: GameSpec, reps: Rep[]) {
  const details = el('details', 'sm-breakdown');
  const scroll = el('div');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Rep details');
  const table = el('table');
  table.setAttribute('aria-label', 'Measurements for each rep');
  const head = table.createTHead().insertRow();
  const metrics = detailMetrics(spec, reps);
  for (const name of [isJump(spec.exercise) ? 'Jump' : 'Rep', ...metrics.map(m => metricName(m, spec.exercise))]) {
    const th = el('th', '', name);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const [index, rep] of reps.entries()) {
    const row = body.insertRow();
    const th = el('th', '', String(index + 1));
    th.scope = 'row';
    row.append(th);
    for (const key of metrics) row.append(el('td', '', formatMetric(key, rep[key])));
  }
  scroll.append(table);
  const toggle = el('summary', '', isJump(spec.exercise) ? 'See each jump' : 'See each rep');
  details.ontoggle = () => { toggle.textContent = details.open ? 'Back to averages' : isJump(spec.exercise) ? 'See each jump' : 'See each rep'; };
  details.append(toggle, scroll);
  return details;
}

function summary(spec: GameSpec, reps: Rep[]) {
  const panel = el('section', 'sm-metrics');
  panel.append(el('h2', '', 'Measurements'));
  const table = el('table');
  const head = table.createTHead().insertRow();
  for (const col of ['Measurement', 'Average', 'Target']) head.append(el('th', '', col));
  const body = table.createTBody();
  for (const result of measurements(spec, reps)) {
    const row = body.insertRow();
    const label = el('th', '', result.name);
    label.scope = 'row';
    if (result.missed && result.missed < reps.length) {
      label.append(el('span', 'sm-missed', `${result.missed} not seen`));
    }
    row.append(label, el('td', 'sm-average', result.average), el('td', '', result.target));
  }
  if (body.rows.length) panel.append(table);
  if (reps.length) panel.append(breakdown(spec, reps));
  else panel.append(el('p', 'sm-no-reps', 'No movement recorded.'));
  return panel;
}


export type ResultOptions = {
  saved?: boolean;
  earned?: Earned;
  onContinue?(): void;
  onAgain(): void;
  onNew(): void;
};


export function resultScreen(host: HTMLElement, spec: GameSpec, state: GameState, reps: Rep[], opts: ResultOptions): void {
  const view = el('section', 'sm-page sm-result');
  const content = el('div', 'sm-finish');
  const intro = el('div', 'sm-celebrate');
  const result = rewards(spec, reps, opts.earned);
  const jump = isJump(spec.exercise);
  const best = bestJump(spec.exercise, reps);
  const stats = el('dl', 'sm-stats');
  const heading = jump ? best === null ? 'Best jump not seen' : `Best jump · ${Math.round(best)} cm` : 'Game complete!';
  intro.append(mascot(result.measured ? 'cheer' : 'tired'), el('h1', '', heading), el('p', 'sm-subtitle', spec.title));
  if (result.measured) {
    intro.append(stars(result.stars));
    stats.append(result.xp === null ? stat('star', 'Score', state.score) : stat('star', 'XP', `+${result.xp}`),
      stat('reps', 'Form', `${result.quality}%`), stat('fire', 'Best streak', result.best ?? 'Not seen'));
    intro.append(stats);
    if (opts.earned) {
      const note = [`${opts.earned.streak} day streak`];
      if (result.unlocked) note.push(`Unlocked · ${result.unlocked.title}`);
      if (opts.earned.dailyGoalReached) note.push('Daily goal reached');
      intro.append(el('p', 'sm-reward', note.join(' · ')));
    }
  } else intro.append(el('p', 'sm-reward', 'The sensors didn’t see your form this time.'));

  const actions = el('div', 'sm-actions');
  if (opts.onContinue) actions.append(button('Continue', 'sm-primary', opts.onContinue, 'arrow'));
  actions.append(button('Play again', opts.onContinue ? 'sm-secondary' : 'sm-primary', opts.onAgain, 'repeat'),
    button('New goal', 'sm-secondary', opts.onNew));
  content.append(intro, summary(spec, reps), actions);
  view.append(brand(opts.saved), content);
  mount(host, view);
}
