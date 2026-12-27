import { z } from 'zod';
import type { AnyMove } from '../anymove';
import type { CutSheets } from '../sheets';

/** What Astra says about one movement. Words only, checked on the server. */
export interface AnyWords { clear: boolean; name: string; sure: 'sure' | 'fairly sure' | 'guessing'; fix: string; good: string }

const Words = z.object({ clear: z.boolean(), name: z.string(), sure: z.enum(['sure', 'fairly sure', 'guessing']), fix: z.string(), good: z.string() }) satisfies z.ZodType<AnyWords>;
/** The server answers within 30 s. After this Astra's words come too late to be of use. */
const WAIT_MS = 32_000;

/** What our rules saw, in the fixed words that server/anymove.ts lets in. No numbers: Astra must look for itself. */
export function hintOf(m: AnyMove): { name: string; facts: string[] } {
  const d = m.measured, facts: string[] = [];
  if (m.side) facts.push(m.name === 'turn' ? `turned to the ${m.side}` : `${m.side} ${['punch', 'wave'].includes(m.name) ? 'arm' : 'leg'} led`);
  if (d.airMs) facts.push('both feet left the floor');
  if (d.turn) facts.push(`the body turned ${d.turn.value.degrees >= 300 ? 'all the way round' : d.turn.value.degrees >= 140 ? 'half round' : 'a little'} to the ${d.turn.value.to}`);
  if (d.highestFoot && d.highestFoot.value.level !== 'floor') facts.push(`the ${d.highestFoot.value.side} foot reached ${d.highestFoot.value.level} height`);
  if (d.handsOnFloorMs) facts.push('hands on the floor');
  return { name: m.name, facts };
}

/** Asks Astra for the name and one thing to change. The pictures leave this Mac here. Null when there is no answer. Never throws. */
export async function askName(m: AnyMove, sheets: CutSheets, onName: (name: string) => void, stop: AbortSignal): Promise<AnyWords | null> {
  try {
    const answer = await fetch('/api/anymove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hint: hintOf(m), sheets: sheets.sheets }), signal: AbortSignal.any([stop, AbortSignal.timeout(WAIT_MS)]) });
    if (!answer.ok || !answer.body) return null;
    const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = '', done: AnyWords | null = null;
    // One JSON object a line: first the name, then all of it.
    for (;;) {
      const { value, done: end } = await reader.read();
      text += value ?? '';
      const lines = text.split('\n');
      text = lines.pop()!;
      for (const line of lines) {
        const o = JSON.parse(line) as { name?: unknown; words?: unknown };
        if (typeof o.name === 'string') onName(o.name);
        done = Words.safeParse(o.words).data ?? done;
      }
      if (end) return done;
    }
  } catch { return null; }
}
