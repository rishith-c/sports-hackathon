import { type CameraInfo, type CameraState, cameraHelp, cameraName, pickCamera } from '../camera';
import { button, el } from './game';
import './tokens.css';
import './camera-pick.css';

export interface CameraPickOptions {
  /** A small live picture, or null when that would ask a question or stop the picture in use. */
  preview(id: string): Promise<MediaStream | null>;
  endPreviews(): void;
  /** null: by itself, the iPhone first. */
  choose(id: string | null): void;
  again(): void;
  practice(): void;
  openClip?(path: string): void;
}

const HEAD: Partial<Record<NonNullable<CameraState['why']>, string>> = {
  asking: 'The browser asks for the camera', refused: 'The camera is blocked', dismissed: 'The camera needs your yes', system: 'The Mac blocks the camera',
  insecure: 'No camera on this address', none: 'No camera found', busy: 'The camera is taken', black: 'The camera sees only black', frozen: 'The camera stands still',
};
const label = (c: CameraInfo) => { const n = cameraName(c); return n === 'your iPhone' ? c.label.replace(/ camera$/i, '') : n[0].toUpperCase() + n.slice(1); };

/**
 * Three quiet things on one place: a line when the camera changed, help when a screen needs a camera and there is none,
 * and, for who wants it, a panel with a live picture of each camera. It opens no camera itself.
 */
export function cameraPick(host: HTMLElement, on: CameraPickOptions) {
  const root = el('div', 'cp so'), line = el('p', 'cp-line so-glass'), help = el('section', 'cp-help so-glass'), panel = el('section', 'cp-panel so-glass');
  line.setAttribute('role', 'status');
  const head = el('h2'), what = el('p', 'cp-what');
  const again = button('Try again', 'so-go', () => on.again());
  let clip: string | null = null;
  const upload = button('Grade a clip', 'so-quiet', () => { if (clip) on.openClip?.(clip); });
  help.append(head, what, el('div', 'cp-row', again, upload, button('Practice with a made-up player', 'so-quiet', () => on.practice())));
  const title = el('h2', '', 'Choose a camera'), tiles = el('div', 'cp-tiles'), done = button('Done', 'so-quiet', () => close());
  title.id = 'cp-title';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-labelledby', title.id);
  tiles.setAttribute('role', 'group');
  tiles.setAttribute('aria-label', 'Cameras');
  const auto = button('Choose for me, iPhone first', 'so-quiet cp-auto', () => on.choose(null));
  panel.append(title, tiles, el('div', 'cp-row', auto, done));
  line.hidden = help.hidden = panel.hidden = true;
  root.append(line, help, panel);
  host.append(root);

  let state: CameraState | null = null, built = '', back: Element | null = null;
  const tile = new Map<string, { box: HTMLButtonElement; word: HTMLElement }>();

  function build(s: CameraState) {
    on.endPreviews();
    tile.clear();
    tiles.replaceChildren(...s.cameras.map((c) => {
      const video = el('video'), word = el('small'), box = button('', 'cp-tile', () => on.choose(c.id));
      video.muted = video.playsInline = true;
      video.dataset.mirror = String(c.id === s.current?.id ? !!s.mirror : cameraName(c) === 'the Mac\'s own camera' || cameraName(c) === 'the front camera');
      box.append(el('span', 'cp-view', video), el('b', '', label(c)), word);
      tile.set(c.id, { box, word });
      void on.preview(c.id).then((stream) => {
        if (!box.isConnected) return;
        box.dataset.picture = stream ? 'live' : 'none';
        if (stream) { video.srcObject = stream; void video.play().catch(() => {}); }
      });
      return box;
    }));
  }

  function open() {
    if (!state || !panel.hidden) return;
    back = document.activeElement;
    built = '';
    panel.hidden = false;
    draw(state);
    (tiles.querySelector<HTMLElement>('[aria-pressed=true]') ?? done).focus({ preventScroll: true });
  }
  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    tiles.replaceChildren();
    on.endPreviews();
    (back as HTMLElement | null)?.focus?.({ preventScroll: true });
  }
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !panel.hidden) { e.stopPropagation(); close(); } };
  addEventListener('keydown', key, true);

  function draw(s: CameraState, o: { needed?: boolean; clip?: string | null } = {}) {
    clip = o.clip ?? null;
    upload.hidden = !clip || !on.openClip;
    state = s;
    const note = s.note ?? '';
    // The old words stay while the line goes away.
    if (note) line.textContent = note;
    line.hidden = !line.textContent;
    line.dataset.on = String(!!note);
    const why = s.why ?? (s.phase === 'blocked' ? 'refused' : s.phase === 'none' ? 'none' : null);
    help.hidden = !o.needed || !why || !panel.hidden || (s.phase === 'starting' && why !== 'asking');
    if (why && !help.hidden) {
      const h = HEAD[why] ?? 'No camera found', w = cameraHelp(why);
      if (head.textContent !== h) head.textContent = h;
      if (what.textContent !== w) what.textContent = w;
      again.hidden = why === 'insecure' || why === 'black';
    }
    if (panel.hidden) return;
    const now = JSON.stringify([s.cameras, s.current?.id]);
    if (now !== built) { built = now; build(s); }
    const best = pickCamera(s.cameras, null);
    for (const [id, { box, word }] of tile) {
      const used = id === s.current?.id && s.phase === 'live';
      box.setAttribute('aria-pressed', String(id === s.current?.id));
      const text = used ? `In use, ${s.arriving ?? '…'} pictures a second` : id === s.current?.id ? 'Starting' : id === best?.id ? 'Best for this' : 'Press to use';
      if (word.textContent !== text) word.textContent = text;
    }
    auto.hidden = !s.chosen;
    title.textContent = s.cameras.length ? 'Choose a camera' : 'No camera found';
  }

  return { draw, open, close, leave() { close(); removeEventListener('keydown', key, true); root.remove(); } };
}
