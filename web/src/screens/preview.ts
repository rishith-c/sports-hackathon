import '@fontsource-variable/saira/wdth.css';
import '../style.css';
import { FAKE_REPS, FAKE_JUMPS, PUSHUP_GAME, SQUAT_GAME, BROAD_GAME, HIGH_GAME } from '../fixtures';
import { isJump, type GameSpec, type GameState, type Rep } from '../contract';
import { COLD, SolidBody, Stage } from '../stage';
import { currentLesson, finishLesson, finishOwnGoal, lessonById, LESSONS, newProgress, UNITS, type Lesson } from '../learn';
import { gameScreen, goalScreen, lessonScreen, pathScreen, resultScreen } from './index';
import { sampleMove } from './sample';
import { assess } from './stats';
import { button, el, icon, mount } from './ui';
import './preview.css';

const host = document.getElementById('screens')!;
const exercise = document.querySelector<HTMLSelectElement>('#exercise')!;
const player = document.querySelector<HTMLSelectElement>('#player')!;
const selector = document.querySelector<HTMLSelectElement>('#phase')!;
const next = document.querySelector<HTMLButtonElement>('#next')!;
const phases = ['Home', 'Goal', 'Waiting', 'Error', 'Lesson', 'Ready', 'Playing', 'Rest', 'Result', 'Unseen'] as const;
type Phase = typeof phases[number];
const games = [BROAD_GAME, HIGH_GAME, PUSHUP_GAME, SQUAT_GAME];
let phase: Phase = 'Home';
let timer: number;
let lesson: Lesson | null = null;
let spec = BROAD_GAME;
const now = new Date();
const stageHost = document.getElementById('stage')!;
const stage = new Stage(stageHost, 'right');
stage.setBody(new SolidBody('right', '#eef2ff'));
const speed = document.getElementById('speed')!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let drawn = 0, since = performance.now();
function draw(time: number) {
  requestAnimationFrame(draw);
  if (phase !== 'Ready' && phase !== 'Playing' && phase !== 'Rest') return;
  drawn++;
  if (time - since >= 1000) {
    speed.textContent = `${Math.round(drawn * 1000 / (time - since))} fps`;
    drawn = 0;
    since = time;
  }
  stage.show(sampleMove(spec.exercise, phase === 'Playing' && !reduced.matches ? time : 0), COLD);
  stage.look(0.3);
  stage.render();
}
document.querySelector('#preview strong')!.prepend(icon('lab'));

// Keep a fixed margin throughout a set, even when cue text changes.
new ResizeObserver(() => {
  stage.leaveRoom(stageHost.clientWidth < 700 ? .16 : .19);
}).observe(stageHost);

function sampleGame(game: GameSpec, screen: Phase, set: number, rep: number, perfect = false) {
  const reps: Rep[] = [];
  const samples = isJump(game.exercise) ? FAKE_JUMPS : FAKE_REPS;
  const amount = (set - 1) * game.repsPerSet + rep;
  let score = 0, streak = 0, form = 1, cue: string | null = null;
  for (let i = 0; i < amount; i++) {
    const source = samples[perfect ? 0 : i % samples.length];
    const current = { ...source, n: i + 1 };
    for (const rule of game.rules) {
      if (perfect) current[rule.metric] = rule.value;
      if (screen === 'Unseen') current[rule.metric] = null;
    }
    if (screen === 'Unseen') {
      current.distanceCm = null;
      current.heightCm = null;
    }
    reps.push(current);
    const result = assess(game.rules, current);
    score += result.points;
    if (result.outcome === 'good') streak++;
    if (result.outcome === 'retry') streak = 0;
    if (result.seen) form = result.passed / result.seen;
    cue = result.cue;
  }
  const state: GameState = {
    phase: screen === 'Result' || screen === 'Unseen' ? 'done' : screen === 'Rest' ? 'rest' : screen === 'Ready' ? 'ready' : 'playing',
    set, rep, score, streak, form, cue: rep ? cue : null, last: rep ? reps.at(-1)! : null,
  };
  return { state, reps };
}

function samplePlayer() {
  let p = newProgress();
  const count = player.value === 'New' ? 0 : player.value === 'Finished' ? LESSONS.length : 1;
  for (const [i, item] of LESSONS.slice(0, count).entries()) {
    const game = item.spec;
    const { state, reps } = sampleGame(game, 'Result', game.sets, game.repsPerSet, true);
    const date = new Date(now);
    date.setDate(date.getDate() - count + i + 1);
    p = finishLesson(p, item, state, reps, date).progress;
  }
  return p;
}

