import { answerFrom, atOnce, fromWords, INSTRUCTIONS, lastWord, type Message, type Now, opener, question, readAsk, SCHEMA, settled, SMALL_INSTRUCTIONS, smallAnswer, type TalkAnswer } from './talk/coach';
import { askApple, buildApple } from './talk/apple';
import { Codex } from './talk/codex';

/**
 * The player talks, the coach answers and says what to do next. api.ts serves it as POST /api/talk.
 * First what code knows by itself. For the rest code says the first sentence at once and Astra goes on from there, or else
 * the certain things in their words, or Apple's model on this Mac.
 */

/** One way to get the form filled in. onText gets all of the answer so far. */
export type Ask = (question: string, onText: (text: string) => void, signal: AbortSignal) => Promise<string>;

/** Kept on globalThis, so a restart of the dev server does not leave the old one running. */
const kept = globalThis as { somaticCodex?: Promise<Codex> };
/** After Astra could not be started, how long until it is tried again. */
const AGAIN_MS = 30_000;
let failedAt = -Infinity;

async function codex(): Promise<Codex> {
  const c = await kept.somaticCodex?.catch(() => null);
  if (c && !c.dead) return c;
  if (Date.now() - failedAt < AGAIN_MS) throw new Error('astra is off');
  const opened = kept.somaticCodex = Codex.open(INSTRUCTIONS);
  opened.catch((e: Error) => { failedAt = Date.now(); console.warn(`[talk] Astra is off: ${e.message}`); });
  return opened;
}
export const astra: Ask = async (q, onText, signal) => (await codex()).ask(q, SCHEMA, onText, signal);
export const apple: Ask = (q, _, signal) => askApple(SMALL_INSTRUCTIONS, q, signal);

/** Starts everything early, so the first answer is not slow. Returns at once and never throws. */
export function warmTalk(): void {
  // One left by the server before a restart still has the old instructions.
  void kept.somaticCodex?.then((c) => c.stop(), () => {});
  kept.somaticCodex = undefined;
  codex().catch(() => {});
  buildApple().catch((e: Error) => console.warn(`[talk] The Mac helper did not compile: ${e.message.slice(0, 300)}`));
}

const ASTRA_MS = 8000, APPLE_MS = 5000;

/** Never throws once the request can be read. onSay gets what the coach is saying so far. */
export async function answer(messages: Message[], now: Now, onSay: (say: string) => void, signal: AbortSignal, ai: { astra: Ask; apple: Ask } = { astra, apple }): Promise<TalkAnswer> {
  const known = atOnce(messages, now);
  if (known) return known;
  const first = opener(messages, now), q = question(messages, now, first);
  // By the time the rest is here this has been spoken, so from now on every answer begins with what was given out.
  const after = (say: string) => [first.say, say].filter(Boolean).join(' ');
  let given = first.say;
  if (given) onSay(given);
  const from = async (ask: Ask, ms: number, read: (form: unknown) => TalkAnswer | null, onText: (text: string) => void) => {
    try {
      const a = read(JSON.parse(await ask(q, onText, AbortSignal.any([signal, AbortSignal.timeout(ms)]))));
      if (a) return a;
      throw new Error('an answer we cannot use');
    } catch (e) {
      if (!signal.aborted) console.warn(`[talk] ${(e as Error).message}`);
      return null;
    }
  };
  const a = await from(ai.astra, ASTRA_MS, (form) => answerFrom(form, messages, now, 'astra', first.fact), (text) => {
    const say = after(settled(text, messages, now, first.fact));
    if (say !== given && say.startsWith(given)) onSay(given = say);
  });
  if (a) return begins({ ...a, say: after(a.say) }, given);
  // What code knew was an answer already, or Astra broke off in the middle of one.
  if (first.fact || given !== first.say) return { say: given, act: null, source: 'saved' };
  const other = fromWords(messages, now) ?? (signal.aborted ? null : await from(ai.apple, APPLE_MS, (form) => smallAnswer(form, messages, now), () => {})) ?? lastWord(messages);
  return { ...other, say: after(other.say) };
}
const begins = (a: TalkAnswer, given: string): TalkAnswer => (a.say.startsWith(given) ? a : { ...a, say: given });

/** For api.ts. `body` is the request, from anyone. */
export async function writeTalk(body: unknown, onSay: (say: string) => void, signal: AbortSignal): Promise<TalkAnswer> {
  let asked: ReturnType<typeof readAsk>;
  try { asked = readAsk(body); } catch { throw new Error('bad-request'); }
  return answer(asked.messages, asked.now, onSay, signal);
}
