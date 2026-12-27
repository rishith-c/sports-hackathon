import { playerOf } from './players';
import type { FormLesson, Skill, Stat } from './types';

type Drill = {
  title: string;
  teaches: string;
  how: [string, string] | [string, string, string];
  focus: [string] | [string, string];
  pro?: string;
};

// Each pair links two moments the camera can actually see. The instructions
// describe the drill, while the grade uses only the named measurements.
const drills: Record<string, Drill[]> = {
  shot: [
    { title: 'Pocket to set point', teaches: 'Bring the ball up as your legs unfold', pro: 'steph', focus: ['kneeBend', 'setElbow'],
      how: ['Start close to the hoop with the ball at your waist.', 'Dip your knees as you gather the ball.', 'Stand up into the shot with your elbow bent under the ball.'] },
    { title: 'Catch and freeze', teaches: 'Repeat the same dip and hold your finish', pro: 'sabrina', focus: ['kneeBend', 'follow'],
      how: ['Give yourself a short bounce pass.', 'Catch with your knees bent and shoot.', 'Leave your hand up as you land.'] },
  ],
  throw: [
    { title: 'Build the throwing slot', teaches: 'Set a bent elbow near shoulder height', focus: ['elbowHigh', 'cockElbow'],
      how: ['Face sideways in a clear space.', 'Bring your elbow level with your shoulder and your hand above it.', 'Throw gently toward your target.'] },
    { title: 'Step into the reach', teaches: 'Connect the stride to the release', focus: ['stride', 'reach'],
      how: ['Pick a target straight ahead.', 'Step toward it with the foot opposite your throwing arm.', 'Reach forward as you let go.'] },
  ],
  broadjump: [
    { title: 'Load behind the line', teaches: 'Pair the knee dip with an arm swing', pro: 'jones', focus: ['dip', 'arms'],
      how: ['Start with both toes behind a line.', 'Send your arms back as your knees bend.', 'Swing forward and jump from both feet.'] },
    { title: 'Push and stick', teaches: 'Extend at takeoff and bend on landing', pro: 'jones', focus: ['legs', 'landing'],
      how: ['Jump forward from both feet.', 'Finish the push through your toes.', 'Land with bent knees and hold your spot.'] },
  ],
  highjump: [
    { title: 'Down then up', teaches: 'Turn a short dip into a full push', pro: 'keon', focus: ['dip', 'legs'],
      how: ['Stand tall with space overhead.', 'Bend your knees and reverse the dip in one motion.', 'Push straight up through both feet.'] },
    { title: 'Reach and return', teaches: 'Use your arms and soften the landing', pro: 'lavine', focus: ['arms', 'landing'],
      how: ['Sweep both arms behind your hips.', 'Swing them overhead as you jump straight up.', 'Bend your knees as both feet touch down.'] },
  ],
  pushup: [
    { title: 'Lower as one', teaches: 'Keep your hips in line through the dip', focus: ['range', 'line'],
      how: ['Start with your arms straight.', 'Lower your chest and hips together until your elbows bend to a right angle.', 'Push the floor away.'] },
    { title: 'Count the descent', teaches: 'Hold a straight line on the way down', focus: ['line', 'tempo'],
      how: ['Make a line from your shoulders to your heels.', 'Count one full second as you lower.', 'Push back up without lifting your hips first.'] },
  ],
};

// Hand height measures the wrist relative to the hips. Only the body is
// tracked. The app never claims to have seen the ball change hands.
const handles: Record<string, [string, string, string, string]> = {
  pound: ['Low pocket', 'Push beside your shoe with the same hand.', 'Head-up pound', 'cp3'],
  crossover: ['Low switch', 'Push across the front of your knees to your other hand.', 'Read the floor', 'kyrie'],
  betweenlegs: ['Make a lane', 'Step one foot forward and push under that leg.', 'Through on the beat', 'harden'],
  behindback: ['Wrap around', 'Guide the ball behind your hips toward your other foot.', 'Wrap with your head up', 'crawford'],
  inandout: ['Sell the switch', 'Move in and back out with the same hand.', 'Look past the fake', 'cp3'],
};
for (const [id, [title, action, finish, pro]] of Object.entries(handles)) {
  drills[id] = [
    { title, teaches: 'Stay low through the hand push', pro, focus: ['kneeBend', 'handTop'],
      how: ['Set your feet apart and bend your knees.', action, 'Meet the bounce near your hips or lower.'] },
    { title: finish, teaches: 'Face forward and space your pushes evenly', pro, focus: ['faceDown', 'variation'],
      how: ['Pick a point on the wall ahead.', action, 'Keep your face up for three pushes on the same beat.'] },
  ];
}

