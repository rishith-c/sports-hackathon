import { type Exercise, GameSpec, isHit, isJump, type Punch, type Rule } from '../../src/contract';
import { evidenceOf, isEvidence } from '../know/evidence';
import { studyFor } from '../know/find';
import { barFor, type DrillId, DRILLS, drillOf, familyOf, isDrill, moveOf, passDrill } from './drills';
import { cleanTitle, type GoalPath, minutesFor, passFor, type PathLesson, playerIn, type RawPath, ROAD, ruleFor, TEST } from './path';
import { bestCm, goalLine, look, type Saw, show } from './saw';
import { skillOf, SKILLS, TAUGHT, type SkillId } from './skills';
import { isStrike, passStrike, roundsIn, type StrikeId, STRIKES, strikeOf, strikeRules, strikesIn } from './strikes';
import { WORDS } from './words';

/**
 * A path for a goal that is a sport or a way to move, such as running, boxing or a high kick: at least three different exercises that fit
 * it, and at the end the goal itself. Astra chooses the order, the names, the reasons and how much of each. The lists here are for when
 * she cannot, or when her choice does not pass.
 */

/** Goals that name one of our own four movements get a path of that movement alone. */
const ONE = /jump|leap|\bhop(s|ping)?\b|dunk|vertical|\bland(ing|ings)?\b|bounc|squat|push.?ups?\b|press.?ups?\b/i;
const SPORT = /basketball|volleyball|soccer|football|tennis|danc|\brun|\bkick/i;
/** `mix` is what Astra chose. For words we do not know, in another language for example, she may say that it is one movement after all. */
export function wantsMix(said: string, mix?: RawPath['mix']): boolean {
  // A jump shot is a shot.
  const goal = said.replace(/\bjump.?shots?\b/gi, 'basketball shot');
  if (!goal.trim()) return false;
  if (strikesIn(goal)) return true;
  if (ONE.test(goal)) return SPORT.test(goal) && !/jump|dunk|vertical|squat|push.?up|press.?up/i.test(goal);
  return !mix || mix.length > 0 || WRITTEN.some((w) => w.goal.test(goal));
}

/** A drill, a punch, one of our own skills, or a movement whose skill the code picks. */
type Item = DrillId | StrikeId | SkillId | 'highjump' | 'broadjump' | 'squat' | 'pushup';
interface Written { goal: { test(goal: string): boolean }; title: string; gives: string; mix: [Item, string][]; /** The last lesson is the goal itself. */ last: [Item, title: string, because: string]; /** The one thing nobody measures here, in one line. */ honest?: string }

