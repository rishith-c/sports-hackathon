import { isJump, type GameSpec, type GameState, type Rep } from '../contract';
import { feel } from '../feel';
import { currentLesson, starsFor, type Earned, type Lesson, type Progress } from '../learn';
import { rewards } from '../screens/learning';
import { assess, bestJump, detailMetrics, formatMetric, jumpCm, measurements, metricName } from '../screens/stats';
import { studyOfFault } from '../../server/know/find';
import { because, button, drawing, drop, el, mount, outline, partsSeen, type Why } from './game';
import { arrive, burst, count, still } from './motion';

/** The path this lesson is on, and the progress after this game. */
export type OnPath = { lessons: Lesson[]; progress: Progress; id: string };
export type ResultOptions = {
  saved?: boolean;
  earned?: Earned;
  path?: OnPath;
  /** Nothing was seen in the whole game, and why. `picture` is the last PoseFrame.picture. */
  nothing?: Why | null;
  picture?: ArrayLike<number> | null;
  /** The player asked for a made-up jump. It wins nothing. */
  madeUp?: boolean;
  onContinue?(): void;
  /** Straight on, also without a star. */
  onNext?(): void;
  onSitting?(): void;
  onAgain(): void;
  onNew(): void;
};

/** A small star: black when it was won, a line when not. */
function star(won: boolean) {
  const edge = Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5 - Math.PI / 2, r = i % 2 ? 20 : 45;
    return `${(50 + r * Math.cos(a)).toFixed(1)} ${(53 + r * Math.sin(a)).toFixed(1)}`;
  }).join('L');
  return drawing('0 0 100 100', `<path d="M${edge}Z" fill="${won ? 'var(--text)' : 'none'}" stroke="${won ? 'var(--text)' : 'var(--faint)'}" stroke-width="7" stroke-linejoin="round"/>`, won ? 'won' : '');
}

/** The cue that was needed most, and what was measured the last time it was. Null when nothing was missed. */
export function oneFix(spec: GameSpec, reps: Rep[]) {
  const missed = new Map<string, number[]>();
  reps.forEach((rep, i) => { const { cue } = assess(spec.rules, rep); if (cue) missed.set(cue, [...missed.get(cue) ?? [], i]); });
  const [cue, at] = [...missed].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (!cue || !at) return null;
  const { metric } = spec.rules.find((r) => r.cue === cue)!, last = at[at.length - 1], goal = measurements(spec, []).find((m) => m.metric === metric);
  return { cue, metric, seen: goal ? `${isJump(spec.exercise) ? 'Jump' : 'Rep'} ${last + 1}: ${goal.name.toLowerCase()} ${formatMetric(metric, reps[last][metric])}. Aim for ${goal.target}.` : '' };
}

/** Where this game leaves the player on the path: at its end, or still in need of a first star. */
function onPath({ lessons, progress, id }: OnPath, stars: number) {
  const now = currentLesson(progress, lessons), more = lessons.some((l) => !l.optional && l.id !== id && !starsFor(progress, l.id));
  return {
    finished: !now && stars > 0 ? `Path finished · ${lessons.reduce((sum, l) => sum + starsFor(progress, l.id), 0)} of ${lessons.length * 3} stars` : '',
    need: now?.id === id ? `One star ${more ? 'opens the next lesson' : 'finishes the path'}.` : '',
  };
}

