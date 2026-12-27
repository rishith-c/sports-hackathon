import type { Move } from '../../moves';
import type { Skill } from '../types';
import { skillFrom, tip, type Check, type Drill } from './measure';

/**
 * The movements that built paths are made of, beside the ones with a tab of their own. Sports share them: a jab, a chest pass
 * and a hand-off all send a bent arm straight. The angles are starting values chosen by hand, not yet checked on real people.
 * tests/build.test.ts sends each demonstration through the finder and the grade.
 */
type M = Omit<Move, 'kind' | 'straight' | 'sides' | 'name' | 'view' | 'position'> & Partial<Move>;
const reps = (m: M): Omit<Move, 'name'> => ({ kind: 'reps', straight: false, sides: 'both', view: 'side', position: 'standing', ...m });
const hold = (m: Omit<M, 'rest' | 'first'>): Omit<Move, 'name'> => ({ kind: 'hold', straight: false, sides: 'both', view: 'side', position: 'standing', first: 'down', rest: m.turn, ...m });

const bent = (points: number, at: Check['at'] = 'far'): Check => ({ id: 'knees', read: 'knees', at, label: 'Knees, ready to move', good: [95, 162], points,
  high: tip('Bend your knees a little', 'Stay springy', 'Bend your knees before it starts.', 'Stay on the front of your feet.'), low: tip('Do not sink so deep', 'A bit taller', 'Bend only as much as a small hop needs.') });
const tall = (points: number, most = 14): Check => ({ id: 'tall', read: 'lean', label: 'Body lean', good: [0, most], points, high: tip('Stand tall', 'Stand tall', 'Lift the top of your head.', 'Keep your shoulders over your hips.') });