const RUN = 'Every step starts with a knee that comes up.';
export const WRITTEN: Written[] = [
  { goal: { test: (g) => strikesIn(g) === 'dink' }, title: 'Softer hands at the net',
    gives: 'Pickleball is won at the net with soft hands and a low stance, so you train the touch, the repeat and the legs under it.',
    mix: [['softdink', 'The soft shot is the one that wins the kitchen.'], ['squatDeep', 'At the net you wait low, and your legs hold you there.'], ['samedink', 'A shot you can repeat is a shot you can place.'],
      ['lunge', 'The wide ball is one long step away.'], ['softdink', 'Soft again, now on legs that have worked.']], last: ['rally', 'One long rally', 'All of it at once: soft, the same every time, and calm.'] },
  { goal: { test: (g) => strikesIn(g) === 'punch' && /\brounds\b|stamina|surviv|\btired|\blast(ing)?\b|condition|\bgas/i.test(g) }, title: 'Last every round',
    gives: 'A round is long when your hands get slow, so you train a pace you can keep, hands that come home and legs that carry you.',
    mix: [['jab', 'The jab costs the least, so it keeps you in the fight.'], ['guard', 'Tired hands drop first, so this has to work by itself.'], ['flurry', 'This is the end of a round, when nobody wants to throw any more.'],
      ['running', 'Quick knees make you breathe like the middle of a round.'], ['answer', 'A tired head has to listen too.']], last: ['rounds', 'Round after round', 'The goal itself, with a short rest between the rounds.'] },
  { goal: { test: (g) => strikesIn(g) === 'punch' && /cross|guard|right hand|back hand/i.test(g) }, title: 'A faster cross',
    gives: 'A fast cross is a loose arm that goes straight out and straight home, so you train the shape, the way back and then the speed.',
    mix: [['jab', 'The jab makes the room for your cross.'], ['guard', 'Your guard is a hand that comes home at once.'], ['fasthands', 'A loose arm is what makes a cross fast.'],
      ['cross', 'Now the cross alone, the moment you hear it.'], ['jabcross', 'The way you will really throw it: behind a jab.']], last: ['cross', 'Fast out, guard up', 'Your goal in one lesson: a cross on call, and the hand home again.'] },
  { goal: { test: (g) => strikesIn(g) === 'punch' }, title: 'Sharper punches',
    gives: 'Good punches are long, quick and home again before anybody sees them, so you train one of these at a time and then put them together.',
    mix: [['jab', 'Everything in boxing starts behind the jab.'], ['guard', 'The way home matters as much as the way out.'], ['jabcross', 'Two punches that belong together.'],
      ['fasthands', 'Loose first, then fast.'], ['hook', 'And one that goes round.']], last: ['answer', 'One round on call', 'You do not know what comes, as in the ring.'] },
  { goal: /\brun|\bjog|marathon|sprint|\b\d+ ?k\b|\bmiles?\b|\btrack\b|triathlon/i, title: 'Run lighter and faster',
    gives: 'Running is a row of small jumps from one leg to the other, so you train your knees, each leg on its own, your push and a middle that holds still.',
    mix: [['running', RUN], ['lunge', 'Every step lands on one leg, so each leg has to carry you alone.'], ['broadjump', 'Every step is a push off the ground, and this is the biggest push you have.'],
      ['plank', 'A middle that holds still sends your push forward.'], ['running', 'The same steps again, now with stronger legs and a still middle.']], last: ['running', 'Your best run', 'Your steps, twice, with everything you trained in them.'] },
  { goal: /\bhandles?\b|dribbl|ball.?handling|crossover/i, title: 'Better handles',
    gives: 'Good handles are a firm push, a low stance and eyes that stay up, so you train the ball and the legs under it in turns.',
    mix: [['dribble', 'Pound it hard and it comes back to your hand sooner.'], ['squatDeep', 'The lower you stay, the shorter the way of the ball.'], ['dribble', 'The same push again, now from lower legs.'],
      ['lunge', 'You go past somebody with one long step.'], ['running', 'Quick feet, so the ball can keep up with you.']], last: ['dribble', 'Handles on tired legs', 'Your goal itself: two rounds with the ball, eyes up.'] },
  { goal: /basketball|\bhoops\b|\bnba\b|rebound|lay-?up|jump.?shot|free throw|three.?point|\bmy shot\b|shooting form/i, title: 'Better at basketball',
    gives: 'Basketball is jumping, shooting, dribbling and staying low, so you train each of them alone first and then jump with all of it.',
    mix: [['highjump', 'Rebounds and jump shots start with this jump.'], ['shot', 'The same finish every time makes a shot you can repeat.'], ['dribble', 'A ball you control without looking leaves your eyes for the game.'],
      ['squatDeep', 'You defend and drive from a low stance.'], ['shot', 'Your shot again, now that your legs are awake.']], last: ['shot', 'Shoot like it counts', 'Two rounds, and the second one on tired legs, as at the end of a game.'] },
  { goal: /volleyball|\bspike/i, title: 'Better at volleyball',
    gives: 'Volleyball is a jump with a fast arm on top, so you train your legs, your arm and the middle that joins them.',
    mix: [['highjump', 'Every spike and every block starts with this jump.'], ['throw', 'A spike and a serve use the same path of the arm.'], ['squatDeep', 'You wait for the ball in a low stance.'],
      ['plank', 'A still middle passes the push from your legs to your arm.'], ['throw', 'The same arm again, a little higher.']], last: ['highjump', 'Best jump', 'Every spike starts here, so this is the one that counts.'] },
  { goal: /soccer|football|rugby|hockey|lacrosse|frisbee|field/i, title: 'Quicker on the field',
    gives: 'Field sports are short runs, hard stops and one leg at a time, so you train each of those and then your jump.',
    mix: [['running', 'Quick knees win the first few steps.'], ['lunge', 'You turn, stop and shoot from one leg.'], ['legraise', 'The muscles that lift your leg also swing it at the ball.'],
      ['highjump', 'A header is won with this jump.'], ['plank', 'A still middle keeps you on your feet.']], last: ['running', 'Quick feet, twice', 'The first steps win the ball, so they are the test.'] },
  { goal: /\bkick|karate|taekwondo|capoeira|martial|muay|kung/i, title: 'Kick higher', honest: 'The kick itself is not measured here, only the legs and the balance that carry it.',
    gives: 'In a high kick one leg carries you and the other one flies, so you train both of them and the middle that joins them.',
    mix: [['balance', 'You kick from one leg, so this one has to stand still first.'], ['legraise', 'This is the lift of a kick, lying down, so nothing else gets in the way.'], ['lunge', 'A stronger standing leg carries a higher kick.'],
      ['sideplank', 'Your side holds you up while one leg is in the air.'], ['balance', 'One leg again, now with a side that holds.']], last: ['legraise', 'Lift it like a kick', 'Two rounds of the lift that brings your foot up.'] },
  { goal: /danc|ballet|salsa|zumba|hip.?hop|cheer|gymnast/i, title: 'Dance with more spring',
    gives: 'Dancing is light feet, strong legs and arms that keep the beat, so you train one of them at a time and then all of them in one jump.',
    mix: [['jumpingjack', 'Arms and legs on one beat, as in every dance.'], ['running', 'Quick, light feet under a tall body.'], ['balance', 'A turn starts on one still leg.'],
      ['lunge', 'A big step needs one leg that carries you alone.'], ['landing', 'A leap looks light when you hear nothing as it lands.']], last: ['jumpingjack', 'On the beat, twice', 'Arms and legs on one beat, for longer than before.'] },
  { goal: /\bserve|tennis|badminton|squash|padel|racket/i, title: 'A stronger serve',
    gives: 'A serve starts in your legs and ends in your hand, so you train the push, the middle and the arm, and then the push at full power.',
    mix: [['throw', 'This is the path of your serve, without a racket.'], ['highjump', 'The power of a serve starts with a push from your legs.'], ['plank', 'A still middle passes that push on to your arm.'],
      ['pushup', 'Your chest and arms bring the racket up to speed.'], ['throw', 'The serve again, now with your whole body behind it.']], last: ['throw', 'Serve it out', 'Two rounds of your serve, high and loose.'] },
  { goal: /\bthrow|pitch|baseball|softball|javelin|quarterback|cricket|bowl|handball|\bgolf|\bswing/i, title: 'Throw with your whole body',
    gives: 'A good throw starts in your legs and ends in your hand, so you train the push, the middle and the arm.',
    mix: [['throw', 'The path of your arm first, slowly and high.'], ['broadjump', 'The power starts with a push from your legs.'], ['sideplank', 'Your side joins your legs to your arm.'],
      ['pushup', 'Your chest and arms finish the throw.'], ['throw', 'The same arm again, now with your legs behind it.']], last: ['throw', 'Throw it out', 'Two rounds of your throw, with all of you behind it.'] },
  { goal: /weight|\bfit\b|fitness|\bshape\b|stamina|endurance|cardio|energy|\btone|\bfat\b|slim|belly|healthy|active|sweat/i, title: 'Moving, all of you',
    gives: 'Big movements keep your whole body busy, so you get one for your legs, one for your arms, one for your middle and one that makes you breathe.',
    mix: [['jumpingjack', 'Arms and legs at once, so all of you is working.'], ['squatDeep', 'The big muscles in your legs do the most work, so they come early.'], ['pushLine', 'Now your chest and arms do their share.'],
      ['running', 'Short and quick, until you breathe hard.'], ['plank', 'Nothing moves here, and it is still work.']], last: ['jumpingjack', 'All of you, twice', 'Two rounds with everything moving. This is how far you have come.'] },
  { goal: /swim|climb|\brow(ing)?\b|surf|paddl|kayak|wrestl|\barms?\b|chest|shoulder|triceps|biceps|upper body|\bcore\b|\babs\b|\bplank/i, title: 'Strong arms, strong middle',
    gives: 'Strong arms need a strong middle behind them, so you train both of them, and the legs that everything starts from.',
    mix: [['pushLine', 'Arms, chest and middle work together here.'], ['plank', 'A middle that holds still lets your arms pull and push harder.'], ['squatDeep', 'Every pull and every punch starts from your legs.'],
      ['climber', 'Your knees drive while your arms hold you up.'], ['pushDeep', 'The same push-up again, a little lower.']], last: ['pushup', 'Best set', 'Arms, chest and middle, all in one set.'] },
  { goal: /\bski|snowboard|skat|cycl|\bbik(e|ing)|\bhik(e|ing)|\bwalk|stairs|\blegs?\b|thigh|quads\b|glute|\bbum\b|\bbutt\b/i, title: 'Strong, steady legs',
    gives: 'Strong legs push, hold and carry you one at a time, so you train all three and then try them in one jump.',
    mix: [['squatDeep', 'Both legs first, as low as you can go well.'], ['wallsit', 'Now hold that low place without moving.'], ['lunge', 'One leg at a time shows which one is weaker.'],
      ['glutebridge', 'Your hips push you up and forward.'], ['highjump', 'A jump turns strong legs into a fast push.']], last: ['squat', 'Best set', 'Both legs, one long set, every one as low as the first.'] },
];
const ANY: Written = { goal: /^/, title: 'A strong start',
  gives: 'Almost every sport needs strong legs, a middle that holds still and a good push, so you train one at a time and then all of them together.',
  mix: [['squatDeep', 'Strong legs are where most movements start.'], ['plank', 'A middle that holds still passes your push on.'], ['highjump', 'A jump shows how fast your legs can push.'],
    ['lunge', 'In most sports you stand on one leg at a time.'], ['pushLine', 'Your arms and chest finish what your legs start.']], last: ['squat', 'Best set', 'Everything starts from your legs, so they get the last word.'] };
