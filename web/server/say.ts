// How the coach talks about a try: like somebody who stood beside the player and saw it. Used by astra.ts.
import type { Exercise } from '../src/contract';

export const BETTER = ['first', 'yes', 'partly', 'no'] as const;
/** What the last tries were told, the newest last. */
export interface Before { fix: string; cue: string }

/** What goes wrong, what it looks like in the pictures, and pictures in words that make people do it right. Our own words, from common coaching practice. */
const FAULTS: Partial<Record<Exercise, string>> = {
  broadjump: `- Hands never get behind the hips in the dip, or the swing is short. Looks like: hands beside or in front of the thighs at the lowest point. Say it with the body: brush your back pockets, show your palms to the wall behind you.
- Arms come through too early. Looks like: hands already at chest or face height while the knees are still bent. Say it with the order: legs first, hands stay behind until the heels peel off the floor, then throw.
- Arms stop short. Looks like: elbows folded, hands near the face or chest as the feet leave. Say it with a target: long arms, throw your fingertips at the far wall.
- Sitting down instead of folding. Looks like: knees far over the toes, chest upright in the dip. Say it with a picture: push your hips back as if you close a car door with them, chest over your toes.
- Dip too shallow, or a stop at the bottom. Say it with rhythm: drop fast and bounce straight out, like a spring.
- Going up instead of forward. Looks like: chest upright and hips above the feet as the feet leave. Say it with a feeling: let yourself tip forward until your toes grip, and only then push the floor away behind you.
- Push not finished. Looks like: knees or hips still bent as the toes leave. Say: be one long line from your toes to your hands before you leave the floor.
- One foot leaves or lands before the other. Say: both feet glued together.
- Legs hang in the air. Looks like: knees low and feet under or behind the hips at the highest point. Say it with a picture: snap your knees up as if there is a box in the way.
- Heels do not reach. Looks like: feet come down under the hips. Say it with a picture: shoot your heels out in front as if you sit down in a sled.
- Falling or stepping back after landing. Looks like: hips stay behind the heels. Say: when your heels touch, fold your knees and let your hands pull you forward over your feet.
- Stiff landing. Looks like: straight knees as the feet touch. Say: land quiet, let the knees soak it up.`,
  highjump: `- Arms hang or stop low. Looks like: hands under the head as the feet leave. Say it with a target: punch the ceiling with both hands.
- Arms come late or start in front. Say it with the order: hands behind you as you drop, both rip up as you push.
- Dip too deep, or a stop at the bottom. Say it with rhythm: quick drop, straight out, like a ball that bounces.
- Dip too shallow. Say: sit a little deeper, until you feel your thighs load.
- Drifting forward. Looks like: landing well in front of the start. Say: land in your own footprints.
- Push not finished. Looks like: knees or ankles bent as the toes leave. Say: leave the floor with your toes, long from heel to hand.
- Knees pulled up early to look higher. Say: stay long like a pencil until you are at the top.
- Stiff landing, or one foot first. Say: land quiet, on both feet, and let the knees soak it up.`,
};

/** For the same question every time, so it can wait in Codex. */
export const TALK = `- "better": what became of the advice from last time, seen only in these pictures. "first" when there was none, "yes" when it is clearly done now, "partly" when it moved the right way, "no" when nothing changed.
- "say": what you say out loud right after this try, while the player walks back to the start. Two or three short spoken sentences, at most forty-five words together.
  First what you saw in this one try, so exact that the player thinks "yes, that is what I did": the body part, where it was, and at which moment. When there was advice last time, begin with what became of it.
  Then what to do on the next one: which part moves, where to, and when, in the order the body does it, with one picture, target or feeling the body understands at once.
  Never say only "swing your arms more", "bend your knees", "good job", "try harder" or anything that fits every try of every player. If the sentence would also be true without seeing these pictures, write another one.
  When the advice from last time did not work, do not repeat it in the same words: say it from another side, smaller and easier. When it worked, say so in a few words and go to the next thing.
"fix", "cue" and "say" are about the same one thing, and the cue is the shortest piece of what you said. Use the player's own body and the room, not technical words.`;

/** What belongs to this one try. */
export function told(exercise: Exercise, before: Before[]): string {
  const faults = FAULTS[exercise];
  return `${faults ? `What often goes wrong, how to see it, and how to say it. Use it to look, choose what costs this try the most, and find your own words for this player:\n${faults}\n\n` : ''}${before.length
    ? `Your advice for the tries before this one, the newest last:\n${before.map((b) => `  - ${b.fix} (you called: "${b.cue}")`).join('\n')}\nLook first whether the newest one worked.`
    : 'This is the first try you see, so "better" is "first".'}`;
}

export const wordsIn = (s: string) => s.split(/\s+/).filter(Boolean).length;
