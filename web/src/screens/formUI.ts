/** Keep dynamic copy out of SVG and HTML markup. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string) {
  const node = document.createElement(tag);
  if (cls) node.className = 'sf-' + cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

const paths = {
  players: 'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M11.5 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM16 4a3.5 3.5 0 0 1 0 7M17 14a5 5 0 0 1 5 5v1',
  external: 'M14 4h6v6M20 4 10 14M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
  logo: 'M22 4H10L3 11H14M2 20H14L21 13H10',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  fire: 'M12 22c-8 0-11-8-6-14 0 3 2 4 2 4s-1-6 5-10c-1 5 6 7 6 13 0 4-3 7-7 7Zm0 0c-5-1-3-5 0-8 0 3 5 5 0 8Z',
  angle: 'm7 10 5 5 5-5',
  arrow: 'M4 12h15M13 5l7 7-7 7',
  back: 'M20 12H5m6 7-7-7 7-7',
  check: 'm5 12 5 5L20 6',
  close: 'M6 6l12 12M6 18 18 6',
  lock: 'M7 10V7a5 5 0 1 1 10 0v3M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Zm6 5v2',
  star: 'm12 2 3 6.5 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3L7 14.5l-5-5 7-1z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  scan: 'M3 8V5q0-2 2-2h3m8 0h3q2 0 2 2v3m0 8v3q0 2-2 2h-3m-8 0H5q-2 0-2-2v-3M3 12h18',
  camera: 'M5 5h9q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2Zm11 5 6-4v12l-6-4',
  upload: 'M4 15v4q0 2 2 2h12q2 0 2-2v-4M12 15V3M6 9l6-6 6 6',
  retry: 'M4 11a8 8 0 1 1 2 7M4 4v7h7',
  play: 'M7 4v16l13-8Z',
  stop: 'M5 5h14v14H5z',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
};
export function icon(name: keyof typeof paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'sf-icon sf-i-' + name);
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', paths[name]);
  svg.append(p);
  return svg;
}

export function button(label: string, action: () => void, cls = 'button', glyph?: keyof typeof paths) {
  const node = el('button', cls, label);
  node.type = 'button';
  if (cls === 'primary') node.classList.add('so-go');
  if (cls === 'button') node.classList.add('so-quiet');
  if (glyph) node.prepend(icon(glyph));
  node.onclick = action;
  return node;
}

export function stars(count: number) {
  const row = el('span','stars');
  row.setAttribute('aria-label', count + ' of 3 stars');
  for (let i = 0; i < 3; i++) {
    const star = icon('star');
    if (i < count) star.classList.add('sf-filled');
    row.append(star);
  }
  return row;
}