// A hold pairs time with position. Cycles and jumping jacks only measure range.
// For controlled reps the second check is the lowering phase, even on a pull-up.
const strength: Record<string, [string, string, string, string]> = {
  squat: ['Chair without a seat', 'Find the same depth on a slow descent', 'Picture a chair just behind your hips.', 'Take a full second to sit back, then stand up.'],
  curlup: ['Unroll the curl', 'Lift the shoulder blades and ease back down', 'Keep your knees bent as you curl your shoulders off the floor.', 'Lower your shoulders for one full count.'],
  situp: ['Roll back down', 'Control the return from a full sit-up', 'Sit up until your chest is near your thighs.', 'Take a full count to roll back to the floor.'],
  plank: ['Steady through the breath', 'Stay level for the whole hold', 'Line your shoulders, hips and heels up.', 'Breathe slowly for 15 seconds while you hold that line.'],
  sideplank: ['Stack and stay', 'Hold a straight line on your side', 'Stack your shoulders over the supporting elbow.', 'Lift your hips into line and breathe for 15 seconds.'],
  pullup: ['Return to a hang', 'Control the descent from the bar', 'Pull until your chin clears the bar.', 'Count a full second as you lower to straight arms.'],
  deadhang: ['Long arms', 'Keep the same elbow position as you hang', 'Use both hands and settle into a straight-arm hang.', 'Keep your arms long as you breathe for 15 seconds.'],
  lunge: ['Split stance', 'Lower into the step with control', 'Take a long step and keep both feet planted.', 'Spend a full second bending both knees, then push up.'],
  glutebridge: ['Bridge and roll down', 'Reach a straight hip line before lowering', 'Press through both feet until your shoulders, hips and knees line up.', 'Take one full count to lower your hips.'],
  legraise: ['Lift and brake', 'Lift toward the ceiling and control the return', 'Start on your back and raise your legs together.', 'Take a full second to lower them together.'],
  wallsit: ['Hold your seat', 'Keep the same knee bend throughout the hold', 'Slide your back down a wall until your knees make a right angle.', 'Keep that seat height for 15 seconds.'],
  dip: ['Lower between the bars', 'Control the elbow bend on the way down', 'Start with straight arms on steady bars.', 'Count one full second to a right angle at your elbows, then press up.'],
  bicepscurl: ['Unwind the curl', 'Finish the curl and lower with control', 'Keep your elbows by your sides as you curl to your shoulders.', 'Lower for a full count before the next curl.'],
  shoulderpress: ['Back to shoulder level', 'Reach overhead and guide your hands down', 'Press from your shoulders until your arms straighten.', 'Take a full second to return to the starting height.'],
  lateralraise: ['Draw an arc', 'Find shoulder height and lower smoothly', 'Sweep both arms out until they reach shoulder height.', 'Take a full count to trace the same arc down.'],
  jumpingjack: ['Reach on the wide step', 'Match the overhead reach to the open stance', 'Jump your feet apart as your arms reach overhead.', 'Return your arms to your sides as your feet come together.'],
  hinge: ['Hips to the wall', 'Fold at the hips with a steady descent', 'Imagine closing a door behind you with your hips.', 'Take one full count to fold, then return to standing.'],
  climber: ['Switch the lead knee', 'Bring each knee toward your chest in turn', 'Start in a high plank and drive the left knee in.', 'Return it fully before bringing the right knee in.'],
  running: ['March into a run', 'Keep the knee lift as you change steps', 'Rehearse a knee lift on each side before you start.', 'Run on the spot and bring each knee to that height.'],
  hangingraise: ['Finish without a swing', 'Lift the legs forward and control the return', 'Start from a still hang and raise your legs in front.', 'Lower for a full count before lifting again.'],
};

/** Append-only lesson IDs keep saved stars attached to their original drills. */
export function mastery(skill: Skill, current: FormLesson[]): FormLesson[] {
  const base = current.find(l => l.skill === skill.id);
  if (!base) return [];
  const strengthDrill = strength[skill.id];
  const extra: Drill[] = [...(drills[skill.id] ?? [])];
  if (strengthDrill) {
    const [title, teaches, start, finish] = strengthDrill;
    const focus: Drill['focus'] = skill.noun[0] === 'hold'
      ? ['held', skill.stats.some(s => s.id === 'line') ? 'line' : 'range']
      : skill.stats.some(s => s.id === 'tempo') ? ['range', 'tempo'] : ['range'];
    extra.push({ title, teaches, how: [start, finish], focus });
  }
  return extra.flatMap(({ title, teaches, how, focus, pro }, index): FormLesson[] => {
    const id = `${skill.id}-mastery-${index + 1}`;
    if (current.some(l => l.id === id || l.title === title)) return [];
    const stats: Stat[] = [];
    for (const key of focus) {
      const stat = skill.stats.find(s => s.id === key && s.points > 0 && s.from !== 'airpods');
      if (!stat) return [];
      stats.push({ ...stat, points: 100 / focus.length });
    }
    return [{
      ...base, id, title, teaches, how: [...how], stats,
      xp: focus.length === 1 ? 20 : 40,
      pro: pro && playerOf(pro)?.skills.includes(skill.id) ? pro : null,
      spec: { ...base.spec, title, goal: teaches },
    }];
  });
}
