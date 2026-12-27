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
}

const sentence = (cue: string) => { const s = tidy(cue, 60).replace(/[.!?]+$/, ''); return `${s[0]?.toUpperCase() ?? ''}${s.slice(1)}.`; };
const lower = (s: string) => s[0].toLowerCase() + s.slice(1);
const many = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** About something that is not the last repetition, even when the words look alike. */
const ELSEWHERE = /\b(swim\w*|run(s|ning|ner)?|sprint\w*|dunk\w*|throw\w*|kick\w*|serve|muscles?|abs|weeks?|months?|diet|eat\w*|sleep\w*|warm.?up)\b/i;
/** They want to understand it or change it, and a number alone does not help with that. */
const MORE = /\b(why|how (do|can|could|should|would|to)|should|explain|matters?|important|what (do|does|can|could) )\b/i;

const PARTS: { ask: RegExp; metric: keyof RepMetrics; what: string }[] = [
  { ask: /\b(land(ed|ing|ings|s)?|soft(er|ly)?|loud|heavy)\b/i, metric: 'landAngle', what: 'your landing' },
  { ask: /\b(arms?|swing|swung|hands?)\b/i, metric: 'armSwing', what: 'your arms' },
  { ask: /\b(dip(ped|ping)?|deep(er)?|low enough|crouch(ed)?|bend|bent|knees?)\b/i, metric: 'lowAngle', what: 'your dip' },
  { ask: /\b(legs?|straight(en)?|push(ed|ing)?|take ?off|extend(ed)?|extension)\b/i, metric: 'extendAngle', what: 'your legs at take-off' },
  { ask: /\bangle\b/i, metric: 'takeoffAngle', what: 'your take-off' },
];

const WAS: Partial<Record<keyof RepMetrics, string>> = { landAngle: 'Your knees were at', lowAngle: 'Your knees went to', extendAngle: 'Your legs got to', armSwing: 'Your arms went back', takeoffAngle: 'You took off at' };
/** One part of the last jump: good, not good yet, or not seen. `how`: they know what to do and ask how, so the cue would only repeat them. */
function part(now: Now, facts: Facts, metric: keyof RepMetrics, what: string, how: boolean): string {
  const v = now.last?.[metric], rule = facts.rules.find((r) => r.metric === metric);
  if (!real(v)) return `I did not get a clear look at ${what}. Stand side on for the next one.`;
  const n = `${spoken(metric, v)} ${SAID[metric]!.unit}`;
  if (!rule) return `${WAS[metric]} ${n}${metric === 'landAngle' ? ' when you landed, and smaller is softer' : metric === 'extendAngle' ? ', and straight is 180' : metric === 'lowAngle' ? ' in the dip' : ''}.`;
  if (met(rule, v)) return `Good, you got that one: ${n}, and we want ${bound(rule)}.`;
  return how && spoken(metric, v) !== spoken(metric, rule.value) ? `${WAS[metric]} ${n}, and we want ${bound(rule)}.` : off(rule, v);
}
const bound = (r: Rule) => `${spoken(r.metric, r.value)} or ${r.is === 'atMost' ? 'less' : 'more'}`;
/** The cue, and then the number behind it. */
function off(rule: Rule, v: number): string {
  const n = spoken(rule.metric, v), said = SAID[rule.metric];
  return `${sentence(rule.cue)} ${!said ? 'That is where the points went.' : n === spoken(rule.metric, rule.value) ? 'You were very close.' : `That was ${n} ${said.unit}, and we want ${bound(rule)}.`}`;
}

