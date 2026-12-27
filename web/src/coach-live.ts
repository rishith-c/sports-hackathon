import { sureCue } from './advice';
import { type Exercise, isHit, isJump, type JumpClip, type Rep, type RepMetrics, type Rule } from './contract';
import { viewOf } from './jump';
import { faults, OFF } from './learn/clear';
import { frontOn, isPushup, MOVES, notReady, onHands, pushupSeen, type Move } from './moves';
import { inPosition, jointAngle, lineOff } from './moves/body';
import { jumpCm } from './screens/stats';
import { J, sideJoints, type PoseFrame, type Side } from './types';

/**
 * The coach who talks while you move. Every tracked frame goes in, and now and then one short line comes out, early enough
 * to act on. Pure code: no sound and no network in here. Most of the time the right answer is to say nothing.
 *
 * All times are on the performance.now() clock, in milliseconds. A frame's own time is when the camera took it.
 */
export interface Spoken {
  /** The words. Empty means: be quiet now, the player is about to leave the floor. */
  text: string;
  /** Has to be heard this instant. It takes the place of anything still waiting. */
  urgent: boolean;
  /** When the coach decided it. */
  at: number;
  /** What the body did, and when it did it, for the time line. */
  why: string;
  seen: number;
}

export type Phase = 'framing' | 'ready' | 'jumping' | 'replay' | 'rest' | 'done';

