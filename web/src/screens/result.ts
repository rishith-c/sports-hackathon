import { METRICS, type GameSpec, type GameState, type Rep } from '../contract';
import { bestStreak, formatMetric, measurements, metricName } from './stats';
import { art, brand, el, icon, mount } from './ui';
import trophy from './trophy.svg';

function stat(symbol: 'star' | 'fire' | 'reps', label: string, value: number) {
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
  const metrics = METRICS.filter(m => m !== 'lineOff' || spec.exercise === 'pushup');
  for (const name of ['Rep', ...metrics.map(m => metricName(m, spec.exercise))]) {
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
  const toggle = el('summary', '', 'See each rep');
  details.ontoggle = () => { toggle.textContent = details.open ? 'Back to averages' : 'See each rep'; };
  details.append(toggle, scroll);
  return details;
}

function summary(spec: GameSpec, reps: Rep[]) {
  const panel = el('section', 'sm-metrics');
  panel.append(el('h2', '', 'Your form'));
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
  else panel.append(el('p', 'sm-no-reps', 'No reps recorded.'));
  return panel;
}

type ResultOptions = { saved?: boolean; onAgain(): void; onNew(): void };

export function resultScreen(host: HTMLElement, spec: GameSpec, state: GameState, reps: Rep[], opts: ResultOptions): void {
  const view = el('section', 'sm-page sm-result');
  const content = el('div', 'sm-finish');
  const intro = el('div', 'sm-celebrate');
  const stats = el('dl', 'sm-stats');
  stats.append(stat('star', 'Score', state.score), stat('fire', 'Best streak', bestStreak(spec, reps)), stat('reps', 'Reps', reps.length));
  intro.append(art(trophy, 'sm-trophy'), el('h1', '', 'Game complete!'), el('p', 'sm-subtitle', spec.title), stats);
  const actions = el('div', 'sm-actions');
  const again = el('button', 'sm-primary', 'Play again');
  const other = el('button', 'sm-secondary', 'New goal');
  again.type = other.type = 'button';
  again.prepend(icon('repeat'));
  again.onclick = () => opts.onAgain();
  other.onclick = () => opts.onNew();
  actions.append(again, other);
  content.append(intro, summary(spec, reps), actions);
  view.append(brand(opts.saved), content);
  mount(host, view);
}