/** The words of the result, with no page around them. */
export function resultView(spec: GameSpec, state: GameState, reps: Rep[], earned?: Earned, path?: OnPath) {
  const won = rewards(spec, reps, earned), jump = isJump(spec.exercise), best = bestJump(spec.exercise, reps);
  // Only the jumps that were measured can be compared.
  const { title } = spec, seen = reps.filter((r) => jumpCm(spec.exercise, r) !== null).length;
  const big = !won.measured && best === null ? { name: title, value: 'Nothing measured', unit: '' }
    : !jump ? { name: `${title}, good form`, value: String(won.quality), unit: '%' }
    : best === null ? { name: title, value: spec.exercise === 'broadjump' ? 'No distance' : 'No height', unit: '' } : { name: seen > 1 ? `${title}, best of ${seen}` : title, value: String(Math.round(best)), unit: 'cm' };
  // A zero says nothing, so it is left out.
  const facts = !won.measured ? [] : won.xp ? [[`+${won.xp}`, 'XP']] : won.xp === null && state.score ? [[String(state.score), 'points']] : [];
  if (won.measured && jump && won.quality) facts.push([`${won.quality}%`, 'good form']);
  if (won.measured && earned) facts.push([String(earned.streak), 'day streak']);
  const news = [
    earned?.unlocked && (won.unlocked ? `${won.unlocked.title} is open` : 'The next lesson is open'),
    earned?.leveledUp && `You reached level ${earned.level}`, earned?.dailyGoalReached && 'Daily goal reached',
  ].filter((x): x is string => !!x);
  const { finished, need } = path && won.measured ? onPath(path, won.stars) : { finished: '', need: '' };
  return { big, stars: won.stars, measured: won.measured, facts, news, finished, need, fix: oneFix(spec, reps) };
}

function table(name: string, head: string[], rows: string[][]) {
  const t = el('table');
  t.setAttribute('aria-label', name);
  for (const [i, row] of [head, ...rows].entries()) {
    const tr = (i ? t.tBodies[0] ?? t.createTBody() : t.createTHead()).insertRow();
    for (const [k, text] of row.entries()) {
      const cell = el(i && k ? 'td' : 'th', '', text);
      if (cell instanceof HTMLTableCellElement && cell.tagName === 'TH') cell.scope = i ? 'row' : 'col';
      tr.append(cell);
    }
  }
  return t;
}

function details(spec: GameSpec, reps: Rep[]) {
  const box = el('details', 'sp-table'), each = isJump(spec.exercise) ? 'Jump' : 'Rep', metrics = detailMetrics(spec, reps);
  const scroll = el('div', '', table('Measurements for each rep', [each, ...metrics.map((m) => metricName(m, spec.exercise))],
    reps.map((rep, i) => [String(i + 1), ...metrics.map((m) => formatMetric(m, rep[m]))])));
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', 'Rep details');
  box.append(el('summary', '', 'Measurements'), table('Measurements', ['Measurement', 'Average', 'Target'],
    measurements(spec, reps).map((m) => [m.missed && m.missed < reps.length ? `${m.name}, ${m.missed} not seen` : m.name, m.average, m.target])), scroll);
  box.ontoggle = () => {
    if (!box.open) return;
    arrive([...box.children].slice(1));
    box.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
  };
  return box;
}

const NOTHING: Record<Why, string> = {
  feet: 'Your feet were outside the picture. Put the laptop 3 metres away, side on.',
  nobody: 'Nobody was in the picture. Stand 3 metres from the laptop, side on.',
  camera: 'The camera was off. Allow it in the address bar.',
};

/** A page that helps, for a game that has no score: nothing was seen, or the jump was made up. */
function noScore(host: HTMLElement, spec: GameSpec, opts: ResultOptions) {
  const { nothing, madeUp } = opts, jump = isJump(spec.exercise), caption = el('div', 'sp-foot'), actions = el('div', 'sp-ways');
  if (nothing && !madeUp) {
    const body = outline();
    body.draw(partsSeen(nothing, opts.picture));
    caption.append(body.svg, el('h1', '', `I could not see ${jump ? 'your jump' : 'you'}`), el('p', 'sp-lead', NOTHING[nothing]));
    actions.append(button('Try again', 'so-go sm-primary', opts.onAgain));
    if (opts.onSitting) actions.append(button('Box instead, sitting is fine', 'sp-plain', opts.onSitting));
    if (opts.onNext) actions.append(button('Next lesson', 'sp-plain', opts.onNext));
  } else {
    caption.append(el('h1', '', jump ? 'Made-up jump' : 'Made-up try'), el('p', 'sp-lead', 'This was not you, so it wins no stars.'));
    if (opts.onNext) actions.append(button('Next lesson', 'so-go sm-primary', opts.onNext));
    actions.append(button('Try it yourself', opts.onNext ? 'sp-plain' : 'so-go sm-primary', opts.onAgain));
  }
  caption.append(actions);
  mount(host, el('section', 'so sp-page sp-result', caption));
}

