import './tokens.css';
import './locker.css';
import { ACCENTS, BASES, BUILDS, HEADS, LIGHTS, SHELLS, SHOES, surprise, VISORS, type Avatar } from '../cloud/avatar';

type Part = keyof Avatar;
type Choice = Exclude<Part, 'number'>;
type Options = Record<string, { name: string; color?: string }>;
export interface LockerOptions { avatar: Avatar; onChange(a: Avatar): void; onPart(part: Part | null): void; onDone(): void }

/** Every row of the panel: what it changes, what the player reads, and how a choice looks. */
export const ROWS: { part: Choice; name: string; as: 'metal' | 'rubber' | 'light' | 'enamel' | 'word'; options: Options }[] = [
  { part: 'shell', name: 'Metal', as: 'metal', options: SHELLS },
  { part: 'base', name: 'Base', as: 'rubber', options: BASES },
  { part: 'accent', name: 'Accent', as: 'enamel', options: ACCENTS },
  { part: 'light', name: 'Light', as: 'light', options: LIGHTS },
  { part: 'visor', name: 'Visor', as: 'word', options: VISORS },
  { part: 'head', name: 'Headgear', as: 'word', options: HEADS },
  { part: 'build', name: 'Build', as: 'word', options: BUILDS },
  { part: 'shoes', name: 'Shoes', as: 'word', options: SHOES },
];

/** One up or down from here, round through "no number". */
export function nextNumber(n: number | null, by: 1 | -1): number | null {
  if (n === null) return by > 0 ? 0 : 99;
  return n + by < 0 || n + by > 99 ? null : n + by;
}
/** What was typed, as a number for the chest. Nothing typed is no number. */
export const typedNumber = (s: string): number | null => { const d = s.replace(/\D/g, '').slice(-2); return d ? Number(d) : null; };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

export function lockerScreen(host: HTMLElement, opts: LockerOptions): void {
  let now: Avatar = { ...opts.avatar }, part: Part | null = null;
  const root = el('section', 'so locker'), panel = el('div', 'so-glass locker-panel'), rows = el('div', 'locker-rows');
  root.setAttribute('aria-label', 'Your athlete');
  const at = (p: Part | null) => { if (p !== part) { part = p; opts.onPart(p); } };
  const change = (a: Partial<Avatar>) => { now = { ...now, ...a }; draw(); opts.onChange({ ...now }); };
  const draws: (() => void)[] = [], draw = () => { for (const d of draws) d(); };

  for (const { part: p, name, as, options } of ROWS) {
    const row = el('fieldset', `locker-row as-${as}`), legend = el('legend', '', name), value = el('span', 'locker-value'), list = el('div', 'locker-list');
    value.setAttribute('aria-hidden', 'true');
    const inputs = Object.entries(options).map(([key, o]) => {
      const label = el('label', 'locker-choice'), input = el('input'), face = el('span', 'locker-face', as === 'word' ? o.name : '');
      Object.assign(input, { type: 'radio', name: `locker-${p}`, value: key }); input.setAttribute('aria-label', o.name);
      if (o.color) label.style.setProperty('--c', o.color);
      label.dataset.is = key; label.title = as === 'word' ? '' : o.name;
      input.addEventListener('change', () => { at(p); change({ [p]: key }); });
      label.append(input, face); list.append(label);
      return input;
    });
    row.addEventListener('focusin', () => at(p)); row.addEventListener('pointerdown', () => at(p));
    draws.push(() => { value.textContent = as === 'word' ? '' : options[now[p]].name; for (const i of inputs) i.checked = i.value === now[p]; });
    row.append(legend, value, list); rows.append(row);
  }

  const row = el('fieldset', 'locker-row as-number'), box = el('div', 'locker-list locker-number'), less = el('button', '', '−'), more = el('button', '', '+'), field = el('input'), none = el('button', 'locker-none', 'No number');
  for (const b of [less, more, none]) b.type = 'button';
  less.setAttribute('aria-label', 'Lower number'); more.setAttribute('aria-label', 'Higher number');
  Object.assign(field, { type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: '–' });
  for (const [k, v] of Object.entries({ role: 'spinbutton', 'aria-label': 'Number on the chest', 'aria-valuemin': '0', 'aria-valuemax': '99' })) field.setAttribute(k, v);
  const go = (by: 1 | -1) => { at('number'); change({ number: nextNumber(now.number, by) }); };
  /** Held down, it keeps counting. */
  const count = (b: HTMLButtonElement, by: 1 | -1) => {
    let wait = 0; const stop = () => { clearTimeout(wait); wait = 0; };
    b.addEventListener('pointerdown', () => { const next = (ms: number) => { wait = window.setTimeout(() => { go(by); next(70); }, ms); }; next(420); });
    for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(k, stop);
    b.addEventListener('click', () => go(by));
  };
  count(less, -1); count(more, 1);
  field.addEventListener('focus', () => field.select());
  field.addEventListener('input', () => change({ number: typedNumber(field.value) }));
  field.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); go(e.key === 'ArrowUp' ? 1 : -1); } });
  none.addEventListener('click', () => change({ number: null }));
  draws.push(() => {
    field.value = now.number === null ? '' : String(now.number); none.hidden = now.number === null;
    if (now.number === null) field.removeAttribute('aria-valuenow'); else field.setAttribute('aria-valuenow', String(now.number));
    field.setAttribute('aria-valuetext', now.number === null ? 'No number' : String(now.number));
  });
  row.addEventListener('focusin', () => at('number')); row.addEventListener('pointerdown', () => at('number'));
  box.append(less, field, more); row.append(el('legend', '', 'Number'), none, box); rows.append(row);

  const top = el('header', 'locker-top'), title = el('h1', '', 'Your athlete'), foot = el('footer', 'locker-foot'), any = el('button', 'so-quiet', 'Surprise me'), done = el('button', 'so-go', 'Done');
  any.type = done.type = 'button';
  top.append(title, el('p', '', 'It does your jumps, in your look.'));
  any.addEventListener('click', () => { at(null); change(surprise()); });
  done.addEventListener('click', () => opts.onDone());
  foot.append(any, done); panel.append(top, rows, foot);

  const hint = el('p', 'locker-hint', 'Drag to turn it. Scroll to come closer.');
  const seen = new AbortController(), hide = (e: Event) => { if (!root.isConnected) return seen.abort(); if (!panel.contains(e.target as Node)) { hint.classList.add('gone'); seen.abort(); } };
  for (const k of ['pointerdown', 'wheel']) window.addEventListener(k, hide, { signal: seen.signal, passive: true });
  root.append(panel, hint); draw(); host.replaceChildren(root);
}
