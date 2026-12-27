import './tokens.css';
import './locker.css';
import { ACCENTS, BASES, BUILDS, HEADS, LIGHTS, SHELLS, SHOES, surprise, VISORS, type Avatar } from '../cloud/avatar';
import { Album, type Pictured } from '../cloud/locker';

type Part = keyof Avatar;
type Choice = Exclude<Part, 'number'>;
type Options = Record<string, { name: string; color?: string }>;
export interface LockerOptions { avatar: Avatar; onChange(a: Avatar): void; onPart(part: Part | null): void; onDone(): void }

interface Row { part: Choice; name: string; as: 'ball' | 'light' | 'picture'; options: Options }
/** Three calm steps, three choices in each. The number comes last. */
export const STEPS: { name: string; first: Part | null; rows: Row[] }[] = [
  { name: 'Material', first: null, rows: [{ part: 'shell', name: 'Metal', as: 'ball', options: SHELLS }, { part: 'base', name: 'Base', as: 'ball', options: BASES }, { part: 'accent', name: 'Accent', as: 'ball', options: ACCENTS }] },
  { name: 'Head', first: 'visor', rows: [{ part: 'visor', name: 'Visor', as: 'picture', options: VISORS }, { part: 'light', name: 'Light', as: 'light', options: LIGHTS }, { part: 'head', name: 'Headgear', as: 'picture', options: HEADS }] },
  { name: 'Body', first: 'build', rows: [{ part: 'build', name: 'Build', as: 'picture', options: BUILDS }, { part: 'shoes', name: 'Shoes', as: 'picture', options: SHOES }] },
];

/** One up or down from here, round through "no number". */
export function nextNumber(n: number | null, by: 1 | -1): number | null {
  if (n === null) return by > 0 ? 0 : 99;
  return n + by < 0 || n + by > 99 ? null : n + by;
}
/** What was typed, as a number for the chest. Nothing typed is no number. */
export const typedNumber = (s: string): number | null => { const d = s.replace(/\D/g, '').slice(-2); return d ? Number(d) : null; };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const button = (cls: string, text: string, does?: () => void) => { const b = el('button', cls, text); b.type = 'button'; if (does) b.addEventListener('click', does); return b; };

