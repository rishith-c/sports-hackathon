import { atOnce, fromWords, lastWord, type Message, type Now, readAsk, TalkAnswer } from '../server/talk/coach';

export type { Message, Now, TalkAnswer } from '../server/talk/coach';

/** A little longer than the server gives itself. */
const LIMIT_MS = 16_000;

/**
 * The player says something, the coach answers and says what to do next. Send the whole conversation each time, newest last.
 * onSay gets the words so far while the coach is still talking: always replace all of them, and at the end with `say` of what comes back.
 * `act` is an offer for a button. Never rejects: without the server it answers with what can be told from the words alone.
 */
export async function talk(messages: Message[], now: Now = {}, onSay?: (say: string) => void, signal?: AbortSignal): Promise<TalkAnswer> {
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
          if (said.say) onSay?.(said.say);
        }
      }
    }
  } catch { /* No server, too slow, or not an answer. */ }
  return withoutServer(messages, now);
}

function withoutServer(messages: Message[], now: Now): TalkAnswer {
  try { const asked = readAsk({ messages, now }); return atOnce(asked.messages, asked.now) ?? fromWords(asked.messages, asked.now) ?? lastWord(asked.messages); } catch { return lastWord([]); }
}
