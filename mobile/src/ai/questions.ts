/**
 * One quick question before each lesson. Written and checked by hand: the AI never writes a fact.
 * The right answer always comes first here. The path mixes the order.
 */
export interface Fact {
  ask: string;
  answers: [string, string] | [string, string, string];
  /** Shown after answering, right or wrong. */
  because: string;
}

export const FACTS = {
  // Ashby and Heegaard 2002, Journal of Biomechanics: 2.09 m with free arms, 1.72 m without, three jumpers.
  'arms-further': {
    ask: 'Which jump goes further?',
    answers: ['With a big arm swing', 'With hands on your hips'],
    because: 'In a small lab study, swinging the arms made jumps about a fifth longer.',
  },
  'arms-when': {
    ask: 'When do your arms swing forward?',
    answers: ['While your legs push', 'After you land', 'Never'],
    because: 'Arms and legs work together, so both help you leave the floor.',
  },
  // Bobbert and others 1996, Medicine and Science in Sports and Exercise.
  'dip-go': {
    ask: 'Which jump goes higher?',
    answers: ['Dip and go, in one move', 'Dip, wait, then go'],
    because: 'A quick dip lets your legs push hard from the very start.',
  },
  'dip-why': {
    ask: 'What is the dip for?',
    answers: ['It gives your legs room to push', 'It makes you lighter', 'It is good manners'],
    because: 'Bent legs can push. Straight legs have no push left.',
  },
  'legs-straight': {
    ask: 'What do your legs do as you leave the floor?',
    answers: ['Push until they are straight', 'Stay bent'],
    because: 'Every bit of push happens before your feet leave the floor.',
  },
  'legs-decided': {
    ask: 'When is the height of your jump decided?',
    answers: ['Before your feet leave the floor', 'At the top', 'On the way down'],
    because: 'In the air there is nothing left to push on.',
  },
  // DeVita and Skelly 1992, Medicine and Science in Sports and Exercise: more knee bend, less force from the floor.
  'landing-soft': {
    ask: 'Which landing is softer?',
    answers: ['Knees bend and sink', 'Legs stay stiff'],
    because: 'Bending gives you more time to stop, so the hit is smaller.',
  },
  'landing-joints': {
    ask: 'What bends when you land well?',
    answers: ['Ankles, knees and hips', 'Only your knees', 'Nothing'],
    because: 'Three joints share the work better than one.',
  },
  // Wakai and Linthorne 2005, Human Movement Science: best 19 to 27 degrees, five jumpers.
  'angle-flat': {
    ask: 'Which take-off sends you further?',
    answers: ['Flatter than 45 degrees', 'Steeper than 45 degrees'],
    because: 'In a small study, the best take-offs were 19 to 27 degrees.',
  },
  'squat-muscles': {
    ask: 'What do squats train most?',
    answers: ['Thighs and bottom', 'Arms', 'Neck'],
    because: 'Those are the big muscles that push you off the floor.',
  },
  'squat-feet': {
    ask: 'Where do your heels go in a squat?',
    answers: ['Flat on the floor', 'Up in the air'],
    because: 'Your whole foot on the floor gives you more to stand on.',
  },
  'slow-harder': {
    ask: 'Which way down is harder work?',
    answers: ['Slowly', 'Just dropping'],
    because: 'Go slowly and your muscles do the work. Drop and gravity does it.',
  },
  'smooth-up': {
    ask: 'How do you come up smoothly?',
    answers: ['Take about a second', 'Bounce off the bottom'],
    because: 'No bounce means your muscles do all of it.',
  },
  'fast-jump': {
    ask: 'Which squat is most like a jump?',
    answers: ['Standing up fast', 'Standing up slowly'],
    because: 'A jump is one fast push against the floor.',
  },
  'hurts-stop': {
    ask: 'Something hurts. What do you do?',
    answers: ['Stop', 'Push through it'],
    because: 'Stop, and ask a doctor or a physio about it.',
  },
  'line-parts': {
    ask: 'Which three make the straight line?',
    answers: ['Shoulders, hips and heels', 'Nose, knees and toes', 'Hands, elbows and ears'],
    because: 'If your hips drop or pop up, the line is gone.',
  },
  // Ebben and others 2011: 64 percent of body weight on the hands in a normal push-up.
  'pushup-weight': {
    ask: 'How much of your weight is on your hands in a push-up?',
    answers: ['About two thirds', 'About a quarter', 'All of it'],
    because: 'Around 64 percent when it was measured. Your feet hold the rest.',
  },
  'pushup-muscles': {
    ask: 'What does a push-up train most?',
    answers: ['Chest, shoulders and arms', 'Calves'],
    because: 'The backs of your arms do more than you would think.',
  },
  'head-sensor': {
    ask: 'How do we know your head is still?',
    answers: ['Your AirPods feel it move', 'We ask your neighbour'],
    because: 'They have motion sensors inside.',
  },
  'flight-time': {
    ask: 'How does the phone know how high you jumped?',
    answers: ['It times you in the air', 'It counts your steps', 'It guesses'],
    because: 'Longer in the air means higher. That is just gravity.',
  },
  'broad-heels': {
    ask: 'Where do we measure a broad jump to?',
    answers: ['Your heels', 'Your toes', 'Your nose'],
    because: 'When you land, your heels are the part nearest the start.',
  },
} as const satisfies Record<string, Fact>;

export type FactId = keyof typeof FACTS;
