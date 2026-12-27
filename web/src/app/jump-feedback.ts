import { OFF, sureCue } from '../advice';
import type { JumpClip, Rule } from '../contract';

const angles = {
  takeoffAngle: { name: 'Take-off', atMost: 'Drive your hips forward as you push off.', atLeast: 'Push up as well as forward as your feet leave the floor.' },
  lowAngle: { name: 'Knees in the dip', atMost: 'Bend your knees a little more before you push.', atLeast: 'Make a smaller dip and push off sooner.' },
  landAngle: { name: 'Knees on landing', atMost: 'Let your knees bend as both feet touch down.', atLeast: 'Use a smaller bend as you settle.' },
};

type Feedback = { distance: string; good: string | null; cue: string; why: string };
const finite = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const degrees = (x: number) => `${+x.toFixed(1)}°`;

/** Local feedback for a single jump while the film is still being reviewed. */
export function jumpFeedback(clip: JumpClip, rules: Rule[]): Feedback {
  const { rep, cut, stepped } = clip, broad = clip.exercise === 'broadjump';
  const cm = broad ? cut ? null : rep.distanceCm : rep.heightCm;
  const error = broad ? clip.distanceErrorCm : clip.heightError;
  const seen = finite(cm) && cm > 0;
  const distance = seen ? `${Math.round(cm)} cm${finite(error) && error > 0 ? ` ± ${Math.ceil(error)} cm` : ''}` : broad ? 'Distance not seen' : 'Height not seen';

  // A steep take-off and a good landing can both be true. Report a target
  // hit only if all the limits for that same angle are met.
  const readings = rules.flatMap(rule => {
    const { metric, value, is } = rule, actual = rep[metric];
    if (metric !== 'takeoffAngle' && metric !== 'lowAngle' && metric !== 'landAngle') return [];
    if (!finite(actual) || !finite(value) || (metric === 'landAngle' && cut) || (metric === 'takeoffAngle' && !broad)) return [];
    const { name } = angles[metric], margin = is === 'atMost' ? value - actual : actual - value;
    const why = `${name} measured ${degrees(actual)}. Aim for ${degrees(value)} or ${is === 'atMost' ? 'less' : 'more'}.`;
    return [{ rule, name, actual, margin, why, action: angles[metric][is], off: OFF[metric] }];
  });
  const hits = readings.filter(r => readings.every(other => other.rule.metric !== r.rule.metric || other.margin >= 0));
  const hit = hits.find(r => r.margin > r.off) ?? hits[0];
  const good = hit ? `${hit.name} met the target at ${degrees(hit.actual)}.` : null;
  const answer = (cue: string, why: string) => ({ distance, good, cue, why });

  if (cut) return answer('Start one step farther back from the camera.', 'Your landing was outside the picture.');
  // Use the same ordering and error limits as the live coach, including
  // when two lesson rules happen to share the same cue text.
  const miss = readings.find(r => sureCue({ rules: [r.rule] }, clip) !== null);
  if (miss) return answer(miss.action, miss.why);
  if (stepped) return answer('Hold your landing for one second.', 'You took a step just after landing.');
  if (!seen) return answer('Film from the side with both feet in view.', broad ? 'The distance needs your height and both ends of the jump.' : 'The camera needs to see take-off and landing.');
  const close = readings.find(r => r.margin < 0);
  if (close) return answer('Repeat the same jump to check it.', `${close.name} measured ${degrees(close.actual)}. The ${degrees(close.rule.value)} target is within camera error.`);
  if (hit) return answer('Try to match that movement again.', hit.why);
  return answer('Repeat from the side with your whole body in view.', 'The jump counted. The camera needs a clearer view to check your form.');
}
