import { isHit, isJump, type Exercise, type GameSpec, type GameState, type JumpClip, type Rep } from '../contract';
import type { FootCue, FootJump, Reading } from '../air/foot';
import type { RepVerdict } from '../coach';
import { isPushup } from '../moves';
import { jumpFeedback } from '../app/jump-feedback';
import './result-detail.css';
import { feel } from '../feel';
import { currentLesson, starsFor, type Earned, type Lesson, type Progress } from '../learn';
import type { LoopState, Verdict } from '../loop';
import type { PathLesson } from '../goal';
import { rewards } from '../screens/learning';
import { assess, bestJump, detailMetrics, formatMetric, jumpCm, measurements, metricName } from '../screens/stats';
import { button, counts, drawing, drop, el, mount, outline, partsSeen, type Why } from './game';
import { steps } from './lesson';
import { arrive, burst, count, still } from './motion';

/** The path this lesson is on, and the progress after this game. */
export type OnPath = { lessons: Lesson[]; progress: Progress; id: string };
export type ResultOptions = {
  /** For `nothing`: the words of Astra, which looked at the pictures. */
  astra?: AstraSays | null;
  saved?: boolean;
  lastJump?: JumpClip | null;
  earned?: Earned;
  path?: OnPath;
  /** Nothing was seen in the whole game, and why. `picture` is the last PoseFrame.picture. */
  nothing?: Why | null;
  picture?: ArrayLike<number> | null;
  /** The player asked for a made-up jump. It wins nothing. */
  madeUp?: boolean;
  /** Clean or not, as Astra saw it. Null or undefined where our own judgement stays. */
  clean?(r: Rep): boolean | null | undefined;
  /** Matched by the original rep number, even after a false detection is removed. */
  verdict?(rep: Rep): RepVerdict | undefined;
  /** What Astra took out of the count, in one line. */
  out?: string | null;
  /** The page is built again for her answer, so nothing lands a second time. */
  calm?: boolean;
  onContinue?(): void;
  /** The next lesson of the plan and why it is the next one. Without it the path says which one comes. */
  next?: { lesson: Lesson; because: string } | null;
  /** What the AirPod on the foot felt: play.foot and play.footCue. Used when the camera measured none of the jumps. */
  foot?: Felt | null;
  /** Straight on, also without a star. */
  onNext?(): void;
  onAgain(): void;
  onNew(): void;
};

export interface Felt { jumps: FootJump[]; cue: FootCue | null }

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
  const most = (key: 'cue' | 'next') => {
    const missed = new Map<string, number[]>();
    reps.forEach((rep, i) => { const cue = assess(spec.rules, rep)[key]; if (cue) missed.set(cue, [...missed.get(cue) ?? [], i]); });
    return [...missed].sort((a, b) => b[1].length - a[1].length)[0];
  };
  const [cue, at] = most('cue') ?? most('next') ?? [];
  if (!cue || !at) return null;
  const { metric } = spec.rules.find((r) => r.cue === cue)!, last = at[at.length - 1], goal = measurements(spec, []).find((m) => m.metric === metric);
  const threshold = spec.rules.find(r => r.metric === 'downMs' && r.cue === cue && r.is === 'atLeast');
  if (metric === 'downMs' && threshold && !isJump(spec.exercise)) {
    const target = formatMetric('downMs', threshold.value);
    return { cue: threshold.value <= 1000 ? 'Count one full second as you lower.' : `Take ${target} to lower, then rise.`, metric,
      seen: `On rep ${last + 1}, you lowered in ${formatMetric(metric, reps[last].downMs)}. Aim for at least ${target}.` };
  }
  return { cue, metric, seen: goal ? `${counts(spec)[0]} ${(last + 1) * counts(spec)[1]}: ${goal.name.toLowerCase()} ${formatMetric(metric, reps[last][metric])}. Aim for ${goal.target}.` : '' };
}

/** Where this game leaves the player on the path: at its end, or still in need of a first star. */
function onPath({ lessons, progress, id }: OnPath, stars: number) {
  const now = currentLesson(progress, lessons), more = lessons.some((l) => !l.optional && l.id !== id && !starsFor(progress, l.id));
  return {
    finished: !now && stars > 0 ? `Path finished · ${lessons.reduce((sum, l) => sum + starsFor(progress, l.id), 0)} of ${lessons.length * 3} stars` : '',
    need: now?.id === id ? `One star ${more ? 'opens the next lesson' : 'finishes the path'}.` : '',
  };
}

