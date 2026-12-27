import '@fontsource-variable/saira/wdth.css';
import '../style.css';
import { FAKE_REPS, PUSHUP_GAME, SQUAT_GAME } from '../fixtures';
import type { GameSpec, GameState, Rep } from '../contract';
import { COLD, Stage } from '../stage';
import { gameScreen, goalScreen, resultScreen } from './index';
import { sampleMove } from './sample';
import { assess } from './stats';
import { el, icon } from './ui';
import './preview.css';

const host = document.getElementById('screens')!;
const controls = document.getElementById('preview')!;
const exercise = document.querySelector<HTMLSelectElement>('#exercise')!;
const next = document.querySelector<HTMLButtonElement>('#next')!;
const phases = ['Goal', 'Waiting', 'Error', 'Ready', 'Playing', 'Rest', 'Result'] as const;
type Phase = typeof phases[number];
let phase: Phase = 'Goal';
let timer: number;

// The live 3D body, moved by sample frames. main.ts does the same with frames from the camera.
const stage = new Stage(document.getElementById('stage')!, 'right');
const speed = document.getElementById('speed')!;
let drawn = 0, since = performance.now();
function draw(now: number) {
  requestAnimationFrame(draw);
  drawn++;
  if (now - since >= 1000) {
    speed.textContent = `${Math.round((drawn * 1000) / (now - since))} frames a second`;
    drawn = 0;
    since = now;
  }
  // The other screens cover the whole window.
  if (phase !== 'Ready' && phase !== 'Playing' && phase !== 'Rest') return;
  const move = exercise.value === 'squat' ? 'squat' : 'pushup';
  stage.show(sampleMove(move, phase === 'Playing' ? now : 0), COLD);
  stage.leaveRoom(0.14);
  stage.look(0.3);
  stage.render();
}
controls.querySelector('strong')!.prepend(icon('lab'));

// Deterministic samples for the preview only. The live screens take GameState from main.
function sampleGame(spec: GameSpec, screen: Phase, set: number, rep: number) {
  const reps: Rep[] = [];
  const sequence = [0, 1, 2, 3, 4, 0, 0, 0, 1, 0, 0, 0];
  const amount = (set - 1) * spec.repsPerSet + rep;
  let score = 0, streak = 0, form = 1, cue: string | null = null;
  for (let i = 0; i < amount; i++) {
    const source = FAKE_REPS[sequence[i % sequence.length]];
    const start = (i + 1) * 2500;
    const bottom = start + (source.bottom - source.start);
    const rep = { ...source, n: i + 1, start, bottom, end: start + (source.end - source.start) };
    reps.push(rep);
    const result = assess(spec.rules, rep);
    score += result.points;
    if (result.outcome === 'good') streak++;
    if (result.outcome === 'retry') streak = 0;
    if (result.seen) form = result.passed / result.seen;
    cue = result.cue;
  }
  const state: GameState = {
    phase: screen === 'Result' ? 'done' : screen === 'Rest' ? 'rest' : screen === 'Ready' ? 'ready' : 'playing',
    set, rep, score, streak, form, cue: rep ? cue : null, last: rep ? reps.at(-1)! : null,
  };
  return { state, reps };
}

function show(screen: Phase, set = 1, rep = 1) {
  clearTimeout(timer);
  phase = screen;
  const spec = exercise.value === 'squat' ? SQUAT_GAME : PUSHUP_GAME;
  for (const [name, button] of buttons) button.setAttribute('aria-pressed', String(name === phase));
  next.hidden = true;

  if (phase === 'Goal' || phase === 'Waiting' || phase === 'Error') {
    goalScreen(host, {
      busy: phase === 'Waiting',
      error: phase === 'Error' ? 'Couldn’t build that game. Try another goal.' : null,
      onGoal(goal) {
        if (/squat|leg/i.test(goal)) exercise.value = 'squat';
        else if (/push/i.test(goal)) exercise.value = 'pushup';
        show('Waiting');
        timer = window.setTimeout(() => show('Ready'), 1400);
      },
    });
    const input = host.querySelector('input')!;
    if (phase === 'Waiting' && !input.value) input.value = spec.goal;
    return;
  }

  if (phase === 'Ready') rep = 0;
  if (phase === 'Result') set = spec.sets;
  if (phase === 'Rest' || phase === 'Result') rep = spec.repsPerSet;
  const { state, reps } = sampleGame(spec, phase, set, rep);
  if (phase === 'Result') {
    resultScreen(host, spec, state, reps, { saved: true, onNew: () => show('Goal'), onAgain: () => show('Ready') });
    return;
  }
  stage.setForm(state.form);
  gameScreen(host, spec, state, { saved: true });
  next.hidden = false;
  const endOfSet = rep === spec.repsPerSet;
  const finished = endOfSet && set === spec.sets;
  next.textContent = phase === 'Ready' ? 'Start set' : phase === 'Rest' ? 'Next set'
    : finished ? 'See results' : endOfSet ? 'Rest' : 'Next rep';
  next.onclick = () => {
    if (phase === 'Ready') show('Playing', 1, 0);
    else if (phase === 'Rest') show('Playing', set + 1, 0);
    else if (finished) show('Result');
    else if (endOfSet) show('Rest', set);
    else show('Playing', set, rep + 1);
  };
}

const buttons = new Map<Phase, HTMLButtonElement>();
for (const name of phases) {
  const button = el('button', '', name);
  button.type = 'button';
  button.onclick = () => show(name);
  controls.querySelector('div')!.append(button);
  buttons.set(name, button);
}
exercise.onchange = () => show(phase);
show('Goal');
requestAnimationFrame(draw);
