import type { Punch, Rule } from '../../src/contract';

/**
 * Punches and soft pickleball shots as lessons. src/hits.ts counts them and measures how fast the arm turns, the reach, the way back to the
 * chin, the beat, and whether it was the punch that was called. How hard a punch lands and where a ball goes is never measured.
 * The limits are the starting values of src/sports.ts, chosen by hand and not yet checked on real people.
 */
type Limit = [metric: Rule['metric'], is: Rule['is'], value: number, /** Harder by one step. */ notch: number, cue: string, points: number];
export interface Strike {
  sport: 'punch' | 'dink';
  /** The first time, the second time, and after a miss. */
  names: [string, string, string];
  teaches: string;
  /** Why it helps, when nobody wrote a line for this goal. */
  gives: string;
  how: string[];
  easy: string[];
  /** What is counted, and what one good one looks like: "4 of 8 punches with a fast hand". */
  unit: string;
  good: string;
  tries: number;
  /** Said out loud during the game. Only an answer to a call counts then. */
  calls?: Punch[][];
  limits: Limit[];
}

const snap = (points: number, value = 400): Limit => ['handSpeed', 'atLeast', value, 30, 'Snap it', points];
const home = (points: number, value = 500): Limit => ['guardMs', 'atMost', value, -40, 'Hand back to your chin', points];
const called = (points: number): Limit => ['rightPunch', 'atLeast', 50, 0, 'Listen for the call', points];
const prompt = (points: number): Limit => ['callMs', 'atMost', 1200, -100, 'Answer faster', points];
const soft = (points: number): Limit => ['handSpeed', 'atMost', 350, -25, 'Softer hands', points];
const FACE = 'Face the laptop, with nothing in reach.', HANDS = 'Your front hand jabs, your back hand crosses.', PADDLE = 'Stand with your paddle arm towards the camera.';

export const STRIKES = {
  jab: { sport: 'punch', names: ['A long, straight jab', 'A longer, faster jab', 'Slow arm, full reach'], teaches: 'Reach all the way out', gives: 'The jab opens the way for every other punch.',
    how: [FACE, 'Hands by your chin.', 'Punch straight ahead until your arm is long.'], easy: ['Half the speed is enough.', 'Stretch your arm until it is straight, then bring it home.'],
    unit: 'jabs', good: 'a long, quick arm', tries: 8, limits: [['elbowAngle', 'atLeast', 150, 5, 'Reach further', 50], snap(50)] },
  cross: { sport: 'punch', names: ['Your cross, on call', 'A faster cross', 'Slow cross, long arm'], teaches: 'Throw your back hand straight and fast', gives: 'Your back hand has the longest way to go, so it has the most room to speed up.',
    how: [HANDS, 'Wait for the call, then send it straight out.', 'Your other hand stays by your chin.'], easy: ['Only the shape first, at half speed.', 'Turn your back hip towards the laptop as your arm goes out.'],
    unit: 'punches', good: 'a cross that snaps and comes home', tries: 8, calls: [['cross'], ['cross'], ['jab', 'cross']], limits: [snap(50), home(30), called(20)] },
  guard: { sport: 'punch', names: ['Straight back to your chin', 'Home even sooner', 'Slow out, quick home'], teaches: 'Bring the hand home after every punch', gives: 'A hand that comes straight home is your guard and your next punch.',
    how: [FACE, 'Punch, then bring the same hand straight back to your chin.', 'The way back is as fast as the way out.'], easy: ['Punch at half speed.', 'Touch your chin after every punch.'],
    unit: 'punches', good: 'the hand back at your chin in time', tries: 8, limits: [home(60), snap(40)] },
  fasthands: { sport: 'punch', names: ['Loose arm, fast hand', 'Even faster hands', 'Shake it out first'], teaches: 'Punch with a quick, loose arm', gives: 'Speed starts with an arm that is loose.',
    how: ['Hands by your chin, shoulders down.', 'Throw your hand out like a towel that snaps.', 'Bring it home just as fast.'], easy: ['Shake both arms for a moment.', 'Throw lightly, not hard.'],
    unit: 'punches', good: 'a fast hand', tries: 8, limits: [snap(70, 430), home(30, 540)] },
  flurry: { sport: 'punch', names: ['No pause in between', 'An even shorter gap', 'Find your own beat'], teaches: 'Keep the next punch coming', gives: 'One punch is easy to see coming, and the one right after it is not.',
    how: ['Quick and light, with one hand or both.', 'The next one goes as soon as the last one is home.'], easy: ['Say "one, two" out loud and punch on every word.', 'Light punches are fine.'],
    unit: 'punches', good: 'only a short gap before them', tries: 10, limits: [['gapMs', 'atMost', 1000, -80, 'Quicker', 70], snap(30)] },
  jabcross: { sport: 'punch', names: ['Jab, then cross', 'Jab and cross, sooner', 'One, then two'], teaches: 'Put two punches together', gives: 'The jab opens the door and the cross goes through it.',
    how: [HANDS, 'Wait for the call, then throw both.', 'Both hands end by your chin.'], easy: ['Slowly: one, then two.', 'Get the order right first. The speed comes later.'],
    unit: 'punches', good: 'the right hand at the right time', tries: 8, calls: [['jab', 'cross']], limits: [prompt(40), called(30), snap(30)] },
  hook: { sport: 'punch', names: ['Your hook, on call', 'A tighter hook', 'Slow hook, bent arm'], teaches: 'Go round with a bent arm', gives: 'A hook goes round a guard that stops a straight punch.',
    how: ['Wait for the call.', 'Bend your arm like a hook and swing it across your body.', 'Your other hand stays by your chin.'], easy: ['Half speed, elbow as high as your hand.', 'Turn your hips, and your arm comes along.'],
    unit: 'punches', good: 'a bent arm that goes round', tries: 8, calls: [['hook'], ['jab', 'hook'], ['hook']], limits: [called(60), snap(40)] },
  answer: { sport: 'punch', names: ['Answer the call', 'Answer it sooner', 'Listen, then punch'], teaches: 'Throw the punch you hear', gives: 'In the ring you answer what you see and hear, not what you planned.',
    how: [`${HANDS.slice(0, -1)}, and a hook goes round.`, 'Wait for the call, then answer as fast as you can.', 'Hands home after each answer.'], easy: ['Listen first, then punch. No hurry.', 'A late answer is better than a wrong one.'],
    unit: 'punches', good: 'the right answer, in time', tries: 12, calls: [['jab'], ['jab', 'cross'], ['jab'], ['jab', 'cross', 'hook'], ['jab', 'cross']], limits: [prompt(40), called(30), snap(30)] },
  rounds: { sport: 'punch', names: ['Hands that keep going', 'Longer, same hands', 'Half the pace'], teaches: 'Keep punching when you get tired', gives: 'A round belongs to the hands that are still busy at the end.',
    how: [FACE, 'Punch at a pace you can keep, without long breaks.', 'Hands home every time, most of all when you are tired.'], easy: ['Half the pace, and never stop completely.', 'Breathe out with every punch.'],
    unit: 'punches', good: 'no long break and the hand home again', tries: 16, limits: [['gapMs', 'atMost', 1500, -150, 'Quicker', 40], home(40, 540), snap(20, 370)] },

  softdink: { sport: 'dink', names: ['Soft hands', 'Even softer', 'A smaller swing'], teaches: 'Push the ball, do not swing at it', gives: 'A soft shot drops close to the net, where it is hard to attack.',
    how: [PADDLE, 'Lift the ball over the net with a slow arm.', 'Rest after each one.'], easy: ['Leave the ball for now.', 'Only half the swing, as slow as you like.'],
    unit: 'shots', good: 'a slow, soft arm', tries: 8, limits: [soft(100)] },
  samedink: { sport: 'dink', names: ['The same shot again', 'All of them alike', 'Shorter, all alike'], teaches: 'Make every soft shot like the last one', gives: 'When every swing is the same, you know where the ball will go.',
    how: [PADDLE, 'The same short swing every time.', 'Each one is compared with your own last ones.'], easy: ['A shorter swing is easier to repeat.', 'Stop for a breath after each one.'],
    unit: 'shots', good: 'the same swing as before', tries: 10, limits: [['speedOff', 'atMost', 25, -3, 'Same speed again', 70], soft(30)] },
  rally: { sport: 'dink', names: ['Keep it going', 'A calmer rally', 'Find a calm beat'], teaches: 'Play on one steady beat', gives: 'Long rallies are won by the player who stays calm.',
    how: [PADDLE, 'Find a calm beat and stay on it.', 'Bring the paddle back to the middle after each shot.'], easy: ['Count to two between shots.', 'Slower is fine, as long as it is steady.'],
    unit: 'shots', good: 'a steady beat', tries: 16, limits: [['beatOff', 'atMost', 25, -3, 'Keep your own beat', 70], soft(30)] },
} satisfies Record<string, Strike>;
export type StrikeId = keyof typeof STRIKES;

