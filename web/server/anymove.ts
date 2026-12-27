// "Do anything": Astra names one movement from the camera's pictures and gives one thing to change. Words only: every number is ours.
import type { AnyWords } from '../src/ui/any-ask';
import { listOf, lookAt, readSheets, type SheetIn } from './look';
import { Codex } from './talk/codex';

/** No digits: every number on screen is one we measured. */
const words = (about: string, max: number) => ({ type: 'string', description: about, pattern: `^[^0-9]{0,${max}}$` });
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['clear', 'seen', 'name', 'sure', 'fix', 'good'],
  properties: {
    clear: { type: 'boolean' },
    seen: words('What the feet, hips, hands and head really do, from the first picture to the last. Very short notes, not shown.', 240),
    name: words('The name of the movement, with the leg or arm when one did it. At most six words, like "flying side kick, right leg".', 60),
    sure: { type: 'string', enum: ['sure', 'fairly sure', 'guessing'] },
    fix: words('The one thing to change next time.', 140),
    good: words('One thing done well.', 120),
  },
};

const INSTRUCTIONS = `You name movements and coach them. A friend moved in front of a camera, and you get that one movement as still pictures, in order, on a few sheets. Follow the body from picture to picture like a film, then answer in the given JSON form. Use no tools.

"clear" is false only when no person can be seen moving, or when it is too dark or too blurred to see what the arms and legs do. Then "name" and "good" are empty and "fix" says in one sentence how to film the next one.
When it is true:
- "seen" first: what the body really does. Is each foot on the floor or off it? Which way does the body turn? Which leg or arm leads?
- "name": what people who know this movement call it, from any sport, dance or daily life: "roundhouse kick, right leg", "cartwheel to the left", "burpee", "moonwalk", "turning round to the right". When it has no name, say plainly what it is, like "a step back and a bow". Left and right are the player's own. Write a turn in words, like "half turn" or "full turn". Use lower case and no full stop.
- "sure": how sure you are of the name.
- "fix": the one change that would make this movement better, that you can point to in the pictures. Say what to do. If nothing falls short, give one small next step, and never make up a fault.
- "good": the best thing you can really see. Name the body part.

Talk like a friend who coaches, to "you": short, warm, plain words, one sentence each, no jargon and no exclamation marks. If there are several people, talk about the one the pictures follow.
Never write a number, a measurement, a score or a time, not in words either: the app shows its own. Never speak about injury, pain, safety or health, or about the person's looks, body or age.`;

const HEALTH = /\b(injur\w*|pain\w*|hurt\w*|ligament\w*|tendon\w*|acl|doctor\w*|medical\w*|diagnos\w*|safe|safer|safely|safety)\b/i;
/** Numbers as words. "One foot" and "two feet" are how people talk about a body. */
const COUNT = /\b(three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|dozen|hundred|percent|degrees?|centimet\w*|inch(es)?|seconds?|minutes?)\b/i;
const tidy = (s: unknown) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '');
const bad = (s: string) => /\d/.test(s) || COUNT.test(s) || HEALTH.test(s);
const SURE = ['sure', 'fairly sure', 'guessing'] as const;

/** Turns Astra's answer into words we show, or says what is wrong with it. */
export function check(raw: unknown): AnyWords {
  const a = raw as Record<string, unknown> | null;
  if (!a || typeof a !== 'object' || typeof a.clear !== 'boolean') throw new Error('not an answer');
  const [name, fix, good] = [tidy(a.name).replace(/\.$/, ''), tidy(a.fix), tidy(a.good)], sure = SURE.find((s) => s === a.sure);
  if (!fix || (a.clear && (!name || !good || !sure))) throw new Error('missing words');
  if (name.length > 70 || fix.length > 160 || good.length > 140 || [name, fix, good].some(bad)) throw new Error('words we do not show');
  return a.clear ? { clear: true, name, sure: sure!, fix, good } : { clear: false, name: '', sure: 'guessing', fix, good: '' };
}

/** The name as soon as Astra has written it, before the rest. */
export function nameIn(half: string): string | null {
  const found = /^\s*\{\s*"clear"\s*:\s*true\b[\s\S]*?"name"\s*:\s*("(?:[^"\\]|\\.)*")\s*,/.exec(half);
  if (!found) return null;
  try { const name = tidy(JSON.parse(found[1])).replace(/\.$/, ''); return name && name.length <= 70 && !bad(name) ? name : null; } catch { return null; }
}

/** What our own rules said, for Astra to check. Only words from fixed lists get in. */
export interface Hint { name: string; facts: string[] }
const FACT = /^[a-z][a-z ,-]{0,60}$/;
export function readHint(raw: unknown): Hint {
  const h = (raw ?? {}) as { name?: unknown; facts?: unknown };
  const plain = (s: unknown) => (typeof s === 'string' && FACT.test(s) ? [s] : []);
  return { name: plain(h.name)[0] ?? 'something new', facts: (Array.isArray(h.facts) ? h.facts : []).flatMap(plain).slice(0, 6) };
}

export function prompt(hint: Hint, sheets: SheetIn[]): string {
  return `${listOf(sheets)}

A simple rule in the app took it for: ${hint.name}. It knows only a few names and can be wrong, so trust the pictures.
${hint.facts.length ? `Measured from the joints: ${hint.facts.join('; ')}.` : ''}
Name this movement and coach it.`;
}

/** One Codex stays open for this. Kept on globalThis, so a restart of the dev server does not leave the old one running. */
const kept = globalThis as { somaticAny?: Promise<Codex> };
async function codex(): Promise<Codex> {
  const now = kept.somaticAny, c = await now?.catch(() => null);
  if (c && !c.dead) return c;
  if (kept.somaticAny === now) kept.somaticAny = Codex.open(INSTRUCTIONS);
  return kept.somaticAny!;
}
/** Starts it early, so the first movement does not wait. Returns at once and never throws. */
export function warmAny(): void {
  void kept.somaticAny?.then((c) => c.stop(), () => {});
  kept.somaticAny = undefined;
  codex().catch((e: Error) => console.warn(`Do anything goes without Astra: ${e.message}`));
}

/** The body of POST /api/anymove is { hint, sheets }. onName gets the name once, early. A second try only when the words broke a rule. */
export async function nameIt(raw: unknown, onName: (name: string) => void, signal: AbortSignal): Promise<AnyWords> {
  const { hint, sheets } = (raw ?? {}) as { hint?: unknown; sheets?: unknown }, pictures = readSheets(sheets), text = prompt(readHint(hint), pictures);
  let told = false;
  const early = (half: string) => { const name = told ? null : nameIn(half); if (name) { told = true; onName(name); } };
  for (let left = 2; ; left--) {
    const said = await lookAt(await codex(), text, SCHEMA, pictures, early, signal);
    try { return check(said); } catch (e) { if (left === 1 || signal.aborted) throw e; }
  }
}
