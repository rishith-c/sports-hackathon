import { STUDIO } from './studio-clips';

/**
 * The coach's one voice, made by VoiceStudio. The lines of a lesson were made ahead (studio.webm). A new sentence is made by
 * /api/say while the one before it is being said: on this Mac by our own server, on the public page through the relay. A page that
 * gets no answer there says only what was made ahead.
 */
export interface Made { buffer: AudioBuffer; place: readonly [number, number] }

/** Where each recorded line is: [start, length] in milliseconds. */
export const placeOf = (clip: string) => STUDIO[clip];
export const has = (clip: string) => Object.hasOwn(STUDIO, clip);

const SAY = '/api/say';
let there: Promise<boolean> | null = null, awake = -Infinity;
const kept = new Map<string, Promise<Made | null>>(), asking = new Map<string, AbortController>();

/** Is there a server that can speak? The question also loads its voice, so it is asked when the page opens. A no is asked again later. */
export function askStudio(): Promise<boolean> {
  return there ??= (async () => {
    awake = performance.now();
    const answer = await fetch(SAY, { signal: AbortSignal.timeout(30_000) });
    return answer.ok && (await answer.json()).ready === true;
  })().catch(() => false).then((ready) => {
    if (!ready) setTimeout(() => { there = null; }, 20_000);
    return ready;
  });
}

/** The server puts its voice away after a quiet hour. Whatever the coach says tells it, now and then, that somebody is playing. */
export function studioWakes() {
  if (performance.now() - awake < 300_000) return;
  awake = performance.now();
  void askStudio().then(async (ready) => { if (ready) await fetch(SAY); }).catch(() => {});
}

/** A new sentence, as soon as it is made. It is asked for a second time when the first does not work, then gives null. */
export function studioMakes(text: string): Promise<Made | null> {
  const had = kept.get(text);
  if (had) return had;
  const stop = new AbortController(), { signal } = stop, once = async (): Promise<Made> => {
    const answer = await fetch(SAY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal });
    if (!answer.ok) throw new Error(`the voice answered ${answer.status}`);
    const buffer = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(await answer.arrayBuffer());
    return { buffer, place: [0, buffer.duration * 1000] };
  };
  const made: Promise<Made | null> = askStudio().then((ready) => (ready ? once().catch((e) => { if (signal.aborted) throw e; return once(); }) : null)).catch((e) => {
    if (!signal.aborted) console.warn('Somatic could not make a sentence:', e);
    return null;
  }).then((m) => {
    if (asking.get(text) === stop) asking.delete(text);
    if (!m && kept.get(text) === made) kept.delete(text);
    return m;
  });
  kept.set(text, made);
  asking.set(text, stop);
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  return made;
}

/** Nobody waits any more for this sentence, or for any that is still being made. */
export function studioStops(text?: string) {
  for (const [t, stop] of asking) if (text === undefined || t === text) { stop.abort(); asking.delete(t); kept.delete(t); }
}
