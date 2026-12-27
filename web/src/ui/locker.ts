import './tokens.css';
import './locker.css';
import { OUTFITS, applyOutfit, wearingOutfit, ACCENTS, BASES, BODIES, BUILDS, HAIR_COLORS, HAIRS, HEADS, JERSEYS, LIGHTS, SHELLS, SHOES, SKINS, surprise, VISORS, type Avatar } from '../cloud/avatar';
import { Album, type Pictured } from '../cloud/locker';
import { finish, link, tell } from '../cloud/locker-look';
import { arrive } from './motion';

type Part = keyof Avatar;
type Choice = Exclude<Part, 'number' | 'body'>;
type Options = Record<string, { name: string; color?: string }>;
export interface LockerOptions { avatar: Avatar; onChange(a: Avatar): void; onPart(part: Part | null): void; onDone(): void;
  /** Reads words like "copper with the wide visor and number 23". Null when it understood nothing. Without it there is no field for words. */
  words?(text: string, now: Avatar): Avatar | null }

interface Row { part: Choice; name: string; as: 'ball' | 'cloth' | 'light' | 'word' | 'picture'; options: Options }
interface Step { name: string; first: Part | null; rows: Row[] }
/** A few calm steps for each kind of body. The number comes last. */
export const STEPS: Record<Avatar['body'], Step[]> = { machine: [
  { name: 'Looks', first: null, rows: [] },
  { name: 'Material', first: null, rows: [{ part: 'shell', name: 'Metal', as: 'ball', options: SHELLS }, { part: 'base', name: 'Base', as: 'ball', options: BASES }, { part: 'accent', name: 'Accent', as: 'ball', options: ACCENTS }] },
  { name: 'Head', first: 'visor', rows: [{ part: 'visor', name: 'Visor', as: 'picture', options: VISORS }, { part: 'light', name: 'Light', as: 'light', options: LIGHTS }, { part: 'head', name: 'Headgear', as: 'picture', options: HEADS }] },
  { name: 'Body', first: 'build', rows: [{ part: 'build', name: 'Build', as: 'picture', options: BUILDS }, { part: 'shoes', name: 'Shoes', as: 'picture', options: SHOES }] },
], human: [
  { name: 'Looks', first: null, rows: [] },
  { name: 'Skin and hair', first: null, rows: [{ part: 'skin', name: 'Skin', as: 'cloth', options: SKINS }, { part: 'hair', name: 'Hair', as: 'word', options: HAIRS }, { part: 'hairColor', name: 'Hair color', as: 'cloth', options: HAIR_COLORS }] },
  { name: 'Kit', first: null, rows: [{ part: 'jersey', name: 'Jersey', as: 'cloth', options: JERSEYS }, { part: 'accent', name: 'Trim', as: 'cloth', options: ACCENTS }, { part: 'base', name: 'Shoes', as: 'cloth', options: BASES }] },
] };

/** One up or down from here, round through "no number". */
export function nextNumber(n: number | null, by: 1 | -1): number | null {
  if (n === null) return by > 0 ? 0 : 99;
  return n + by < 0 || n + by > 99 ? null : n + by;
}
/** What was typed, as a number for the chest. Nothing typed is no number. */
export const typedNumber = (s: string): number | null => { const d = s.replace(/\D/g, '').slice(-2); return d ? Number(d) : null; };

/** How bright a colour looks, 0 to 1. */
const bright = (hex: string) => [0.3, 0.59, 0.11].reduce((s, w, i) => s + (w * parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) / 255, 0);
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const button = (cls: string, text: string, does?: () => void) => { const b = el('button', cls, text); b.type = 'button'; if (does) b.addEventListener('click', does); return b; };

/** What the field for words suggests. A test keeps them in words the reader knows. */
export const EXAMPLES: Record<Avatar['body'], string> = { machine: 'copper, wide visor, number 23', human: 'rust jersey, shaved hair, number 23' };

