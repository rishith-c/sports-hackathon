import './tokens.css';
import './start.css';
import { GOES } from '../goal';

/** What the first visit finds out. `heightCm` is null when they skipped it: then a long jump gets no distance. */
export interface Answers {
  goal: string; heightCm: number | null; level: 'new' | 'regular' | 'athlete'; minutes: 5 | 10 | 15; camera: 'iphone' | 'mac' | 'practice';
}
export interface StartState {
  title?: string; lessons: readonly { title: string; teaches: string }[]; building: boolean; note?: string | null;
}
export interface StartOn {
  /** After the last question, and again only when they went back and changed an answer: write the path, and give it to `draw`. */
  build(a: Answers): void;
  /** They start. The one call with everything they said. */
  done(a: Answers): void;
  /** The words they say, or null when nothing was heard. Without it there is no microphone. */
  say?(): Promise<string | null>;
  /** They picked a goal: the athlete can show it. */
  look?(goal: string): void;
}

export const GOALS = ['Jump further', 'Jump higher', 'Push-ups', 'Squats', 'Pickleball', 'Boxing'];
const STEPS = ['goal', 'heightCm', 'level', 'minutes', 'camera'] as const;
const SKIPPED: Answers = { goal: GOALS[0], heightCm: null, level: 'regular', minutes: 10, camera: 'iphone' };
const LESSONS = { 5: 'one lesson', 10: 'two lessons', 15: 'three lessons' };

/** Where they are, 0 to 4 for the questions and 5 for the path, and what they said so far. */
export interface Flow { at: number; given: Partial<Answers> }
export const PATH = STEPS.length;
export const begin = (): Flow => ({ at: 0, given: {} });
/** The next page, once this question has an answer. */
export const next = (f: Flow): Flow => (f.at < PATH && f.given[STEPS[f.at]] != null ? { ...f, at: f.at + 1 } : f);
/** The next page without an answer. An answer from before is taken back. */
export function skip(f: Flow): Flow {
  if (f.at >= PATH) return f;
  const given = { ...f.given };
  delete given[STEPS[f.at]];
  return { at: f.at + 1, given };
}
export const back = (f: Flow): Flow => ({ ...f, at: Math.max(0, f.at - 1) });
export const answers = (f: Flow): Answers => ({ ...SKIPPED, ...f.given });
/** The goal in words the path writer reads: it looks for "beginner" and "athlete" in them. */
export const forPlan = (a: Pick<Answers, 'goal' | 'level'>) => a.goal + ({ new: '. I am a beginner.', regular: '', athlete: '. I am an athlete.' })[a.level];

export const LEAST = 120, MOST = 220;
const fits = (cm: number) => (cm >= LEAST && cm <= MOST ? cm : null);
/** Feet and inches always come from whole inches, so there is never a 5 ft 12. */
export function toFeet(cm: number) { const all = Math.round(cm / 2.54); return { feet: Math.floor(all / 12), inches: all % 12 }; }
/** Half an inch of room: 7 ft 3 is 220 cm said in inches. */
export function fromFeet(feet: number, inches: number): number | null {
  const cm = (feet * 12 + inches) * 2.54;
  return feet >= 0 && inches >= 0 && inches < 12 && cm > LEAST - 1.27 && cm < MOST + 1.27 ? Math.min(MOST, Math.max(LEAST, Math.round(cm))) : null;
}
/** "178", "178,5" and "1.78" are all heights. Null for anything outside 120 to 220 cm. */
export function readCm(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(n) ? fits(Math.round(n < 3 ? n * 100 : n)) : null;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...inside: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; e.append(...inside); return e;
}
function drawing(box: string, inside: string, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); s.setAttribute('class', cls);
  s.innerHTML = inside; // only the fixed drawings in this file
  return s;
}
const button = (text: string, cls: string, click: () => void) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = click; return b; };
const write = (e: Node, text: string) => { if (e.textContent !== text) e.textContent = text; };
const MIC = '<rect x="8.7" y="2.5" width="6.6" height="12" rx="3.3" fill="currentColor"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
/** The phone on its stand, what it sees, and a whole person in it. */
const PLACE = `<path class="see" d="M58 62 330 12v126L58 70Z"/><path class="edge" d="M58 62 330 12M58 70l272 68"/>
<rect x="46" y="48" width="12" height="34" rx="3"/><path d="M52 82v44M38 138l14-14 14 14"/>
<g class="who"><circle cx="292" cy="38" r="9"/><path d="M292 50v38M292 56l-13 24M292 56l13 24M292 88l-8 44M292 88l8 44"/></g>
<path class="far" d="M52 158h240M52 152v12M292 152v12"/>`;

