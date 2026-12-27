import { type GameSpec } from '../contract';
import { feel } from '../feel';
import { type Card, type PathLesson, PICTURES } from '../goal';
import type { Lesson } from '../learn';
import { button, counts, drawing, el, mount } from './game';
import { arrive } from './motion';
import { fromFeet, readCm, toFeet } from './start';

/** `height` in cm, null when it is not known. onHeight gets every good height the player gives, and null when the field is empty or wrong. */
type LessonOptions = {
  onStart(): void; onBack(): void; height?: number | null; onHeight?(cm: number | null): void; /** The quick question comes up. */ onQuestion?(): void;
  /** Asked once on a jump lesson, while `on` is null: may Astra look at pictures of each jump? Without an answer nothing is sent. */
  astra?: { on: boolean | null; set(on: boolean): void } | null;
};
const WORN = { waist: 'on your waistband', wrist: 'on your wrist', ears: 'in your ears', foot: 'in your sock', pocket: 'in your pocket' };

/** What the player reads after an answer. It is never a mark: it gives no XP, and the game starts either way. */
export const reply = (card: Card, picked: number) => (picked === card.right ? 'Right.' : `Not quite. It is number ${card.right + 1}.`);

/** Questions this visit has shown already. */
const asked = new Set<string>();

/** One quick question in the lesson's own caption, then `go`. The keys 1, 2 and 3 answer too. */
function question(caption: HTMLElement, card: Card, go: () => void) {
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
    if (!caption.isConnected) keys.abort();
    else if (!(e.target as Element).closest?.('input, select, textarea') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && answers[Number(e.key) - 1]) pick(Number(e.key) - 1);
  }, { signal: keys.signal });
  caption.replaceChildren(ask, el('div', 'sp-answers', ...answers), foot);
  arrive([ask, ...answers]);
  // Not the first answer: the Enter that pressed Start must not answer too.
  ask.tabIndex = -1;
  ask.focus({ preventScroll: true });
}

/** "5 ft 10", "5'10" and "510" are all five feet ten. */
export const readFeet = (text: string) => { const [, feet, inches] = /^\s*(\d)\D*(\d{0,2})\D*$/.exec(text) ?? []; return feet ? fromFeet(Number(feet), Number(inches || 0)) : null; };
export const heightText = (cm: number, feet: boolean) => { const f = toFeet(cm); return feet ? `${f.feet}' ${f.inches}"` : String(cm); };

/** A broad jump is measured in body heights, so this asks for it right where it is needed. Start works without it. */
function askHeight(give: (cm: number | null) => void) {
  let cm: number | null = null, feet = false;
  const field = el('input'), note = el('small', '', 'Without it you get a score, no distance'), unit = button('', 'sp-plain', () => { feet = !feet; draw(); });
  Object.assign(field, { type: 'text', inputMode: 'numeric', autocomplete: 'off', maxLength: 8 });
  field.setAttribute('aria-label', 'How tall are you?');
  const draw = (typed = false) => {
    if (!typed) field.value = cm ? heightText(cm, feet) : '';
    field.placeholder = feet ? `5' 7"` : '170';
    unit.textContent = feet ? 'ft / in' : 'cm';
    unit.setAttribute('aria-label', feet ? 'Feet and inches. Change to centimetres' : 'Centimetres. Change to feet and inches');
    note.style.visibility = cm ? 'hidden' : '';
  };
  const set = (n: number | null, typed = false) => { cm = n; give(n); draw(typed); };
  // The first press starts at the height in the field's grey hint.
  const step = (by: 1 | -1) => { const inches = cm ? Math.round(cm / 2.54) + by : 0; set(!cm ? 170 : (feet ? fromFeet(Math.floor(inches / 12), inches % 12) : readCm(String(cm + by))) ?? cm); };
  field.oninput = () => set(feet ? readFeet(field.value) : readCm(field.value), true);
  field.onblur = () => { if (cm) draw(); };
  field.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); } };
  const press = (sign: string, name: string, by: 1 | -1) => { const b = button(sign, 'sp-plain', () => step(by)); b.setAttribute('aria-label', name); return b; };
  draw();
  return el('div', 'sp-tall', el('p', '', 'How tall are you?'), press('−', 'Shorter', -1), field, press('+', 'Taller', 1), unit, note);
}

