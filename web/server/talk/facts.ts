import type { RepMetrics, Rule } from '../../src/contract';
import { findMove, MOVES, type MoveId, rulesFor } from '../../src/moves';

/**
 * What the coach knows for certain about the player, and what it can say about it at once, without any AI.
 * Players shout from across a room and right after a jump, so every sentence here is short, and the useful half comes first.
 */

/** What is going on in the page. nowOf() in src/talk.ts fills it in. */
export interface Now {
  lesson?: string;
  /** The last repetition that counted, as measured. */
  last?: RepMetrics;
  /** The id or the name of the movement. */
  move?: string;
  /** The rules of the lesson, when there are any. Without them the usual ones for the movement count. */
  rules?: Rule[];
  /** Set while the player trains jumps. */
  exercise?: 'broadjump' | 'highjump';
  /** Every jump that counted in this game, in centimetres, oldest first. null when its size was not measured. Without this nothing is said about a best. */
  jumps?: (number | null)[];
  /** How many centimetres the last height can be off. */
  error?: number;
  /** Why the jump after `last` did not count. */
  missed?: string;
  /** Repetitions still to go in this game. */
  left?: number;
  /** Days in a row, and whether today is already one of them. */
  streak?: { days: number; doneToday: boolean };
}

const IDS = Object.keys(MOVES) as MoveId[];
/** The ready-made movement with this id or name. */
export function readyMove(name: string | undefined): MoveId | null {
  if (!name) return null;
  if (Object.hasOwn(MOVES, name)) return name as MoveId;
  return IDS.find((id) => MOVES[id].name.toLowerCase() === name.toLowerCase()) ?? null;
}
export const tidy = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** How a number is said, and how it is rounded. Only these are ever quoted. */
const SAID: Partial<Record<keyof RepMetrics, { name: string; jump?: string; unit: string; by?: number }>> = {
  lowAngle: { name: 'joint angle at the far end', jump: 'knee angle in the dip', unit: 'degrees' }, lineOff: { name: 'body off the straight line', unit: 'degrees' },
  downMs: { name: 'time on the way down', unit: 'seconds', by: 1000 }, upMs: { name: 'time on the way up', unit: 'seconds', by: 1000 },
  headTilt: { name: 'head tilt', unit: 'degrees' }, heightCm: { name: 'jump height', unit: 'centimetres' }, distanceCm: { name: 'jump distance', unit: 'centimetres' },
  flightMs: { name: 'time in the air', unit: 'seconds', by: 1000 }, extendAngle: { name: 'knee angle at take-off (180 is straight)', unit: 'degrees' }, armSwing: { name: 'arm swing behind the body', unit: 'degrees' },
  takeoffAngle: { name: 'take-off direction above the floor', unit: 'degrees' }, landAngle: { name: 'knee angle when landing (smaller is softer)', unit: 'degrees' },
};
const spoken = (metric: keyof RepMetrics, v: number) => { const by = SAID[metric]?.by; return String(by ? Math.round(v / by * 10) / 10 : Math.round(v)); };
const real = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
const met = (r: Rule, v: number) => (r.is === 'atMost' ? v <= r.value : v >= r.value);

interface Facts { lines: string[]; numbers: Set<string>; missed: Rule[]; unseen: Rule[]; rules: Rule[] }
/** The last repetition against its rules, worked out here so that the AI never has to guess why a star is missing. */
export function factsOf(now: Now): Facts {
  const lines: string[] = [], numbers = new Set<string>(), id = readyMove(now.move), rules = now.rules ?? (id ? rulesFor(MOVES[id]) : []);
  const value = (r: Rule) => now.last?.[r.metric], missed = rules.filter((r) => { const v = value(r); return real(v) && !met(r, v); }).sort((a, b) => b.points - a.points);
  for (const metric of Object.keys(SAID) as (keyof RepMetrics)[]) {
    const v = now.last?.[metric];
    // The start of a dip is hard to see, so its times are too rough to talk about.
    if (!real(v) || (now.exercise && (metric === 'downMs' || metric === 'upMs'))) continue;
    const say = spoken(metric, v), { name, jump, unit } = SAID[metric]!, rule = rules.find((r) => r.metric === metric);
    numbers.add(say);
    let line = `${now.exercise && jump ? jump : name}: ${say} ${unit}`;
    if (rule) {
      numbers.add(spoken(metric, rule.value));
      line += met(rule, v) ? ' (good)' : `. MISSED: it should be ${rule.is === 'atMost' ? 'at most' : 'at least'} ${spoken(metric, rule.value)}. Cue: "${tidy(rule.cue, 60)}"`;
    }
    lines.push(line);
  }
  for (const r of missed) if (!SAID[r.metric]) lines.push(`MISSED: "${tidy(r.cue, 60)}"`);
  const sizes = now.jumps?.filter(real) ?? [];
  if (sizes.length > 1) {
    const all = sizes.map((v) => String(Math.round(v)));
    for (const v of all) numbers.add(v);
    lines.push(`all jumps in this game, oldest first: ${all.slice(-8).join(', ')} centimetres`);
  }
  return { lines, numbers, missed, unseen: now.last ? rules.filter((r) => !real(value(r))) : [], rules };
}

