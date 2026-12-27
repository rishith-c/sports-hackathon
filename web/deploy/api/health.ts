import { there } from './_relay.js';

/** Is Astra there for the public page? Not called `ready`: that word also turns on the films and the ears, which only work on the laptop. */
export async function GET(): Promise<Response> {
  const relay = there();
  let online = false;
  if (relay) try {
    const r = await fetch(`${relay.url}/health`, { headers: { 'x-somatic-relay': relay.secret }, redirect: 'error', signal: AbortSignal.timeout(12_000) });
    online = r.ok && (await r.json() as { astra?: unknown }).astra === true;
  } catch { /* The Mac or the tunnel is off. */ }
  // Shared for a while, so many open pages are one question to the Mac.
  return Response.json({ online }, { headers: { 'cache-control': 'public, max-age=0, s-maxage=20' } });
}