/** Where the body is in the picture. All in picture heights, 0, 0 is the top left. `sure` is how well the least visible part is seen. */
export interface Box { left: number; right: number; top: number; bottom: number; sure: number }
/** The right edge of the picture. A phone lying on its side films 16:9, as jump.ts takes it too. */
const EDGE = 16 / 9;
/** From head to toes, without the face and the fingers. */
const WHOLE = [J.nose, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
export function boxOf({ picture: p }: PoseFrame): Box | null {
  if (!p) return null;
  const of = (k: number) => WHOLE.map((i) => p[i * 3 + k]), x = of(0), y = of(1);
  // One leg hides the other from the side, so the better seen foot and hip are enough.
  const seen = (...i: number[]) => Math.max(...i.map((j) => p[j * 3 + 2]));
  return { left: Math.min(...x), right: Math.max(...x), top: Math.min(...y), bottom: Math.max(...y), sure: Math.min(seen(J.nose), seen(11, 12), seen(23, 24), seen(27, 28), seen(31, 32)) };
}

export interface Lesson {
  exercise: Exercise;
  /** The lesson's own rules. The coach corrects what the game scores, and nothing else. */
  rules: Rule[];
  /** For a movement that is not one of the four. */
  move?: Move | null;
  repsPerSet?: number;
  /** The player's best jump before today, in centimetres. */
  best?: number | null;
  /** What this lesson is called. The coach begins with it. */
  title?: string;
}

type Metric = keyof RepMetrics;
interface Sample { t: number; hip: number; high: number; knee: number; arm: number; bend: number; line: number; lift: number }
type Reading = Exclude<keyof Sample, 't' | 'lift'>;
/** A value now, how fast it changes in a second, and how fast that changes. */
interface Now { v: number; d: number }

/** The voice needs this long from the decision to the first sound, so what the body will do by then is what counts. */
const AHEAD = 0.12;
/** Knee angle at the bottom of the dip, and how far the arms go back, when the lesson has no rule for them. */
const DEEP = 110, ARMS = 40;
/** The hips went down this far, for a body of about a metre from the floor to there: that was the dip of a try, and no step of a walk. */
const DIPPED = 0.1;
/** Faster down than this, in metres a second, or with the knees bending faster than this, in degrees a second, is a jumper with a rhythm of their own. No word can come in time, so none is said. */
const OWN_RHYTHM = 0.5, QUICK_KNEES = 170;
/** A dip in one go is over by then. Only a player who takes longer, or who was told to go lower, is waiting for a word. */
const ONE_GO = 750;
/**
 * Slower than this share of the fastest moment, a repetition is about to turn. Strict on purpose, because a wrong word on a good
 * repetition hurts more than a late one. Made-up players with tracker noise: 1 of 300 good repetitions was told to go lower. Of
 * 300 short ones 109 were, a third of those early enough to still change it, the rest as they turned. For everyone else the word
 * comes half way down the next one.
 */
const BRAKING = 0.5;
/** Share of the full way a repetition must go to count. The same as in moves/counter.ts. */
const COUNTS = 0.4;
/** Two jumps closer than this are the same, when the camera cannot tell them apart any better. */
const SAME_CM = { broadjump: 5, highjump: 2 };

/** Several ways to say the same thing. The next one is taken each time, so no line comes twice in a row. */
const WAYS = {
  hello: ['Here we go', 'Right', 'Okay'],
  next: ['Next up', 'Up next'],
  again: ["Let's go again", 'One more time'],
  gone: ["I can't see you. Move back a little", 'Step into the picture'],
  close: ['Step back a little', 'A bit further back', 'One more step back'],
  far: ['Come a little closer', 'One step closer'],
  middle: ['Move to the middle', 'A step to the middle'],
  room: ['Start further back, so I see you land', 'A step further back from the landing'],
  side: ['Turn side on', 'Turn a bit more, side on to me'],
  stand: ['Stand up tall', 'Stand up straight'],
  position: ['Get into position', 'Into position'],
  noArms: ["I can't see your arms"],
  all: ['I see all of you. Hold still', 'Good, all of you. Hold still'],
  got: ['Got you. Hold still', 'Good. Hold still'],
  arms: ['Arms back', 'Swing them back', 'Arms behind you'],
  lower: ['Lower', 'A little lower', 'Down a bit more'],
  go: ['Good, now go', "That's it, go", 'There, now go'],
  goAnyway: ['Now go', 'Go'],
  start: ['Go when you are ready', 'Your turn', 'Whenever you like'],
  first: ['One to beat', 'Now you have one to beat', "That's your mark"],
  same: ['About the same as last time', 'Right around your last one', 'Level with the last one'],
  nearBest: ['Right around your best', 'Level with your best'],
  clean: ['All on target', 'That one was clean', 'Keep that'],
  /** Every rule met, and still less far. */
  push: ['The form was good. Give it more', 'Good form. Now with more power'],
  /** Astra has the pictures and gives the advice. */
  looking: ["Got it. Walk back, I'm looking at it"],
  /** After the last jump of a set nobody walks back. */
  lookingLast: ["Got it. I'm looking at it"],
  /** A jump without a number still counts, and the advice follows. */
  counted: ['Got it'],
  cut: ['You landed outside the picture. Start one step further back'],
  /** Something like a try, and the finder had nothing: what makes the next one count. */
  lost: ['Stand still for a moment, then jump'],
  there: ['There', "That's it", 'Good'],
  slower: ['Slower', 'Slow down', 'Take your time'],
  up: ['Up', 'Drive up'],
  slowUp: ['Slow on the way up', 'Easy coming up'],
  hipsUp: ['Hips up', 'Lift your hips'],
  hipsDown: ['Hips down', 'Hips in line'],
  hipsLine: ['Hips in line'],
  straight: ['Arms straight at the top', 'All the way up'],
  even: ['Push with both arms', 'Both arms the same'],
  better: ['Better', 'Much better'],
  last: ['Last one', 'One more'],
  set: ['Nice set. Rest', 'Good set. Rest'],
  done: ["That's the lesson. Good work", 'Done. Good work'],
};
/** What to say about a broken rule in the middle of a set of push-ups. */
const RULES: Record<string, keyof typeof WAYS> = { 'lowAngle atMost': 'lower', 'lineOff atMost': 'hipsLine', 'downMs atLeast': 'slower', 'upMs atMost': 'up', 'upMs atLeast': 'slowUp' };
/** The ways that carry a number of centimetres. */
const BY = {
  best: ['Your best, by #', 'A new best, # more'],
  more: ['# more than last time', 'Up # from the last one'],
  less: ['# less than last time', 'Down # from the last one'],
  error: ['Give or take #'],
};
/** Those lines are made ahead up to here. Beyond it the exact number is on the screen. */
export const MOST = 30;
const FAR = { best: 'Your best, by a lot', more: 'A lot more than last time', less: 'A lot less than last time', error: 'That number is rough' };

/** The same correction in other words, short forms for right before the next jump, and what to say when it got better. */
const FIX: Record<string, { ways: string[]; short: string[]; better: string }> = {
  'armSwing atLeast': { ways: ['Swing your arms further back', 'Big arm swing this time', 'Get the arms way back first'], short: ['Arms back', 'Big arm swing'], better: 'Better arm swing' },
  'lowAngle atMost': { ways: ['Dip a little deeper', 'Sit into it before you jump', 'Bend the knees more first'], short: ['Sit into it', 'Deeper dip'], better: 'Better dip' },
  'lowAngle atLeast': { ways: ['Shorter dip, then go', 'Not so deep this time'], short: ['Short dip', 'Not so deep'], better: 'Better dip' },
  'extendAngle atLeast': { ways: ['Push until your legs are straight', 'Finish the push, all the way', 'Push the floor away to the end'], short: ['Push all the way', 'Finish the push'], better: 'Better push' },
  'landAngle atMost': { ways: ['Land softer, bend your knees', 'Sink into the landing', 'Give with the knees when you land'], short: ['Soft landing', 'Land soft'], better: 'Softer landing' },
  'takeoffAngle atLeast': { ways: ['Jump up and out', 'A bit higher on the way out'], short: ['Up and out', 'Up more'], better: 'Better angle' },
  'takeoffAngle atMost': { ways: ['More forward, less up', 'Send it forward'], short: ['Out, not up', 'More forward'], better: 'Better angle' },
};
/** Every sentence the coach can say, so the voice can have them ready. Lines with # take any number of centimetres. */
export const SENTENCES = [...new Set([...Object.values(WAYS).flat(), ...Object.values(FIX).flatMap((f) => [...f.ways, ...f.short, f.better]), ...Object.values(BY).flat(), ...Object.values(FAR)].flatMap((l) => l.split('. ')))];

const DEGREES = 180 / Math.PI;
const broken = (rule: Rule, rep: RepMetrics) => {
  const v = rep[rule.metric];
  return v != null && Number.isFinite(v) && (rule.is === 'atMost' ? v > rule.value : v < rule.value);
};
/** How long a line takes to say, when the voice does not tell. */
const guess = (text: string) => 220 + text.length * 58;

export class LiveCoach {
  /** Astra gives the advice: the coach says the number, and that he is looking. */
  eyes = false;
  /** Our own advice, kept in case Astra's does not come. */
  private kept: { text: string; focus: Rule | null; why: string } | null = null;
  private pendingOwn = false;

  private lesson: Lesson = { exercise: 'highjump', rules: [] };
  /** Said at the end of a set or a lesson, once the coach has finished talking about the last try. */
  private closing: { text: string; why: string; over: number } | null = null;
  /** The next lesson the coach named last. */
  private named: string | null = null;
  private move: Move | null = null;
  private stage: Phase = 'framing';
  private now = 0;
  /** The voice is busy until then. */
  private until = -Infinity;
  private turnOf = new Map<string, number>();
  private lastText = '';

  private frames: PoseFrame[] = [];
  private samples: Sample[] = [];
  private lookAt = -Infinity;
  private view: { side: Side; facing: 1 | -1 | 0; turned: number } | null = null;
  private lastSeen = -Infinity;

  // Getting into place
  private problem: { name: string; since: number; said: number; times: number } | null = null;
  private fineSince: number | null = null;
  private welcomed = false;

  // One jump
  private standing: number | null = null;
  /** How far behind the back the arms hang when this player just stands. */
  private hang = Infinity;
  private calmSince: number | null = null;
  private body: 'still' | 'loading' | 'push' | 'air' | 'landed' = 'still';
  private bodySince = -Infinity;
  private load = { deepest: 0, fastest: 0, arms: 0, heldSince: null as number | null, lowers: 0, lowerAt: -Infinity, armsAt: -Infinity, went: false };
  private invited = false;
  /** He tried, and no number has come for it. */
  private open = false;
  private jumps: number[] = [];
  private best: number | null = null;
  /** How far off a number can be is said once, with the first one. */
  private toldError = false;
  private last: Rep | null = null;
  /** The one thing being worked on, from the last measured jump or repetition. */
  private focus: Rule | null = null;

  // Repetitions
  private out = false;
  private base = 0;
  private peak = 0;
  private quickest = 0;
  /** The fastest the body itself sank, in metres a second. */
  private fastest = 0;
  private slowing = 0;
  private outAt = 0;
  private turned = false;
  private reached = false;
  private corrected = false;
  private askedLower = false;
  private inSet = 0;
  private total = 0;
  private confirmed = 0;
  /** Corrections in a row for the same thing. Nobody listens to the third one. */
  private nags = 0;
  private lineSince: number | null = null;

  /** `say` may give back how long the line takes, in milliseconds. */
  constructor(private readonly say: (line: Spoken) => number | void) {}

  /** Call it when a lesson starts, before the first frame of it. */
  begin(lesson: Lesson) {
    this.kept = null;
    this.pendingOwn = false;
    this.lesson = lesson;
    this.move = isJump(lesson.exercise) ? null : lesson.move ?? MOVES[lesson.exercise as 'pushup' | 'squat'] ?? null;
    this.best = lesson.best ?? null;
    this.jumps = [];
    this.last = this.focus = null;
    this.welcomed = this.invited = this.open = false;
    this.lastSeen = -Infinity;
    this.problem = null;
    // Whatever is still being said is about the game before.
    if (this.now) this.hush(true);
    this.inSet = this.total = this.confirmed = this.nags = 0;
    this.forget();
    this.phase('framing');
    if (lesson.title && lesson.title !== this.named) this.talk(`${this.way('hello')}. ${lesson.title}`, 'a lesson begins', this.now);
    this.named = null;
  }

  /** `offer` is the heading of the result screen, "Next: Load your legs" or "Once more: Best jump", so that the voice and the screen agree. */
  phase(p: Phase, offer?: string | null) {
    if (p === this.stage) return;
    const was = this.stage;
    this.stage = p;
    this.problem = null;
    this.fineSince = null;
    if (p === 'ready' && was !== 'jumping') { this.invited = false; this.becomes('still', this.now); this.out = false; }
    if (p === 'rest' || p === 'done') this.inSet = 0;
    if (p === 'replay' || p === 'rest' || p === 'done') this.open = false;
    // The next set begins with a word again.
    if (p === 'rest') this.welcomed = false;
    const next = /^Next: (.+)/.exec(offer ?? '')?.[1] ?? null, over = this.now + 20_000;
    this.closing = p === 'rest' ? { text: this.way('set'), why: 'the set is over', over } : p === 'done' ? { text: [this.way('done'), ...(next ? [this.way('next'), next] : offer?.startsWith('Once more') ? [this.way('again')] : [])].join('. '), why: 'the lesson is over', over } : null;
    if (p === 'done') this.named = next;
    this.close();
  }

  /** What was said about the last jump, by the coach or by Astra, matters more and comes first. */
  private close() {
    if (this.pendingOwn && this.free) this.own();
    if (!this.closing || !this.free) return;
    if (this.now > this.closing.over || this.talk(this.closing.text, this.closing.why, this.now)) this.closing = null;
    else this.until = this.now + 1000;
  }

  /** Every tracked frame with a body in it. */
  frame(f: PoseFrame, now: number) {
    if (!Number.isFinite(f.t) || (this.frames.length && f.t <= this.frames[this.frames.length - 1].t)) return;
    this.now = now;
    // A punch or a shot is no jump, and it works at a desk: the game counts it, and nobody has to step back.
    if (isHit(this.lesson.exercise)) return;
    const gap = f.t - this.lastSeen;
    // Lost in the middle of a try: no number can come for that one.
    if (gap > 250 && this.body !== 'still' && this.body !== 'landed' && this.load.deepest > DIPPED) this.open = true;
    if (gap > 400) this.forget();
    this.lastSeen = f.t;
    this.frames.push(f);
    while (this.frames[0].t < f.t - 1000) this.frames.shift();
    if (f.t >= this.lookAt && this.frames.length > 4) { this.view = viewOf(this.frames); this.lookAt = f.t + 200; }
    // Push-ups right in front of the laptop: the hips and feet are hidden, so nothing below the arms is read. The game counts, and rep() says it.
    if (isPushup(this.move) && frontOn(f)) { if (this.stage === 'framing') this.place(f, null); return; }
    if (!this.view || !this.read(f)) return;
    const box = boxOf(f);
    if (this.stage === 'framing') return this.place(f, box);
    if (this.stage !== 'ready' && this.stage !== 'jumping') return;
    if (this.move) { if (this.move.kind === 'reps') this.repetition(f); } else this.jumping(f, box);
  }

  /** About ten times a second, so the coach notices when nobody is there. */
  tick(now: number) {
    this.now = now;
    this.close();
    // Nobody was there since the start either: the time runs from the first look. Hits can come from an AirPod alone.
    if (isHit(this.lesson.exercise)) return;
    if (this.lastSeen === -Infinity) this.lastSeen = now;
    if ((this.stage === 'framing' || this.stage === 'ready') && now - this.lastSeen > 1500) this.wrong('gone', this.lastSeen);
  }

  /** A measured jump: the number, how it compares, and at most one thing to change. */
  jump({ exercise, rep, heightError, distanceErrorCm, cut }: Pick<JumpClip, 'exercise' | 'rep'> & Partial<JumpClip>) {
    this.pendingOwn = false;
    this.open = false;
    const cm = jumpCm(exercise, rep), error = exercise === 'highjump' ? heightError : distanceErrorCm, off = Math.max(SAME_CM[exercise], error ?? 0);
    const before = this.jumps[this.jumps.length - 1] ?? null, wasFocus = this.focus, sure = sureCue(this.lesson, { rep }), wrong = this.lesson.rules.find((r) => r.cue === sure) ?? null;
    const n = Math.round(cm ?? 0), by = (than: number) => Math.abs(n - Math.round(than)), parts: string[] = [];
    let compare: string | null = null, best = false;
    if (cm === null) { if (cut) parts.push(this.way('cut')); else if (!this.eyes) parts.push(this.way('counted')); }
    else {
      parts.push(`${n}`);
      if (error && !this.toldError) { this.toldError = true; parts.push(this.count('error', Math.ceil(error))); }
      // A change smaller than the camera's own error is no change.
      if (this.best !== null && cm - this.best > off) { best = true; compare = this.count('best', by(this.best)); }
      else if (before !== null) compare = Math.abs(cm - before) <= off ? this.way('same') : this.count(cm > before ? 'more' : 'less', by(before));
      else if (this.best === null) compare = this.way('first');
      else if (this.best - cm <= off) compare = this.way('nearBest');
      this.jumps.push(cm);
      this.best = Math.max(this.best ?? -Infinity, cm);
    }
    // What was asked for last time got done: that is worth more than a comparison.
    const fixed = wasFocus && rep[wasFocus.metric] != null && !broken(wasFocus, rep) ? FIX[`${wasFocus.metric} ${wasFocus.is}`]?.better : null;
    if (compare && (best || (!fixed && !this.eyes))) parts.push(compare);
    const own = parts.length;
    if (fixed) parts.push(fixed);
    if (wrong) parts.push(this.fix(wrong));
    else if (!fixed && cm !== null && this.lesson.rules.some((r) => rep[r.metric] != null) && !this.lesson.rules.some((r) => broken(r, rep))) parts.push(this.way(before !== null && before - cm > off ? 'push' : 'clean'));
    this.last = rep;
    const why = `measured ${cm === null ? 'nothing' : `${cm} cm`}${error ? `, up to ${error} off` : ''}${wrong ? `, ${wrong.metric} ${rep[wrong.metric]} and the rule is ${wrong.is} ${wrong.value}` : ''}`;
    this.kept = this.eyes ? { text: parts.splice(own).join('. '), focus: wrong, why } : null;
    this.focus = this.eyes ? null : wrong;
    const { repsPerSet } = this.lesson, last = cm !== null && !!repsPerSet && this.jumps.length % repsPerSet === 0;
    if (this.eyes) parts.push(this.way(last ? 'lookingLast' : 'looking'));
    this.talk(parts.join('. '), why, this.now, true);
  }

  /** Astra's advice did not come: our own, about the same jump. Nothing when the player is jumping again. */
  own() {
    const { kept } = this;
    // A fast rejection can arrive while the distance is still being spoken.
    // Save the measured cue for the next quiet moment, before the sign-off.
    this.pendingOwn = !!kept?.text && !this.free;
    if (this.pendingOwn) return;
    this.kept = null;
    if (!kept) return;
    this.focus = kept.focus;
    if (kept.text && this.free && this.body !== 'loading' && this.body !== 'push' && this.body !== 'air') this.talk(kept.text, kept.why, this.now);
  }

  /** A repetition the game counted. It is the truth: the coach's own count follows it. */
  rep(r: Rep) {
    this.open = false;
    this.confirmed++;
    const early = this.total === this.confirmed;
    // The coach counts a moment earlier than the game does. When they disagree, the game is right.
    if (this.total !== this.confirmed) { this.inSet = Math.max(0, this.inSet + this.confirmed - this.total); this.total = this.confirmed; }
    const wrong = faults(this.lesson.rules, r)[0] ?? null;
    if (!wrong || wrong.metric !== this.focus?.metric) this.nags = 0;
    this.focus = wrong;
    this.last = r;
    // Hits, push-ups and holds get their number from the game. Where punches are called out, only the calls are heard.
    if (this.move?.kind === 'hold' || isPushup(this.move) || (isHit(this.lesson.exercise) && !this.lesson.rules.some((x) => x.metric === 'callMs'))) this.counted(r, wrong, early);
  }

  /**
   * A push-up, the moment the game has counted it: the number, and after one that was not clean the one thing to change. From the side the
   * coach often said the number already, a moment before the top.
   */
  private counted(r: Rep, wrong: Rule | null, early: boolean) {
    // The same repetition must not get a second number.
    if (!early) this.out = false;
    const { repsPerSet } = this.lesson, about = wrong ? `${wrong.metric} ${wrong.is}` : '';
    const way = wrong ? RULES[about] : !r.flaw ? null : r.flaw.startsWith('Arms') ? 'straight' : r.flaw.includes('arm did') ? 'even' : 'lower';
    const more = way ? this.way(way) : wrong ? wrong.cue.replace(/\.$/, '') : repsPerSet && this.inSet === repsPerSet - 1 ? this.way('last') : null;
    const why = `the game counted repetition ${this.inSet}${wrong ? `, ${about} ${wrong.value}` : r.flaw ? `, ${r.flaw}` : ''}`;
    if (!early) this.talk(more ? `${this.inSet}. ${more}` : `${this.inSet}`, why, r.end, true);
    else if (more && (wrong || r.flaw)) this.talk(more, why, r.end);
  }

  // Reading the body

  private forget() {
    this.frames = []; this.samples = []; this.view = null; this.lookAt = -Infinity;
    this.standing = this.calmSince = this.lineSince = null;
    this.hang = Infinity;
    this.out = false;
    if (this.body !== 'still') this.becomes('still', this.now);
  }

  private read(f: PoseFrame): boolean {
    const { side, facing } = this.view!, s = sideJoints(side), at = (i: number, k: number) => f.joints[i * 3 + k], old = this.samples[this.samples.length - 1];
    const hip = (at(J.leftHip, 1) + at(J.rightHip, 1)) / 2;
    // In fast movement the tracker sometimes puts a whole body upside down for a frame or two.
    if (at(s.ankle, 1) > at(s.hip, 1) + 0.1 || (old && f.t - old.t < 80 && Math.abs(hip - old.hip) > 0.35)) return false;
    // The arm against the line of the back, seen from the side: more than 0 is behind the body, as in jump.ts.
    const x = (i: number) => at(i, 0) * (facing || 1), arm = [(x(s.elbow) + x(s.wrist)) / 2 - x(s.shoulder), (at(s.elbow, 1) + at(s.wrist, 1)) / 2 - at(s.shoulder, 1)];
    let back = (Math.atan2(at(s.hip, 1) - at(s.shoulder, 1), x(s.hip) - x(s.shoulder)) - Math.atan2(arm[1], arm[0])) * DEGREES;
    if (back > 180) back -= 360;
    if (back < -180) back += 360;
    const { move } = this;
    this.samples.push({
      t: f.t, hip, high: this.lying ? at(s.shoulder, 1) : hip, lift: f.footHeight, arm: back < 110 ? back : -180, knee: jointAngle(f, 'knee', side) ?? old?.knee ?? 180,
      bend: move ? jointAngle(f, move.joint, side) ?? old?.bend ?? move.rest : 0, line: move?.straight ? lineOff(f, side) ?? 0 : 0,
    });
    while (this.samples[0].t < f.t - 1500) this.samples.shift();
    return this.samples.length > 3;
  }

  /** A straight line through the last moments, read at its end, so nothing waits for frames that have yet to come. */
  private at(key: Reading, ms = 140, ago = 0): Now {
    const all = this.samples, end = all[all.length - 1].t - ago, near = all.filter((s) => s.t > end - ms && s.t <= end);
    if (near.length < 3) return { v: all[all.length - 1][key], d: 0 };
    const mt = near.reduce((a, s) => a + s.t, 0) / near.length, mv = near.reduce((a, s) => a + s[key], 0) / near.length;
    let up = 0, down = 0;
    for (const s of near) { up += (s.t - mt) * (s[key] - mv); down += (s.t - mt) ** 2; }
    const d = up / down;
    return { v: mv + d * (end - mt), d: d * 1000 };
  }

  // Getting into place

  private place(f: PoseFrame, box: Box | null) {
    const wrong = this.misplaced(f, box);
    if (wrong) { this.fineSince = null; return this.wrong(wrong, f.t); }
    this.fineSince ??= f.t;
    if (f.t - this.fineSince < 350) return;
    const had = this.problem;
    this.problem = null;
    if (this.welcomed && !had?.times) return;
    if (!this.free) return;
    this.welcomed = true;
    this.talk(this.way(box && box.sure > 0.5 ? 'all' : 'got'), box ? 'the whole body is in the picture' : 'the body is tracked', this.fineSince);
  }

  /** What is wrong with where the player stands, the most important first. */
  private misplaced(f: PoseFrame, box: Box | null): keyof typeof WAYS | null {
    // Push-ups work from the side and right in front of the laptop: nobody has to turn or step back, only the arms have to be seen.
    if (isPushup(this.move) && f.picture) return !pushupSeen(f) ? 'noArms' : (frontOn(f) ? !onHands(f) : !!notReady(f, this.move)) ? 'position' : null;
    const { view, move } = this;
    if (box) {
      // The nose is not the top of the head, so there has to be a little room above it.
      if (box.bottom > 0.99 || box.top < 0.05) return 'close';
      if (box.left < 0.01 || box.right > EDGE - 0.01) return 'middle';
      // The tracker wants the body at half of the picture's height. At a third it sees nobody. A jumper who dips is only small, not far.
      if (box.bottom - box.top < 0.44 && !this.lying && (move || this.at('knee').v >= 145)) return 'far';
    }
    if (move ? notReady(f, move) : !onFeet(f, view?.side ?? 'left')) return !move || move.position === 'standing' ? 'stand' : 'position';
    if (box && this.lesson.exercise === 'broadjump' && view?.facing) {
      // A jump of one body height and a third still has to land in the picture.
      const ahead = view.facing > 0 ? EDGE - box.right : box.left;
      if (ahead < 1.33 * (box.bottom - box.top)) return 'room';
    }
    return null;
  }

  private get lying() { return !!this.move && this.move.position !== 'standing' && this.move.position !== 'hanging'; }

  /** Says what is wrong once it has lasted, again after five seconds in other words, and then less and less often. */
  private wrong(name: keyof typeof WAYS, since: number) {
    if (this.problem?.name !== name) this.problem = { name, since, said: -Infinity, times: this.problem?.times ?? 0 };
    const p = this.problem;
    if (!this.free || this.now - p.since < 600 || this.now - p.said < 5000 * Math.max(1, p.times)) return;
    p.said = this.now;
    p.times++;
    this.talk(this.way(name), `${name}, for ${Math.round(this.now - p.since)} ms`, p.since);
  }

  // One jump, from standing still to standing still

  private becomes(body: typeof this.body, t: number) {
    this.body = body;
    this.bodySince = t;
    this.calmSince = null;
    if (body === 'loading' || body === 'still') this.load = { deepest: 0, fastest: 0, arms: 0, heldSince: null, lowers: 0, lowerAt: -Infinity, armsAt: this.load.armsAt, went: false };
  }

  private jumping(f: PoseFrame, box: Box | null) {
    const t = f.t, hip = this.at('hip'), knee = this.at('knee'), arm = this.at('arm');
    const calm = Math.abs(this.at('hip', 350).d) < 0.08 && Math.abs(hip.d) < 0.3 && knee.v > 148 && f.footHeight === 0;
    if (!calm) this.calmSince = null;
    else {
      this.calmSince ??= t;
      if (t - this.calmSince > 250) { this.standing = hip.v; this.hang = Math.min(this.hang, Math.max(0, arm.v)); }
    }
    if (this.standing === null) return;
    const size = this.standing / 0.9, drop = (this.standing - hip.v) / size, up = hip.d / size, air = drop < -0.09 || (f.footHeight > 0.07 * size && up > -0.5 && drop < 0.1);

    if (this.body === 'air') { if (f.footHeight < 0.03 && t - this.bodySince > 200) this.becomes('landed', t); return; }
    // The landing and the seconds after it belong to the measured number.
    if (this.body === 'landed') { if (t - this.bodySince > 1500 && this.calmSince !== null) this.becomes('still', t); return; }
    if (air && this.body !== 'still') { const real = this.load.deepest > DIPPED; this.open ||= real; this.hush(real); this.becomes('air', t); return; }
    if (this.body === 'push') { if (this.calmSince !== null && t - this.calmSince > 300) this.becomes('still', t); return; }
    if (this.body === 'still') {
      if (drop > 0.05 || (arm.v > this.hang + 25 && drop > -0.03)) this.becomes('loading', t);
      else return this.standingStill(f, box);
    }

    const l = this.load;
    l.deepest = Math.max(l.deepest, drop); l.fastest = Math.max(l.fastest, -up); l.arms = Math.max(l.arms, arm.v);
    if (up > 0.45 && drop < l.deepest - 0.03) { this.hush(); this.becomes('push', t); return; }
    if (drop < 0.03 && arm.v < this.hang + 15 && t - this.bodySince > 400) { this.becomes('still', t); return; }
    if (-knee.d > QUICK_KNEES) l.fastest = Infinity;
    if (l.fastest > OWN_RHYTHM) return;
    // Only someone who stood still in the right place, and who does not walk, is in a dip.
    if (!this.invited || this.walks(f, box)) return;

    const { hi, lo } = this.deep, swing = this.lesson.rules.find((r) => r.metric === 'armSwing' && r.is === 'atLeast')?.value ?? ARMS;
    const held = Math.abs(up) < 0.1 && Math.abs(arm.d) < 70;
    l.heldSince = held ? l.heldSince ?? t : null;
    const heldFor = l.heldSince === null ? 0 : t - l.heldSince, deep = knee.v + Math.min(0, knee.d) * AHEAD <= hi, back = Math.max(l.arms, arm.v + Math.max(0, arm.d) * AHEAD) >= swing - 10;
    if (l.went) return;
    if (deep) {
      if (knee.v < lo || (!l.lowers && t - this.bodySince < ONE_GO)) return;
      if (back) { l.went = true; return this.talk(this.way('go'), `knees at ${Math.round(knee.v)}, arms ${Math.round(l.arms)} behind`, t, true); }
      if (t - l.armsAt > 2500) { if (heldFor >= 60 && this.free) { l.armsAt = t; this.talk(this.way('arms'), `deep enough, but the arms are only ${Math.round(arm.v)} behind`, l.heldSince!); } }
      else if (heldFor > 900 && this.free) { l.went = true; this.talk(this.way('goAnyway'), 'waiting at the bottom', t, true); }
      return;
    }
    // Still going down: nothing to say. Stopped too high: that is the moment.
    if (heldFor >= 60 && l.lowers < 3 && t - l.lowerAt > 1000 && this.free) {
      l.lowers++; l.lowerAt = t;
      this.talk(this.way('lower'), `stopped with the knees at ${Math.round(knee.v)}, wants ${hi}`, l.heldSince!);
    }
  }

  /** Faster across the picture than a third of the body's height in a second. In a dip the hips stay well under that until the push. */
  private walks({ t, picture }: PoseFrame, box: Box | null): boolean {
    const old = this.frames.find((x) => x.t > t - 260 && x.picture), mid = (p: ArrayLike<number>) => (p[J.leftHip * 3] + p[J.rightHip * 3]) / 2;
    if (!picture || !old?.picture || !box || t - old.t < 100) return false;
    return Math.abs(mid(picture) - mid(old.picture)) / (t - old.t) * 1000 > 0.35 * (box.bottom - box.top);
  }

  private standingStill(f: PoseFrame, box: Box | null) {
    if (!this.free || this.calmSince === null) return;
    // After a try there is always an answer, and it asks for the next one.
    if (this.open && f.t - this.calmSince > 500) { this.open = false; this.invited = true; this.talk(this.way('lost'), 'a try, and no number for it', this.calmSince); return; }
    // Someone out of place hears that first: a jump that leaves the picture cannot be measured.
    const wrong = this.misplaced(f, box);
    if (wrong) return this.wrong(wrong, f.t);
    this.problem = null;
    if (this.invited || f.t - this.calmSince < 500) return;
    this.invited = true;
    const { focus } = this, about = focus && `${focus.metric} ${focus.is}`, short = about && FIX[about] ? this.next(`short ${about}`, FIX[about].short) : null;
    if (!this.last || focus?.metric === 'armSwing') this.load.armsAt = f.t;
    this.talk(short ?? this.way(this.last ? 'start' : 'arms'), short ? `standing still, last time ${focus!.metric} was ${this.last![focus!.metric]}` : this.last ? 'standing still, nothing to fix' : 'standing still, first jump', this.calmSince);
  }

  /** The knee angles a good dip ends between. */
  private get deep() {
    const of = (is: Rule['is']) => this.lesson.rules.find((r) => r.metric === 'lowAngle' && r.is === is)?.value, lo = of('atLeast') ?? 0;
    return { lo, hi: of('atMost') ?? (lo ? lo + 25 : DEEP) };
  }

  // Push-ups, squats and other repetitions

  private repetition(f: PoseFrame) {
    const move = this.move!, t = f.t, range = move.turn - move.rest || 1, bend = this.at('bend'), pace = this.at('bend', 360).d / range, fall = -this.at('high', 360).d;
    /** 0 at rest, 1 at the far end, whichever way the joint bends. */
    const u = (bend.v - move.rest) / range, du = bend.d / range;
    if (!this.out) {
      this.base = Math.min(this.base, u);
      if (u - this.base < 0.2 || du < 0.15) { if (this.inSet && this.total) this.line(f, u); return; }
      if (Math.abs(this.base) > Math.max(0.45, 30 / Math.abs(range)) || inPosition(f, move.position) === false) { this.base = u; return; }
      Object.assign(this, { out: true, outAt: t, peak: u, quickest: pace, fastest: fall, slowing: 0, turned: false, reached: false, corrected: false, askedLower: false });
      const { focus } = this;
      // After a push-up the reason was just said, so it is not said again on the way down.
      if (focus?.metric === 'downMs' && focus.is === 'atLeast' && !isPushup(move) && this.may()) this.correct('slower', `last time ${Math.round(this.last!.downMs!)} ms down, wants ${focus.value}`, t);
      return;
    }
    this.peak = Math.max(this.peak, u);
    this.quickest = Math.max(this.quickest, pace);
    this.fastest = Math.max(this.fastest, fall);
    const goalRule = this.lesson.rules.find((r) => r.metric === 'lowAngle' && r.is === (range < 0 ? 'atMost' : 'atLeast')), goal = goalRule ? (goalRule.value - move.rest) / range : null;
    if (!this.turned && this.peak - u < 0.07) {
      if (goal !== null) {
        const asked = this.askedLower && !this.reached;
        if (u + Math.max(0, du) * AHEAD >= goal) {
          if (asked && this.free) this.talk(this.way('there'), `reached ${Math.round(bend.v)}, wants ${goalRule!.value}`, t);
          this.reached = true;
        } else if (!this.corrected && t - this.outAt > 150) {
          // People slow down over the last tenth of the way. Half the speed gone means the end is near, and there is still time to go on.
          // The joint alone jitters, so the height of the body has to say the same. Before COUNTS it is not a repetition yet.
          this.slowing = u > COUNTS && pace < BRAKING * this.quickest && fall < BRAKING * this.fastest ? this.slowing + 1 : 0;
          const stop = this.base + (u - this.base) / 0.93, again = this.focus === goalRule && !isPushup(move) && u - this.base > 0.5 * (goal - this.base);
          if ((again || (this.slowing > 2 && du > 0.2 * this.quickest && stop < goal - 0.16)) && this.may('lowAngle'))
            this.correct('lower', again ? `last time only ${Math.round(this.last!.lowAngle!)}, now half way down` : `slowing down near ${Math.round(bend.v)}, wants ${goalRule!.value}`, t);
        }
      }
      return this.line(f, u);
    }
    if (!this.turned) {
      this.turned = true;
      const { focus } = this;
      if (focus?.metric === 'upMs' && !isPushup(move) && this.may()) this.correct(focus.is === 'atMost' ? 'up' : 'slowUp', `last time ${Math.round(this.last!.upMs!)} ms up, wants ${focus.value}`, t);
    }
    const size = this.peak - this.base, left = u - this.base;
    // The number belongs on the top of the movement, so it is said a moment before the body gets there.
    if (left > 0.12 * size && !(du < 0 && left < 0.4 * size && left / -du < AHEAD + 0.03)) {
      if (du > 0.15 && size - left > size / 2) this.out = false; else return;
    }
    this.out = false;
    this.base = u;
    if (size < COUNTS || size * Math.abs(range) < 15 || t - this.outAt < 350) return;
    this.total++;
    this.inSet++;
    const { repsPerSet } = this.lesson, better = this.askedLower && this.reached;
    const more = repsPerSet && this.inSet === repsPerSet - 1 ? this.way('last') : better && this.nags > 0 ? this.way('better') : null;
    this.talk(more ? `${this.inSet}. ${more}` : `${this.inSet}`, `back at the top, repetition ${this.inSet}`, t, true);
  }

  /** The hips out of line, live. */
  private line(f: PoseFrame, u: number) {
    const rule = this.lesson.rules.find((r) => r.metric === 'lineOff' && r.is === 'atMost');
    if (!rule || !this.move?.straight || inPosition(f, this.move.position) === false) return;
    if (this.at('line', 200).v < rule.value + OFF.lineOff!) { this.lineSince = null; return; }
    this.lineSince ??= f.t;
    if (f.t - this.lineSince < 200 || this.corrected || u > 1.4 || !this.may('lineOff')) return;
    const s = sideJoints(this.view!.side), y = (i: number) => f.joints[i * 3 + 1], x = (i: number) => f.joints[i * 3];
    const share = (x(s.hip) - x(s.ankle)) / (x(s.shoulder) - x(s.ankle) || 1), straight = y(s.ankle) + (y(s.shoulder) - y(s.ankle)) * share;
    this.correct(y(s.hip) < straight ? 'hipsUp' : 'hipsDown', `hips ${Math.round(this.at('line', 200).v)} degrees out of line, wants ${rule.value}`, this.lineSince);
  }

  /** One correction for each repetition, about the one thing being worked on, and after two in a row a break. */
  private may(metric?: Metric) {
    if (!this.free || (metric && this.focus && this.focus.metric !== metric)) return false;
    if (this.nags >= 2) { if (!this.corrected) this.nags = this.nags >= 3 ? 0 : this.nags + 1; this.corrected = true; return false; }
    return true;
  }

  private correct(way: keyof typeof WAYS, why: string, seen: number) {
    this.corrected = true;
    this.askedLower ||= way === 'lower';
    this.nags++;
    this.talk(this.way(way), why, seen);
  }

  // Talking

  private get free() { return this.now >= this.until; }

  private way(name: keyof typeof WAYS): string { return this.next(name, WAYS[name]); }

  private next(name: string, ways: readonly string[]) {
    const n = this.turnOf.get(name) ?? 0;
    const again = ways.length > 1 && this.lastText.split('. ').includes(ways[n % ways.length]) ? 1 : 0;
    this.turnOf.set(name, n + 1 + again);
    return ways[(n + again) % ways.length];
  }

  private count(name: keyof typeof BY, cm: number) { return cm > MOST ? FAR[name] : this.next(name, BY[name]).replace('#', `${cm}`); }

  private fix(rule: Rule) {
    const own = rule.cue.replace(/\.$/, ''), known = FIX[`${rule.metric} ${rule.is}`]?.ways ?? [];
    return this.next(`fix ${rule.metric} ${rule.is}`, [own, ...known.filter((w) => w !== own)]);
  }

  /** False when the voice did not take it. */
  private talk(text: string, why: string, seen: number, urgent = false): boolean {
    this.lastText = text;
    const ms = this.say({ text, urgent, at: this.now, why, seen });
    this.until = this.now + (typeof ms === 'number' ? ms : guess(text)) + 120;
    return ms !== 0;
  }

  /** `all`: also when it is not the coach who is talking. He does not know when Astra's advice is being said. */
  private hush(all = false) {
    if (this.free && !all) return;
    this.say({ text: '', urgent: true, at: this.now, why: 'about to leave the floor', seen: this.now });
    this.until = this.now;
  }
}

/** On their feet, however low: the knee well above the ankle, the hip not under the knee and the shoulder not under the hip. */
export function onFeet(f: PoseFrame, side: Side): boolean {
  const s = sideJoints(side), at = (i: number, k: number) => f.joints[i * 3 + k], long = (a: number, b: number) => Math.hypot(...[0, 1, 2].map((k) => at(a, k) - at(b, k)));
  const leg = long(s.hip, s.knee) + long(s.knee, s.ankle);
  return at(s.knee, 1) > at(s.ankle, 1) + 0.15 * leg && at(s.hip, 1) > at(s.knee, 1) - 0.05 * leg && at(s.shoulder, 1) > at(s.hip, 1) - 0.05 * leg;
}
