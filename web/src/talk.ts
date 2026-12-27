import { atOnce, fromWords, lastWord, type Message, type Now, opener, readAsk, TalkAnswer } from '../server/talk/coach';
import type { SessionState } from './app';
import { isJump, type Rep } from './contract';
import { streakOn } from './learn';
import { jumpCm } from './screens/stats';

export type { Message, Now, TalkAnswer } from '../server/talk/coach';

/** A little longer than the server gives itself. */
const LIMIT_MS = 16_000;

/**
 * The player says something, the coach answers and says what to do next. Send the whole conversation each time, newest last.
 * onSay gets the words so far, whole sentences, the first of them within a tenth of a second when it is about the last jump. Every later
 * one, and `say` at the end, begins with the same words, so they can be spoken as they come: say only what was added.
 * `act` is an offer for a button. Never rejects: without the server it answers with what can be told from the words alone.
 */
export async function talk(messages: Message[], now: Now = {}, onSay?: (say: string) => void, signal?: AbortSignal): Promise<TalkAnswer> {
  let given = '';
  try {
    const limit = AbortSignal.timeout(LIMIT_MS);
    const answer = await fetch('/api/talk', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages: messages.slice(-8), now }),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    if (answer.ok && answer.body) {
      const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        const lines = (text + r.value).split('\n');
        text = lines.pop()!;
        for (const line of lines.filter(Boolean)) {
          const said = JSON.parse(line) as { say?: string; talk?: unknown };
          if (said.talk) return TalkAnswer.parse(said.talk);
          if (said.say) onSay?.(given = said.say);
        }
      }
    }
  } catch { /* No server, too slow, or not an answer. */ }
  const a = withoutServer(messages, now);
  if (a.say.startsWith(given)) return a;
  // It was heard already, so the answer begins with it. A word like "Okay." needs more after it, and a real sentence is enough.
  return given === heardOnly(messages, now) ? { ...a, say: `${given} ${a.say}` } : { say: given, act: null, source: 'saved' };
}

/** What the coach said first when that was only a sign that it heard them, and no answer. */
function heardOnly(messages: Message[], now: Now): string | null {
  try { const asked = readAsk({ messages, now }), first = opener(asked.messages, asked.now); return first.fact ? null : first.say; } catch { return null; }
}

function withoutServer(messages: Message[], now: Now): TalkAnswer {
  try { const asked = readAsk({ messages, now }); const first = opener(asked.messages, asked.now); return atOnce(asked.messages, asked.now) ?? (first.fact ? { say: first.say, act: null, source: 'saved' } : null) ?? fromWords(asked.messages, asked.now) ?? lastWord(asked.messages); } catch { return lastWord([]); }
}

/**
 * What the coach has to know, from the session: talk(messages, nowOf(session.state, play.missed)).
 * `missed` is why the newest jump did not count, or null. The session does not know about that one.
 */
export function nowOf(s: SessionState, missed: string | null = null, today = new Date()): Now {
  const streak = streakOn(s.progress, today);
  if (s.phase === 'home') return { streak };
  const { spec, title } = s.lesson, exercise = isJump(spec.exercise) ? spec.exercise as Now['exercise'] : undefined, reps: Rep[] = 'reps' in s ? s.reps : [];
  const clip = 'lastJump' in s ? s.lastJump : null, error = exercise === 'broadjump' ? clip?.distanceErrorCm : clip?.heightError;
  return {
    streak, lesson: title, move: s.move?.name, exercise, rules: spec.rules, last: reps.at(-1),
    jumps: exercise && reps.map((r) => jumpCm(exercise, r)), error: error || undefined,
    missed: missed ?? undefined, left: 'reps' in s ? Math.max(0, spec.sets * spec.repsPerSet - reps.length) : undefined,
  };
}