// Practice progress never touches the player's saved data.
let progress = samplePlayer();
function home(busy = false, error: string | null = null) {
  pathScreen(host, {
    units: UNITS, progress, now, busy, error, onGoal: goal => plan(goal, true),
    onLesson(id) { lesson = lessonById(id); show('Lesson'); },
    onCompete() {
      const view = el('section', 'sm-page sm-lesson');
      const content = el('div', 'sm-instructions');
      content.append(el('h1', '', 'Compete'), el('p', 'sm-meta', 'No sample competitions yet.'),
        button('Back to lessons', 'sm-primary', () => show('Home')));
      view.append(content);
      mount(host, view);
    },
  });
}

function plan(goal: string, fromHome: boolean) {
  const match = /high|vertical/i.test(goal) ? HIGH_GAME : /jump|leap/i.test(goal) ? BROAD_GAME
    : /squat|leg/i.test(goal) ? SQUAT_GAME : /push/i.test(goal) ? PUSHUP_GAME : null;
  if (fromHome) home(true);
  else show('Waiting');
  timer = window.setTimeout(() => {
    if (!match) {
      const error = 'This preview has saved games for jumps, push-ups and squats.';
      if (fromHome) home(false, error);
      else show('Error');
      return;
    }
    lesson = null;
    exercise.value = match.exercise;
    show('Ready');
  }, 950);
}

function show(screen: Phase, set = 1, rep = 1, played = false) {
  clearTimeout(timer);
  if (speed.hidden) { since = performance.now(); drawn = 0; }
  phase = screen;
  selector.value = screen;
  next.hidden = true;
  speed.hidden = !['Ready', 'Playing', 'Rest'].includes(screen);
  if (phase === 'Home') {
    lesson = null;
    home();
    return;
  }
  if (phase === 'Goal' || phase === 'Waiting' || phase === 'Error') {
    goalScreen(host, {
      busy: phase === 'Waiting',
      error: phase === 'Error' ? 'No saved game for that goal in this preview.' : null,
      onGoal: goal => plan(goal, false),
    });
    return;
  }
  if (phase === 'Lesson') {
    lesson ??= currentLesson(progress) ?? LESSONS[0];
    exercise.value = lesson.spec.exercise;
    lessonScreen(host, lesson, { onStart: () => show('Ready'), onBack: () => show('Home') });
    return;
  }
  spec = lesson?.spec ?? games.find(g => g.exercise === exercise.value)!;
  if (phase === 'Ready') rep = 0;
  const finished = phase === 'Result' || phase === 'Unseen';
  if (finished) set = spec.sets;
  if (phase === 'Rest' || finished) rep = spec.repsPerSet;
  const { state, reps } = sampleGame(spec, phase, set, rep);
  if (finished) {
    const settled = lesson ? finishLesson(progress, lesson, state, reps, now) : finishOwnGoal(progress, spec, state, reps, now);
    if (played) progress = settled.progress;
    resultScreen(host, spec, state, reps, {
      saved: !lesson, earned: settled.earned, onContinue: () => show('Home'),
      onNew: () => show('Goal'), onAgain: () => show('Ready'),
    });
    return;
  }
  stage.setForm(state.form);
  gameScreen(host, spec, state, { saved: !lesson });
  next.hidden = false;
  const endOfSet = rep === spec.repsPerSet;
  const end = endOfSet && set === spec.sets;
  next.textContent = phase === 'Ready' ? 'Start' : phase === 'Rest' ? 'Next set'
    : end ? 'Results' : endOfSet ? 'Rest' : isJump(spec.exercise) ? 'Next jump' : 'Next rep';
  next.onclick = () => {
    if (phase === 'Ready') show('Playing', 1, 0);
    else if (phase === 'Rest') show('Playing', set + 1, 0);
    else if (end) show('Result', set, rep, true);
    else if (endOfSet) show('Rest', set);
    else show('Playing', set, rep + 1);
  };
}

for (const name of phases) selector.add(new Option(name, name));
selector.onchange = () => { lesson = null; show(selector.value as Phase); };
player.onchange = () => { progress = samplePlayer(); show('Home'); };
exercise.onchange = () => { lesson = null; show(phase === 'Home' || phase === 'Lesson' ? 'Ready' : phase); };
show('Home');
requestAnimationFrame(draw);