/** Only the AirPod in the hand was there: it knows how fast the hand turned, and nothing about the arm. */
const handOnly = (spec: GameSpec, reps: Rep[]) => isHit(spec.exercise) && reps.length > 0 && reps.every((r) => r.seenBy === 'airpods' && r.elbowAngle == null && r.handSpeed != null);

/** The words of the result, with no page around them. */
export function resultView(spec: GameSpec, state: GameState, reps: Rep[], earned?: Earned, path?: OnPath, foot?: Felt | null, judged?: ResultOptions['clean']) {
  const won = rewards(spec, reps, earned), jump = isJump(spec.exercise), best = bestJump(spec.exercise, reps);
  // Only the jumps that were measured can be compared.
  const { title } = spec, seen = reps.filter((r) => jumpCm(spec.exercise, r) !== null).length;
  // Every real repetition counts, and each is clean or not.
  const [name, each] = counts(spec), hand = handOnly(spec, reps), clean = reps.filter((r) => judged?.(r) ?? assess(spec.rules, r).outcome === 'good').length;
  // Only the AirPod on the foot was there: a distance with its error, and nothing about the form. So no form is praised.
  const felt = spec.exercise === 'broadjump' && reps.length > 0 && reps.every((r) => r.seenBy === 'airpods'), cue = felt && foot?.cue;
  // A game that only asks for a jump has no form to judge. What was measured still counts.
  const free = best !== null && !spec.rules.some((r) => r.is === 'atMost' || r.value > 1), measured = won.measured || free;
  const off = foot?.jumps.find((j) => j.distanceCm && j.distanceCm.value === best)?.distanceCm?.off;
  const fix = cue ? { cue: cue.say.replace(/\.$/, ''), seen: `${cue.seen}. Aim: ${cue.target[0].toLowerCase()}${cue.target.slice(1)}.${cue.study ? '' : ' That is our own rule of thumb.'}` } : felt ? null : oneFix(spec, reps);
  const big = hand ? { name: `${title}, hand speed`, value: String(Math.round(Math.max(...reps.map((r) => r.handSpeed!)))), unit: '°/s' }
    : !won.measured && best === null ? { name: title, value: 'Nothing measured', unit: '' }
    : !jump ? { name: title, value: String(reps.length * each), unit: `${name === 'Second' ? 'seconds' : 'done'}, ${clean * each} clean` }
    : best === null ? { name: title, value: spec.exercise === 'broadjump' ? 'No distance' : 'No height', unit: '' } : { name: felt ? `${seen > 1 ? `Best of ${seen}` : title}, ${off ? `give or take ${Math.round(off)} cm` : 'about'}` : seen > 1 ? `${title}, best of ${seen}` : title, value: String(Math.round(best)), unit: 'cm' };
  // A zero says nothing, so it is left out.
  const facts = !measured ? [] : won.xp ? [[`+${won.xp}`, 'XP']] : won.xp === null && state.score && !felt ? [[String(state.score), 'points']] : [];
  if (won.measured && jump && !felt && clean) facts.push([`${clean} of ${reps.length}`, 'clean']);
  if (measured && earned) facts.push([String(earned.streak), 'day streak']);
  const news = [
    earned?.unlocked && (won.unlocked ? `${won.unlocked.title} is open` : 'The next lesson is open'),
    earned?.leveledUp && `You reached level ${earned.level}`, earned?.dailyGoalReached && 'Daily goal reached',
  ].filter((x): x is string => !!x);
  const { finished, need } = path && won.measured ? onPath(path, won.stars) : { finished: '', need: '' };
  return { big, stars: won.stars, measured, free, facts, news, finished, need, hand, felt, fix };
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

type Judgement = Pick<ResultOptions, 'verdict' | 'clean'>;

function decision(rep: Rep, opts: Judgement) {
  const v = opts.verdict?.(rep), review = v?.n === rep.n ? v : undefined;
  return { review, clean: review?.clean ?? opts.clean?.(rep) };
}

/** The same verdict as the set total, plus what was visible for this particular rep. */
export function pushupReview(spec: GameSpec, rep: Rep, opts: Judgement = {}) {
  const { review, clean } = decision(rep, opts), local = assess(spec.rules, rep);
  const status = review?.real === false ? 'Not counted' : clean == null && local.outcome === 'unseen' ? 'Not seen'
    : (clean ?? local.outcome === 'good') ? 'Clean' : 'Try again';
  const reason = review?.reason?.trim();
  if (reason) return [status, `Astra · ${reason}`];
  if (status === 'Not counted') return [status, 'Astra did not see a full attempt.'];
  if (status === 'Not seen') return [status, 'Keep both shoulders and elbows in view.'];
  if (clean !== true && rep.flaw) {
    const action = rep.flaw.includes('arm did') ? 'Push through both hands.' : rep.flaw.includes('at the top') ? 'Finish with straight arms.' : 'Lower your chest farther.';
    return [status, `${rep.flaw}. ${action}`];
  }
  if (clean !== true && local.cue) return [status, local.cue];
  if (clean === false) return [status, local.next ?? 'No reason was given.'];
  if (local.next) return [status, `Next time · ${local.next}`];
  if (local.outcome === 'retry' || !local.seen) return [status, review?.clean ? 'Astra marked this clean.' : 'No visible fault.'];
  const strengths = spec.rules.filter(r => Number.isFinite(rep[r.metric])).map(r =>
    r.metric === 'lowAngle' ? 'Depth' : r.metric === 'lineOff' ? 'Hip alignment' : r.metric === 'downMs' ? 'Lowering pace' : metricName(r.metric, spec.exercise));
  return [status, `${[...new Set(strengths)].join(' · ')} on target`];
}

function details(spec: GameSpec, reps: Rep[], opts: Judgement, foot?: FootJump[]) {
  const box = el('details', 'sp-table'), [name, each] = counts(spec), metrics = detailMetrics(spec, reps);
  const about = (r: Reading | null, unit: string) => (r ? `${Math.round(r.value)} ± ${Math.round(r.off)}${unit}` : 'Not felt');
  const sheet = el('div'), move = (spec as PathLesson['spec']).move;
  const pushup = move ? isPushup(move) : spec.exercise === 'pushup';
  if (foot) {
    sheet.append(table('Measurements for each jump', ['Jump', 'Distance', 'Time in the air', 'Toes up at the landing', 'Step after the landing'],
      foot.map((j, i) => [String(i + 1), about(j.distanceCm, ' cm'), about(j.airMs, ' ms'), about(j.toesUp, '°'), j.clean === null ? 'Not felt' : j.clean ? 'No' : 'Yes'])));
  } else {
    const averages = table('Measurements', ['Measurement', 'Average', 'Target'],
      measurements(spec, reps).map((m) => [m.missed && m.missed < reps.length ? `${m.name}, ${m.missed} not seen` : m.name, m.average, m.target]));
    const byRep = table(pushup ? 'Push-up feedback' : 'Measurements for each rep',
      [name, ...(pushup ? ['Form', 'What happened'] : []), ...metrics.map(m => metricName(m, spec.exercise))],
      reps.map((rep, i) => [String((i + 1) * each), ...(pushup ? pushupReview(spec, rep, opts) : []), ...metrics.map(m => formatMetric(m, rep[m]))]));
    if (pushup) { box.classList.add('sp-rep-review'); sheet.append(byRep, averages); }
    else sheet.append(averages, byRep);
  }
  sheet.tabIndex = 0;
  sheet.setAttribute('role', 'region');
  sheet.setAttribute('aria-label', 'Rep details');
  box.append(el('summary', '', pushup ? 'Review each rep' : 'Measurements'), sheet);
  box.ontoggle = () => { if (box.open) arrive([sheet]); };
  return box;
}

const NOTHING: Record<Why, string> = {
  feet: 'Your feet were outside the picture. Put the laptop 3 metres away.',
  arms: 'Your arms were outside the picture. Close the screen a little, or move back.',
  nobody: 'Nobody was in the picture. Stand 3 metres from the laptop.',
  camera: 'The camera gave no picture. Check it, then try again.',
};

/** The one next step: the next lesson and why, or this one again and what changes. */
export function nextStep(title: string, v: Pick<ReturnType<typeof resultView>, 'stars' | 'measured' | 'finished' | 'fix'> & { free?: boolean }, next?: { lesson: Lesson; because: string } | null, pass?: string) {
  if (v.finished) return { title: v.finished, line: '', go: 'new' as const };
  // No star can be won in a free game, so it is passed by jumping, unless there is something to try.
  const passed = v.stars > 0 || (!!v.free && !v.fix);
  if (passed && next) return { title: `Next: ${next.lesson.title}`, line: next.because, go: 'next' as const };
  if (passed) return { title: 'Well done', line: '', go: 'next' as const };
  return { title: `Once more: ${title}`, line: !v.measured ? 'Keep your whole body in view.' : v.fix ? `This time: ${v.fix.cue[0].toLowerCase()}${v.fix.cue.slice(1)}.` : pass ? `To pass: ${pass}` : 'One star is all you need.', go: 'again' as const };
}

/** What Astra says after it looked at the pictures: words only, nothing is measured. */
export interface AstraSays { k: string; /** Null for a whole set, and for one that was not counted. */ clip?: unknown; uncounted?: boolean; /** The first line, before the rest is there. */ fix?: string | null; note?: { good: string; fix: string; why: string; drill: string; clear: boolean } | null; text?: string | null }

/** The words when nothing was measured. Astra's take their place when they come. */
export function astraWords(nothing: Why, jump: boolean, astra?: AstraSays | null): { title: string; lines: string[]; by: string } {
  const note = astra?.note;
  if (note) return { title: note.fix, lines: (note.clear ? [`${note.good} ${note.why}`.trim(), note.drill && `To practise: ${note.drill}`] : [note.why]).filter(Boolean), by: 'Astra said this from the pictures. Nothing was measured.' };
  return { title: `I could not see ${jump ? 'your jump' : 'you'}`, lines: [NOTHING[nothing]], by: astra?.k === 'looking' ? `Astra is looking at your ${jump ? 'jump' : 'try'}.` : astra?.text ?? '' };
}
/** The words beside the number, the first one in big. `own`: what we measured, `plain`: what is said when that was good. Nothing is called good while Astra still looks. */
export function coachWords(own: { cue: string; seen: string } | null, plain: string, astra?: AstraSays | null): string[] {
  const note = astra?.note, looks = astra?.k === 'looking' ? `Astra is looking at your ${astra.clip === null && !astra.uncounted ? 'set' : 'last jump'}.` : '';
  if (note) return [note.fix, note.why];
  if (astra?.k === 'fix' && astra.fix) return [astra.fix];
  return [...(own ? [own.cue, own.seen] : plain && !looks ? [plain] : []), looks, (!own && astra?.k === 'no' && astra.text) || ''].filter(Boolean);
}
// Only compare a rep with targets actually seen on that rep. Both ends of a range must pass.
function strength(spec: GameSpec, reps: Rep[]) {
  if (isJump(spec.exercise) || isHit(spec.exercise) || (spec as PathLesson['spec']).move) return '';
  const names = { lowAngle: 'Depth', lineOff: 'Body alignment', downMs: 'Lowering pace' };
  for (const metric of ['lowAngle', 'lineOff', 'downMs'] as const) {
    const limits = spec.rules.filter(r => r.metric === metric);
    if (!limits.length) continue;
    const met = reps.filter(rep => {
      const v = rep[metric];
      return v != null && Number.isFinite(v) && limits.every(r => r.is === 'atLeast' ? v >= r.value : v <= r.value);
    }).length;
    if (met && met >= reps.length / 2) return `${names[metric]} met the target on ${met} of ${reps.length} ${reps.length === 1 ? 'rep' : 'reps'}.`;
  }
  return '';
}

/** The headline is the best. The coaching below it refers to the most recent counted jump. */
export function resultAdvice(spec: GameSpec, reps: Rep[], fix: { cue: string; seen: string } | null, clip?: JumpClip | null) {
  const last = reps.at(-1);
  if (clip && !clip.madeUp && clip.exercise === spec.exercise && last && last.end === clip.rep.end && last.start === clip.rep.start && last.seenBy !== 'airpods') {
    const f = jumpFeedback(clip, spec.rules);
    return { cue: f.cue, seen: `Last jump · ${f.distance}. ${f.why}`, good: f.good && !f.why.includes(f.good.split(' met')[0]) ? f.good : '' };
  }
  const good = strength(spec, reps);
  if (!fix && spec.exercise === 'pushup') {
    const rep = reps.reduce((index, r, i) => r.flaw ? i : index, -1);
    if (rep !== -1) {
      const flaw = reps[rep].flaw!;
      const cue = flaw.includes('arm did') ? 'Press evenly through both hands.' : flaw.includes('at the top') ? 'Finish with both arms straight.' : 'Lower your chest a little farther.';
      return { cue, seen: `Rep ${rep + 1} · ${flaw}.`, good };
    }
  }
  return fix ? { ...fix, good } : good ? { cue: 'Keep that rhythm.', seen: good, good: '' } : null;
}

const says = new WeakMap<HTMLElement, (astra?: AstraSays | null) => void>();
/** Astra answers some seconds after the page came. Only the words change, the buttons stay. Call it as often as you like. */
export const resultAstra = (host: HTMLElement, astra?: AstraSays | null) => says.get(host)?.(astra);

/** A page that helps, for a game that has no score: nothing was seen, or the jump was made up. */
function noScore(host: HTMLElement, exercise: Exercise, opts: Pick<ResultOptions, 'nothing' | 'madeUp' | 'picture' | 'astra' | 'onAgain' | 'onNext'>) {
  const { nothing, madeUp } = opts, jump = isJump(exercise), caption = el('div', 'sp-foot'), actions = el('div', 'sp-ways');
  if (nothing && !madeUp) {
    const body = outline(), words = el('div', 'sp-says');
    let was = '';
    body.draw(partsSeen(nothing, opts.picture));
    words.setAttribute('role', 'status');
    caption.append(body.svg, words);
    const say = (astra?: AstraSays | null) => {
      const { title, lines, by } = astraWords(nothing, jump, astra), now = [title, ...lines, by].join('\n');
      if (now === was) return;
      body.svg.toggleAttribute('hidden', !!astra?.note?.clear);
      words.replaceChildren(el('h1', title.length > 44 ? 'sp-long' : '', title), ...lines.map((line) => el('p', 'sp-lead', line)), el('p', 'sp-note', by));
      if (was) arrive(words.children);
      was = now;
    };
    say(opts.astra);
    says.set(host, say);
    actions.append(button('Try again', 'so-go sm-primary', opts.onAgain));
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
  if (opts.nothing || opts.madeUp) return noScore(host, spec.exercise, opts);
  const v = resultView(spec, state, reps, opts.earned, opts.path, opts.foot, r => decision(r, opts).clean), { fix } = v;
  const advice = resultAdvice(spec, reps, fix, opts.lastJump);
  const value = el('div', '', el('strong', '', v.big.value), el('small', '', v.big.unit));
  const won = Array.from({ length: v.stars }, () => star(true)), row = el('div', 'sp-stars', ...[0, 1, 2].map((i) => el('span', '', star(false), ...won.slice(i, i + 1))));
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', `${v.stars} of 3 stars`);
  const best = el('div', 'sp-best', el('h1', /[a-z]/i.test(v.big.value) ? 'sp-words' : '', el('span', '', `${v.big.name}${opts.saved ? ' · Saved game' : ''}`), value));
  if (v.measured && !v.free) best.append(row);

  // What the coach says stands by the number. Astra's words take the place of ours when they come.
  const coach = el('p', 'sp-coach sp-detail');
  coach.setAttribute('role', 'status');
  const plain = v.hand ? 'With the camera I can see your arm too' : v.felt ? 'With the camera I can see your form too' : v.free ? '' : 'Nothing to fix this time';
  let was = '';
  const say = (astra?: AstraSays | null) => {
    const local = astra?.k === 'no' && (v.measured || advice);
    const words = coachWords(advice, v.measured ? plain : '', local ? null : astra);
    if (advice?.good && !astra?.note && astra?.k !== 'fix') words.push(advice.good);
    if (opts.out) words.push(opts.out);
    if (local) words.push('Measured on this device');
    const now = words.join('\n');
    if (now === was) return;
    coach.replaceChildren(...words.map((text, i) => el(i ? 'span' : 'strong', local && i === words.length - 1 ? 'sp-source' : '', text)));
    if (was) arrive([coach]);
    was = now;
  };
  say(opts.astra);
  says.set(host, say);
  best.append(coach);

  const { path } = opts, on = path && currentLesson(path.progress, path.lessons), lesson: Partial<PathLesson> | undefined = path?.lessons.find((l) => l.id === path.id);
  // Without onNext this was the last lesson for today: then the black button is "Continue".
  const after = !opts.onNext ? null : opts.next ?? (on && on.id !== path.id ? { lesson: on, because: on.teaches } : null);
  const step = nextStep(spec.title, v, after, lesson?.pass), caption = el('div', 'sp-foot', el('h2', '', step.title), el('p', 'sp-lead', step.line)), actions = el('div', 'sp-ways');
  const onNext = opts.onNext ?? opts.onContinue, way = (text: string, main: boolean, click: () => void) => button(text, main ? 'so-go sm-primary' : 'sp-plain', click);
  // One black button. The other ways on are quiet, and there is always one.
  if (step.go === 'next' && onNext) actions.append(way(opts.onNext ? 'Next lesson' : 'Continue', true, onNext), way('Again', false, opts.onAgain));
  else if (step.go === 'new') actions.append(way('New goal', true, opts.onNew), way('Again', false, opts.onAgain));
  else { actions.append(way(step.go === 'again' ? 'Try it again' : 'Again', true, opts.onAgain)); if (onNext) actions.append(way(opts.onNext ? 'Next lesson' : 'Continue', false, onNext)); }
  if (step.go !== 'new') actions.append(way('Home', false, opts.onNew));
  caption.append(actions);
  const facts = v.facts.map(([n, name]) => el('span', '', el('b', '', n), ` ${name}`));
  const more = v.news.filter((text) => step.go !== 'next' || !text.endsWith('is open')).map((text) => el('span', '', text));
  if (facts.length || more.length) caption.append(el('p', 'sp-facts', ...facts, ...more));
  const page = el('section', 'so sp-page sp-result', best, caption);
  if (reps.length) page.append(details(spec, reps, opts, v.felt ? opts.foot?.jumps : undefined));
  mount(host, page);
  // XP and form count up to what was won.
  page.querySelectorAll<HTMLElement>('.sp-facts b').forEach((b) => {
    const [, plus, n, unit] = /^(\+?)(\d+)(%?)$/.exec(b.textContent) ?? [];
    if (plus || unit) count(b, 0, Number(n), (k) => `${plus}${k}${unit}`);
  });
  if (still() || opts.calm) return;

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

/** The words of the two cards in the learning loop. "Better" is only said when loop.ts says so, "same" means too close to call. */
export function loopWords({ exercise, step, thing, before, after, won }: LoopState) {
  if (!thing) return null;
  const high = exercise === 'highjump', aim = `Aim for ${thing.target}° or ${thing.is === 'atLeast' ? 'more' : 'less'}`, cm = before?.cm != null ? `You jumped ${before.cm} cm.` : '';
  if (step === 'weakest') return { name: thing.name, value: String(thing.value), unit: '°', title: thing.met ? 'All good. This is the closest to its limit' : 'This is what holds you back', line: [cm, `${aim}.`].filter(Boolean).join(' '), go: 'Train this' };
  const say = (v: Verdict | null | undefined, better: string, worse: string) => (v === 'better' ? better : v === 'worse' ? worse : v === 'same' ? 'Too close to call' : 'Only one of the two was measured');
  const far = after?.cm != null, was = far ? before?.cm : before?.value, now = far ? after.cm : after?.value;
  const trained = before?.value != null && after?.value != null ? `${thing.name}: ${before.value}° before, ${after.value}° now. ${say(won?.thing, 'Better', 'Worse')}.` : `${thing.name}: not measured both times.`;
  return {
    name: `${far ? (high ? 'Your jump, height' : 'Your jump') : thing.name}${was != null ? `, ${was}${far ? ' cm' : '°'} before` : ''}`, value: String(now ?? ''), unit: far ? 'cm' : '°',
    // The best of two jumps against the best of two. It does not say that the drill did it.
    title: far ? say(won?.cm, `${Math.abs(after.cm! - (before?.cm ?? 0))} cm ${high ? 'higher' : 'further'} than your first two`, `${Math.abs(after.cm! - (before?.cm ?? 0))} cm less than your first two`) : say(won?.thing, 'Better than before', 'Worse than before'),
    line: far ? trained : `${aim}.`, go: 'Go on',
  };
}

/** Two cards of the learning loop: what to train, and before against after. */
export function loopScreen(host: HTMLElement, state: LoopState, opts: { onGo(): void; onStop(): void; onNext?(): void; picture?: ArrayLike<number> | null }): void {
  const v = loopWords(state);
  says.delete(host);
  if (state.nothing || !v) return noScore(host, state.exercise, { ...opts, nothing: state.nothing ?? 'nobody', onAgain: opts.onGo });
  const value = el('div', '', el('strong', '', v.unit === '°' ? `${v.value}°` : v.value), el('small', '', v.unit === '°' ? '' : v.unit));
  const caption = el('div', 'sp-foot', el('h2', '', v.title), el('p', 'sp-lead', v.line), ...(state.step === 'weakest' ? [steps(state.thing!.how)] : []),
    el('div', 'sp-ways', button(v.go, 'so-go sm-primary', opts.onGo), button('Stop here', 'sp-plain', opts.onStop)));
  mount(host, el('section', 'so sp-page sp-result', el('div', 'sp-best', el('h1', '', el('span', '', v.name), value)), caption));
  drop(value, 120);
}
