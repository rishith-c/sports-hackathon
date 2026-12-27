import { climb, type Course, type Mark } from '../course';
import { dayOf, levelOf, type Lesson, type Progress, starsFor, statusOf } from '../learn';
import './tokens.css';
import './progress.css';

export type Kind = Mark['exercise'];
export interface ProgressState { course: Course; progress: Progress; /** The path the player is on. */ lessons: Lesson[]; now: Date; /** The jumps are made up. */ practice: boolean }
export interface ProgressOn { history?: HTMLElement; onPractise(lessonId: string): void; onJump(kind: Kind): void; /** Opens the film study. Without it there is no button for it. */ onStudy?(): void }

// ---- What the page says and where everything stands. No page is needed for this part, so tests can read it.

const NAME: Record<Kind, string> = { broadjump: 'broad jump', highjump: 'high jump' }, MORE: Record<Kind, string> = { broadjump: 'further', highjump: 'higher' };
const date = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
const after = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export function dayName(day: string, now: Date): string {
  return day === dayOf(now) ? 'Today' : day === dayOf(after(now, -1)) ? 'Yesterday' : date(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
/** 198 cm ± 10, or without the error when it was not measured. */
const size = (m: Pick<Mark, 'cm' | 'error'>) => `${m.cm} cm${m.error === null ? '' : ` ± ${Math.ceil(m.error)}`}`;

export interface JumpWords { marks: Mark[]; first: Mark | null; best: Mark | null; to: number | null; reached: boolean; /** The best jump beats the first by more than both measurements can be wrong. */ better: boolean; title: string; text: string; goal: string; left: string }
export function jumpWords(course: Course, kind: Kind): JumpWords {
  const marks = course.marks.filter((m) => m.exercise === kind), c = climb(course, kind);
  if (!c) return { marks, first: null, best: null, to: null, reached: false, better: false, title: `Your first ${NAME[kind]} starts the line`, text: 'Jump once in front of the camera. Every jump after it lands here, in centimetres, next to the one before.', goal: '', left: '' };
  const first = marks[0], best = marks.find((m) => m.cm === c.best)!, gain = best.cm - first.cm;
  // Both jumps were measured, so both can be wrong. Not known is not the same as zero.
  const off = first.error === null || best.error === null ? null : Math.ceil(Math.hypot(first.error, best.error)), better = off !== null && gain > off;
  const title = marks.length === 1 ? `You start at ${first.cm} cm` : better ? `You jump ${gain} cm ${MORE[kind]}` : `Your best is ${best.cm} cm`;
  const text = marks.length === 1 ? `${first.error === null ? 'How exact that is, the camera could not tell.' : `The camera can be ${Math.ceil(first.error)} cm off.`} Jump again to see where you go from here.`
    : better ? `From ${first.cm} to ${best.cm} cm in ${marks.length} jumps. That is more than the ${off} cm the two measurements can be off together.`
    : gain === 0 ? `None of your ${marks.length} jumps went past the first one yet.`
    : off === null ? `${gain} cm past your first jump. How exact it is was not measured, so it does not count as better yet.`
    : `${gain} cm past your first jump. The two measurements can be ${off} cm off, so it is too close to call.`;
  return { marks, first, best, to: c.to, reached: c.reached, better, title, text, goal: `${c.own ? 'Your goal' : 'Next mark'}, ${c.to} cm`, left: c.reached ? 'Goal reached' : `${c.to - best.cm} cm to go` };
}

export interface Chart {
  left: number; right: number; top: number; bottom: number;
  dots: { x: number; y: number; r: number; /** Error bar, null when the error is not known. */ up: number | null; down: number | null; is: 'best' | 'step' | '' }[];
  /** The best so far, as an SVG path of steps. */
  line: string; bestY: number; goalY: number;
  /** Baselines for the separate label column to the right of the graph. */
  labels: { x: number; left: number; note: number; best: number };
  ticks: { y: number; text: string }[]; days: { x: number; text: string }[];
}
/** Room on the right for the best, the goal and what is left. */
const SIDE = 236, SLOTS = 8;
export function chart(marks: Mark[], to: number, w: number, h: number, now: Date): Chart {
  const left = 66, right = Math.max(left + 60, w - SIDE), top = 6, bottom = h - 34, n = marks.length, best = Math.max(...marks.map((m) => m.cm));
  // All jumps with their errors, and the goal. Above and below stays room for the words at the two lines.
  let lo = Math.min(to, ...marks.map((m) => m.cm - (m.error ?? 0))), hi = Math.max(to, ...marks.map((m) => m.cm + (m.error ?? 0)));
  if (hi - lo < 10) { lo -= (10 - hi + lo) / 2; hi = lo + 10; }
  const roof = Math.min(74, h * 0.2), floor = 34, upper = Math.max(to, best), lower = Math.min(to, best);
  let per = (bottom - top) / (hi - lo);
  // Words need their room only where their own line stands, so a long error bar may use it too.
  for (let i = 0; i < 6; i++) {
    const needUp = roof / per - (hi - upper), needDown = floor / per - (lower - lo);
    if (needUp > 0) hi += needUp; if (needDown > 0) lo -= needDown;
    per = (bottom - top) / (hi - lo);
  }
  const y = (cm: number) => Math.min(bottom, Math.max(top, bottom - (cm - lo) * per)), each = (right - left) / Math.max(n, SLOTS), x = (i: number) => left + (i + 0.5) * each;
  const r = n <= 40 ? 6 : n <= 120 ? 4 : 3;
  let high = -Infinity, line = '', found = false;
  const dots = marks.map((m, i): Chart['dots'][number] => {
    const step = m.cm > high, top1 = m.cm === best && !found;
    if (step) { line += line ? `H${x(i).toFixed(1)}V${y(m.cm).toFixed(1)}` : `M${x(i).toFixed(1)} ${y(m.cm).toFixed(1)}`; high = m.cm; }
    if (top1) found = true;
    return { x: x(i), y: y(m.cm), r: top1 ? r + 3 : r, up: m.error === null ? null : y(m.cm + m.error), down: m.error === null ? null : y(m.cm - m.error), is: top1 ? 'best' : step ? 'step' : '' };
  });
  line += `H${right}`;
  const step = [1, 2, 5, 10, 20, 50, 100, 200].find((s) => (hi - lo) / s <= 6) ?? 500, ticks: Chart['ticks'] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) if (v >= 0) ticks.push({ y: y(v), text: String(v) });
  // From the last day back, so today is always named.
  const days: Chart['days'] = [];
  for (let i = n - 1; i >= 0; i--) if (!i || marks[i - 1].day !== marks[i].day) if (!days.length || days[0].x - x(i) > 78) days.unshift({ x: x(i), text: dayName(marks[i].day, now) });
  // Near the goal, both lines can share a pixel. Keep the two label groups apart.
  const bestY = y(best), goalY = y(to), goalOver = goalY <= bestY;
  const gapText = goalOver ? Math.max(36, goalY - 28) : Math.min(h - 34, goalY + 34);
  const labels = { x: right + 18, left: gapText, note: gapText + 24,
    best: goalOver ? Math.max(gapText + 54, bestY + 20) : Math.min(gapText - 44, bestY - 10) };
  return { left, right, top, bottom, dots, line, bestY, goalY, labels, ticks, days };
}

/** Monday to Sunday of this week. Nothing keeps a list of days, so they come from the streak, the jumps and the lessons. */
export function weekDays({ course, progress, now }: Pick<ProgressState, 'course' | 'progress' | 'now'>): { letter: string; name: string; is: 'done' | 'today' | 'missed' | 'ahead' }[] {
  const done = new Set([...course.marks.map((m) => m.day), ...Object.values(progress.lessons).map((l) => l.lastDay)]), today = dayOf(now), monday = after(now, -((now.getDay() + 6) % 7));
  if (progress.lastDay) for (let i = 0; i < Math.min(progress.streak, 14); i++) done.add(dayOf(after(date(progress.lastDay), -i)));
  return Array.from({ length: 7 }, (_, i) => {
    const d = after(monday, i), day = dayOf(d), name = d.toLocaleDateString('en-US', { weekday: 'long' });
    return { letter: name[0], name, is: day > today ? 'ahead' : done.has(day) ? 'done' : day === today ? 'today' : 'missed' };
  });
}

/** The tried skill with the fewest stars. If all of those have three, the next one that is open. Null when nothing is left. */
export function weakest(progress: Progress, lessons: Lesson[]): { lesson: Lesson; stars: number; text: string } | null {
  const open = lessons.filter((l) => statusOf(progress, l.id, lessons) !== 'locked').map((lesson) => ({ lesson, stars: starsFor(progress, lesson.id) as number }));
  const tried = open.filter((s) => s.stars > 0 && s.stars < 3).sort((a, b) => a.stars - b.stars)[0], next = open.find((s) => !s.stars && !s.lesson.optional) ?? open.find((s) => !s.stars);
  return tried ? { ...tried, text: 'Your skill with the fewest stars' } : next ? { ...next, text: open.some((s) => s.stars) ? 'Three stars in the rest. This one is new' : 'Your first skill, no stars yet' } : null;
}

// ---- The page itself.

const STAR = 'm12 1.800 3 6.500 7.100.8-5.300 4.800 1.500 7-6.300-3.600-6.300 3.600 1.500-7L1.900 9.100l7.100-.8 3-6.500Z';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
function svg(tag: string, at: Record<string, string | number>, ...inside: (Node | string)[]): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(at)) e.setAttribute(k, typeof v === 'number' ? String(Math.round(v * 10) / 10) : v);
  e.append(...inside); return e;
}
const press = (cls: string, click: () => void, ...inside: (Node | string)[]) => { const b = el('button', cls, ...inside); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };

