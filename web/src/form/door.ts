import './door.css';
import { careFor } from '../../server/goal/path';
import { findMove, MOVES, type Move } from '../moves';
import type { Exercise } from '../contract';

/**
 * The way from Somatic's home to the form coach (app.html on the same site) and back. A goal about shooting, dribbling or
 * throwing, or about a player to learn from, opens the right path there. Any other goal gets lessons of its own there. Jumps,
 * push-ups, squats and boxing stay with the home page.
 */
const DOORS: [words: RegExp, ask: string][] = [
  [/\bplayers\b|\blearn from\b|\bcopy (a|the)\b/i, '?players'],
  [/cross ?-?over/i, '?skill=crossover'], [/between (the |my )?legs/i, '?skill=betweenlegs'], [/behind (the |my )?back/i, '?skill=behindback'], [/in ?-?(and|&|n) ?-?out/i, '?skill=inandout'],
  [/dribbl|handles?\b|ball ?-?handling|\bpound\b/i, '?skill=pound'],
  [/\bthrow|\bpitch(ing|es)?\b|quarterback|baseball/i, '?skill=throw'],
  [/\bshoo?t|jump ?-?shot|free ?-?throw|three ?-?pointers?|\bthrees\b|\b3s\b|\blay ?-?ups?\b|basket ?-?ball|\bhoops?\b/i, '?skill=shot'],
  [/\b(steph|curry|klay|thompson|ray allen|durant|kobe|lillard|booker|larry bird|caitlin|sabrina)\b/i, '?skill=shot'],
  [/\b(kyrie|iverson|harden|chris paul|crawford)\b/i, '?skill=crossover'],
  [/\b(check|grade|rate|film|fix)\b.*\bform\b|\bmy form\b/i, '?check'],
];
/** What home teaches itself: jumps, push-ups, squats and boxing. */
const HOME = /\bpush ?-?ups?\b|\bpress ?-?ups?\b|\bsquats?\b|\bbox(ing|er)?\b|\bpunch|\bjabs?\b|\blegs?\b|^\W*planks?\W*$|\bjump|\bcoach\b/i;
/** These have more in them than one movement, so the goal gets a path of its own instead of one course. */
const OWN = /\bq\.? ?b\b|quarter ?-?back|\bspiral|\bhandling\b|\bcatch|\breceiver|\blay ?-?ups?\b|\brebound|\bdefen[cs]e\b|soft ?-?ball|\bbat(ting|ter)?\b|\bfield(ing|er)\b|soccer|hockey|\bgolf|\bdisc\b|frisbee|volley|tennis|javelin|\bshot ?-?put|\bslap ?-?shot|\bpass(ing|es)?\b|arrow|\bbow\b|foot ?-?ball(?!.*\bfurther\b)/i;
/** Lessons built for this goal, on the form page. The words go along in the address (form/build/index.ts). */
export const pathDoor = (goal: string) => `app.html?skill=${encodeURIComponent('go:' + goal.trim().slice(0, 80))}`;
/** Players that a goal can name. */
const NAMES: [RegExp, string][] = [
  [/\b(steph|curry)\b/i, 'steph'], [/\bklay\b/i, 'klay'], [/\bray allen\b/i, 'ray'], [/\b(durant|kd)\b/i, 'kd'], [/\bkobe\b/i, 'kobe'], [/\b(lillard|dame)\b/i, 'dame'], [/\bbooker\b/i, 'book'], [/\blarry bird\b/i, 'bird'],
  [/\bcaitlin\b/i, 'caitlin'], [/\bsabrina\b/i, 'sabrina'], [/\bkyrie\b/i, 'kyrie'], [/\biverson\b/i, 'iverson'], [/\bharden\b/i, 'harden'], [/\bchris paul\b/i, 'cp3'], [/\bcrawford\b/i, 'crawford'],
];

