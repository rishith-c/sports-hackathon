import { type Exercise, GameSpec, isJump, type Rule } from '../../src/contract';
import { evidenceOf, isEvidence } from '../know/evidence';
import { studyFor } from '../know/find';
import { barFor, type DrillId, DRILLS, drillOf, familyOf, isDrill, moveOf, passDrill } from './drills';
import { cleanTitle, type GoalPath, minutesFor, passFor, type PathLesson, playerIn, type RawPath, ROAD, ruleFor, TEST } from './path';
import { bestCm, goalLine, look, type Saw, show } from './saw';
import { skillOf, SKILLS, TAUGHT, type SkillId } from './skills';
import { WORDS } from './words';

/**
 * A path for a goal that is a sport or a way to move, such as running, basketball or a high kick: at least three different exercises
 * that fit it, and one test at the end. Astra chooses them. The lists here are for when she cannot, or when her choice does not pass.
 */

/** Goals that name one of our own four movements get a path of that movement alone. */
const ONE = /jump|leap|\bhop(s|ping)?\b|dunk|vertical|\bland(ing|ings)?\b|bounc|squat|push.?ups?\b|press.?ups?\b/i;
const SPORT = /basketball|volleyball|soccer|football|tennis|danc|\brun|\bkick/i;
/** `mix` is what Astra chose. For words we do not know, in another language for example, she may say that it is one movement after all. */
export function wantsMix(said: string, mix?: RawPath['mix']): boolean {
  // A jump shot is a shot.
  const goal = said.replace(/\bjump.?shots?\b/gi, 'basketball shot');
  if (!goal.trim()) return false;
  if (ONE.test(goal)) return SPORT.test(goal) && !/jump|dunk|vertical|squat|push.?up|press.?up/i.test(goal);
  return !mix || mix.length > 0 || WRITTEN.some((w) => w.goal.test(goal));
}

/** A drill, one of our own skills, or a movement whose skill the code picks. */
type Item = DrillId | SkillId | 'highjump' | 'broadjump' | 'squat' | 'pushup';
interface Written { goal: RegExp; title: string; gives: string; mix: [Item, string][]; /** The exercise of the last lesson, when no jump is in the list. */ ends?: DrillId }

