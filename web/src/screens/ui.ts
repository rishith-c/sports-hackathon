import './screens.css';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

const paths = {
  mark: '<path fill="currentColor" stroke="none" d="M0 15 10 1h13l-9 10h9L12 23H2l7-8Z"/><path d="M3 6h2M1 10h2"/>',
  arrow: '<path d="M3 12h17m-7-7 7 7-7 7"/>',
  repeat: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>',
  target: '<circle cx="11" cy="13" r="9"/><circle cx="11" cy="13" r="4.5"/><path d="M11 13 20 4m-3 3V4l3-3v3h3l-3 3Z"/>',
  weight: '<g transform="rotate(-35 12 12)"><path d="M1 11v2m22-2v2M7 12h10"/><rect x="3" y="6" width="4" height="12" rx="1.5"/><rect x="17" y="6" width="4" height="12" rx="1.5"/></g>',
  bolt: '<path fill="currentColor" d="M14 2 4 14h7l-1 8 10-13h-7Z"/>',
  timer: '<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m0 8 3-4m3-3 2-2"/>',
  star: '<path fill="#ffc641" stroke="#e99118" d="m12 1 3.4 6.9 7.5 1.2-5.4 5.4 1.2 7.5-6.7-3.5L5.3 22l1.2-7.5-5.4-5.4 7.5-1.2Z"/><path d="m12 6-2 4" stroke="#fff3b6"/>',
  fire: '<path fill="#ff5b36" stroke="none" d="M13 0c2 8-5 7-2 14 2-1 6-5 6-9 10 10 3 19-5 19C4 24-1 16 5 8c0 2 1 3 2 4-1-6 5-7 6-12Z"/><path fill="#ffd24e" stroke="none" d="M15 12c0 3-4 4-4 7l-2-3q-5 8 3 8 7-1 3-12Z"/>',
  check: '<path d="m4 13 5 5L21 6" stroke-width="3.5"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="5"/>',
  play: '<path d="M6 4v16l14-8Z" fill="currentColor"/>',
  eyeOff: '<path d="m2 2 20 20M4 5q-2 2-3 7 7 10 15 6M9 5q8-2 14 7l-3 4M9 9q-2 8 6 6"/>',
  reps: '<path d="M3 8h18l-4-4M21 16H3l4 4"/>',
  lab: '<path d="M9 2h6m-5 0v7L3 19q-1 3 2 3h14q3 0 2-3L14 9V2M7 14h10"/>',
  back: '<path d="M21 12H3m8-8-8 8 8 8"/>',
  learn: '<path d="M3 20V4q5-2 9 1 4-3 9-1v16q-5-2-9 1-4-3-9-1ZM12 5v16"/>',
  compete: '<path d="M6 5H2q0 7 6 7m10-7h4q0 7-6 7M12 15v5m-4 1h8M6 3h12q0 12-6 12T6 3Z"/>',
  me: '<path d="M7.5 7a4.5 4.5 0 1 0 9 0 4.5 4.5 0 1 0-9 0ZM3.5 21c0-9 17-9 17 0"/>',
  lock: '<path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm6 4v3"/>',
  airpods: '<path d="M7 7q-5 1-5 5v4q0 2 4 2h1V7Zm10 0q5 1 5 5v4q0 2-4 2h-1V7ZM4 10a8 8 0 0 1 16 0"/>',
};

export type Icon = keyof typeof paths;

export function icon(name: keyof typeof paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'sm-icon sm-' + name);
  // Only the fixed paths above are markup. Game and user text always use textContent.
  svg.innerHTML = paths[name];
  return svg;
}

export function brand(saved = false) {
  const header = el('header', 'sm-brand');
  const wordmark = el('span', 'sm-logo', 'Somatic');
  wordmark.prepend(icon('mark'));
  header.append(wordmark);
  if (saved) header.append(el('span', 'sm-saved', 'Saved game'));
  return header;
}

export function art(src: string, className: string) {
  const img = el('img', className);
  img.src = src;
  img.alt = '';
  img.draggable = false;
  return img;
}

export function mount(host: HTMLElement, view: HTMLElement) {
  host.classList.add('somatic-screens');
  host.replaceChildren(view);
  host.hidden = false;
  host.scrollTop = 0;
}
export function button(label: string, className: string, click: () => void, symbol?: Icon) {
  const node = el('button', className, label);
  node.type = 'button';
  node.onclick = click;
  if (symbol) node.prepend(icon(symbol));
  return node;
}

export function stars(earned: number) {
  const row = el('span', 'sm-stars');
  row.setAttribute('role', 'img');
  row.setAttribute('aria-label', `${earned} of 3 stars`);
  for (let i = 0; i < 3; i++) {
    const star = icon('star');
    if (i >= earned) star.classList.add('sm-empty');
    row.append(star);
  }
  return row;
}