/** Where this goal is taught, or null when the home page teaches it itself. */
export function formDoor(goal: string): string | null {
  // A sport is context. Explicit movement words take priority over “basketball”.
  const jumpGoal = /\bdunk(?:s|ed|ing)?\b|\bvertical\b|\bleap|\b(?:broad|high|long)\s*-?\s*jump|\bjump(?:s|ing)?\b(?! ?-?(?:shot|rop))/i.test(goal);
  if (jumpGoal && !/\bjump[ -]?shot\b/i.test(goal)) {
    if (/\b(check|grade|rate|film|analy[sz]e)\b|\bmy form\b/i.test(goal)) {
      return 'app.html?skill=' + (/broad|long|farther|further/i.test(goal) ? 'broadjump' : 'highjump') + '&check';
    }
    return null;
  }
  // "Throw a punch" is boxing, whatever else it names.
  if (/\b(?:punch|jab|box(?:ing|er)?\b)/i.test(goal) && !/\bkick|\bbox out\b/i.test(goal)) return null;
  // Pain, an injury or an older player: home has the careful path for that.
  if (careFor(goal).hurts) return null;
  const free = goal.replace(/free ?-?throw/gi, 'free shot'), named = NAMES.some(([words]) => words.test(goal));
  const door = !named && OWN.test(goal) ? undefined : DOORS.find(([words]) => words.test(free));
  // A request to grade a named exercise must not silently open the default shot.
  const check = /\b(check|grade|rate|film|analy[sz]e)\b|\bmy form\b/i.test(goal);
  if (door?.[1] !== '?players' && check) {
    const found = findMove(goal);
    const skill = door?.[1].startsWith('?skill=') ? door[1].slice(7)
      : found?.as === 'jump' ? found.exercise : found?.as === 'move' ? found.id : null;
    if (skill) return 'app.html?skill=' + skill + '&check';
  }
  if (!door) return !goal.trim() || (HOME.test(goal) && !OWN.test(goal)) ? null : pathDoor(goal);
  const who = NAMES.find(([words]) => words.test(goal))?.[1];
  return `app.html${door[1]}${who && door[1].includes('skill') ? `&player=${who}` : ''}`;
}
/** A direct training link always names its own activity, regardless of the saved path. */
export function trainingTarget(name: string | null) {
  const key = name?.toLowerCase().replace(/[\s_-]/g, '');
  switch (key) {
    case 'pushup': case 'pushups': return { goal: '10 push-ups' };
    case 'squat': case 'squats': return { goal: 'Squats' };
    case 'broadjump': case 'broad': case 'longjump': return { goal: 'broad jump' };
    case 'vertical': case 'verticaljump': case 'highjump': return { goal: 'vertical jump' };
    case 'shoot': case 'shooting': case 'jumpshot': case 'shot': case 'freethrow': return { door: 'app.html?skill=shot&check' };
    case 'ballhandling': case 'handles': case 'dribbling': case 'dribble': case 'pound': return { door: 'app.html?skill=pound&check' };
    case 'throw': case 'crossover': case 'betweenlegs': case 'behindback': case 'inandout': return { door: 'app.html?skill=' + key + '&check' };
    default: return null;
  }
}

/** A blocked live lesson can still open the same movement for film review.
 * The engine's family alone cannot identify a custom movement. */
export function clipDoor(exercise: Exercise, move?: Move | null) {
  const id = move ? Object.entries(MOVES).find(([, m]) => m === move || m.name === move.name)?.[0]
    : ['highjump', 'broadjump', 'squat', 'pushup'].includes(exercise) ? exercise : undefined;
  return id ? 'app.html?skill=' + encodeURIComponent(id) + '&check' : null;
}

export function openForm(to: string) {
  const root = document.documentElement;
  if (root.classList.contains('to-form')) return;
  root.classList.add('to-form');
  // Safari can restore this page (and its fade class) from the back/forward cache.
  addEventListener('pageshow', () => root.classList.remove('to-form'), { once: true });
  setTimeout(() => location.assign(to), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180);
}

const SCAN = '<path d="M4 8V5.500A1.500 1.500 0 0 1 5.500 4H8M16 4h2.500A1.500 1.500 0 0 1 20 5.500V8M20 16v2.500a1.500 1.500 0 0 1-1.500 1.500H16M8 20H5.500A1.500 1.500 0 0 1 4 18.500V16"/><circle cx="12" cy="8.500" r="1.700"/><path d="M12 11v4m-3-2.500 3-1.500 3 1.500M10 18l2-3 2 3"/>';
const SHIRT = '<path d="M8 3.500 5.500 5c.3 2.500-.2 4.500-1.500 6V20h16v-9c-1.300-1.500-1.800-3.500-1.500-6L16 3.500c-.6 2.700-2 4-4 4s-3.400-1.300-4-4Z"/><path d="M10 12h1.800v4.500"/>';
function door(label: string, line: string, drawing: string, to: string) {
  const b = document.createElement('button'), words = document.createElement('span'), strong = document.createElement('strong'), small = document.createElement('small');
  strong.textContent = label; small.textContent = line; words.append(strong, small);
  b.type = 'button'; b.className = 'form-door'; b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`; // only the fixed drawings above
  b.setAttribute('aria-label', label + ', ' + line);
  b.append(words); b.onclick = () => openForm(to);
  return b;
}
/** Two buttons for the home page. */
export function formDoors() {
  const row = document.createElement('div'); row.className = 'form-doors';
  row.append(door('Check my form', 'Film a shot, a dribble or any move', SCAN, 'app.html?check'), door('Learn from the pros', '20 players in 3D', SHIRT, 'app.html?players'));
  return row;
}