const LIST: (Omit<Drill, 'move'> & { move: Omit<Move, 'name'> })[] = [
  {
    id: 'catch', name: 'Catch', group: 'Throwing', noun: ['catch', 'catches'], quick: true, far: 'Tucked in', main: 'Elbows with the ball in', title: 'Pull it in',
    move: reps({ joint: 'elbow', rest: 150, turn: 65, first: 'up', cue: 'Pull it in to your chest', how: ['Reach out to meet the ball.', 'Catch with your fingers spread.', 'Pull it in to your chest at once.'] }),
    checks: [
      { id: 'meet', read: 'arms', at: 'start', label: 'Arms as you reach', good: [135, 180], points: 30, low: tip('Reach out to meet it', 'Meet the ball', 'Stretch both arms towards the ball.', 'Catch it in front of you, not on your chest.') },
      bent(20, 'start'),
    ],
    trains: 'catching with two hands: football, baseball, basketball, frisbee, rugby',
  },
  {
    id: 'highcatch', name: 'High catch', group: 'Throwing', noun: ['catch', 'catches'], quick: true, far: 'Up high', main: 'Arms up high', title: 'Catch it up high',
    move: reps({ joint: 'shoulder', rest: 35, turn: 150, first: 'up', cue: 'Reach higher', how: ['See the ball early.', 'Reach up and catch it above your head.', 'Bring it down with both hands.'] }),
    checks: [{ id: 'long', read: 'arms', label: 'Arms at the catch', good: [138, 180], points: 30, low: tip('Straighten your arms', 'Long arms', 'Reach until your arms are nearly straight.', 'Meet the ball at its highest point.') }],
    trains: 'high catches and rebounds: football receivers, goalkeepers, basketball rebounds, volleyball blocks, cricket',
  },
  {
    id: 'scoop', name: 'Ground ball', group: 'Throwing', noun: ['pick-up', 'pick-ups'], quick: true, far: 'Down at the ball', main: 'Knee bend at the ball', title: 'Sit down to the ball',
    move: reps({ joint: 'knee', rest: 168, turn: 98, first: 'down', cue: 'Bend your knees, not your back', how: ['Feet wider than your shoulders.', 'Sit down until your hands reach the floor.', 'Look the ball into your hands.'] }),
    checks: [{ id: 'hands', read: 'handLow', label: 'Hands above the floor', good: [0, 42], points: 30, high: tip('Hands all the way down', 'Hands low', 'Touch the floor with your fingers.', 'Coming up is quick, going down late is not.') }],
    trains: 'ground balls and low saves: baseball and softball fielding, goalkeepers, cricket, volleyball digs',
  },
  {
    id: 'ready', name: 'Ready stance', group: 'Strength', noun: ['hold', 'holds'], far: 'Hold', main: 'Knee bend', title: 'Bend and be ready',
    move: hold({ joint: 'knee', turn: 125, cue: 'Bend your knees', how: ['Feet wider than your shoulders.', 'Bend your knees and lean forward a little.', 'Hands in front, weight on the front of your feet.'] }),
    checks: [{ id: 'forward', read: 'lean', label: 'Body lean', good: [8, 48], points: 25, low: tip('Lean forward a little', 'Nose over your toes', 'Push your hips back.', 'Your nose is over your toes.'), high: tip('Lift your chest', 'Chest up', 'Look ahead, not down.', 'Lift your chest until your back is flat.') }],
    trains: 'the ready position of every sport: defence, tennis return, goalkeeper, boxing guard, skiing, skating, surfing, wrestling',
  },
  {
    id: 'hitup', name: 'Overhead hit', group: 'Throwing', noun: ['hit', 'hits'], quick: true, far: 'The hit', main: 'Arm at the hit', title: 'Hit with a long arm',
    move: reps({ joint: 'elbow', rest: 75, turn: 168, first: 'up', sides: 'either', cue: 'Reach up with a long arm', how: ['Bring your hand behind your head.', 'Reach up and hit at the highest point.', 'Let your arm fall across your body.'] }),
    checks: [{ id: 'high', read: 'lift', label: 'How high your arm is', good: [125, 180], points: 30, low: tip('Hit above your head', 'Hit it up high', 'Reach for the ceiling.', 'The hit is above your head, not beside it.') }],
    trains: 'tennis serve, volleyball spike and serve, badminton smash, handball',
  },
  {
    id: 'row', name: 'Row', group: 'Strength', noun: ['pull', 'pulls'], far: 'Pulled in', main: 'Elbows at the end', title: 'Pull all the way',
    move: reps({ joint: 'elbow', rest: 165, turn: 75, first: 'up', cue: 'Pull further', how: ['Lean forward with a flat back.', 'Pull your elbows back past your body.', 'Let your arms get long again, slowly.'] }),
    checks: [{ id: 'behind', read: 'elbowsBack', label: 'Elbows behind you', good: [4, 60], points: 25, low: tip('Elbows behind your back', 'Squeeze your back', 'Pull your elbows past your ribs.', 'Squeeze your shoulder blades together.') }],
    trains: 'pulling strength: rowing, climbing, judo, wrestling, swimming, posture, tug of war',
  },
  {
    id: 'punchout', name: 'Straight punch', group: 'Strength', noun: ['punch', 'punches'], quick: true, far: 'Arm out', main: 'Arm at the end', title: 'Reach all the way out',
    move: reps({ joint: 'elbow', rest: 60, turn: 162, first: 'up', sides: 'either', cue: 'Reach further', how: ['Hands by your chin.', 'Send one fist straight out.', 'Bring it straight back to your chin.'] }),
    checks: [{ id: 'level', read: 'lift', label: 'Arm level', good: [62, 118], points: 30, low: tip('Punch at shoulder height', 'Level arm', 'Your fist goes as high as your shoulder.', 'Turn your shoulder in behind it.'), high: tip('Straight ahead, not up', 'Level arm', 'Aim at your own chin height.') }],
    trains: 'boxing, karate, taekwondo, self-defence, a stiff arm in football',
  },
  {
    id: 'frontkick', name: 'Front kick', group: 'Strength', noun: ['kick', 'kicks'], quick: true, far: 'The kick', main: 'How high your leg goes', title: 'Kick it up',
    move: reps({ joint: 'hip', rest: 172, turn: 105, first: 'up', sides: 'either', cue: 'Lift your leg higher', how: ['Hold your hands up and stand tall.', 'Lift your knee, then stretch your leg.', 'Bring it back before you put it down.'] }),
    checks: [{ id: 'leg', read: 'leg', label: 'Leg at the kick', good: [138, 180], points: 25, low: tip('Stretch your leg at the end', 'Snap it straight', 'Knee up first.', 'Then stretch your leg until it is straight.') }],
    trains: 'karate, taekwondo, kickboxing, high kicks in dance and cheer, football punts',
  },
  {
    id: 'strike', name: 'Ball kick', group: 'Strength', noun: ['kick', 'kicks'], quick: true, far: 'Follow through', main: 'Leg swing', title: 'Swing through the ball',
    move: reps({ joint: 'hip', rest: 172, turn: 128, first: 'up', sides: 'either', cue: 'Swing right through', how: ['Put your standing foot beside the ball.', 'Swing your leg from the hip.', 'Let your foot go on after the ball.'] }),
    only: { read: 'footUp', from: 18 },
    checks: [{ id: 'leg', read: 'leg', label: 'Leg after the ball', good: [142, 180], points: 30, low: tip('Straighten your leg through it', 'Long leg', 'Your knee opens as you hit the ball.', 'Toes point down and forward.') }],
    trains: 'soccer shots and passes, football kicks and punts, rugby, kickball',
  },
  {
    id: 'heelback', name: 'Heel to seat', group: 'Strength', noun: ['step', 'steps'], quick: true, far: 'Heel up', main: 'Knee bend behind you', title: 'Heel to your seat',
    move: reps({ joint: 'knee', rest: 168, turn: 80, first: 'up', sides: 'either', cue: 'Heel closer to your seat', how: ['Stand tall.', 'Pull one heel up towards your seat.', 'Put it down softly under you.'] }),
    checks: [tall(20, 18)], trains: 'running and sprinting, skipping, warm-ups',
  },
  {
    id: 'kneedrive', name: 'Knee drive', group: 'Strength', noun: ['drive', 'drives'], quick: true, far: 'Knee up', main: 'How high your knee goes', title: 'Drive your knee up',
    move: reps({ joint: 'hip', rest: 172, turn: 98, first: 'up', sides: 'either', cue: 'Knee higher', how: ['Stand tall on one leg.', 'Drive the other knee up to your waist.', 'Put the foot down under you, not in front.'] }),
    checks: [tall(25, 22)], trains: 'sprint starts, running form, layups, hurdles, high jumps from a run, skipping',
  },
  {
    id: 'sidelunge', name: 'Side lunge', group: 'Strength', noun: ['lunge', 'lunges'], far: 'Lowest', main: 'Knee bend to the side', title: 'Sit to the side',
    move: reps({ joint: 'knee', rest: 170, turn: 105, first: 'down', sides: 'either', view: 'front', cue: 'Sit deeper to the side', how: ['Take a wide step to one side.', 'Sit over that foot, the other leg stays long.', 'Push back to the middle.'] }),
    checks: [], trains: 'moving sideways: tennis, basketball defence, hockey, skating, goalkeepers, dance',
  },
  {
    id: 'stork', name: 'One leg balance', group: 'Strength', noun: ['hold', 'holds'], far: 'Hold', main: 'Lifted leg', title: 'Stand like a stork',
    move: hold({ joint: 'hip', turn: 100, sides: 'either', cue: 'Lift your knee higher', how: ['Look at one point that does not move.', 'Lift one knee to your waist.', 'Stand still on the other leg and breathe.'] }),
    checks: [tall(25, 13)], trains: 'balance: yoga, dance, gymnastics, skateboarding, surfing, ice skating, kicking, older people',
  },
  {
    id: 'armsup', name: 'Tall reach', group: 'Strength', noun: ['hold', 'holds'], far: 'Hold', main: 'Arms overhead', title: 'Reach for the ceiling',
    move: hold({ joint: 'shoulder', turn: 172, view: 'front', cue: 'Arms closer to your ears', how: ['Stand tall with both feet on the floor.', 'Reach both arms up beside your ears.', 'Breathe out and get a bit longer.'] }),
    checks: [{ id: 'long', read: 'arms', label: 'Straight arms', good: [155, 180], points: 30, low: tip('Straighten your arms', 'Long arms', 'Stretch your elbows.', 'Reach with your fingertips.') }],
    trains: 'posture, shoulders, yoga, handstands, swimming streamline, dance, stretching',
  },
  {
    id: 'lungehold', name: 'Long lunge hold', group: 'Strength', noun: ['hold', 'holds'], far: 'Hold', main: 'Front knee', title: 'Sink into the lunge',
    move: hold({ joint: 'knee', turn: 105, sides: 'either', cue: 'Bend your front knee more', how: ['Take a long step forward.', 'Bend the front knee, the back leg stays long.', 'Hold still and breathe.'] }),
    checks: [tall(25, 14)], trains: 'yoga warrior pose, fencing, bowling, climbing, hips and legs, dance',
  },
  {
    id: 'boat', name: 'Boat hold', group: 'Strength', noun: ['hold', 'holds'], far: 'Hold', main: 'Angle at your hips', title: 'Make a V',
    move: hold({ joint: 'hip', turn: 92, position: 'sitting', cue: 'Lift your chest and legs', how: ['Sit down and lean back a little.', 'Lift your feet off the floor.', 'Reach your arms forward and hold.'] }),
    checks: [{ id: 'feet', read: 'feetUp', label: 'Feet off the floor', good: [8, 120], points: 25, low: tip('Lift your feet higher', 'Feet up', 'Bend your knees if it is too hard.', 'Keep your feet off the floor the whole time.') }],
    trains: 'the middle of the body: core, gymnastics, rowing, paddling, horse riding, yoga, pilates',
  },
  {
    id: 'plie', name: 'Plié', group: 'Strength', noun: ['bend', 'bends'], far: 'Lowest', main: 'Knee bend', title: 'Bend over your toes',
    move: reps({ joint: 'knee', rest: 172, turn: 122, first: 'down', view: 'front', cue: 'Bend a little deeper', how: ['Heels together, toes out.', 'Bend your knees out over your toes.', 'Rise slowly, as tall as you can.'] }),
    checks: [], trains: 'ballet, dance, cheer, figure skating, soft landings',
  },
  {
    id: 'armwheel', name: 'Swim arms', group: 'Strength', noun: ['stroke', 'strokes'], quick: true, far: 'Arm up', main: 'How far your arm reaches', title: 'Reach over the top',
    move: { ...reps({ joint: 'shoulder', rest: 25, turn: 155, first: 'up', sides: 'either', cue: 'Reach further over the top', how: ['Lean forward a little.', 'One arm reaches over the top as the other pushes back.', 'Keep both arms moving.'] }), kind: 'cycle' },
    checks: [], trains: 'swimming freestyle and backstroke arms on dry land, paddling, warm shoulders',
  },
  {
    id: 'golfturn', name: 'Golf turn', group: 'Throwing', noun: ['swing', 'swings'], quick: true, far: 'Top of the swing', main: 'Arms at the top', title: 'Turn and lift',
    move: reps({ joint: 'shoulder', rest: 30, turn: 92, first: 'up', view: 'front', cue: 'Turn further, arms higher', how: ['Hands together, arms hang down.', 'Turn your chest and lift your arms to one side.', 'Swing back down and through.'] }),
    checks: [{ id: 'lead', read: 'longArm', label: 'Front arm', good: [145, 180], points: 30, low: tip('Keep your front arm long', 'Long front arm', 'The arm nearer the target stays straight.', 'Turn your chest, do not only lift your arms.') }],
    trains: 'golf swing, hockey slap shot, cricket drive, croquet',
  },
  {
    id: 'batswing', name: 'Bat swing', group: 'Throwing', noun: ['swing', 'swings'], quick: true, far: 'Contact', main: 'Arms at contact', title: 'Swing through with long arms',
    move: reps({ joint: 'elbow', rest: 80, turn: 152, first: 'up', cue: 'Reach through the ball', how: ['Hands by your back shoulder, knees bent.', 'Turn your hips first, then your hands.', 'Arms get long in front of you.'] }),
    checks: [bent(25)], trains: 'baseball and softball batting, cricket, two-handed backhand, lacrosse, axe throwing',
  },
  {
    id: 'forehand', name: 'Forehand swing', group: 'Throwing', noun: ['swing', 'swings'], quick: true, far: 'Follow through', main: 'Arm at the end of the swing', title: 'Low to high',
    move: reps({ joint: 'shoulder', rest: 25, turn: 105, first: 'up', sides: 'either', cue: 'Finish higher', how: ['Knees bent, racket hand low.', 'Swing forward and up.', 'Finish with your hand over your other shoulder.'] }),
    checks: [bent(25)], trains: 'tennis forehand, table tennis, squash, badminton, racquetball, frisbee',
  },
  {
    id: 'underhand', name: 'Underhand swing', group: 'Throwing', noun: ['swing', 'swings'], quick: true, far: 'Let go', main: 'Arm in front', title: 'Swing like a pendulum',
    move: reps({ joint: 'shoulder', rest: 10, turn: 78, first: 'up', sides: 'either', cue: 'Swing further forward', how: ['Bend your knees.', 'Swing one long arm forward.', 'Let go when your hand points at the target.'] }),
    only: { read: 'handAhead', from: 8 },
    checks: [{ id: 'long', read: 'arm', label: 'Arm as you let go', good: [145, 180], points: 25, low: tip('Keep your arm long', 'Long arm', 'Your arm swings like a pendulum.', 'Do not bend your elbow.') }, bent(20)],
    trains: 'bowling, softball pitch, cornhole, curling, underhand serve in volleyball and pickleball, bocce',
  },
  {
    id: 'toetouch', name: 'Forward fold', group: 'Strength', noun: ['fold', 'folds'], far: 'Lowest', main: 'How far you fold', title: 'Fold from your hips',
    move: reps({ joint: 'hip', rest: 172, turn: 78, first: 'down', cue: 'Fold a little further', how: ['Stand tall, knees soft.', 'Fold forward from your hips.', 'Come up slowly, one part after the other.'] }),
    checks: [{ id: 'legs', read: 'knees', label: 'Legs in the fold', good: [146, 180], points: 25, low: tip('Straighten your legs a little', 'Long legs', 'Bend your knees only a little.', 'Go only as far as it feels good.') }],
    trains: 'stretching the back of the legs: flexibility, splits, yoga, warm-ups, gymnastics',
  },
  {
    id: 'chestpass', name: 'Two-hand push', group: 'Throwing', noun: ['pass', 'passes'], quick: true, far: 'Arms out', main: 'Arms at the end', title: 'Push until your arms are long',
    move: reps({ joint: 'elbow', rest: 60, turn: 160, first: 'up', cue: 'Push until your arms are straight', how: ['Hold the ball at your chest.', 'Step and push it away with both hands.', 'Thumbs point down at the end.'] }),
    checks: [{ id: 'level', read: 'lifts', label: 'Arms level', good: [55, 115], points: 25, low: tip('Push out, not down', 'Straight ahead', 'Push from chest to chest.', 'Your hands end at shoulder height.'), high: tip('Push ahead, not up', 'Straight ahead', 'Your hands end at shoulder height.') }],
    trains: 'basketball chest pass, blocking in football, pushing in sumo and rugby, medicine ball throws',
  },
  {
    id: 'overheadpush', name: 'Overhead push', group: 'Throwing', noun: ['push', 'pushes'], quick: true, far: 'Arms long', main: 'Arms at the end', title: 'Push up and out',
    move: reps({ joint: 'elbow', rest: 70, turn: 160, first: 'up', cue: 'Push until your arms are long', how: ['Hands above your forehead.', 'Push from your knees through your fingers.', 'Finish with long arms.'] }),
    checks: [{ id: 'high', read: 'lifts', label: 'How high your arms are', good: [115, 180], points: 30, low: tip('Push up, not out', 'Hands up high', 'Your hands start above your forehead.', 'Finish over your head.') }],
    trains: 'volleyball set, soccer throw-in, basketball overhead pass, cheer lifts, handstand push',
  },
  {
    id: 'forearmpass', name: 'Bump', group: 'Throwing', noun: ['bump', 'bumps'], quick: true, far: 'Under the ball', main: 'Knee bend under the ball', title: 'Get under it',
    move: reps({ joint: 'knee', rest: 168, turn: 122, first: 'down', cue: 'Bend lower, get under it', how: ['Make a flat table with your forearms.', 'Bend your knees to get under the ball.', 'Lift with your legs, your arms stay long.'] }),
    checks: [{ id: 'table', read: 'arms', label: 'Straight arms', good: [148, 180], points: 30, low: tip('Lock your arms out', 'Make a table', 'Put your hands together.', 'Keep both elbows straight.') }],
    trains: 'volleyball forearm pass and serve receive, beach volleyball, keeping a ball up',
  },
  {
    id: 'drawbow', name: 'Bow draw', group: 'Strength', noun: ['draw', 'draws'], far: 'Full draw', main: 'Pulling arm', title: 'Pull to your chin',
    move: reps({ joint: 'elbow', rest: 155, turn: 52, first: 'up', sides: 'either', view: 'front', cue: 'Pull all the way to your chin', how: ['One arm points at the target.', 'Pull the other hand to your chin.', 'Hold, then let go slowly.'] }),
    checks: [{ id: 'elbowUp', read: 'lift', label: 'Elbow height', good: [62, 122], points: 25, low: tip('Lift your elbow', 'Elbow level', 'Your pulling elbow is as high as your shoulder.'), high: tip('Lower your elbow a little', 'Elbow level', 'Keep it level with your shoulder.') }],
    trains: 'archery, posture, shoulders, violin and cello bowing arm',
  },
];

export const PLANS: Drill[] = LIST.map((d) => ({ ...d, move: { ...d.move, name: d.name } }));
export const DRILLS: Skill[] = PLANS.map(skillFrom);