/** The number stands in the world beside the jump. Under the athlete: one line of advice, and the way on. */
export function resultScreen(host: HTMLElement, spec: GameSpec, state: GameState, reps: Rep[], opts: ResultOptions): void {
  if (opts.nothing || opts.madeUp) return noScore(host, spec, opts);
  const v = resultView(spec, state, reps, opts.earned, opts.path), { fix } = v;
  const value = el('div', '', el('strong', '', v.big.value), el('small', '', v.big.unit));
  const won = Array.from({ length: v.stars }, () => star(true)), row = el('div', 'sp-stars', ...[0, 1, 2].map((i) => el('span', '', star(false), ...won.slice(i, i + 1))));
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', `${v.stars} of 3 stars`);
  const best = el('div', 'sp-best', el('h1', /[a-z]/i.test(v.big.value) ? 'sp-words' : '', el('span', '', `${v.big.name}${opts.saved ? ' · Saved game' : ''}`), value));
  if (v.measured) best.append(row);

  const caption = el('div', 'sp-foot'), actions = el('div', 'sp-ways'), study = fix && studyOfFault(spec.exercise, fix.metric);
  caption.append(el('h2', '', v.finished || (!v.measured ? 'Stand side on, with your whole body in view' : fix ? fix.cue : 'Nothing to fix this time')));
  if (fix) caption.append(el('p', 'sp-lead', v.finished ? `Next time: ${fix.cue}` : fix.seen));
  const again = (main: boolean) => button('Again', main ? 'so-go sm-primary' : 'sp-plain', opts.onAgain), goal = (main: boolean) => button('New goal', main ? 'so-go sm-primary' : 'sp-plain', opts.onNew);
  // After the last lesson there is nothing to go on to but a new goal.
  if (v.finished && !opts.onContinue) actions.append(goal(true), again(false));
  else if (opts.onNext) actions.append(button('Next lesson', 'so-go sm-primary', opts.onNext), again(false));
  else if (opts.onContinue) actions.append(button('Continue', 'so-go sm-primary', opts.onContinue), again(false));
  else actions.append(again(true), goal(false));
  caption.append(actions);
  const facts = v.facts.map(([n, name]) => el('span', '', el('b', '', n), ` ${name}`));
  // Without a way on, it says what opens one.
  const more = [...v.news, opts.onNext ? '' : v.need].filter(Boolean).map((text) => el('span', '', text));
  if (facts.length || more.length) caption.append(el('p', 'sp-facts', ...facts, ...more));
  if (study) caption.append(because(study));
  const page = el('section', 'so sp-page sp-result', best, caption);
  if (reps.length) page.append(details(spec, reps));
  mount(host, page);
  // XP and form count up to what was won.
  page.querySelectorAll<HTMLElement>('.sp-facts b').forEach((b) => {
    const [, plus, n, unit] = /^(\+?)(\d+)(%?)$/.exec(b.textContent) ?? [];
    if (plus || unit) count(b, 0, Number(n), (k) => `${plus}${k}${unit}`);
  });
  if (still()) return;

  // The best jump lands first, then each star drops into its seat with its own recorded hit.
  drop(value, 120);
  const FIRST = 900, NEXT = 380;
  // Not over the next page, when the player goes on before the last star.
  const spark = (at: Element, kind: 'star' | 'path', ms: number) => setTimeout(() => { if (page.isConnected) burst(at, kind); }, ms);
  if (v.finished) spark(row, 'path', FIRST + won.length * NEXT + 200);
  won.forEach((s, i) => {
    const at = FIRST + i * NEXT;
    s.animate([
      { transform: 'translateY(-60%) scale(2.2)', opacity: 0, easing: 'cubic-bezier(.5, 0, .9, .6)' },
      { transform: 'none', opacity: 1, offset: 0.36, easing: 'ease-out' }, { transform: 'scale(1.12, .9)', offset: 0.5, easing: 'ease-in-out' }, { transform: 'none' },
    ], { duration: 560, delay: at, fill: 'backwards' });
    spark(row.children[i], 'star', at + 200);
    feel.star((i + 1) as 1 | 2 | 3, performance.now() + at + 200);
  });
}