const RUN = 'Every step starts with a knee that comes up.';
export const WRITTEN: Written[] = [
  { goal: /\brun|\bjog|marathon|sprint|\b\d+ ?k\b|\bmiles?\b|\btrack\b|triathlon/i, title: 'Run lighter and faster',
    gives: 'Running is a row of small jumps from one leg to the other, so you train your knees, each leg on its own, your push and a middle that holds still.',
    mix: [['running', RUN], ['lunge', 'Every step lands on one leg, so each leg has to carry you alone.'], ['broadjump', 'Every step is a push off the ground, and this is the biggest push you have.'],
      ['plank', 'A middle that holds still sends your push forward.'], ['running', 'The same steps again, now with stronger legs and a still middle.']] },
  { goal: /basketball|\bhoops\b|\bnba\b|rebound|lay-?up|jump.?shot|free throw|three.?point|\bmy shot\b|shooting form/i, title: 'Better at basketball',
    gives: 'Basketball is jumping, shooting, dribbling and staying low, so you train each of them alone first and then jump with all of it.',
    mix: [['highjump', 'Rebounds and jump shots start with this jump.'], ['shot', 'The same finish every time makes a shot you can repeat.'], ['dribble', 'A ball you control without looking leaves your eyes for the game.'],
      ['squatDeep', 'You defend and drive from a low stance.'], ['shot', 'Your shot again, now that your legs are awake.']] },
  { goal: /volleyball|\bspike/i, title: 'Better at volleyball',
    gives: 'Volleyball is a jump with a fast arm on top, so you train your legs, your arm and the middle that joins them.',
    mix: [['highjump', 'Every spike and every block starts with this jump.'], ['throw', 'A spike and a serve use the same path of the arm.'], ['squatDeep', 'You wait for the ball in a low stance.'],
      ['plank', 'A still middle passes the push from your legs to your arm.'], ['throw', 'The same arm again, a little higher.']] },
  { goal: /soccer|football|rugby|hockey|lacrosse|frisbee|field/i, title: 'Quicker on the field',
    gives: 'Field sports are short runs, hard stops and one leg at a time, so you train each of those and then your jump.',
    mix: [['running', 'Quick knees win the first few steps.'], ['lunge', 'You turn, stop and shoot from one leg.'], ['legraise', 'The muscles that lift your leg also swing it at the ball.'],
      ['highjump', 'A header is won with this jump.'], ['plank', 'A still middle keeps you on your feet.']] },
  { goal: /\bkick|karate|taekwondo|capoeira|martial|muay|kung/i, title: 'Kick higher', ends: 'legraise',
    gives: 'In a high kick one leg carries you and the other one flies, so you train both of them and the middle that joins them.',
    mix: [['balance', 'You kick from one leg, so this one has to stand still first.'], ['legraise', 'This is the lift of a kick, lying down, so nothing else gets in the way.'], ['lunge', 'A stronger standing leg carries a higher kick.'],
      ['sideplank', 'Your side holds you up while one leg is in the air.'], ['balance', 'One leg again, now with a side that holds.']] },
  { goal: /danc|ballet|salsa|zumba|hip.?hop|cheer|gymnast/i, title: 'Dance with more spring',
    gives: 'Dancing is light feet, strong legs and arms that keep the beat, so you train one of them at a time and then all of them in one jump.',
    mix: [['jumpingjack', 'Arms and legs on one beat, as in every dance.'], ['running', 'Quick, light feet under a tall body.'], ['balance', 'A turn starts on one still leg.'],
      ['lunge', 'A big step needs one leg that carries you alone.'], ['landing', 'A leap looks light when you hear nothing as it lands.']] },
  { goal: /\bserve|tennis|badminton|squash|padel|racket/i, title: 'A stronger serve',
    gives: 'A serve starts in your legs and ends in your hand, so you train the push, the middle and the arm, and then the push at full power.',
    mix: [['throw', 'This is the path of your serve, without a racket.'], ['highjump', 'The power of a serve starts with a push from your legs.'], ['plank', 'A still middle passes that push on to your arm.'],
      ['pushup', 'Your chest and arms bring the racket up to speed.'], ['throw', 'The serve again, now with your whole body behind it.']] },
  { goal: /\bthrow|pitch|baseball|softball|javelin|quarterback|cricket|bowl|handball|\bgolf|\bswing/i, title: 'Throw with your whole body',
    gives: 'A good throw starts in your legs and ends in your hand, so you train the push, the middle and the arm.',
    mix: [['throw', 'The path of your arm first, slowly and high.'], ['broadjump', 'The power starts with a push from your legs.'], ['sideplank', 'Your side joins your legs to your arm.'],
      ['pushup', 'Your chest and arms finish the throw.'], ['throw', 'The same arm again, now with your legs behind it.']] },
  { goal: /weight|\bfit\b|fitness|\bshape\b|stamina|endurance|cardio|energy|\btone|\bfat\b|slim|belly|healthy|active|sweat/i, title: 'Moving, all of you',
    gives: 'Big movements keep your whole body busy, so you get one for your legs, one for your arms, one for your middle and one that makes you breathe.',
    mix: [['jumpingjack', 'Arms and legs at once, so all of you is working.'], ['squatDeep', 'The big muscles in your legs do the most work, so they come early.'], ['pushLine', 'Now your chest and arms do their share.'],
      ['running', 'Short and quick, until you breathe hard.'], ['plank', 'Nothing moves here, and it is still work.']] },
  { goal: /swim|climb|\brow(ing)?\b|surf|paddl|kayak|box|punch|\bfight|wrestl|\barms?\b|chest|shoulder|triceps|biceps|upper body|\bcore\b|\babs\b|\bplank/i, title: 'Strong arms, strong middle', ends: 'plank',
    gives: 'Strong arms need a strong middle behind them, so you train both of them, and the legs that everything starts from.',
    mix: [['pushLine', 'Arms, chest and middle work together here.'], ['plank', 'A middle that holds still lets your arms pull and push harder.'], ['squatDeep', 'Every pull and every punch starts from your legs.'],
      ['climber', 'Your knees drive while your arms hold you up.'], ['pushDeep', 'The same push-up again, a little lower.']] },
  { goal: /\bski|snowboard|skat|cycl|\bbik(e|ing)|\bhik(e|ing)|\bwalk|stairs|\blegs?\b|thigh|quads\b|glute|\bbum\b|\bbutt\b/i, title: 'Strong, steady legs',
    gives: 'Strong legs push, hold and carry you one at a time, so you train all three and then try them in one jump.',
    mix: [['squatDeep', 'Both legs first, as low as you can go well.'], ['wallsit', 'Now hold that low place without moving.'], ['lunge', 'One leg at a time shows which one is weaker.'],
      ['glutebridge', 'Your hips push you up and forward.'], ['highjump', 'A jump turns strong legs into a fast push.']] },
];
const ANY: Written = { goal: /^/, title: 'A strong start',
  gives: 'Almost every sport needs strong legs, a middle that holds still and a good push, so you train one at a time and then all of them together.',
  mix: [['squatDeep', 'Strong legs are where most movements start.'], ['plank', 'A middle that holds still passes your push on.'], ['highjump', 'A jump shows how fast your legs can push.'],
    ['lunge', 'In most sports you stand on one leg at a time.'], ['pushLine', 'Your arms and chest finish what your legs start.']] };