export function lockerScreen(host: HTMLElement, opts: LockerOptions): void {
  let now: Avatar = { ...opts.avatar }, part: Part | null = null, step = 0;
  const root = el('section', 'so locker'), panel = el('div', 'so-glass locker-panel'), tabs = el('div', 'locker-tabs'), pages = el('div', 'locker-pages');
  root.setAttribute('aria-label', 'Your athlete');
  const at = (p: Part | null) => { if (p !== part) { part = p; opts.onPart(p); } };
  const change = (a: Partial<Avatar>) => { now = { ...now, ...a }; draw(); opts.onChange({ ...now }); };
  const draws: (() => void)[] = [], draw = () => { for (const d of draws) d(); shoot(); };

  // Pictures of the real pieces, on the player's own look. Only those on screen, one at a time, and only when they are out of date.
  const shots: { step: number; kind: Pictured; key: string; canvas: HTMLCanvasElement; seen: string }[] = [];
  let album: Album | null = null, busy = 0;
  const wants = (k: Pictured) => (k === 'shell' || k === 'base' || k === 'accent' ? 'always' : [now.shell, now.base, now.accent, now.light, k === 'head' ? now.visor : ''].join());
  const shoot = () => { clearTimeout(busy); busy = window.setTimeout(one, 160); };
  const one = () => {
    const s = album && shots.find((x) => x.step === step && x.seen !== wants(x.kind)); if (!s || !root.isConnected) return;
    album!.take(s.kind, s.key, now, s.canvas); s.seen = wants(s.kind); s.canvas.classList.add('here'); busy = window.setTimeout(one, 24);
  };
  Album.open().then((a) => { album = a; shoot(); }, (e) => console.warn('No pictures of the pieces', e));

  const rowOf = ({ part: p, name, as, options }: Row, page: number) => {
    const row = el('div', `locker-row as-${as} of-${p}`), title = el('h2', '', name), list = el('div', 'locker-list');
    title.id = `locker-${p}`; row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-labelledby', title.id);
    const inputs = Object.entries(options).map(([key, o]) => {
      const label = el('label', 'locker-choice'), input = el('input'), face = el('span', 'locker-face');
      Object.assign(input, { type: 'radio', name: `locker-${p}`, value: key }); input.setAttribute('aria-label', o.name);
      if (o.color) label.style.setProperty('--c', o.color);
      if (as !== 'light') { const canvas = el('canvas'); canvas.width = as === 'ball' ? 176 : 296; canvas.height = as === 'ball' ? 176 : 288; face.append(canvas); shots.push({ step: page, kind: p as Pictured, key, canvas, seen: '' }); }
      face.append(el('span', '', o.name));
      label.dataset.is = key;
      input.addEventListener('change', () => { at(p); change({ [p]: key }); });
      label.append(input, face); list.append(label);
      return input;
    });
    row.addEventListener('focusin', () => at(p)); row.addEventListener('pointerdown', () => at(p));
    draws.push(() => { for (const i of inputs) i.checked = i.value === now[p]; });
    row.append(title, list);
    return row;
  };

  const numberRow = () => {
    const row = el('div', 'locker-row as-number'), title = el('h2', '', 'Number'), value = el('span', 'locker-value'), list = el('div', 'locker-list'), plate = el('label', 'locker-plate'), field = el('input');
    title.id = 'locker-number'; row.setAttribute('role', 'group'); row.setAttribute('aria-labelledby', title.id);
    const go = (by: 1 | -1) => { at('number'); change({ number: nextNumber(now.number, by) }); };
    const less = button('locker-step', '−'), more = button('locker-step', '+'), none = button('locker-none', 'Take it off', () => { change({ number: null }); field.focus(); });
    less.setAttribute('aria-label', 'Lower number'); more.setAttribute('aria-label', 'Higher number');
    Object.assign(field, { type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: '00' });
    for (const [k, v] of Object.entries({ role: 'spinbutton', 'aria-label': 'Number on the chest', 'aria-valuemin': '0', 'aria-valuemax': '99' })) field.setAttribute(k, v);
    for (const [b, by] of [[less, -1], [more, 1]] as const) { // held down, it keeps counting
      let wait = 0, ran = false; const stop = () => clearTimeout(wait);
      b.addEventListener('pointerdown', () => { ran = false; const next = (ms: number) => { wait = window.setTimeout(() => { ran = true; go(by); next(80); }, ms); }; next(420); });
      for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(k, stop);
      b.addEventListener('click', () => { if (!ran) go(by); ran = false; });
    }
    field.addEventListener('focus', () => field.select());
    field.addEventListener('input', () => { at('number'); change({ number: typedNumber(field.value) }); });
    field.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); go(e.key === 'ArrowUp' ? 1 : -1); } });
    draws.push(() => {
      const n = now.number; if (document.activeElement !== field || typedNumber(field.value) !== n) field.value = n === null ? '' : String(n).padStart(2, '0');
      value.textContent = n === null ? 'Type two digits' : ''; none.hidden = n === null; row.style.setProperty('--c', SHELLS[now.shell].color); plate.dataset.shell = now.shell;
      if (n === null) field.removeAttribute('aria-valuenow'); else field.setAttribute('aria-valuenow', String(n));
      field.setAttribute('aria-valuetext', n === null ? 'No number' : String(n));
    });
    row.addEventListener('focusin', () => at('number')); row.addEventListener('pointerdown', () => at('number'));
    plate.append(field); list.append(less, plate, more); row.append(title, value, none, list);
    return row;
  };

  const open = (i: number, ask = true) => {
    const back = i < step; step = i;
    [...tabs.children].forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); (t as HTMLElement).tabIndex = k === i ? 0 : -1; });
    [...pages.children].forEach((p, k) => { (p as HTMLElement).hidden = k !== i; p.classList.toggle('back', back); });
    tabs.style.setProperty('--at', String(i)); shoot();
    if (ask) at(STEPS[i].first);
  };
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'What to change');
  STEPS.forEach((s, i) => {
    const tab = button('', s.name, () => open(i)), page = el('div', 'locker-page');
    for (const [k, v] of [['role', 'tab'], ['id', `locker-tab-${i}`], ['aria-controls', `locker-page-${i}`]]) tab.setAttribute(k, v);
    for (const [k, v] of [['role', 'tabpanel'], ['id', `locker-page-${i}`], ['aria-labelledby', `locker-tab-${i}`]]) page.setAttribute(k, v);
    page.append(...s.rows.map((r) => rowOf(r, i))); if (i === STEPS.length - 1) page.append(numberRow());
    tabs.append(tab); pages.append(page);
  });
  tabs.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
    e.preventDefault(); open((step + by + STEPS.length) % STEPS.length); (tabs.children[step] as HTMLElement).focus();
  });

  const foot = el('footer', 'locker-foot'), title = el('h1', '', 'Your athlete');
  foot.append(button('so-quiet', 'Surprise me', () => { at(null); change(surprise()); }), button('so-go', 'Done', () => opts.onDone()));
  panel.append(title, tabs, pages, foot);

  // Said once, then gone: when the player has turned it, or after a few seconds.
  const hint = el('p', 'so-glass locker-hint', 'Drag to turn it. Scroll to come closer.');
  const seen = new AbortController(), gone = () => { hint.classList.add('gone'); seen.abort(); };
  for (const k of ['pointerdown', 'wheel']) window.addEventListener(k, (e) => { if (!panel.contains(e.target as Node)) gone(); }, { signal: seen.signal, passive: true });
  setTimeout(gone, 7000);
  root.append(panel, hint); host.replaceChildren(root); open(0, false); draw();
}