// ---- What can be said at once

export interface Fact {
  say: string;
  /** True when it is the whole answer. Otherwise the AI adds one sentence to it. */
  done: boolean;
  /** The same with the number instead of the cue, for a player who heard the cue already. */
  more?: string;
  /** Only a number: nothing in it asks them to jump again. */
  plain?: boolean;
}

const sentence = (cue: string) => { const s = tidy(cue, 60).replace(/[.!?]+$/, ''); return `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}.`; };
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

// What they shout is matched after "what's" became "whats". A miss costs two seconds, because Astra answers then. A wrong match is a
// wrong answer at once, so each of these has to name the jump just done, and not only a word that fits it.

/** About something that is not the last repetition, even when the words look alike. */
const ELSEWHERE = /\b(swim\w*|run(s|ning|ner)?|sprint\w*|dunk\w*|throw\w*|kick\w*|serve|stretch\w*|muscles?|abs|weeks?|months?|diet|eat\w*|sleep\w*|warm.?up|camera|laptop|screen|picture|video|phone|sound|music|shoes?|barefoot|sneakers|floor|ceiling|rest|stars? work)\b/;
/** A question about what to do, or about everybody, and not about what just happened. */
const GENERAL = /\b(should|shall|would|could|can|will|if|where|when|does|until|(do|are) (i|you|we|they|people|the|stars|points|streaks|pros?|my)|is it (normal|safe|better|bad|good|ok|okay) (to|that|if|for)|(good|bad|ok|okay|right|better|best|way) (to|for|if))\b/;
/** They want to understand it or change it, and a number alone does not help with that. */
const MORE = /\b(why|how (do|can|could|should|would|to|much should|far should)|should|explain|matters?|important|what (do|does|can|could) )\b/;