export const writtenFor = (goal: string): Written => WRITTEN.find((w) => w.goal.test(goal)) ?? ANY;

/** Which skill stands for a whole movement, the first time and after that. */
const FIRST: Record<'highjump' | 'broadjump' | 'squat' | 'pushup', SkillId[]> = { highjump: ['dip', 'legs', 'arms', 'landing'], broadjump: ['legs', 'arms', 'landing', 'dip'], squat: ['squatDeep', 'squatFast', 'squatSlow'], pushup: ['pushLine', 'pushDeep', 'pushSlow'] };
export const MIXABLE = [...Object.keys(FIRST), ...Object.keys(DRILLS)];

/** One line by Astra that may stand on the screen: short, plain, about the player, with no promise and no excuse. */
export function line(text: unknown, most: number): string | null {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (t.length < 12 || t.length > most || !/^[A-Z]/.test(t)) return null;
  if (/\d|[<>{}[\]@#*_|\\]|https?:|www\.|[—–]/.test(t)) return null;
  if (/safe|heal|injur|\bpain|hurt|protect|prevent|cure|therap|doctor|calor|\bfat\b|\bslim|lose|weight|guarantee|proven|stud(y|ies)/i.test(t)) return null;
  if (/can(no|')t|\bunable|\bsorry|unfortunately|no path|closest|camera|\bapp\b|outside|instead|\bAI\b|Astra/i.test(t)) return null;
  return /[.!]$/.test(t) ? t : `${t}.`;
}

interface Pick { id: DrillId | SkillId; /** Null for a drill. */ on: Exercise | null; because: string }
const kindOf = (p: Pick) => p.on ?? p.id;

function pick(list: { exercise: string; because?: string | null }[], leap: Exercise): Pick[] {
  const out: Pick[] = [], used: string[] = [];
  for (const { exercise: x, because } of list) {
    if (out.length === 6) break;
    let p: Pick | null = null;
    if (isDrill(x)) p = used.filter((u) => u === x).length < 2 ? { id: x, on: null, because: because ?? drillOf(x).gives } : null;
    else if (Object.hasOwn(FIRST, x)) {
      const on = isJump(x as Exercise) ? leap : (x as Exercise), id = FIRST[on as keyof typeof FIRST].find((s) => !used.includes(s));
      if (id) p = { id, on, because: because ?? skillOf(id).why };
    } else if (Object.hasOwn(SKILLS, x) && !used.includes(x)) p = { id: x as SkillId, on: skillOf(x as SkillId).exercise ?? leap, because: because ?? skillOf(x as SkillId).why };
    if (!p || (out.length && kindOf(out.at(-1)!) === kindOf(p))) continue;
    out.push(p); used.push(p.id);
  }
  return out;
}
const enough = (p: Pick[]) => p.length >= 4 && new Set(p.map(kindOf)).size >= 3;

export function buildMix(raw: RawPath, goal: string, id: string, source: GoalPath['source'], note: string | undefined, looked: Saw | null, fixes: string[]): GoalPath {
  const own = writtenFor(goal), said = (raw.mix ?? []).map((m) => ({ exercise: String(m?.exercise), because: line(m?.because, 110) }));
  // The first look decides which jump it is, so the numbers from it can be used.
  const leapIn = (l: { exercise: string }[]) => (looked && isJump(looked.exercise) ? looked.exercise : (l.find((m) => m.exercise === 'broadjump' || m.exercise === 'highjump')?.exercise as Exercise | undefined) ?? 'highjump');
  const written = own.mix.map(([exercise, because]) => ({ exercise, because }));
  let list = pick(said, leapIn(said));
  // Three different ones and nothing twice: the first one comes back at the end, a little harder.
  if (list.length === 3 && kindOf(list[0]!) !== kindOf(list[2]!) && !list[0]!.on) list.push({ ...list[0]!, because: 'You know this one by now, so the bar is a little higher.' });
  const hers = enough(list);
  if (!hers) { if (raw.mix) fixes.push('mix did not pass'); list = pick(written, leapIn(written)); }

  const jumpAt = list.findIndex((p) => p.on && isJump(p.on)), main = jumpAt >= 0 ? list[jumpAt]!.on! : null, saw = looked && looked.exercise === main ? looked : null, firstCm = bestCm(saw);
  const player = playerIn(goal) ?? (raw.player === 'beginner' ? 'beginner' : 'regular'), [start, end] = ROAD[player];
  if (saw && main) {
    // What cost those jumps the most is what the jump lesson is about, and it comes first.
    const worst = TAUGHT[main].filter((s) => skillOf(s).exercise === null).map((s) => ({ s, seen: look(saw, main, s, ruleFor(s, start, 100).value) })).filter((x) => x.seen.order !== null).sort((a, b) => a.seen.order! - b.seen.order!)[0];
    if (worst) { list.splice(jumpAt, 1); list = list.filter((p) => p.id !== worst.s); list.unshift({ id: worst.s, on: main, because: worst.seen.because ?? skillOf(worst.s).why }); }
  }
  const named = [...new Set(raw.evidence ?? [])].filter((e) => isEvidence(e) && evidenceOf(e).movement.some((m) => list.some((p) => p.on === m)));

  const lessons: PathLesson[] = [];
  const add = (l: { skill: string; title: string; teaches: string; how: string[]; why: string; because: string; pass: string; rules: Rule[]; exercise: Exercise; move?: DrillId; sets: number; reps: number; xp: number; warmUp?: string }) => {
    const s = l.move ? null : skillOf(l.skill as SkillId), study = s ? studyFor(l.exercise, l.skill as SkillId, named) : null;
    const spec = { ...GameSpec.parse({ title: l.title, goal, exercise: l.exercise, sets: l.sets, repsPerSet: l.reps, restSeconds: isJump(l.exercise) ? 45 : 30, rules: l.rules, why: l.why, ...(s ? { airpods: s.airpods.place } : {}) }), ...(l.move ? { move: moveOf(l.move) } : {}) };
    lessons.push({
      id: `${id}-${lessons.length + 1}`, title: l.title, teaches: l.teaches, how: l.how, needs: 'camera', optional: false, xp: l.xp, spec, because: l.because, pass: l.pass, tries: l.sets * l.reps,
      ...(l.warmUp ? { warmUp: l.warmUp } : {}), minutes: minutesFor(spec, l.warmUp), place: s?.airpods.place ?? 'ears', placeWhy: s?.airpods.why ?? 'Keep both in, so you hear your coach.', card: null, skill: l.skill, ...(study ? { study } : {}),
    });
  };
  list.forEach((p, i) => {
    const second = list.slice(0, i).some((q) => q.id === p.id);
    if (isDrill(p.id)) {
      const d = drillOf(p.id), up = (second ? 1 : 0) - (player === 'beginner' ? 1 : 0);
      return add({ skill: p.id, title: d.names[second ? 1 : 0], teaches: d.teaches, how: moveOf(p.id).how, why: d.gives, because: p.because, pass: passDrill(p.id, d.tries), rules: barFor(p.id, up), exercise: familyOf(p.id), move: p.id, sets: 1, reps: d.tries, xp: 20 });
    }
    const s = skillOf(p.id), w = WORDS[p.id], on = p.on!, reps = isJump(on) || player === 'beginner' ? 3 : 5;
    add({ skill: p.id, title: w.names[0], teaches: s.teaches, how: s.how, why: s.why, because: p.because, pass: passFor(p.id, on, reps), rules: [ruleFor(p.id, start + ((end - start) * i) / 8, 100)], exercise: on, sets: 1, reps, xp: 20, warmUp: w.warmUp });
  });

  // The last one puts it together: the best jump, or the best set of what the goal is about.
  const last = main ?? list.find((p) => p.on)?.on ?? null, drill = !main && !hers && own.ends ? own.ends : !last ? (list[0]!.id as DrillId) : null;
  if (drill) {
    const d = drillOf(drill);
    add({ skill: drill, title: 'Best set', teaches: 'Everything so far, in one set', how: moveOf(drill).how, why: d.gives, because: 'Everything you trained, in two sets with a rest in between.', pass: passDrill(drill, d.tries * 2), rules: barFor(drill, player === 'beginner' ? 0 : 1), exercise: familyOf(drill), move: drill, sets: 2, reps: d.tries, xp: 40 });
  } else {
    const t = TEST[last!]!, jump = isJump(last!), can = TAUGHT[last!].filter((s) => !skillOf(s).needsAirpods && (skillOf(s).exercise ?? last) === last), a = (list.find((p) => p.on === last)?.id as SkillId | undefined) ?? can[0]!, b = can.find((s) => skillOf(s).metric !== skillOf(a).metric)!;
    add({ skill: a, title: t.title, teaches: t.teaches, how: t.how, why: `${skillOf(a).teaches}, and ${skillOf(b).teaches.toLowerCase()}.`, exercise: last!, sets: 1, reps: jump ? 3 : 8, xp: 40, rules: [ruleFor(a, end, 60), ruleFor(b, end, 40)],
      because: firstCm ? `You started at ${show(firstCm, last!)}. Now all of it, in one jump.` : `Everything you trained, in one ${jump ? 'jump' : 'set'}.`,
      pass: firstCm ? `${last === 'broadjump' ? 'Further' : 'Higher'} than ${show(firstCm, last!)}, your best in the first look` : `Half of them or more with ${WORDS[a].good}, and with ${WORDS[b].good}` });
  }

  const exercise = main ?? last ?? familyOf(drill!), basis = !saw ? 'goal' : saw.jumps.some((j) => j.note?.clear) ? 'seen' : 'measured', title = cleanTitle(raw.title), now = lessons[0]!;
  if (hers && !title) fixes.push(`title "${raw.title ?? ''}"`);
  const gives = (hers && line(raw.gives, 190)) || own.gives, kinds = new Set(lessons.map((l) => l.spec.move?.name ?? l.spec.exercise)).size;
  return {
    id, goal, exercise, lessons, source, ...(note ? { note } : {}), ...(named.length ? { evidence: named } : {}), title: (hers && title) || own.title,
    why: [gives, `It ends with your best ${main ? 'jump' : 'set'}.`, basis === 'goal' ? 'This comes from your goal alone, because nobody has seen you move yet.' : ''].filter(Boolean).join(' '),
    basis, firstCm, goalLine: firstCm ? goalLine(goal, exercise, firstCm, 0) : `${['', '', '', 'Three', 'Four', 'Five', 'Six', 'Seven'][kinds] ?? kinds} exercises, then your best ${main ? 'jump' : 'set'}`,
    done: [], next: { lesson: now.id, because: now.because!, minutes: now.minutes! },
  };
}