let made = 0;
/** One choice in a list. A real radio button, so the arrows, Space and Enter work by themselves. */
function choice(name: string, value: string, words: string, more: string, cls: string, key = '') {
  const input = el('input'); Object.assign(input, { type: 'radio', name, value });
  const label = el('label', cls, input);
  if (key) label.append(el('kbd', '', key));
  label.append(el('span', '', el('b', '', words), ...(more ? [el('small', '', more)] : [])));
  return { label, input };
}

/** The first visit: five questions, then the path appears. Stores nothing, and asks for no camera. */
export function startScreen(host: HTMLElement, on: StartOn): { draw(s: StartState): void; leave(): void } {
  let flow = begin(), built = '', state: StartState = { lessons: [], building: false }, shown: string[] = [];
  const id = `st-${++made}`, live = new AbortController();
  const line = el('i'), bar = el('div', 'st-line', line);
  bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', 'Questions'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', String(PATH));
  const backwards = button('Back', 'so-quiet st-back', () => move(back(flow))), over = button('Skip', 'so-quiet st-skip', () => move(skip(flow)));
  const go = el('button', 'so-go st-go'); go.type = 'submit';
  const said = el('p', 'st-said'); said.setAttribute('role', 'status');
  const body = el('div', 'st-body'), form = el('form', 'so-glass st-panel', el('header', '', backwards, bar, over), body, el('footer', '', said, go));
  form.noValidate = true;
  const view = el('section', 'so st', form);
  form.onsubmit = (e) => { e.preventDefault(); if (go.disabled) return; if (flow.at === PATH) on.done(answers(flow)); else move(next(flow)); };

  /** Keeps one answer, or takes it away. */
  function give<K extends keyof Answers>(key: K, value: Answers[K] | undefined) { const given = { ...flow.given, [key]: value }; if (value === undefined) delete given[key]; flow = { ...flow, given }; ready(); }
  function ready() {
    const path = flow.at === PATH;
    go.disabled = path ? state.building : flow.given[STEPS[flow.at]] == null;
    write(go, !path ? 'Continue' : state.building || state.lessons.length ? 'Start the first lesson' : 'Start');
  }

  // 1. The goal, in their words or one of ours.
  const words = el('input'); Object.assign(words, { type: 'text', autocomplete: 'off', maxLength: 130, placeholder: 'Add 10 cm to my broad jump' }); words.setAttribute('aria-label', 'Your goal');
  const ideas = GOALS.map((g) => choice(`${id}-goal`, g, g, '', 'st-idea'));
  const mic = button('', 'st-mic', () => void hear()); mic.append(drawing('0 0 24 24', MIC)); mic.setAttribute('aria-label', 'Say your goal'); mic.hidden = !on.say;
  const wish = (goal: string, own: boolean) => {
    for (const { input } of ideas) input.checked = !own && input.value === goal;
    if (!own) words.value = '';
    give('goal', goal || undefined);
    if (!own) on.look?.(goal);
  };
  words.oninput = () => wish(words.value.trim(), true);
  for (const { input } of ideas) input.onchange = () => wish(input.value, false);
  async function hear() {
    mic.disabled = true; mic.classList.add('on'); write(said, 'Listening. Say what you want to get better at.');
    const heard = await on.say!().catch(() => null);
    mic.disabled = false; mic.classList.remove('on');
    if (flow.at !== 0) return;
    write(said, heard ? '' : 'Nothing was heard. Try again, or type it.');
    if (heard) { words.value = heard.slice(0, 130); wish(words.value.trim(), true); words.focus(); }
  }

  // 2. The height. One truth in whole centimetres; feet and inches are only another way to write it.
  const box = (label: string, long: number) => { const i = el('input'); Object.assign(i, { type: 'text', inputMode: 'decimal', autocomplete: 'off', maxLength: long }); i.setAttribute('aria-label', label); return i; };
  const cm = box('Centimetres', 5), feet = box('Feet', 1), inches = box('Inches', 2), slide = el('input');
  Object.assign(slide, { type: 'range', min: String(LEAST), max: String(MOST), step: '1', value: '170' }); slide.setAttribute('aria-label', 'Your height');
  cm.placeholder = '170'; feet.placeholder = '5'; inches.placeholder = '7';
  const metric = choice(`${id}-unit`, 'cm', 'cm', '', 'st-unit'), foot = choice(`${id}-unit`, 'ft', 'ft and in', '', 'st-unit');
  const inCm = el('div', 'st-big', cm, el('span', '', 'cm')), inFeet = el('div', 'st-big', feet, el('span', '', 'ft'), inches, el('span', '', 'in')), low = el('span'), high = el('span');
  (/^en-US/i.test(navigator.language) ? foot : metric).input.checked = true;
  const spell = (n: number) => { const f = toFeet(n); return metric.input.checked ? `${n} cm` : `${f.feet} ft ${f.inches} in`; };
  /** Everything except the box they type in follows the height. */
  function tall(n: number | null, typing = false) {
    give('heightCm', n ?? undefined);
    if (n !== null) { slide.value = String(n); slide.setAttribute('aria-valuetext', spell(n)); }
    if (!typing) { const f = n === null ? null : toFeet(n); cm.value = n === null ? '' : String(n); feet.value = f ? String(f.feet) : ''; inches.value = f ? String(f.inches) : ''; }
    slide.classList.toggle('set', n !== null); slide.style.setProperty('--part', String((Number(slide.value) - LEAST) / (MOST - LEAST)));
    write(said, '');
  }
  function units() {
    inCm.hidden = !metric.input.checked; inFeet.hidden = metric.input.checked;
    write(low, spell(LEAST)); write(high, spell(MOST)); tall(flow.given.heightCm ?? null);
  }
  const outside = () => { if (flow.given.heightCm == null && (metric.input.checked ? cm.value : feet.value)) write(said, `Somatic measures people from ${spell(LEAST)} to ${spell(MOST)}.`); };
  cm.oninput = () => tall(readCm(cm.value), true);
  const inFt = () => tall(feet.value.trim() ? fromFeet(Number(feet.value), Number(inches.value || 0)) : null, true);
  // One digit is all the feet there are: on to the inches.
  feet.oninput = () => { inFt(); if (/[3-7]/.test(feet.value)) { inches.focus(); inches.select(); } };
  inches.oninput = inFt;
  cm.onchange = inches.onchange = outside;
  slide.oninput = () => tall(Number(slide.value));
  metric.input.onchange = foot.input.onchange = units;

  // 3 to 5. One of three.
  function three<K extends 'level' | 'minutes' | 'camera'>(key: K, all: [Answers[K], string, string][], then?: (v: Answers[K]) => void) {
    return all.map(([value, title, more], i) => { const c = choice(`${id}-${key}`, String(value), title, more, 'st-pick', String(i + 1)); c.input.onchange = () => { give(key, value); then?.(value); }; return c; });
  }
  const place = drawing('30 0 320 170', PLACE, 'st-place'), where = el('p', 'st-where');
  const stand = (c: Answers['camera']) => {
    place.toggleAttribute('data-off', c === 'practice');
    write(where, c === 'practice' ? 'No camera is switched on. You see the whole game with made-up jumps and made-up numbers.'
      : `Stand the ${c === 'mac' ? 'Mac' : 'phone'} side on to you, 3 to 4 metres away, with your whole body in the picture.`);
  };
  const levels = three('level', [['new', 'Just starting', 'I do little or no training'], ['regular', 'Regular', 'I train most weeks'], ['athlete', 'Athlete', 'I train hard, or compete']]);
  const times = three('minutes', [[5, '5 minutes', `About ${LESSONS[5]}`], [10, '10 minutes', `About ${LESSONS[10]}`], [15, '15 minutes', `About ${LESSONS[15]}`]]);
  const cameras = three('camera', [['iphone', 'iPhone', 'Sharpest. Lock it and it connects by itself'], ['mac', 'Mac camera', 'Already here'], ['practice', 'Practice first', 'A made-up player, no camera']], stand);
  stand('iphone');
  const group = (label: string, cls: string, all: { label: HTMLElement }[]) => { const g = el('div', cls, ...all.map((c) => c.label)); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', label); return g; };
  const lead = (text: string) => el('p', 'st-lead', text);

  // 6. The path, while it is written.
  const title = el('h1'), about = el('p', 'st-lead'), list = el('ol', 'st-lessons');
  const page = (head: string | HTMLElement, ...rest: (Node | string)[]) => el('div', 'st-page', typeof head === 'string' ? el('h1', '', head) : head, ...rest);
  const pages = [
    page('What do you want to get better at?', el('div', 'st-words', words, mic), group('Ideas', 'st-ideas', ideas), el('p', 'st-goes', GOES)),
    page('How tall are you?', lead('The camera sees you in dots. Your height turns them into centimetres. Without it, a long jump gets no distance.'),
      el('div', 'st-tall', el('div', 'st-row', inCm, inFeet, group('Unit', 'st-units', [metric, foot])), slide, el('div', 'st-ends', low, high))),
    page('How good are you now?', lead('This sets how hard your first lessons are.'), group('How good you are', 'st-picks', levels)),
    page('How long do you have each day?', lead('This is your goal for each day.'), group('Minutes a day', 'st-picks', times)),
    page('Which camera?', group('Camera', 'st-picks', cameras), el('div', 'st-stand', place, where)),
    page(title, about, list),
  ];
  for (const p of pages) p.firstElementChild!.setAttribute('tabindex', '-1');

  function lessons() {
    const { lessons: all, building, note } = state, day = answers(flow).minutes;
    // Lessons that stand already stay as they are; the new ones come in, one after the other.
    const same = shown.findIndex((t, i) => t !== all[i]?.title), keep = same < 0 ? shown.length : same;
    while (list.children.length > keep) list.lastElementChild!.remove();
    all.slice(keep).forEach((l, i) => { const li = el('li', '', el('b', '', l.title), el('span', '', l.teaches)); li.style.setProperty('--n', String(i)); list.append(li); });
    shown = all.map((l) => l.title);
    list.setAttribute('aria-busy', String(building));
    write(title, building ? 'Writing your lessons' : all.length ? state.title ?? 'Your path' : 'You are ready');
    write(about, building ? 'Each one appears here when it is finished.' : `${day} minutes a day, about ${LESSONS[day]}.`);
    if (flow.at === PATH) write(said, building ? '' : note ?? '');
  }

  function move(to: Flow) {
    if (to.at === flow.at) return;
    const from = flow.at;
    flow = to;
    const a = answers(flow);
    if (from === 0 && to.at === 1 && words.value) on.look?.(a.goal);
    if (flow.at === PATH) {
      const key = JSON.stringify(a);
      if (key !== built) { built = key; state = { lessons: [], building: true }; on.build(a); }
    }
    enter(from);
  }
  function enter(from: number) {
    const { at } = flow, now = pages[at];
    write(said, '');
    // What was skipped is not picked any more.
    if (at === 0 && flow.given.goal == null) { words.value = ''; for (const { input } of ideas) input.checked = false; }
    if (at === 1) units();
    for (const [k, all] of [['level', levels], ['minutes', times], ['camera', cameras]] as const) for (const { input } of all) input.checked = String(flow.given[k]) === input.value;
    lessons(); ready();
    now.dataset.from = at < from ? 'left' : 'right';
    body.replaceChildren(now);
    backwards.hidden = !at; over.hidden = at === PATH;
    line.style.transform = `scaleX(${at / PATH})`; bar.setAttribute('aria-valuenow', String(at));
    const first = at === PATH ? (state.building ? title : go) : at === 0 && !ideas.some((i) => i.input.checked) ? words : at === 1 ? (metric.input.checked ? cm : feet) : now.querySelector<HTMLElement>('input:checked') ?? now.querySelector('input')!;
    first.focus({ preventScroll: true });
    if (at === 1) (first as HTMLInputElement).select();
  }

  addEventListener('keydown', (e) => {
    if (!view.isConnected) return live.abort();
    if (e.isComposing) return;
    // A key held down answers one question, not all of them.
    if (e.key === 'Enter' && e.repeat) return e.preventDefault();
    const typing = (e.target as Element).matches?.('input[type=text]');
    if (e.key === 'Escape') { e.preventDefault(); move(back(flow)); }
    else if (!typing && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && flow.at > 1) [levels, times, cameras][flow.at - 2]?.[Number(e.key) - 1]?.input.click();
    // What they type is not a shortcut of the page.
    if (typing) e.stopPropagation();
  }, { capture: true, signal: live.signal });

  host.classList.remove('somatic-screens');
  host.replaceChildren(view);
  host.hidden = false;
  enter(-1);
  return {
    draw(s) {
      const was = state.building;
      state = s;
      lessons(); ready();
      if (flow.at === PATH && was && !s.building) go.focus({ preventScroll: true });
    },
    leave() { live.abort(); view.remove(); },
  };
}