const ASK = {
  streak: /\bstreak\b|\bdays? in a row\b/,
  left: /\bhow many (more|left|to go|(more )?jumps? (left|to go|more))\b|\b(am i|are we) (done|finished)\b|\bhow many .{0,14}\bleft\b/,
  size: /\bhow (high|hi|far|long|big) (was|did|is that|is dat)\b|\bhow much (was that|did i (jump|get))\b|\bhow many (centimet\w*|inches|feet|cm) was\b|\bwhat (did i (get|jump)|was (that|it|dat|my (jump|height|distance|score)))\b|\bwhats? (is )?(that|it|my (jump|score|distance))( in \w+)?\W*$|\b(that|it|best|jump) in (inches|feet|foot|centimet\w*|cm)\b|^\W*(how (high|far)|height|distance|score|in (inches|feet|centimet\w*))\W*$/,
  feet: /\binch(es)?\b|\bfeet\b|\bfoot\b/,
  compare: /\b(was|is|did) (\w+ ){1,4}(better|higher|further|farther|longer|worse|improve|beat|the same)\b|^\W*(better|higher|further|farther|worse)\W*$|\b(better|higher|further|farther|worse) than (before|last|the last|the one)\b/,
  top: /\b(my|new|personal|a|our) (\w+ )?(best|record)\b|\bpb\b|\bpr\b|\b(best|highest|furthest|farthest|longest) (jump|one|so far|today|yet)\b|\b(was|is) (that|it|this) (the|my) (best|highest|furthest|longest)\b/,
  earlier: /\bthe (one|jump) before\b|\bprevious (one|jump)\b|\blast time\b|\bbefore that( one)?\W*$/,
  others: /\b(above|below|than|the) average\b|\baverage\W*$|\bworld record\b|\b(better|worse|higher|further|farther) than (me|him|her|them|you|my (\w+ )?(brother|sister|friend|mom|dad)|everyone|lebron|jordan)\b|\b(good|bad|high|far|a lot|ok|okay) for (a|my) (kid|girl|boy|beginner|guy|age)\b/,
  good: /\bhow (was|were|did) (that|it|i|dat|my (jump|form|technique))\b|\bhowd i do\b|\b(was|is) (that|it|this|dat) (\w+ )?(good|ok|okay|right|bad|decent|clean|fine|enough)\b|\bgood (jump|one)\b|\bdid i do (it )?(good|well|right|ok|okay)\b|\bwhat (do|did) you think\W*$|\brate (that|it|my)\b|\bthat (was|felt) (\w+ )?(awesome|great|good|amazing|easy|nice|fun|crazy|sick|cool|bad|terrible|awful)\b/,
  star: /\b(lose|lost|miss|missed|missing|get|got|no|only|two|one|where|wheres) (\w+ ){0,3}(stars?|points)\b|\bwrong\b|\bmess(ed)? (\w+ )?up\b/,
  fix: /\bwhat (should|do|can|could|would) i (do|fix|change|improve|try|work on|focus on|need to (do|fix|change))\b(?! (if|before|after|for|when|at))|\bwhats? (is )?next\W*$|\bwhat now\b|\btips?\W*$|\bany advice\b|\bhow (do|can|could|should|would) i (get|jump|go|make|fix|do|beat) (\w+ ){0,3}(higher|further|farther|better|it|that|this|more)\b|\bhow to (jump|get|go) (higher|further|farther|better|more)\b|\bi (want|wanna|need) (\w+ )?jump (higher|further|farther)\b|\bwhy (is|was|cant|didnt|did|am) (\w+ ){0,5}(low|short|high|higher|far|further|bad|small|weak)\b/,
  counted: /\b(did|does|why didnt|didnt|do you) (that|it|this|dat)?( one)? ?count\b|\bcount that\b|\bdid (you|u) (see|get|catch|film|record|measure) (that|it|me|this|dat)\b|\bdid (that|it) (work|register)\b/,
  air: /\bairtime\b|\b(long|was|were) (\w+ )?(was |were )?(i )?in the air\b/,
  again: /^\W*(im |i am |ok(ay)? |and )?(again|one more( time)?|go again|ready|lets go( again)?)\W*$/,
  total: /\bhow many (jumps |have i |did i |jumps did i |jumps have i )(do|done|jumped|so far)?\b/,
};

type Part = [metric: keyof RepMetrics, what: string];
const PARTS: [ask: RegExp, ...parts: Part[]][] = [
  [/\b(land(ed|ing|ings)?|soft(er|ly)?)\b/, ['landAngle', 'landing']],
  [/\b(arms?|arm swing|swing|swung)\b/, ['armSwing', 'arm swing']],
  [/\b(dip(ped|ping)?|deep(er)?|low enough|crouch(ed)?)\b/, ['lowAngle', 'dip']],
  // A knee bends twice in a jump, so talk about the time it went wrong.
  [/\b(bend|bent|knees?)\b/, ['lowAngle', 'dip'], ['landAngle', 'landing']],
  [/\b(legs?|straight(en)?|push(ed|ing)?|take ?off|extend(ed)?|extension)\b/, ['extendAngle', 'push']],
  [/\bangle\b/, ['takeoffAngle', 'take-off angle']],
];
const WAS: Partial<Record<keyof RepMetrics, (n: string) => string>> = {
  landAngle: (n) => `Your knees were at ${n} when you landed`, lowAngle: (n) => `Your knees went to ${n} in the dip`, extendAngle: (n) => `Your legs got to ${n}`,
  armSwing: (n) => `Your arms went back ${n}`, takeoffAngle: (n) => `You took off at ${n}`,
};

const bound = (r: Rule) => `${spoken(r.metric, r.value)} or ${r.is === 'atMost' ? 'less' : 'more'}`;
/** The cue, and then the number behind it. */
function off(rule: Rule, v: number): string {
  const n = spoken(rule.metric, v), said = SAID[rule.metric];
  return `${sentence(rule.cue)} ${!said ? 'That is where the points went.' : n === spoken(rule.metric, rule.value) ? 'You were very close.' : `That was ${n} ${said.unit}, and we want ${bound(rule)}.`}`;
}
/** One part of the last jump: good, not good yet, or not seen. `how`: they know what to do and ask how, so the cue would only repeat them. */
function part(now: Now, facts: Facts, [metric, what]: Part, how: boolean): string {
  const v = now.last?.[metric], rule = facts.rules.find((r) => r.metric === metric);
  if (!real(v)) return `I did not get a clear look at your ${what}. Stand side on for the next one.`;
  const n = `${spoken(metric, v)} ${SAID[metric]!.unit}`, was = WAS[metric]?.(n) ?? `That was ${n}`;
  if (!rule) return `${was}${metric === 'landAngle' ? '. Smaller is softer' : metric === 'extendAngle' ? ', and straight is 180' : ''}.`;
  if (met(rule, v)) return `Your ${what} was good: ${n}, and we want ${bound(rule)}.`;
  return how && spoken(metric, v) !== spoken(metric, rule.value) ? `${was}, and we want ${bound(rule)}.` : off(rule, v);
}

