import { NUMBERS, WORDS } from './clips';
import { STUDIO } from './studio-clips';
import type { Made } from './live';

/**
 * The coach's voice on the Mac that runs our own server: VoiceStudio, offline. The lines of a lesson were made ahead, a new
 * sentence is made by /api/say while the one before it is being said. A page without that server, like the public one, has the
 * recordings of Kokoro instead. It is decided once, when the page opens, so a visit has one voice. Only when the server breaks in
 * the middle, the other voice takes over for the rest of the visit, so the coach is never silent.
 */
export const voice: {
  /** Null while the page is still asking. */
  studio: boolean | null;
  /** Where each recorded line is: [start, length] in milliseconds. */
  words: Record<string, readonly [number, number]>;
  numbers: Record<string, readonly [number, number]>;
} = { studio: false, words: WORDS, numbers: NUMBERS };

const url = () => new URL('/api/say', location.href).href;
let asking = new AbortController();
const kept = new Map<string, Promise<Made | null>>();

/** Is the server there? The question also loads its voice. Never throws, and no answer in 3 seconds is a no. */
export async function askStudio(): Promise<boolean> {
  voice.studio = null;
  try {
    const answer = await fetch(url(), { signal: AbortSignal.timeout(3000) });
    voice.studio = answer.ok && (await answer.json()).ready === true;
  } catch {
    voice.studio = false;
  }
  if (voice.studio) { voice.words = STUDIO; voice.numbers = {}; }
  return voice.studio;
}

/** The server broke. Kokoro's recordings from here on. */
export function studioFails() {
  voice.studio = false;
  voice.words = WORDS;
  voice.numbers = NUMBERS;
}

/** A new sentence, 1.2 to 3 seconds later. It is asked for a second time when the first does not work, then gives null. */
export function studioMakes(text: string): Promise<Made | null> {
  const had = kept.get(text);
  if (had) return had;
  const signal = asking.signal, once = async () => {
    const answer = await fetch(url(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal });
    if (!answer.ok) throw new Error(`the voice answered ${answer.status}`);
    const buffer = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await answer.arrayBuffer());
    return { buffer, place: [0, buffer.duration * 1000] } as Made;
  };
  const made = once().catch((e) => { if (signal.aborted) throw e; return once(); }).catch((e) => {
    kept.delete(text);
    if (!signal.aborted) console.warn('Somatic could not make a sentence:', e);
    return null;
  });
  kept.set(text, made);
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  return made;
}

/** Nobody waits for the sentences that are still being made. */
export function studioStops() {
  asking.abort();
  asking = new AbortController();
}
