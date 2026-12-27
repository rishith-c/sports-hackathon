// The Vercel side of the public page: takes a question from our own page only and passes it on to the relay on Rishith's Mac.
// The address and the secret come from the settings on Vercel. Neither is ever written down or sent to the page.
import { createHmac } from 'node:crypto';

/** What the page may send. The relay takes as much, but only 4 KB of a talk, so a long one is cut to fit. */
const FROM_PAGE = { path: 12 * 1024, talk: 32 * 1024, look: 1.2 * 1024 * 1024, set: 1.2 * 1024 * 1024, say: 4 * 1024 }, MAX_TALK = 4 * 1024, size = (s: string) => new TextEncoder().encode(s).length;
const WHY = {
  'not-ours': [403, 'Only the Somatic page can ask this.'], 'bad-request': [400, 'That could not be read.'], 'too-big': [413, 'That is too long.'],
  'astra-off': [503, 'Astra is not there right now.'],
} as const;
export const json = (body: unknown, status = 200, cache = 'no-store') => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': cache } });
const no = (why: keyof typeof WHY) => json({ why, text: WHY[why][1] }, WHY[why][0]);

export function there(): { url: string; secret: string } | null {
  const url = process.env.SOMATIC_RELAY_URL?.trim().replace(/\/+$/, ''), secret = process.env.SOMATIC_RELAY_SECRET?.trim();
  return url && secret ? { url, secret } : null;
}

/** Is that part there on the Mac? Shared for a while, so many open pages are one question to it. */
export async function isThere(what: 'health' | 'say', word: string): Promise<boolean> {
  const relay = there();
  if (relay) try {
    const r = await fetch(`${relay.url}/${what}`, { headers: { 'x-somatic-relay': relay.secret }, redirect: 'error', signal: AbortSignal.timeout(12_000) });
    return r.ok && (await r.json() as Record<string, unknown>)[word] === true;
  } catch { /* The Mac or the tunnel is off. */ }
  return false;
}
export const SHARED = 'public, max-age=0, s-maxage=20';

/** A browser always says in Origin which page a POST comes from, and a page cannot change that. */
function ours(req: Request): boolean {
  try { return new URL(req.headers.get('origin') ?? '').host === (req.headers.get('host') ?? new URL(req.url).host) && [null, 'same-origin'].includes(req.headers.get('sec-fetch-site')); } catch { return false; }
}

/** A long talk loses its oldest words first, because the relay takes only so much. */
function fit(text: string): string | null {
  if (size(text) <= MAX_TALK) return text;
  try {
    const body = JSON.parse(text) as { messages?: unknown[] };
    while (Array.isArray(body.messages) && body.messages.length > 1) {
      body.messages.shift();
      const shorter = JSON.stringify(body);
      if (size(shorter) <= MAX_TALK) return shorter;
    }
  } catch { /* It is not a talk. */ }
  return null;
}

export async function pass(req: Request, kind: keyof typeof FROM_PAGE): Promise<Response> {
  if (!ours(req)) return no('not-ours');
  if (Number(req.headers.get('content-length')) > FROM_PAGE[kind]) return no('too-big');
  const relay = there();
  if (!relay) return no('astra-off');
  const text = await req.text(), body = size(text) > FROM_PAGE[kind] ? null : kind === 'talk' ? fit(text) : text;
  if (!body) return no('too-big');
  // Vercel writes this header itself. Only a hash of it goes on, and nobody can turn that back without the secret.
  const from = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0] ?? '';
  const visitor = createHmac('sha256', relay.secret).update(`visitor ${from.trim()}`).digest('hex').slice(0, 32);
  try {
    const forward = (route: string) => fetch(`${relay.url}/${route}`, {
      // Whoever closes the page or talks over the coach ends the work on the Mac too. Vercel tells us only with "supportsCancellation" in vercel.json.
      method: 'POST', body, redirect: 'error', signal: AbortSignal.any([req.signal, AbortSignal.timeout(50_000)]),
      headers: { 'content-type': 'application/json', 'x-somatic-relay': relay.secret, 'x-somatic-visitor': visitor },
    });
    let r = await forward(kind);
    // A Mac still running the previous relay can review the same consented
    // pictures as a sequence. Only /set can return per-repetition verdicts.
    if (kind === 'set' && r.status === 404) {
      await r.body?.cancel();
      r = await forward('look');
    }
    // The relay always answers in JSON, or with the sound of a sentence. Anything else is the tunnel talking about itself.
    const type = r.headers.get('content-type') ?? '';
    if (!(/^application\/(json|x-ndjson)/.test(type) || (kind === 'say' && /^audio\/(mp4|wav)$/.test(type)))) { await r.body?.cancel(); return no('astra-off'); }
    // A sentence is already complete. Keep the fetch response alive until
    // its audio is read, even when several callers request the same cue.
    // The text routes still stream each lesson or coaching line as it arrives.
    const reply = kind === 'say' ? await r.arrayBuffer() : r.body;
    return new Response(reply, { status: r.status, headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  } catch { return no('astra-off'); }
}