export function lockerScreen(host: HTMLElement, opts: LockerOptions): void {
  let now: Avatar = { ...opts.avatar }, part: Part | null = null, step = 0;
  const root = el('section', 'so locker'), panel = el('div', 'so-glass locker-panel'), tabs = el('div', 'locker-tabs'), pages = el('div', 'locker-pages');
  root.setAttribute('aria-label', 'Your athlete');
  // Until the human is loaded, the machine stands there, so its choices are shown.
  const shown = (): Avatar['body'] => (link.human ? now.body : 'machine');
  const at = (p: Part | null) => { if (p !== part) { part = p; opts.onPart(p); } };
  let previous: Avatar | null = null, pending = 0;
  // Typing a two-digit number or holding + should repaint the kit only once.
  function commit() {
    clearTimeout(pending); pending = 0;
    opts.onChange({ ...now });
  }
  const change = (a: Partial<Avatar>) => {
    if (!Object.entries(a).some(([k,v]) => now[k as Part] !== v)) return;
    if (!pending) previous = now;
    reverted = false;
    now = { ...now, ...a };
    draw();
    if (Object.keys(a).length === 1 && 'number' in a) {
      clearTimeout(pending); pending = window.setTimeout(commit,140);
    } else commit();
  };
  let draws: (() => void)[] = []; const draw = () => { if (laid !== shown()) lay(); for (const d of draws) d(); shoot(); };

  // Pictures of the real pieces, on the player's own look. Only those on screen, one at a time, and only when they are out of date.
  let shots: { step: number; kind: Pictured; key: string; canvas: HTMLCanvasElement; seen: string }[] = [];
  let album: Album | null = null, busy = 0;
  const wants = (k: Pictured) => (k === 'shell' || k === 'base' || k === 'accent' ? 'always' : [now.shell, now.base, now.accent, now.light, k === 'head' ? now.visor : k === 'build' ? now.number : ''].join());
  // Colours do not need a second WebGL renderer. Only open the picture
  // studio when a tab with 3D parts is actually visible.
  let failed = false;
  const shoot = () => {
    clearTimeout(busy);
    if (!failed && shots.some(x => x.step === step)) busy = window.setTimeout(one, 240);
  };
  const one = async () => {
    if (!root.isConnected || document.hidden || panel.inert) return;
    try {
      album ??= await Album.open();
      const s = shots.find(x => x.step === step && x.seen !== wants(x.kind));
      if (!s || !root.isConnected || panel.inert) return;
      album.take(s.kind, s.key, now, s.canvas);
      s.seen = wants(s.kind); s.canvas.classList.add('here');
      busy = window.setTimeout(one, 70);
    } catch {
      // The choices and the full-size preview still work on low-memory GPUs.
      failed = true; root.classList.add('no-pictures');
    }
  };

  const rowOf = ({ part: p, name, as, options }: Row, page: number) => {
    const row = el('div', `locker-row as-${as} of-${p}`), title = el('h2', '', name), list = el('div', 'locker-list');
    row.dataset.part = p; title.id = `locker-${p}`; row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-labelledby', title.id);
    const inputs = Object.entries(options).map(([key, o]) => {
      const label = el('label', 'locker-choice'), input = el('input'), face = el('span', 'locker-face');
      Object.assign(input, { type: 'radio', name: `locker-${p}`, value: key }); input.setAttribute('aria-label', o.name);
      if (o.color) label.style.setProperty('--c', o.color);
      if (as === 'ball') face.append(el('span', 'locker-swatch'));
      if (as === 'picture') { const canvas = el('canvas'); canvas.width = 200; canvas.height = 194; face.append(canvas); shots.push({ step: page, kind: p as Pictured, key, canvas, seen: '' }); }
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
    const row = el('div', 'locker-row as-number of-number'), title = el('h2', '', 'Number'), value = el('span', 'locker-value'), list = el('div', 'locker-list'), plate = el('label', 'locker-plate'), field = el('input');
    row.dataset.part = 'number'; title.id = 'locker-number'; row.setAttribute('role', 'group'); row.setAttribute('aria-labelledby', title.id);
    const go = (by: 1 | -1) => { at('number'); change({ number: nextNumber(now.number, by) }); };
    const less = button('locker-step', '−'), more = button('locker-step', '+'), none = button('locker-none', 'Take it off', () => { change({ number: null }); field.focus(); });
    less.setAttribute('aria-label', 'Lower number'); more.setAttribute('aria-label', 'Higher number');
    Object.assign(field, { type: 'text', inputMode: 'numeric', autocomplete: 'off', placeholder: '00' });
    for (const [k, v] of Object.entries({ role: 'spinbutton', 'aria-label': 'Number on the chest', 'aria-valuemin': '0', 'aria-valuemax': '99' })) field.setAttribute(k, v);
    for (const [b, by] of [[less, -1], [more, 1]] as const) { // held down, it keeps counting
      let wait = 0, ran = false; const stop = () => clearTimeout(wait);
      b.addEventListener('pointerdown', () => { ran = false; const next = (ms: number) => { wait = window.setTimeout(() => { if (!b.isConnected) return; ran = true; go(by); next(90); }, ms); }; next(420); });
      for (const k of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(k, stop);
      b.addEventListener('click', () => { if (!ran) go(by); ran = false; });
    }
    field.addEventListener('focus', () => field.select());
    field.addEventListener('blur', () => { if (pending) commit(); });
    field.addEventListener('input', () => { at('number'); change({ number: typedNumber(field.value) }); });
    field.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); go(e.key === 'ArrowUp' ? 1 : -1); } });
    draws.push(() => {
      const n = now.number; if (document.activeElement !== field || typedNumber(field.value) !== n) field.value = n === null ? '' : String(n).padStart(2, '0');
      value.textContent = n === null ? 'Type two digits' : ''; none.hidden = n === null; const color = shown() === 'human' ? JERSEYS[now.jersey].color : SHELLS[now.shell].color;
      row.style.setProperty('--c', color); plate.dataset.body = shown(); plate.classList.toggle('dark', bright(color) < 0.5);
      if (n === null) field.removeAttribute('aria-valuenow'); else field.setAttribute('aria-valuenow', String(n));
      field.setAttribute('aria-valuetext', n === null ? 'No number' : String(n));
    });
    row.addEventListener('focusin', () => at('number')); row.addEventListener('pointerdown', () => at('number'));
    plate.append(field); list.append(less, plate, more); row.append(title, value, none, list);
    return row;
  };

  function looks() {
    const box = el('div','locker-looks');
    const note = el('p','locker-tip','Try a whole outfit, then make it yours.');
    const list = el('div','locker-outfits');
    for (const outfit of OUTFITS[shown()]) {
      const card = button('locker-outfit','',() => {
        at(null);
        change(applyOutfit({ ...now, body: shown() },outfit));
      });
      const sample = el('span','locker-palette');
      for (const color of outfit.colors) {
        const dot = el('i'); dot.style.setProperty('--c', color); sample.append(dot);
      }
      const selected = el('span','locker-selected','✓');
      selected.setAttribute('aria-hidden','true');
      card.append(sample,el('strong','',outfit.name),selected);
      draws.push(() => card.setAttribute('aria-pressed',String(wearingOutfit(now,outfit))));
      list.append(card);
    }
    box.append(note,list);
    return box;
  }
  const steps = () => STEPS[shown()];
  const open = (i: number, ask = true, moved = !ask) => {
    const way = i < step ? -1 : 1; step = i;
    [...tabs.children].forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); (t as HTMLElement).tabIndex = k === i ? 0 : -1; });
    [...pages.children].forEach((p, k) => { (p as HTMLElement).hidden = k !== i; }); if (ask || moved) arrive(pages.children[i].children, way);
    tabs.style.setProperty('--at', String(i)); pages.scrollTop = 0; shoot();
    if (ask) at(steps()[i].first);
  };
  tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'What to change');
  // Each kind of body has its own choices, so they are laid out again when it changes.
  let laid: Avatar['body'] | null = null;
  const lay = () => { const first = laid === null; laid = shown(); draws = [drawBody]; shots = []; tabs.replaceChildren(); pages.replaceChildren(); tabs.style.setProperty('--n', String(steps().length)); steps().forEach((s, i) => {
    const tab = button('', s.name, () => open(i)), page = el('div', 'locker-page');
    for (const [k, v] of [['role', 'tab'], ['id', `locker-tab-${i}`], ['aria-controls', `locker-page-${i}`]]) tab.setAttribute(k, v);
    for (const [k, v] of [['role', 'tabpanel'], ['id', `locker-page-${i}`], ['aria-labelledby', `locker-tab-${i}`]]) page.setAttribute(k, v);
    if (!s.rows.length) page.append(looks());
    page.append(...s.rows.map((r) => rowOf(r, i))); if (i === steps().length - 1) page.append(numberRow());
    tabs.append(tab); pages.append(page);
  }); open(0, false, !first); };
  tabs.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
    e.preventDefault(); open((step + by + steps().length) % steps().length); (tabs.children[step] as HTMLElement).focus();
  });

  // Touched on the body: open its choices here, and light the row for a moment.
  const touch = (e: Event) => {
    if (!root.isConnected) return link.removeEventListener('touch', touch);
    const p = (e as CustomEvent<Part>).detail, i = steps().findIndex((s, k) => s.rows.some((r) => r.part === p) || (p === 'number' && k === steps().length - 1)); if (i < 0) return;
    if (i !== step) open(i, false); at(p);
    const row = pages.children[i].querySelector<HTMLElement>(`.of-${p}`); if (!row) return;
    row.querySelector<HTMLElement>('input:checked, .locker-plate input')?.focus({ preventScroll: true });
    row.classList.remove('lit'); void row.offsetWidth; row.classList.add('lit');
  };
  link.addEventListener('touch', touch);
  pages.addEventListener('pointerover', (e) => tell('over', ((e.target as Element).closest<HTMLElement>('.locker-row')?.dataset.part as Part) ?? null)); pages.addEventListener('pointerleave', () => tell('over', null));

  const kinds = el('div', 'locker-kinds'), soon = el('p', 'locker-soon', 'Human is coming in a moment'); soon.id = 'locker-soon'; soon.setAttribute('role', 'status');
  kinds.setAttribute('role', 'group'); kinds.setAttribute('aria-label', 'Kind of athlete');
  const bodies = Object.entries(BODIES).map(([key, o]) => {
    const b = button('', o.name, () => { if (key === shown() || (key === 'human' && !link.human)) return; at('body'); change({ body: key as Avatar['body'] }); });
    b.dataset.is = key; kinds.append(b); return b;
  });
  const drawBody = () => {
    for (const b of bodies) { const off = b.dataset.is === 'human' && !link.human; b.setAttribute('aria-pressed', String(b.dataset.is === shown())); b.setAttribute('aria-disabled', String(off)); if (off) b.setAttribute('aria-describedby', soon.id); else b.removeAttribute('aria-describedby'); }
    soon.hidden = link.human; field.placeholder = `Or write it: ${EXAMPLES[shown()]}`;
    soon.textContent = link.failed ? 'Reopen to retry the human model.' : 'Loading human model…';
    undo.disabled = !previous;
    undo.textContent = reverted ? 'Redo' : 'Undo';
  };
  const human = () => { if (root.isConnected) draw(); else link.removeEventListener('human', human); }; link.addEventListener('human', human);

  const head = el('header', 'locker-head'), foot = el('footer', 'locker-foot'); head.append(el('h1', '', 'Your athlete'), kinds, soon);
  let reverted = false; const field = el('input');
  const undo = button('locker-undo','Undo',() => {
    if (!previous) return;
    const last = previous;
    previous = now; now = last;
    reverted = !reverted;
    at(null); draw(); commit();
  });
  foot.append(undo, button('so-quiet', 'Surprise me', () => { at(null); change(surprise(shown())); }), button('so-go', 'Done', () => ready(true)));
  panel.append(head, tabs, pages, foot);

  // The last step: he turns to the camera, and there is a picture of him to keep.
  const card = el('div', 'so-glass locker-card'), save = button('so-quiet', 'Save a picture', () => void keep()), go = button('so-go', 'Let’s go', () => opts.onDone()), back = button('locker-back', 'Change something', () => ready(false));
  const ready = (on: boolean) => {
    if (pending) commit();
    at(null); panel.inert = on; card.inert = !on; root.classList.toggle('ready', on); finish(on); if (on) { go.focus({ preventScroll: true }); gone(); } else (tabs.children[step] as HTMLElement).focus({ preventScroll: true });
  };
  const keep = async () => {
    if (save.disabled) return;
    save.disabled = true;
    const blob = await link.picture?.().catch(() => null), say = (t: string) => { save.textContent = t; setTimeout(() => { save.textContent = 'Save a picture'; }, 2200); };
    save.disabled = false;
    if (!blob) return say('No picture this time');
    const a = el('a'), url = URL.createObjectURL(blob); a.href = url; a.download = `somatic${now.number === null ? '' : `-${String(now.number).padStart(2, '0')}`}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 4000); say('Saved');
  };
  const pair = el('div', 'locker-foot'); pair.append(save, go); card.append(el('h2', '', 'That’s you.'), back, pair); card.inert = true; card.setAttribute('role', 'group'); card.setAttribute('aria-label', 'Your athlete is ready');
  card.addEventListener('keydown', (e) => { if (e.key === 'Escape') ready(false); });

  // A whole look that comes from outside, like one that was said.
  const look = (e: Event) => { if (root.isConnected) change((e as CustomEvent<Avatar>).detail); else link.removeEventListener('look', look); }; link.addEventListener('look', look);
  const ask = opts.words && el('form', 'so-glass locker-words');
  if (ask) {
    Object.assign(field, { type: 'text', autocomplete: 'off' }); field.setAttribute('aria-label', 'Write the look you want'); ask.append(field);
    ask.addEventListener('submit', (e) => { e.preventDefault(); const next = field.value.trim() && opts.words!(field.value, now); if (next) { field.value = ''; at(null); change(next); } else if (field.value.trim()) { ask.classList.remove('no'); void ask.offsetWidth; ask.classList.add('no'); field.select(); } });
    root.append(ask);
  }

  // Said once, then gone: when the player has turned it, or after a few seconds.
  const hint = el('p', 'so-glass locker-hint', 'Drag to turn it. Scroll to come closer.');
  const seen = new AbortController(), gone = () => { hint.classList.add('gone'); seen.abort(); };
  for (const k of ['pointerdown', 'wheel']) window.addEventListener(k, (e) => { if (!panel.contains(e.target as Node)) gone(); }, { signal: seen.signal, passive: true });
  const hide = setTimeout(gone, 7000);
  // Locker panels are replaced on navigation. Release observers and timers
  // even if the next visit never emits another 'touch' or 'human' event.
  const observer = new MutationObserver(() => {
    if (root.isConnected) return;
    observer.disconnect();
    clearTimeout(hide); clearTimeout(busy); clearTimeout(pending);
    seen.abort();
    link.removeEventListener('human',human);
    link.removeEventListener('touch',touch);
    link.removeEventListener('look',look);
  });
  observer.observe(host,{childList:true});
  root.append(panel, card, hint); host.replaceChildren(root); draw();
}