/** What is measured and answers this, or null when it is about something else. */
export function fact(text: string, now: Now): Fact | null {
  const t = text.toLowerCase().replace(/[’']/g, '').replace(/hang ?time/g, 'airtime'), is = (r: RegExp) => r.test(t), all = (say: string): Fact => ({ say, done: true });
  const { streak, left, exercise: jumping } = now;

  if (streak && is(/\bstreak\b|\bdays? in a row\b|\bhow many days\b/)) {
    if (streak.days === 0) return all('No streak yet. Finish a lesson today and it starts.');
    return all(`${many(streak.days, 'day')} in a row. ${streak.doneToday ? 'Today is in, so come back tomorrow.' : 'Finish a lesson today to keep it.'}`);
  }
  if (left !== undefined && is(/\bhow many (more|left|to go|jumps? (left|to go))\b|\b(am i|are we) (done|finished)\b|\b(how many|any) .{0,12}\b(left|more)\b/)) return all(left > 0 ? `${left} more, and you are done.` : 'That was the last one. Nice work.');
  if (!jumping && !now.last) return null;

  const how = is(MORE), own = jumping === 'broadjump' ? now.last?.distanceCm : now.last?.heightCm, cm = (now.jumps ? now.jumps.at(-1) : own) ?? null, sizes = (now.jumps ?? []).slice(0, -1).filter(real), before = sizes.at(-1), best = Math.max(...sizes, cm ?? -Infinity);
  const other = findMove(t), away = is(ELSEWHERE) || (other !== null && other.as !== 'jump' && !(other.as === 'move' && other.id === readyMove(now.move)));
  const size = is(/\bhow (high|hi|far|long|big|much)\b|\bwhat (did i (get|jump|do)|was (that|it|my (jump|height|distance|score)))\b|\b(my|the) (height|distance|score|number)\b|\binch(es)?\b|\bfeet\b|\bcentimet|\bmeasure\b/);
  const compare = is(/\b(better|higher|further|farther|longer|improv\w*|beat|same|worse) ?(than|that|this|it)?\b/) && is(/\b(was|is|did|am|than|that|this)\b/) && !is(/\b(how (do|can|could|should|to)|want|make|get)\b/);
  const top = is(/\b(best|record|pb|pr|highest|furthest|longest)\b/), earlier = is(/\b(one |jump )?(before( that)?|previous|last time)\b/);
  const others = is(/\b(average|normal|other people|others|everyone|my age|pros?|nba|lebron|jordan|olympic\w*|world record|for a (kid|girl|boy|beginner|guy)|brothers?|sisters?|friends?|mom|dad|(than|beat) (me|him|her|them|you))\b/);
  const good = is(/\bhow (was|is|were|did) (that|it|i|my (jump|form|technique))\b|\bhowd i do\b|\b(was|is) (that|it|this) .{0,12}\b(good|ok|okay|right|bad|decent|clean|fine|enough)\b|\bgood (jump|one)\b|\bdid i do (it )?(good|well|right|ok|okay)\b|\bwhat (do|did) you think\b|\brate\b/);
  const star = is(/\bstars?\b|\bpoints?\b|\bwrong\b|\bmess(ed)? up\b/);
  const fix = is(/\bwhat (should|do|can|could|would) i\b|\bwhats? (is )?next\b|\bwhat now\b|\bnext time\b|\btips?\b|\badvice\b|\bfix\b|\bimprove\b|\bwork on\b|\bhow (do|can|could|should|would) i (get|jump|go|make|fix|do|beat) (\w+ ){0,3}(higher|further|farther|better|it|that|this|more)\b|\bhow to (jump|get|go)\b|\bjump (higher|further|farther)\b|\bwhy (is|was|cant|didnt|did|am|do) (\w+ ){0,5}(low|short|high|higher|far|further|bad|small|weak)\b/);
  const why = is(/\bwhy\b/), again = is(/^\W*(im |i am |ok(ay)? |and )?(again|one more( time)?|go again|ready|lets go( again)?)\W*$/), total = jumping && is(/\bhow many\b.*\b(did i|have i|so far)\b/);
  const counted = is(/\bcount(ed)?\b|\bdid (you|u) (see|get|catch|film|record|measure)\b|\bdid (that|it) (work|register)\b|\bsee (that|me)\b/);
  const air = is(/\bairtime\b|\bin the air\b|\bflight\b/), limb = jumping && !away ? PARTS.find((p) => is(p.ask)) : undefined;
  if (!(size || compare || top || earlier || others || again || total || good || star || fix || counted || air || limb) || (away && !counted && !top && !air)) return null;

  // Without the earlier jumps nobody knows which was the best.
  if (jumping && !now.jumps && !now.missed && now.last && (top || earlier || total || (compare && !others))) return null;
  if (total) return all(`${now.jumps?.length ?? 0} so far${left ? `, and ${left} to go` : ''}.`);
  // A jump that did not count is the one they are asking about, and the numbers belong to the one before it.
  if (now.missed && !top && !earlier && !again && !others) return { say: tidy(now.missed, 120), done: !fix };
  if (!now.last) return all(jumping ? 'I have not seen a jump yet. Stand side on and show me one.' : 'I have not seen one yet. Go when you are ready.');
  const facts = factsOf(now), worst = facts.missed[0];
  const clear = facts.rules.length ? (facts.unseen.length ? 'What I could see looked good.' : 'You hit every target.') : '';

  if (again) return all(`Go ahead, I am watching.${worst ? ` ${sentence(worst.cue)}` : ''}`);
  if (counted) return all(jumping && cm !== null ? `Yes, I got it: ${Math.round(cm)} centimetres.` : 'Yes, that one counted.');
  if (jumping) {
    const unit = is(/\binch|\bfeet\b|\bfoot\b/), inches = cm === null ? 0 : Math.round(cm / 2.54), give = jumping === 'highjump' && now.error ? `, give or take ${Math.ceil(now.error)}` : '';
    const none = jumping === 'broadjump' ? 'I did not get the distance. Set your height, and keep the whole jump in the picture.' : 'I did not get the height that time. Keep your whole body in the picture.';
    if (earlier && !compare) return all(before === undefined ? 'That was your first one I measured. Give me another.' : `The one before was ${Math.round(before)} centimetres.`);
    if (air && real(now.last.flightMs)) return all(`You were in the air for ${spoken('flightMs', now.last.flightMs)} seconds.`);
    if ((size || compare || top || others) && !(fix && !compare && !top) && !(how && !size && !top)) {
      if (cm === null && !(top && sizes.length)) return all(none);
      if (others) return all(`I only compare you with you. ${!now.jumps ? `That was ${Math.round(cm!)} centimetres.` : cm === best ? `${Math.round(best)} centimetres is your best this game.` : `That was ${Math.round(cm!)} centimetres, and your best this game is ${Math.round(best)}.`}`);
      if (unit) return all(jumping === 'broadjump' ? `About ${many(Math.floor(inches / 12), 'foot').replace('foots', 'feet')} ${inches % 12}, or ${Math.round(cm!)} centimetres.` : `About ${inches} inches, or ${Math.round(cm!)} centimetres.`);
      if (top) return all(cm === best && sizes.length ? `That one is your best this game: ${Math.round(best)} centimetres.` : sizes.length ? `Your best this game is ${Math.round(best)} centimetres.${cm === null ? '' : ` That one was ${Math.round(cm)}.`}` : `That is your only one so far, so yes: ${Math.round(best)} centimetres.`);
      if (compare) {
        if (before === undefined) return all(`That is your first one: ${Math.round(cm!)} centimetres. Now beat it.`);
        const by = cm! - before, sure = now.error ?? (jumping === 'highjump' ? 4 : 5), pair = `${Math.round(cm!)} centimetres, after ${Math.round(before)}`;
        return all(Math.abs(by) <= sure ? `About the same: ${pair}. That is too close to call.` : by > 0 ? `Yes, better: ${pair}.` : `Not this time: ${pair}. Go again.`);
      }
      return all(`${Math.round(cm!)} centimetres${give}.${cm === best && sizes.length ? ' Your best this game.' : ''}`);
    }
    if (limb && !star) return { say: part(now, facts, limb.metric, limb.what, how), done: !how && !fix };
  }
  if (star || (fix && why && worst)) return all(worst ? off(worst, now.last[worst.metric]!) : `Nothing went wrong on the last one. ${clear}`.trim());
  if (good) {
    const first = jumping && cm !== null ? (cm === best && sizes.length ? `Your best this game, ${Math.round(cm)} centimetres.` : `About ${Math.round(cm)} centimetres.`) : '';
    return all(`${first} ${worst ? `Next time, ${lower(sentence(worst.cue))}` : clear || 'Go again.'}`.trim());
  }
  // The AI says how. The cue alone is short enough to act on.
  return fix ? { say: worst ? sentence(worst.cue) : clear || 'Go again, I am watching.', done: false, more: worst && WAS[worst.metric] && part(now, facts, worst.metric, '', true) } : null;
}

/** The first word for everything else, so that the player knows at once that the coach heard it. Empty when silence is better. */
export function heard(text: string, turn = 0): string {
  const t = text.replace(/[’']/g, '');
  if (t.trim().split(/\s+/).length < 2) return '';
  if (/^\W*(im|i am|i feel|that was)\b/i.test(t)) return 'I hear you.';
  if (/\b(teach|show|want|wanna|lets?|can we|could we|give me|try|start|how (do|can|to)|i need)\b/i.test(t)) return 'Okay.';
  return /\?\s*$|^\s*(why|what|how|can|is|are|do|does|did|will|should|am|who|where|when)\b/i.test(text) ? ['Good question.', 'Let me see.', 'Let me think.'][turn % 3] : '';
}
