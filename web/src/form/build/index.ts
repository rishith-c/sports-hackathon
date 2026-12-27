import { careFor } from '../../../server/goal/path';
import { COURSES, ease, make } from '../courses';
import { alsoFind, skillFor, skillOf } from '../skills';
import type { FormLesson, Skill, Stat, Tip } from '../types';
import { PLANS } from './drills';
import { GENTLE, TOPICS, type Topic } from './topics';

/**
 * Lessons for any goal, built at once and without a network: "QB form", "better handles", "my first pull-up", "golf swing".
 * A goal picks a topic, a topic is a row of movements the camera can check, and every lesson is graded like any other one.
 * For words no topic knows, the drills that name them are used, and last a base for any sport. Then the page says so.
 *
 * The path lives in its own id: "go:" and the goal's words. app.html?skill=go:qb%20throw builds the same path again.
 */
export interface BuiltPath { id: string; goal: string; title: string; why: string; /** False when these are not lessons for exactly this goal. */ known: boolean; lessons: FormLesson[] }

const MARK = 'go:', LONGEST = 80;
const clean = (goal: string) => goal.normalize('NFKC').replace(/[^\p{L}\p{N}\s'’&+/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, LONGEST).trim();
/** The id of the path for this goal. It goes into the address of the page. */
export const pathId = (goal: string) => MARK + (clean(goal) || 'any sport').toLowerCase();
/** The movement behind a lesson of a built path, for the 3D demonstration. Any other id comes back as it is. */
export function realOf(id: string): string {
  if (!id.startsWith(MARK)) return id;
  const at = id.lastIndexOf('#'), path = pathOf(at < 0 ? id : id.slice(0, at)), n = at < 0 ? 0 : Number(id.slice(at + 1)) - 1;
  return path.real[n] ?? path.real[0];
}

const known = new Map<string, BuiltPath & { real: string[] }>();
function pathOf(id: string) {
  let p = known.get(id);
  if (!p) {
    p = build(id.slice(MARK.length)); known.set(id, p);
    // Every lesson has its own id, so the page shows the right movement and still knows the path it belongs to.
    COURSES[id] = p.lessons; p.lessons.forEach((l) => { COURSES[l.skill] = p!.lessons; });
  }
  return p;
}
export const buildPath = (goal: string): BuiltPath => pathOf(pathId(goal));
/** What the page says about this path, or null for the paths that are always there. */
export function aboutPath(id: string): string | null { return id.startsWith(MARK) ? pathOf(id.split('#')[0]).why : null; }

const words = (text: string) => text.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [];
const EMPTY = new Set(['with', 'want', 'learn', 'better', 'more', 'good', 'make', 'help', 'from', 'that', 'this', 'have', 'like', 'into', 'your', 'every', 'sport', 'form', 'play', 'improve', 'train', 'training', 'practice', 'work', 'whole', 'body', 'and', 'other']);
/** The drills whose own line names the goal's words, best first. */
function byWords(goal: string): string[] {
  const asked = words(goal).filter((w) => !EMPTY.has(w)).map((w) => w.replace(/(ing|ers?|es|s)$/, '')).filter((w) => w.length > 3);
  if (!asked.length) return [];
  return PLANS.map((d) => { const has = words(`${d.name} ${d.trains}`); return { id: d.id, hits: asked.filter((w) => has.some((h) => h.startsWith(w))).length }; })
    .filter((d) => d.hits).sort((a, b) => b.hits - a.hits).map((d) => d.id).slice(0, 4);
}

function topicFor(goal: string): { topic: Topic; known: boolean } {
  if (careFor(goal).hurts) return { topic: GENTLE, known: true };
  const exact = TOPICS.find((t) => t.words.test(goal));
  if (exact) return { topic: exact, known: true };
  const move = skillFor(goal);
  if (move) return { topic: { words: /$/, title: move.name, why: `One thing at a time, then the whole ${move.name.toLowerCase()}.`, steps: [...move.stats.filter((s) => s.points).map((s) => `${move.id}.${s.id}`), 'ready', 'plank.held', move.id] }, known: true };
  const near = byWords(goal), named = clean(goal);
  if (near.length) return { topic: { words: /$/, title: named, why: `Picked for “${named}” from the movements this app can check.`, steps: ['ready', ...near, 'lunge', 'stork', 'plank.held|A strong middle|Hold your body in one line', near[0]] }, known: true };
  return {
    topic: { words: /$/, title: named || 'Any sport', why: named ? `There are no lessons made just for “${named}” yet. This is the base for any sport: stand, bend, move and hold.` : 'The base for any sport: stand, bend, move and hold.',
      steps: ['ready|Ready for anything', 'squat.range|Bend your legs', 'sidelunge|Move sideways', 'kneedrive|Drive your knee up', 'plank.held|A strong middle', 'stork|Stand on one leg', 'squat|All together'] },
    known: false,
  };
}

const tipOf = (s: Stat): Tip | undefined => (s.low && s.high ? (['kneeBend', 'setElbow', 'dip', 'cockElbow'].includes(s.id) ? s.high : s.low) : s.low ?? s.high);

/** How the body stands comes before how long and how slowly. */
const later = (s: Stat) => Number(s.id === 'held' || s.id === 'tempo');

function build(asked: string): BuiltPath & { real: string[] } {
  const goal = clean(asked), id = pathId(goal), { topic, known } = topicFor(goal), real: string[] = [], last = topic.steps.length - 1;
  const lessons = topic.steps.map((step, i): FormLesson | null => {
    const [ref, title, teaches] = step.split('|'), [move, only] = ref.split('.'), skill = skillOf(move);
    if (!skill) return null;
    const graded = skill.stats.filter((s) => s.points > 0), picked = only ? graded.filter((s) => only.split('+').includes(s.id)) : graded, stats = picked.length ? picked : graded;
    const lead = tipOf(stats[0]), name = skill.name.toLowerCase(), whole = stats.length > 1;
    const own = { id: `${id}#${real.length + 1}`, skill };
    real.push(move);
    // Wide limits first. The last lesson asks for the real ones.
    const by = i === last ? 0 : i < 2 ? 1 : 0.5;
    const l = make(skill, 0, title ?? (whole ? (i === last ? `The whole ${name}` : skill.name) : lead?.title ?? skill.name), teaches ?? (whole ? `Everything about your ${name} at once` : lead?.cue ?? skill.name),
      whole ? [...new Set([...stats].sort((x, y) => later(x) - later(y)).flatMap((s) => tipOf(s)?.how.slice(0, 1) ?? []))] : lead?.how ?? [], stats.map((s) => ease(s, by)), { xp: i === last ? 40 : 20 });
    return { ...l, id: `${id}-${real.length}`, skill: own.id };
  }).filter((l) => l !== null);
  return { id, goal, title: topic.title, why: topic.why, known, lessons, real };
}

/** A lesson's movement under the path's own id and name, so "back" and "next" stay on the path. */
alsoFind((id): Skill | null => {
  if (!id.startsWith(MARK)) return null;
  const [head] = id.split('#'), path = pathOf(pathId(head.slice(MARK.length)));
  // The path itself is graded by its last lesson: the whole movement.
  const skill = skillOf(id.includes('#') ? realOf(id) : path.real[path.real.length - 1])!;
  return { ...skill, id: id.includes('#') ? id : path.id, name: path.title };
});
