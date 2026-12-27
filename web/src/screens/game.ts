import { isJump, type GameSpec, type GameState } from '../contract';
import { feedback, progress, lastJump, movement, repKey } from './stats';
import { el, icon, mount } from './ui';

function write(node: HTMLElement, text: string) {
  if (node.textContent !== text) node.textContent = text;
}

function counter(symbol: 'star' | 'fire', label: string) {
  const box = el('div', 'sm-counter');
  const name = el('span', '', label);
  const value = el('strong');
  name.prepend(icon(symbol));
  box.append(name, value);
  return { box, value };
}

const symbols = { good: 'check', retry: 'repeat', ready: 'play', rest: 'pause', unseen: 'eyeOff' } as const;

function createGame() {
  const view = el('section', 'sm-hud');
  const header = el('header', 'sm-hud-top');
  const game = el('div', 'sm-game-name');
  const title = el('h1');
  const saved = el('span', 'sm-saved', 'Saved game');
  game.append(title, saved);

  const meter = el('div', 'sm-meter');
  const setLabel = el('span');
  const track = el('div', 'sm-track');
  const fill = el('div');
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', 'Game progress');
  track.append(fill);
  meter.append(setLabel, track);

  const score = counter('star', 'Score'), streak = counter('fire', 'Streak');
  header.append(game, meter, score.box, streak.box);

  const count = el('div', 'sm-count');
  const exercise = el('span'), rep = el('strong'), target = el('span', 'sm-out-of');
  count.append(exercise, rep, target);
  const cue = el('div', 'sm-cue');
  cue.setAttribute('role', 'status');
  cue.setAttribute('aria-atomic', 'true');
  const marker = el('span', 'sm-marker');
  const words = el('div'), message = el('strong'), detail = el('p');
  const announcement = el('span', 'sm-a11y');
  words.append(announcement, message, detail);
  cue.append(marker, words);
  view.append(header, count, cue);

  // Store scalar keys, since the engine may reuse and mutate its state object.
  let lastRep: string | null = null, lastFraction = -1;
  function update(spec: GameSpec, state: GameState, isSaved: boolean) {
    const bar = progress(spec, state);
    const cueData = feedback(spec, state);
    write(title, spec.title);
    if (saved.hidden === isSaved) saved.hidden = !isSaved;
    write(setLabel, `Set ${bar.set} of ${spec.sets}`);
    if (bar.fraction !== lastFraction) {
      fill.style.transform = `scaleX(${bar.fraction})`;
      track.setAttribute('aria-valuenow', String(Math.round(bar.fraction * 100)));
      lastFraction = bar.fraction;
    }
    write(score.value, String(state.score));
    write(streak.value, String(state.streak));

    const jump = isJump(spec.exercise), cm = lastJump(spec.exercise, state);
    // A lesson for another movement brings its own name. Its exercise is only the closest of the four.
    const { move } = spec as GameSpec & { move?: { name: string } };
    write(exercise, jump ? `${movement(spec.exercise)} · ${bar.rep}/${spec.repsPerSet}` : move?.name ?? movement(spec.exercise));
    write(rep, jump ? cm !== null ? String(Math.round(cm)) : bar.rep ? 'Not seen' : '—' : String(bar.rep));
    rep.classList.toggle('sm-jump', jump);
    rep.classList.toggle('sm-missing', jump && cm === null && bar.rep > 0);
    write(target, jump ? cm !== null ? ' cm' : '' : ` / ${spec.repsPerSet}`);
    write(announcement, `Set ${bar.set}, ${jump ? 'jump' : 'rep'} ${bar.rep}. `);
    write(message, cueData.text);
    write(detail, cueData.detail);
    if (cue.dataset.tone !== cueData.tone) {
      cue.dataset.tone = cueData.tone;
      marker.replaceChildren(icon(symbols[cueData.tone]));
    }
    const key = repKey(state);
    if (key && lastRep !== key
        && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      for (const node of [rep, cue, ...(state.streak ? [streak.box] : [])]) {
        node.animate([{ scale: '0.94' }, { scale: '1.055', offset: 0.45 }, { scale: '1' }], { duration: 310 });
      }
    }
    lastRep = key;
  }
  return { view, update };
}

const games = new WeakMap<HTMLElement, ReturnType<typeof createGame>>();

export function gameScreen(host: HTMLElement, spec: GameSpec, state: GameState, opts?: { saved?: boolean }): void {
  let screen = games.get(host);
  if (!screen || screen.view.parentNode !== host) {
    screen = createGame();
    games.set(host, screen);
    mount(host, screen.view);
  }
  screen.update(spec, state, !!opts?.saved);
  if (host.hidden) host.hidden = false;
}
