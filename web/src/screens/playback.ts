import type { CourtView, View } from '../form/types';
import { el as element, button } from './formUI';
import './playback.css';

/** Use the same choices in a smaller native menu when space is tight. */
function choices<T extends string>(label: string, options: [T, string][], pick: (value: T) => void) {
  const group = element('div', 'pb-options');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const menu = element('select', 'pb-menu');
  menu.setAttribute('aria-label', label);
  const select = (index: number) => {
    menu.selectedIndex = index;
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    pick(options[index][0]);
  };
  const buttons = options.map(([key, title], i) => {
    menu.add(new Option(title, key));
    return button(title, () => select(i), 'pb-choice');
  });
  menu.onchange = () => select(menu.selectedIndex);
  group.append(...buttons, menu);
  select(0);
  return group;
}

/**
 * The court is the clock. Let the film decode continuously, correcting drift when
 * the court loops or changes speed. On a pause or a scrub, seek to the exact pose.
 */
function linkFilm(film: HTMLVideoElement) {
  film.muted = true;
  film.playsInline = true;
  let last = NaN, previous = 0, started = false;
  return (t: number, playing: boolean) => {
    if (film.readyState < 1 || film.error) return;
    const now = performance.now();
    const rate = (t - last) / (now - previous);
    previous = now;
    last = t;
    const seconds = Math.max(0, Math.min(t / 1000, film.duration || Infinity));
    if (!playing || film.ended) {
      if (!film.paused) film.pause();
      started = false;
    }
    if (!film.seeking && Math.abs(film.currentTime - seconds) > (playing && !film.paused ? 0.06 : 0.001)) {
      film.currentTime = seconds;
    }
    if (playing && rate > 0 && rate <= 1.3) {
      const speed = rate < 0.48 ? 0.25 : rate < 0.85 ? 0.7 : 1;
      if (film.playbackRate !== speed) film.playbackRate = speed;
    }
    // A browser can refuse play(). In that case the paused film still follows by seeking.
    if (playing && !started && !film.ended) {
      started = true;
      void film.play().catch(() => {});
    }
  };
}

/** Reuse this transport for every attempt. Call refresh after court.show. */
export function playback(court: CourtView, film?: HTMLVideoElement) {
  const el = element('section', 'playback');
  el.setAttribute('aria-label', 'Replay controls');
  const line = element('div', 'pb-line'), marks = element('div', 'pb-marks');
  const range = element('input', 'pb-range');
  range.type = 'range';
  range.step = '1';
  range.disabled = true;
  range.setAttribute('aria-label', 'Replay time');
  const row = element('div', 'pb-row');
  const current = element('span', 'pb-now'), length = element('span', 'pb-duration');
  const clock = element('span', 'pb-clock');
  clock.append(current, length);
  const sync = film && linkFilm(film);
  const toggle = button('', () => {
    if (court.playing) court.pause();
    else court.play();
    reflectPlay();
  }, 'pb-toggle');
  const reflectPlay = () => {
    const label = court.playing ? 'Pause' : 'Play';
    if (toggle.title === label) return;
    toggle.title = label;
    toggle.setAttribute('aria-label', label);
    toggle.classList.toggle('is-playing', court.playing);
  };
  const speed = choices('Playback speed', [['slow', 'Slow motion'], ['real', 'Real speed']], v => court.speed(v === 'slow' ? 0.25 : 1));
  const view = choices<View>('Camera angle', [['follow', 'Follow'], ['side', 'Side'], ['front', 'Front'], ['back', 'Back']], v => court.view(v));
  row.append(toggle, clock, speed, view);
  line.append(range);
  el.append(marks, line, row);

  let from = NaN, to = NaN, previous = NaN;
  let labels: { t: number; button: HTMLButtonElement }[] = [];
  const percent = (t: number) => to > from ? Math.max(0, Math.min(1, (t - from) / (to - from))) : 0;
  // Keep the ticks at their true times even if adjacent labels need to move apart.
  function placeLabels() {
    const width = marks.clientWidth;
    if (!width || !labels.length || !(to > from)) return;
    marks.style.visibility = 'visible';
    marks.style.setProperty('--pb-max', width / labels.length + 'px');
    const sizes = labels.map(m => m.button.offsetWidth);
    let edge = 0;
    const starts = labels.map(({ t }, i) => {
      const start = Math.max(edge, width * percent(t) - sizes[i] / 2);
      edge = start + sizes[i];
      return start;
    });
    edge = width;
    for (let i = labels.length - 1; i >= 0; i--) {
      const { button: b, t } = labels[i];
      edge = Math.min(starts[i], edge - sizes[i]);
      b.style.left = edge + 'px';
      b.style.setProperty('--pb-tick', width * percent(t) - edge + 'px');
    }
  }
  function seek(t: number) {
    court.seek(t);
    reflectPlay();
    sync?.(t, false);
  }
  range.oninput = () => seek(range.valueAsNumber);
  range.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    range.valueAsNumber += (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 500 : 33);
    seek(range.valueAsNumber);
  };
  const resize = new ResizeObserver(placeLabels);
  resize.observe(marks);
  function refresh() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) court.pause();
    previous = from = to = NaN;
    marks.style.visibility = 'hidden';
    range.disabled = true;
    // Demo tracks without named moments only support real speed.
    speed.hidden = !court.moments.length;
    labels = court.moments.map(({ label, t }) => {
      const b = button('', () => seek(t), 'pb-mark');
      b.append(element('span', 'pb-caption', label));
      b.title = label;
      return { t, button: b };
    });
    marks.replaceChildren(...labels.map(m => m.button));
    reflectPlay();
  }
  refresh();
  const unsubscribe = court.onTime((t, start, end) => {
    reflectPlay();
    sync?.(t, court.playing);
    if (previous === t && from === start && to === end) return;
    previous = t;
    if (from !== start || to !== end) {
      from = start;
      to = end;
      range.min = String(start);
      range.max = String(end);
      range.disabled = end <= start;
      length.textContent = ' / ' + ((end - start) / 1000).toFixed(2) + ' s';
      placeLabels();
    }
    range.value = String(t);
    line.style.setProperty('--pb-fill', percent(t) * 100 + '%');
    const elapsed = ((t - from) / 1000).toFixed(2);
    if (current.textContent !== elapsed) {
      current.textContent = elapsed;
      range.setAttribute('aria-valuetext', elapsed + ' seconds');
    }
    labels.forEach((m, i) => {
      m.button.classList.toggle('is-current', t >= m.t && t < (labels[i + 1]?.t ?? Infinity));
    });
  });

  return {
    el, refresh,
    destroy() {
      unsubscribe();
      resize.disconnect();
      film?.pause();
      el.remove();
    },
  };
}