/** Where the player sees that they get better: one drawing of every jump, and under it the week, the level and what to practise. */
export function progressScreen(host: HTMLElement, on: ProgressOn) {
  let state: ProgressState | null = null, picked: Kind | null = null, kind: Kind = 'broadjump', key = '', fresh = true, points: Chart['dots'] = [], shown: Mark[] = [], at = -1;
  const title = el('h1'), text = el('p', 'prog-text'), madeUp = el('p', 'prog-made', 'Practice mode: these jumps are made up.');
  const tabs = (['broadjump', 'highjump'] as const).map((k) => press('', () => { picked = k; fresh = true; key = ''; update(); }, k === 'broadjump' ? 'Broad jump' : 'High jump'));
  const pick = el('div', 'prog-pick', ...tabs); pick.setAttribute('role', 'group'); pick.setAttribute('aria-label', 'Which jump');
  const side = el('div', 'prog-side', pick, ...(on.onStudy ? [press('so-quiet prog-study', () => on.onStudy?.(), 'Study a film')] : []));

  if (on.history) {
    const tools = el('div', 'prog-tools', on.history);
    const study = side.querySelector('.prog-study');
    if (study) tools.append(study);
    side.append(tools);
  }
  const plot = svg('svg', { 'aria-hidden': 'true' }), tip = el('div', 'prog-tip', el('b'), el('span')), rows = el('tbody'), table = el('table', '', rows), fig = el('div', 'prog-fig', plot, tip);
  fig.setAttribute('role', 'img');
  const jump = press('so-go', () => on.onJump(kind)), empty = el('div', 'prog-empty', jump, el('div', '', el('i'), el('i'), el('i'), el('i')));

  const week = el('ol', 'prog-week'), row = el('p'), level = el('h2'), fill = el('i'), xp = el('p');
  const skill = el('h2'), stars = el('span', 'prog-stars'), why = el('p'), practise = press('so-quiet', () => { if (practise.value) on.onPractise(practise.value); }, 'Practice');
  const under = el('footer', 'prog-under',
    el('section', '', el('h2', '', 'This week'), week, row),
    el('section', '', level, el('div', 'prog-bar', fill), xp),
    el('section', 'prog-skill', el('div', '', el('div', 'prog-skill-top', skill, stars), why), practise));
  const view = el('section', 'so prog', el('div', 'prog-in so-glass', el('header', '', el('div', '', title, text, madeUp), side), fig, empty, el('div', 'prog-table', table), under));

  /** Shows one jump in words: the nearest one under the pointer, or the one the arrow keys stand on. */
  function point(i: number) {
    const p = points[i]; at = p ? i : -1;
    tip.classList.toggle('on', !!p);
    plot.querySelector('.prog-at')?.classList.toggle('on', !!p);
    if (!p || !state) return;
    const m = shown[i];
    write(tip.children[0], size(m)); write(tip.children[1], `Jump ${i + 1}, ${dayName(m.day, state.now)}${m.error === null ? ', error not known' : ''}`);
    const half = tip.offsetWidth / 2, high = p.up ?? p.y, above = high > tip.offsetHeight + 16;
    tip.style.transform = `translate(${Math.round(Math.max(0, Math.min(fig.clientWidth - half * 2, p.x - half)))}px, ${Math.round(above ? high - tip.offsetHeight - 12 : (p.down ?? p.y) + 14)}px)`;
    plot.querySelector('.prog-at')?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
  }
  fig.onpointermove = (e) => {
    const x = e.clientX - fig.getBoundingClientRect().left;
    let near = -1; points.forEach((p, i) => { if (Math.abs(p.x - x) < Math.abs((points[near]?.x ?? Infinity) - x)) near = i; });
    point(near >= 0 && Math.abs(points[near].x - x) < 60 ? near : -1);
  };
  fig.onpointerleave = fig.onblur = () => point(-1);
  fig.onkeydown = (e) => {
    const to = { ArrowLeft: at < 0 ? points.length - 1 : Math.max(0, at - 1), ArrowRight: at < 0 ? 0 : Math.min(points.length - 1, at + 1), Home: 0, End: points.length - 1 }[e.key];
    if (to === undefined || !points.length) return;
    e.preventDefault(); e.stopPropagation(); point(to);
  };

  function picture(w: JumpWords) {
    const wide = fig.clientWidth, high = fig.clientHeight;
    points = []; shown = w.marks;
    if (!w.best || w.to === null || !wide || !high || !state) { plot.replaceChildren(); return; }
    const c = chart(w.marks, w.to, wide, high, state.now), many = w.marks.length > 120, labels = c.labels, dense = w.marks.length > 40, goalOver = c.goalY <= c.bestY;
    points = c.dots;
    plot.setAttribute('width', String(wide)); plot.setAttribute('height', String(high)); plot.setAttribute('viewBox', `0 0 ${wide} ${high}`);
    const words = (cls: string, x: number, y: number, s: string, anchor = 'start') => svg('text', { class: cls, x, y, 'text-anchor': anchor }, s);
    const upper = goalOver ? c.goalY : c.bestY, lower = goalOver ? c.bestY : c.goalY;
    const goalWords = [words('prog-left', labels.x, labels.left, w.left), words('prog-note', labels.x, labels.note, w.goal)];
    const bestWords = words('prog-best', labels.x, labels.best, `Best ${size(w.best)}`);
    // With many jumps the plain dots go under the line, or their rings would cut it into pieces.
    const spots = (plain: boolean) => c.dots.filter((d) => !dense || !d.is === plain).map((d) => svg('circle', { class: `prog-dot ${d.is}${dense ? ' dense' : ''}`, cx: d.x, cy: d.y, r: d.r }));
    plot.replaceChildren(
      ...c.ticks.flatMap((t, i) => [svg('line', { class: 'prog-grid', x1: c.left, x2: c.right, y1: t.y, y2: t.y }), words('prog-tick', c.left - 14, t.y + 5, i === c.ticks.length - 1 ? `${t.text} cm` : t.text, 'end')]),
      ...c.days.flatMap((d) => [svg('line', { class: 'prog-grid', x1: d.x, x2: d.x, y1: c.bottom, y2: c.bottom + 6 }), words('prog-tick', d.x, c.bottom + 26, d.text, 'middle')]),
      ...c.dots.flatMap((d) => (d.up === null || d.down === null ? [] : [svg('path', { class: `prog-err${many ? ' many' : ''}`, d: `M${d.x.toFixed(1)} ${d.up.toFixed(1)}V${d.down.toFixed(1)}${dense ? '' : `M${(d.x - 5).toFixed(1)} ${d.up.toFixed(1)}h10M${(d.x - 5).toFixed(1)} ${d.down.toFixed(1)}h10`}` })])),
      svg('line', { class: `prog-goal${w.reached ? ' done' : ''}`, x1: c.left, x2: c.right, y1: c.goalY, y2: c.goalY }),
      ...(dense ? spots(true) : []),
      svg('path', { class: 'prog-line', d: c.line }),
      ...(!w.reached && lower - upper > 5 ? [svg('line', { class: 'prog-gap', x1: c.right, x2: c.right, y1: lower - 2, y2: upper + 2, style: `transform-origin:${c.right}px ${c.bestY}px` })] : []),
      ...spots(false),
      svg('circle', { class: 'prog-at', r: c.dots[0].r + 6 }), ...goalWords, bestWords);
  }

  function update() {
    if (!state) return;
    const { course, progress, lessons, now, practice } = state;
    kind = picked ?? course.path?.exercise as Kind | undefined ?? course.marks.at(-1)?.exercise ?? 'broadjump';
    if (kind !== 'broadjump' && kind !== 'highjump') kind = course.marks.at(-1)?.exercise ?? 'broadjump';
    const k = JSON.stringify([kind, course.marks, course.path?.goal, course.path?.exercise, progress, lessons.map((l) => l.id), dayOf(now), practice, fig.clientWidth, fig.clientHeight]);
    if (k === key) return;
    key = k;
    const w = jumpWords(course, kind), none = !w.marks.length;
    write(title, w.title); write(text, w.text); madeUp.hidden = !practice || none;
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String((i ? 'highjump' : 'broadjump') === kind)));
    fig.hidden = none; empty.hidden = !none; table.hidden = none; write(jump, `Do a ${NAME[kind]}`);
    fig.tabIndex = none ? -1 : 0; fig.setAttribute('aria-label', none ? '' : `${w.marks.length} ${w.marks.length === 1 ? 'jump' : 'jumps'}. Best ${size(w.best!)}. ${w.goal}: ${w.left}. Arrow keys go through the jumps.`);
    fig.classList.toggle('fresh', fresh); fresh = false;
    // A caption paints outside the table's clip on WebKit. Name the table without a visible caption.
    table.setAttribute('aria-label', `Every ${NAME[kind]}`);
    rows.replaceChildren(...w.marks.map((m, i) => el('tr', '', el('th', '', `Jump ${i + 1}, ${dayName(m.day, now)}`), el('td', '', size(m)))));
    point(-1); picture(w);

    const days = weekDays(state), trained = days.filter((d) => d.is === 'done').length;
    week.replaceChildren(...days.map((d) => { const li = el('li', d.is, d.letter); li.setAttribute('aria-label', `${d.name}: ${{ done: 'trained', today: 'today, not trained yet', missed: 'not trained', ahead: 'still to come' }[d.is]}`); return li; }));
    write(row, trained ? `${trained} ${trained === 1 ? 'day' : 'days'} trained` : 'No training yet this week');
    const l = levelOf(progress.xp);
    write(level, `Level ${l.level}`); fill.style.transform = `scaleX(${(l.into / l.needed).toFixed(3)})`; write(xp, `${l.needed - l.into} XP to level ${l.level + 1}`);
    const s = weakest(progress, lessons);
    write(skill, s ? s.lesson.title : 'Three stars everywhere'); write(why, s ? s.text : 'Every skill on this path is done.');
    stars.hidden = practise.hidden = !s; practise.value = s?.lesson.id ?? ''; if (s) practise.setAttribute('aria-label', `Practice ${s.lesson.title}`);
    stars.setAttribute('role', 'img'); stars.setAttribute('aria-label', `${s?.stars ?? 0} of 3 stars`);
    stars.replaceChildren(...[1, 2, 3].map((n) => svg('svg', { viewBox: '0 0 24 24', class: n > (s?.stars ?? 0) ? 'off' : '' }, svg('path', { d: STAR, fill: 'currentColor' }))));
  }

  const seen = new ResizeObserver(update);
  return {
    draw(s: ProgressState) {
      state = s;
      if (view.parentNode !== host) { host.classList.remove('somatic-screens'); host.replaceChildren(view); fresh = true; key = ''; seen.observe(fig); }
      host.hidden = false;
      update();
    },
    leave() { seen.disconnect(); view.remove(); picked = null; },
  };
}