/** What to do, one step at a time in the same place. */
export function steps(how: readonly string[]) {
  const all = how.map((line) => el('p', '', line)), view = el('div', 'sp-lines', ...all);
  let at = 0;
  const show = () => all.forEach((p, i) => p.toggleAttribute('data-on', i === at));
  show();
  const turn = setInterval(() => {
    if (!view.isConnected) return clearInterval(turn);
    at = (at + 1) % all.length;
    show();
    arrive([all[at]]);
  }, 3800);
  return view;
}

/** How many, and what counts as passed: "3 jumps. To pass: 2 with both hands well behind you." The path knows the best word: "10 of 20 jumping jacks with ...". */
export function amount(spec: Pick<GameSpec, 'sets' | 'repsPerSet' | 'exercise'>, pass?: string) {
  const [name, each] = counts(spec), { sets } = spec, [, ok, all, unit, how] = /^(\d+) of (\d+) (.+?) with (.+)$/.exec(pass ?? '') ?? [];
  const many = `${sets > 1 ? `${sets} × ` : ''}${all ? +all / sets : spec.repsPerSet * each} ${unit ?? `${name.toLowerCase()}s`}`;
  return pass ? `${many}. To pass: ${ok ? `${ok} with ${how}` : pass[0].toLowerCase() + pass.slice(1)}.` : many;
}

/** The question stands on every lesson that Astra can look at until somebody says yes. "Not now" is for this one, and the next person at the laptop may want it. */
export const asksAstra = (astra: { on: boolean | null } | null | undefined) => !!astra && astra.on !== true;

/** Yes and no weigh the same. The lesson starts without an answer too. It stands apart, so the caption keeps its height. */
function askAstra(set: (on: boolean) => void) {
  const row = el('div', 'sp-let', el('p', '', `Let Astra watch your tries? ${PICTURES}`));
  // After a yes the page itself says that Astra watches, with a way to turn it off.
  const say = (on: boolean) => { set(on); row.parentElement?.querySelector<HTMLElement>('.sm-primary')?.focus(); row.remove(); };
  row.append(button('Yes', 'sp-plain', () => say(true)), button('Not now', 'sp-plain', () => say(false)));
  return row;
}

export function lessonScreen(host: HTMLElement, lesson: Lesson, opts: LessonOptions): void {
  const { spec } = lesson, { card, pass, because } = lesson as Partial<PathLesson>, needs = lesson.needs === 'airpods', punch = spec.exercise === 'punch';
  // Why this lesson is on his path, in the words of whoever wrote it.
  const caption = el('div', 'sp-foot', el('h1', '', lesson.title), ...(because ? [el('p', 'sp-because', because)] : []), steps(lesson.how));
  if (spec.exercise === 'broadjump' && opts.onHeight && !opts.height) caption.append(askHeight((cm) => opts.onHeight!(cm)));
  // The page checks find Start by sm-primary.
  caption.append(button('Start', 'so-go sm-primary', () => {
    // Only the lessons of a goal's path carry a question.
    if (!card || asked.has(card.ask)) return opts.onStart();
    asked.add(card.ask);
    opts.onQuestion?.();
    question(caption, card, () => opts.onStart());
  }));
  // One line under Start. AirPods that only help are named when there is nothing to pass.
  const airpods = needs || (spec.airpods && !pass) ? `${pass ? '' : '.'} ${punch ? 'One AirPod in your punching hand' : `AirPods ${WORN[spec.airpods ?? 'ears']}`}${needs ? '. This lesson needs them' : punch ? ', if you have one' : ', if you have them'}` : '';
  caption.append(el('p', 'sp-note', amount(spec, pass) + airpods));
  mount(host, el('section', 'so sp-page sp-lesson', button('Back', 'sp-corner sp-top sp-back', () => opts.onBack()), caption, ...(asksAstra(opts.astra) ? [askAstra((on) => opts.astra!.set(on))] : [])));
}
