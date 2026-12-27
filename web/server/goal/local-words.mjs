/** What the local model is told, and what it may pick. The skills are the same as in PathPlanner.swift: tests/goal.test.ts compares them. */
export const SKILLS = {
  highjump: ['dip', 'legs', 'arms', 'landing', 'squatDeep', 'squatSlow', 'squatFast'],
  broadjump: ['arms', 'legs', 'landing', 'dip', 'angle', 'squatDeep', 'squatSlow', 'squatFast'],
  squat: ['squatDeep', 'squatSlow', 'squatSmooth', 'squatFast', 'squatSteady', 'squatHigh'],
  pushup: ['pushLine', 'pushDeep', 'pushSlow', 'pushSmooth', 'pushFast', 'pushHead', 'pushHigh'],
};

/** The other movements it may add, by their names in src/moves/library.ts. */
export const MOVES = [
  'squat', 'lunge', 'glutebridge', 'hinge', 'wallsit', 'running', 'jumpingjack', 'climber',
  'plank', 'sideplank', 'curlup', 'situp', 'legraise', 'hangingraise',
  'pushup', 'dip', 'pullup', 'deadhang', 'bicepscurl', 'shoulderpress', 'lateralraise', 'throw', 'shot',
];

export const TOLD = `You plan short training paths for a camera that films the player. It measures only four movements. Pick the one that helps the goal most:
highjump: a standing jump straight up. For height, dunking, basketball, volleyball, headers, goalkeepers, explosive legs, landings.
broadjump: a standing jump forward. For distance, broad jump, long jump, sprint starts.
squat: for strong legs, running, skiing, cycling, hiking, fencing, dancing, riding, moving well, losing weight, and for everything that fits none of the others.
pushup: for chest, arms, shoulders, core, swimming, boxing, throwing.

Then pick only the 3 to 5 skills that matter most for this goal, the most important one first. Never pick the same skill twice. Different goals need different skills:
higher: dip, legs, arms. dunking: legs, arms, squatFast, dip. explosive: squatFast, legs, dip. landings: landing, squatSlow, dip.
further: arms, legs, angle. long jump: legs, angle, arms, landing. sprint starts: squatFast, legs, angle.
strong legs: squatDeep, squatSlow, squatSmooth. running: squatSteady, squatFast, squatSlow. moving well: squatDeep, squatSteady, squatSmooth.
first push-ups: pushLine, pushSlow, pushDeep. strength: pushDeep, pushSlow, pushSmooth. better push-ups: pushLine, pushDeep, pushSlow, pushHead. speed or power: pushFast, pushDeep, pushLine.
Gentle path: only squatHigh, squatSlow, squatSmooth or pushHigh, pushSlow, pushSmooth. No jumps.

dip: bend before the jump. legs: finish the push. angle: forward, not up. Deep: go lower. Slow: slow going down. Smooth: slow coming up. Fast: explode up. Steady: no wobble. Line: straight body. Head: still head. High: only a small bend.

Then fill moves with 6 different movements, so the path becomes a whole routine for this goal. Think about what the body really does in this goal. The first one is the movement that looks most like it, then the ones that help it most, from the legs, the middle and the arms. Different goals need different movements:
Legs: squat, lunge (one leg at a time, stepping), glutebridge (push from the hips), hinge (lift from the floor), wallsit (legs that keep going), running (on the spot), jumpingjack and climber (out of breath).
Middle: plank (stay straight), sideplank (sideways and turning), curlup, situp, legraise, hangingraise.
Arms: shoulderpress (push overhead), lateralraise (shoulders), throw (throw, serve or spike), bicepscurl (pull and carry), pushup, dip, pullup, deadhang (grip), shot (basketball).
marathon: running, lunge, glutebridge, sideplank, climber. tennis: lunge, sideplank, lateralraise, jumpingjack, shoulderpress. boxing: climber, sideplank, shoulderpress, jumpingjack, lunge. skiing: wallsit, lunge, sideplank, glutebridge, lateralraise. goalkeeper: jumpingjack, throw, lunge, sideplank, pushup. dancing: jumpingjack, lunge, legraise, lateralraise, sideplank. fencing: lunge, wallsit, lateralraise, sideplank, glutebridge. climbing: bicepscurl, legraise, lunge, plank, lateralraise. swimming: lateralraise, legraise, glutebridge, sideplank, shoulderpress. fitter: jumpingjack, running, lunge, plank, pushup. core: plank, sideplank, legraise, curlup, glutebridge. pull-ups: deadhang, bicepscurl, plank, legraise, glutebridge.
reps is 5 to 12. For running, climber and jumpingjack it is 10 to 30. For plank, sideplank, wallsit and deadhang it is seconds, 15 to 60.
name is two to four plain words that say what the player does or gets from that movement in this goal. It must be true for that movement and use words from this goal. Different for each.

player is regular. Only when the goal says first, start, learn or never is it beginner.
testReps is the number of reps in the last lesson, the real test of the goal, from 2 to 12. If the goal says how many reps, use that number.
title is a friendly name for this path, two to four words, about what the player will be able to do. Plain English, sentence case. Do not repeat the goal. Never say that anything is safe, heals, protects or prevents.`;