export const writtenFor = (goal: string): Written => WRITTEN.find((w) => w.goal.test(goal)) ?? ANY;

/** Which skill stands for a whole movement, the first time and after that. */
const FIRST: Record<'highjump' | 'broadjump' | 'squat' | 'pushup', SkillId[]> = { highjump: ['dip', 'legs', 'arms', 'landing'], broadjump: ['legs', 'arms', 'landing', 'dip'], squat: ['squatDeep', 'squatFast', 'squatSlow'], pushup: ['pushLine', 'pushDeep', 'pushSlow'] };
export const MIXABLE = [...Object.keys(FIRST), ...Object.keys(DRILLS), ...Object.keys(STRIKES)];

/** One line by Astra that may stand on the screen: short, plain, about the player, with no promise and no excuse. */
export function line(text: unknown, most: number): string | null {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  if (t.length < 12 || t.length > most || !/^[A-Z]/.test(t)) return null;
  if (/\d|[<>{}[\]@#*_|\\]|https?:|www\.|[—–]/.test(t)) return null;
  if (/safe|heal|injur|\bpain|hurt|protect|prevent|cure|therap|doctor|calor|\bfat\b|\bslim|lose|weight|guarantee|proven|stud(y|ies)/i.test(t)) return null;
  if (/can(no|')t|\bunable|\bsorry|unfortunately|no path|closest|camera|\bapp\b|outside|instead|\bAI\b|Astra/i.test(t)) return null;
  return /[.!]$/.test(t) ? t : `${t}.`;
}

type Level = 'easy' | 'normal' | 'hard';
interface Pick { id: DrillId | StrikeId | SkillId; /** Null for a drill or a punch. */ on: Exercise | null; because: string; title?: string | null; tries?: number; level?: number }
interface Ask { exercise: string; because?: string | null; title?: string | null; tries?: number; level?: number }
const kindOf = (p: Pick) => p.on ?? p.id;
/** Punches belong in boxing, and a dribble needs a ball in his hand. */
const fits = (x: string, goal: string, hits: 'punch' | 'dink' | null) =>
  isStrike(x) ? strikeOf(x).sport === (hits ?? (/\bkick|karate|muay|martial|taekwondo|self.?defen/i.test(goal) ? 'punch' : null)) : x !== 'dribble' || /ball|\bhoops|\bnba\b|handles?\b|dribbl|crossover/i.test(goal);

function pick(list: Ask[], leap: Exercise, goal: string): Pick[] {
  const out: Pick[] = [], used: string[] = [], hits = strikesIn(goal);
  for (const { exercise: x, because, ...rest } of list) {
    if (out.length === 6) break;
    if (!fits(x, goal, hits)) continue;
    // Somebody who wants to box gets punches, and at most two other things.
    if (hits && !isStrike(x) && out.filter((p) => !isStrike(p.id)).length >= 2) continue;
    let p: Pick | null = null;
    if (isDrill(x) || isStrike(x)) p = used.filter((u) => u === x).length < 2 ? { id: x, on: null, because: because ?? (isStrike(x) ? strikeOf(x) : drillOf(x)).gives, ...rest } : null;
    else if (Object.hasOwn(FIRST, x)) {
      const on = isJump(x as Exercise) ? leap : (x as Exercise), id = FIRST[on as keyof typeof FIRST].find((s) => !used.includes(s));
      if (id) p = { id, on, because: because ?? skillOf(id).why, ...rest };
    } else if (Object.hasOwn(SKILLS, x) && !used.includes(x)) p = { id: x as SkillId, on: skillOf(x as SkillId).exercise ?? leap, because: because ?? skillOf(x as SkillId).why, ...rest };
    if (!p || (out.length && kindOf(out.at(-1)!) === kindOf(p))) continue;
    out.push(p); used.push(p.id);
  }
  return out;
}
const enough = (p: Pick[], goal: string) => p.length >= 4 && new Set(p.map(kindOf)).size >= 3 && (!strikesIn(goal) || p.filter((x) => isStrike(x.id)).length >= 3);
/** How many tries Astra may ask for in one set. */
const between = (v: number | undefined, or: number, low: number, high: number) => (Number.isFinite(v) ? Math.min(high, Math.max(low, Math.round(v!))) : or);
const STEP: Record<Level, number> = { easy: -1, normal: 0, hard: 1 };
const LEAPS = /jump|leap|\bhop|dunk|spike|volleyball|rebound|header|vertical/i;

/** One set of a drill or of punches. */
function setOf(id: DrillId | StrikeId, up: number, sets: number, tries?: number) {
  if (isStrike(id)) {
    const s = strikeOf(id), reps = between(tries, s.tries, 6, 20);
    return { names: s.names, teaches: s.teaches, how: s.how, why: s.gives, exercise: s.sport as Exercise, reps, rules: strikeRules(id, up), pass: passStrike(id, sets * reps), ...(s.calls ? { calls: s.calls } : {}) };
  }
  const d = drillOf(id), [low, high] = { reps: [4, 15], hold: [2, 6], cycle: [5, 15] }[moveOf(id).kind] as [number, number], reps = between(tries, d.tries, low, high);
  return { names: d.names, teaches: d.teaches, how: moveOf(id).how, why: d.gives, exercise: familyOf(id), reps, rules: barFor(id, up), pass: passDrill(id, sets * reps), move: id };
}

export function buildMix(raw: RawPath, goal: string, id: string, source: GoalPath['source'], note: string | undefined, looked: Saw | null, fixes: string[]): GoalPath {
  const own = writtenFor(goal), said: Ask[] = (raw.mix ?? []).map((m) => ({ exercise: String(m?.exercise), because: line(m?.because, 110), title: cleanTitle(m?.title), tries: m?.tries, level: STEP[m?.level as Level] ?? 0 }));
  // The first look decides which jump it is, so the numbers from it can be used.
  const leapIn = (l: { exercise: string }[]) => (looked && isJump(looked.exercise) ? looked.exercise : (l.find((m) => m.exercise === 'broadjump' || m.exercise === 'highjump')?.exercise as Exercise | undefined) ?? 'highjump');
  const written = own.mix.map(([exercise, because]) => ({ exercise, because }));
  let list = pick(said, leapIn(said), goal);
  // Three different ones and nothing twice: the first one comes back at the end, a little harder.
  if (list.length === 3 && kindOf(list[0]!) !== kindOf(list[2]!) && !list[0]!.on) list.push({ ...list[0]!, title: null, because: 'You know this one by now, so the bar is a little higher.' });
  const hers = enough(list, goal);
  if (!hers) { if (raw.mix) fixes.push('mix did not pass'); list = pick(written, leapIn(written), goal); }

  const jumpAt = list.findIndex((p) => p.on && isJump(p.on)), main = jumpAt >= 0 ? list[jumpAt]!.on! : null, saw = looked && looked.exercise === main ? looked : null, firstCm = bestCm(saw);
  const player = playerIn(goal) ?? (raw.player === 'beginner' ? 'beginner' : 'regular'), [start, end] = ROAD[player], late = player === 'beginner' ? 1 : 0;
  if (saw && main) {
    // What cost those jumps the most is what the jump lesson is about, and it comes first.
    const worst = TAUGHT[main].filter((s) => skillOf(s).exercise === null).map((s) => ({ s, seen: look(saw, main, s, ruleFor(s, start, 100).value) })).filter((x) => x.seen.order !== null).sort((a, b) => a.seen.order! - b.seen.order!)[0];
    if (worst) { list.splice(jumpAt, 1); list = list.filter((p) => p.id !== worst.s); list.unshift({ id: worst.s, on: main, because: worst.seen.because ?? skillOf(worst.s).why }); }
  }
  const named = [...new Set(raw.evidence ?? [])].filter((e) => isEvidence(e) && evidenceOf(e).movement.some((m) => list.some((p) => p.on === m)));

  const lessons: PathLesson[] = [], free = (t: string | null | undefined): t is string => !!t && !lessons.some((l) => l.title.toLowerCase() === t.toLowerCase());
  const add = (l: { skill: string; title: string; teaches: string; how: string[]; why: string; because: string; pass: string; rules: Rule[]; exercise: Exercise; move?: DrillId; calls?: Punch[][]; sets: number; reps: number; xp: number; warmUp?: string }) => {
    const s = l.move || isStrike(l.skill) ? null : skillOf(l.skill as SkillId), study = s ? studyFor(l.exercise, l.skill as SkillId, named) : null, hit = isHit(l.exercise) && !l.move;
    const spec = { ...GameSpec.parse({ title: l.title, goal, exercise: l.exercise, sets: l.sets, repsPerSet: l.reps, restSeconds: isJump(l.exercise) ? 45 : 30, rules: l.rules, why: l.why, ...(s ? { airpods: s.airpods.place } : hit ? { airpods: 'wrist' } : {}), ...(l.calls ? { calls: l.calls } : {}) }), ...(l.move ? { move: moveOf(l.move) } : {}) };
    lessons.push({
      id: `${id}-${lessons.length + 1}`, title: l.title, teaches: l.teaches, how: l.how, needs: 'camera', optional: false, xp: l.xp, spec, because: l.because, pass: l.pass, tries: l.sets * l.reps,
      ...(l.warmUp ? { warmUp: l.warmUp } : {}), minutes: minutesFor(spec, l.warmUp), place: s?.airpods.place ?? (hit ? 'wrist' : 'ears'),
      placeWhy: s?.airpods.why ?? (hit ? 'Close your hitting hand around one, if you have one. It feels how fast your arm turns.' : 'Keep both in, so you hear your coach.'), card: null, skill: l.skill, ...(study ? { study } : {}),
    });
  };
  list.forEach((p, i) => {
    const second = list.slice(0, i).some((q) => q.id === p.id) ? 1 : 0, title = (names: readonly string[]) => (free(p.title) ? p.title : names.find((n, k) => k >= second && free(n)) ?? names[second]!);
    if (isDrill(p.id) || isStrike(p.id)) {
      const { names, ...set } = setOf(p.id, Math.max(-2, second - late + (p.level ?? 0)), 1, p.tries);
      return add({ ...set, skill: p.id, title: title(names), because: p.because, sets: 1, xp: 20 });
    }
    const s = skillOf(p.id), w = WORDS[p.id], on = p.on!, reps = isJump(on) ? between(p.tries, 3, 3, 5) : late ? 3 : between(p.tries, 5, 3, 8);
    add({ skill: p.id, title: title(w.names), teaches: s.teaches, how: s.how, why: s.why, because: p.because, pass: passFor(p.id, on, reps), rules: [ruleFor(p.id, Math.max(0, Math.min(1, start + ((end - start) * i) / 8 + (p.level ?? 0) * 0.15)), 100)], exercise: on, sets: 1, reps, xp: 20, warmUp: w.warmUp });
  });

  // The last one is the goal itself. A jump only when the goal is about jumping.
  const can = (x: string | undefined) => !!x && x !== 'none' && fits(x, goal, strikesIn(goal)) && (!strikesIn(goal) || isStrike(x)) && MIXABLE.includes(x) && (!isJump(x as Exercise) || LEAPS.test(goal));
  const wish = hers && can(raw.last?.exercise) ? raw.last! : null, mine = !hers || (own !== ANY && list.some((p) => p.id === own.last[0] || p.on === own.last[0])) ? own.last : null;
  const lead = list.find((p) => can(p.on ?? p.id)) ?? list[0]!, goes: string = wish?.exercise ?? mine?.[0] ?? lead.on ?? lead.id, heard = line(wish?.because, 110);
  if (hers && !wish) fixes.push(`last "${raw.last?.exercise ?? ''}"`);
  const because = heard ?? (mine && mine[0] === goes ? mine[2] : 'Everything you trained, in one go.'), name = (or: string) => [cleanTitle(wish?.title), mine && mine[0] === goes ? mine[1] : null, or, 'All of it together'].find(free)!;
  if (isDrill(goes) || isStrike(goes)) {
    const sets = goes === 'rounds' ? roundsIn(goal) ?? 2 : 2, { names: _, ...set } = setOf(goes, 1 - late, sets);
    add({ ...set, skill: goes, title: name('Best set'), teaches: 'Everything so far, in one go', because, sets, xp: 40 });
  } else {
    const on = (isJump(goes as Exercise) ? main ?? goes : goes) as Exercise, t = TEST[on]!, jump = isJump(on), all = TAUGHT[on].filter((s) => !skillOf(s).needsAirpods && (skillOf(s).exercise ?? on) === on), a = (list.find((p) => p.on === on)?.id as SkillId | undefined) ?? all[0]!, b = all.find((s) => skillOf(s).metric !== skillOf(a).metric)!;
    add({ skill: a, title: name(t.title), teaches: t.teaches, how: t.how, why: `${skillOf(a).teaches}, and ${skillOf(b).teaches.toLowerCase()}.`, exercise: on, sets: 1, reps: jump ? 3 : 8, xp: 40, rules: [ruleFor(a, end, 60), ruleFor(b, end, 40)],
      because: jump && firstCm ? `You started at ${show(firstCm, on)}. Now all of it, in one jump.` : because,
      pass: jump && firstCm ? `${on === 'broadjump' ? 'Further' : 'Higher'} than ${show(firstCm, on)}, your best in the first look` : `Half of them or more with ${WORDS[a].good}, and with ${WORDS[b].good}` });
  }

  const test = lessons.at(-1)!, exercise = test.spec.exercise, jump = isJump(exercise), basis = !saw ? 'goal' : saw.jumps.some((j) => j.note?.clear) ? 'seen' : 'measured', title = cleanTitle(raw.title), now = lessons[0]!;
  if (hers && !title) fixes.push(`title "${raw.title ?? ''}"`);
  const gives = (hers && line(raw.gives, 190)) || own.gives, kinds = new Set(lessons.map((l) => l.spec.move?.name ?? (isStrike(l.skill) ? l.skill : l.spec.exercise))).size;
  return {
    id, goal, exercise, lessons, source, ...(note ? { note } : {}), ...(named.length ? { evidence: named } : {}), title: (hers && title) || own.title,
    why: [gives, jump ? 'It ends with your best jump.' : `It ends with “${test.title}”.`, own.honest, basis === 'goal' ? 'This comes from your goal alone, because nobody has seen you move yet.' : ''].filter(Boolean).join(' '),
    basis, firstCm: jump ? firstCm : null, goalLine: jump && firstCm ? goalLine(goal, exercise, firstCm, 0) : `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'][kinds] ?? kinds} exercises, then ${jump ? 'your best jump' : `“${test.title}”`}`,
    done: [], next: { lesson: now.id, because: now.because!, minutes: now.minutes! },
  };
}