/** What is measured and answers this, or null when it is about something else. */
export function fact(text: string, now: Now): Fact | null {
  const t = text.toLowerCase().replace(/[’']/g, '').replace(/hang ?time/g, 'airtime').replace(/\s+/g, ' ');
  const { streak, left, exercise: jumping, last } = now, how = MORE.test(t), general = GENERAL.test(t), all = (say: string, plain = false): Fact => ({ say, done: true, plain });
  const is = (k: keyof typeof ASK) => ASK[k].test(t), just = (k: keyof typeof ASK) => !general && is(k);

  if (streak && is('streak') && !/\b(how do|does|why|should|if|work)\b/.test(t)) {
    if (streak.days === 0) return all('No streak yet. Finish a lesson today and it starts.', true);
    return all(`${many(streak.days, 'day')} in a row. ${streak.doneToday ? 'Today is in, so come back tomorrow.' : 'Finish a lesson today to keep it.'}`, true);
  }
  if (left !== undefined && is('left') && !ELSEWHERE.test(t)) return all(left > 0 ? `${left} more, and you are done.` : 'That was the last one. Nice work.', true);
  if (!jumping && !last) return null;

  const other = findMove(t), away = ELSEWHERE.test(t) || (other !== null && other.as !== 'jump' && !(other.as === 'move' && other.id === readyMove(now.move)));
  const counted = is('counted') && !/\b(can|will|if|should)\b/.test(t);
  if (away && !counted) return null;
  // "Can I beat my best" is answered by the best.
  const top = is('top') && !/\b(way|exercise|time to|shoes?|should|friend)\b/.test(t), earlier = just('earlier'), others = just('others'), size = just('size'), compare = just('compare'), good = just('good'), star = is('star') && !/\b(if|should|how (do|does|many)|can)\b/.test(t);
  const air = just('air'), again = is('again'), total = jumping && just('total'), fix = is('fix');
  const parts = jumping ? PARTS.find(([ask]) => ask.test(t)) : undefined, asks = /\b(was|were|did|angle|enough|hows|how is|how about|what about)\b/.test(t) || t.trim().split(' ').length <= 2;
  const limb = parts && !star && ((!general && asks && !/\b(hurt|sore|tired|shak\w*)\b/.test(t)) || how) && !/\bif\b/.test(t);
  if (!(top || earlier || others || size || compare || good || star || air || again || total || fix || counted || limb)) return null;

  const own = jumping === 'broadjump' ? last?.distanceCm : last?.heightCm, cm = (now.jumps ? now.jumps.at(-1) : own) ?? null, sizes = (now.jumps ?? []).slice(0, -1).filter(real), before = sizes.at(-1);
  const cms = (v: number) => `${Math.round(v)} centimetres`, unit = ASK.feet.test(t), best = Math.max(...sizes, cm ?? -Infinity), record = sizes.length ? Math.max(...sizes) : null;
  /** Less than this apart, the camera cannot tell which one was bigger. */
  const sure = now.error ?? (jumping === 'broadjump' ? 5 : 4), isBest = now.jumps !== undefined && cm !== null && record !== null && cm - record > sure;
  const inches = (v: number) => { const n = Math.round(v / 2.54); return jumping === 'broadjump' ? `About ${many(Math.floor(n / 12), 'foot').replace('foots', 'feet')} ${n % 12}, or ${cms(v)}.` : `About ${n} inches, or ${cms(v)}.`; };

  // A jump that did not count is the one they are asking about, and the numbers belong to the one before it.
  if (now.missed && !again && !total && !others) {
    if (top && jumping) return Number.isFinite(best) && now.jumps ? all(`That one did not count. Your best this game is still ${cms(best)}.`) : all(tidy(now.missed, 120));
    if (earlier && jumping && cm !== null) return all(`The one before was ${cms(cm)}.`, true);
    return { say: tidy(now.missed, 120), done: !fix };
  }
  if (!last) return all(jumping ? 'I have not seen a jump yet. Stand side on and show me one.' : 'I have not seen one yet. Go when you are ready.');
  // Without the earlier jumps nobody knows which was the best.
  if (jumping && !now.jumps && !others && (top || earlier || total || compare)) return null;
  const facts = factsOf(now), worst = facts.missed[0], clear = facts.rules.length ? (facts.unseen.length ? 'What I could see looked good.' : 'You hit every target.') : '';

  if (total) return all(`${now.jumps!.length} so far${left ? `, and ${left} to go` : ''}.`, true);
  if (again) return all(`Go ahead, I am watching.${worst ? ` ${sentence(worst.cue)}` : ''}`);
  if (counted) return all(jumping && cm !== null ? `Yes, I got it: ${cms(cm)}.` : 'Yes, that one counted.', true);
  if (jumping) {
    const none = jumping === 'broadjump' ? 'I did not get the distance. Set your height, and keep the whole jump in the picture.' : 'I did not get the height that time. Keep your whole body in the picture.';
    if (others) return all(`I only compare you with you. ${cm === null ? 'Show me one more.' : `That was ${cms(cm)}${now.jumps && record !== null && record > cm ? `, and your best this game is ${Math.round(record)}` : ''}.`}`);
    if (earlier) return all(before === undefined ? 'That was the first one I measured. Give me another.' : `The one before was ${cms(before)}.`, before !== undefined);
    if (top) {
      if (!Number.isFinite(best)) return all(none);
      if (unit) return all(`Your best this game: ${lower(inches(best))}`, true);
      if (cm === null) return all(`Your best this game is ${cms(best)}. I did not get a number for the last one.`);
      if (record === null) return all(`That is your only one so far, so yes: ${cms(cm)}.`, true);
      return all(isBest ? `That one is your best this game: ${cms(cm)}.` : cm >= record ? `Level with your best: ${cms(cm)}, and ${Math.round(record)} before. That is too close to call.` : `Your best this game is ${cms(record)}. That one was ${Math.round(cm)}.`, true);
    }
    if (compare) {
      if (cm === null) return all(none);
      if (before === undefined) return all(`That is the first one I measured: ${cms(cm)}. Now beat it.`);
      const pair = `${cms(cm)}, after ${Math.round(before)}`;
      return all(Math.abs(cm - before) <= sure ? `About the same: ${pair}. That is too close to call.` : cm > before ? `Yes, better: ${pair}.` : `Not this time: ${pair}. Go again.`);
    }
    if (air) return real(last.flightMs) ? all(`You were in the air for ${spoken('flightMs', last.flightMs)} seconds.`, true) : null;
    if (size) return all(cm === null ? none : unit ? inches(cm) : `${cms(cm)}${jumping === 'highjump' && now.error ? `, give or take ${Math.ceil(now.error)}` : ''}.${isBest ? ' Your best this game.' : ''}`, cm !== null);
    if (limb) {
      const [, ...which] = parts, bad = which.find(([m]) => facts.missed.some((r) => r.metric === m));
      return { say: part(now, facts, bad ?? which[0], how), done: !how && !fix };
    }
  }
  if (star || (fix && worst && /\bwhy\b/.test(t))) return all(worst ? off(worst, last[worst.metric]!) : `Nothing went wrong on the last one. ${clear}`.trim());
  if (good) {
    const first = jumping && cm !== null ? (isBest ? `Your best this game, ${cms(cm)}.` : `About ${cms(cm)}.`) : '';
    return all(`${first} ${worst ? `Next time, ${lower(sentence(worst.cue))}` : clear || 'Go again.'}`.trim());
  }
  // The AI says how. The cue alone is short enough to act on.
  return fix ? { say: worst ? sentence(worst.cue) : clear || 'Go again, I am watching.', done: false, more: worst && WAS[worst.metric] && part(now, facts, [worst.metric, ''], true) } : null;
}

/** The first word for everything else, so that the player knows at once that the coach heard it. Empty when silence is better. */
export function heard(text: string, turn = 0): string {
  const t = text.replace(/[’']/g, '');
  if (t.trim().split(/\s+/).length < 2) return '';
  if (/^\W*(im|i (am|feel|suck|cant|give up))\b/i.test(t)) return 'I hear you.';
  if (/\b(teach|show|want|wanna|lets?|can we|could we|give me|try|start|how (do|can|to)|i need)\b/i.test(t)) return 'Okay.';
  return /\?\s*$|^\W*(why|what|whats|how|can|is|are|do|does|did|will|should|am|who|where|when)\b/i.test(t) ? ['Good question.', 'Let me see.', 'Let me think.'][turn % 3] : '';
}