export const isStrike = (id: string): id is StrikeId => Object.hasOwn(STRIKES, id);
export const strikeOf = (id: StrikeId): Strike => STRIKES[id];
/** `up`: harder by so many steps or, below zero, easier. */
export const strikeRules = (id: StrikeId, up = 0): Rule[] => strikeOf(id).limits.map(([metric, is, value, notch, cue, points]) => ({ metric, is, value: value + up * notch, cue, points }));
/** One star needs half of the points. */
export const passStrike = (id: StrikeId, tries: number) => `${Math.ceil(tries / 2)} of ${tries} ${strikeOf(id).unit} with ${strikeOf(id).good}`;

/** Words that mean boxing only when no other sport is named: a round of golf, a cross in soccer and a hook shot are something else. */
const MAYBE = /\bcross(es)?\b(?![ -]?(country|fit|over|train|body))|\bhooks?\b(?![ -]?shot)|\b(my|your|the) guard\b|\bguard up\b|\bfight|\brounds\b|\bin the ring\b/i;
const OTHER = /soccer|football|basketball|hoops|\bnba\b|tennis|golf|\brun|\bski|volleyball|hockey|rugby|cricket|lacrosse|fish|jump|squat|push.?up|press.?up|plank|lunge|yoga|\bkick/i;
/** Is this goal about hitting, and with what? A box jump is a jump. */
export function strikesIn(goal: string): Strike['sport'] | null {
  if (/pickle|\bdink/i.test(goal)) return 'dink';
  if (/\bbox(ing|ers?)?\b(?![ -]?(jump|squat|step|breath))|punch|\bjabs?\b|\bupper.?cut|\bspar(s|ring)?\b|\bmma\b/i.test(goal)) return 'punch';
  return MAYBE.test(goal) && !OTHER.test(goal) ? 'punch' : null;
}
/** "three rounds": how many, at most three here. */
export function roundsIn(goal: string): number | null {
  const n = /(\d+|two|three|four|five|six|eight|ten|twelve)[ -]*(more |full |whole |hard )?rounds?\b/i.exec(goal)?.[1]?.toLowerCase();
  return n ? Math.max(1, Math.min(3, Number(n) || (n === 'two' ? 2 : 3))) : null;
}
