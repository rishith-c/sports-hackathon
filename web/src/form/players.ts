import type { Look } from '../game/look';
import type { Side } from '../types';

/**
 * The player library: who to learn from, and what for.
 * Facts are public and each has a link. The 3D movement is rebuilt from what is known in public: `basis` says how sure it is.
 * The athletes wear plain colours and their number. There are no team names, logos or photos.
 */
export type Teaches = 'Shooting' | 'Handles' | 'Jumps' | 'Throwing' | 'Strength';
export interface Fact { label: string; value: string; /** A page that says so. */ source: string }
export interface Player {
  id: string;
  /** "Stephen Curry" and "Steph". */
  name: string; short: string;
  number: string;
  hand: Side;
  heightCm: number;
  /** What to learn from this player, the main thing first. */
  teaches: Teaches[];
  /** The movements the 3D athlete shows for this player, the signature first. Ids from SKILLS. */
  skills: string[];
  /** One short line under the name. */
  known: string;
  facts: Fact[];
  /** Two or three lines to try yourself, in words a ten-year-old understands. */
  learn: string[];
  /** What in the 3D movement was measured and what is an estimate. */
  basis: string;
  look: Look;
}

const kit = (jersey: string, shorts: string, trim: string, skin: string, more: Partial<Look> = {}): Look => ({
  jersey, shorts, trim, number: '', shoe: '#eceae4', accent: jersey, sole: '#f1efe9', lace: '#ffffff', sock: '#f2f1ec',
  skin, hair: '#17100b', hairStyle: 'short', beard: false, ...more,
});
export const PLAYERS: Player[] = [
  {
    id: 'steph', name: 'Stephen Curry', short: 'Steph', number: '30', hand: 'right', heightCm: 188, teaches: ['Shooting', 'Handles'], skills: ['shot', 'behindback', 'pound'],
    known: 'The most threes ever, with the quickest shot',
    basis: 'Time to the release (0.4 s), the small jump and the higher arc are published. The angles are estimates.',
    learn: ['Dip a little and go straight up, all in one move.', 'Let go on the way up, before the top of the jump.', 'Send the ball up high, so it falls into the hoop.'],
    look: kit('#f3f1ea', '#f3f1ea', '#1b3f8f', '#c1916c', { number: '30', beard: true, accent: '#1b3f8f' }),
    facts: [
      { label: 'Height', value: '188 cm', source: 'https://www.basketball-reference.com/players/c/curryst01.html' },
      { label: 'Career threes', value: '4,330, first all time', source: 'https://en.wikipedia.org/wiki/List_of_NBA_career_3-point_scoring_leaders' },
      { label: 'Career 3-point share', value: '42.2%', source: 'https://en.wikipedia.org/wiki/List_of_NBA_career_3-point_scoring_leaders' },
      { label: 'Three-point contest', value: 'won 2015 and 2021', source: 'https://en.wikipedia.org/wiki/Stephen_Curry' },
    ],
  },
  {
    id: 'klay', name: 'Klay Thompson', short: 'Klay', number: '11', hand: 'right', heightCm: 196, teaches: ['Shooting'], skills: ['shot'],
    known: 'The same clean shot every single time',
    basis: 'Rebuilt from film, frame by frame. Some angles between the key moments are estimates.',
    learn: ['Feet wide, short dip, ball in front of your forehead.', 'Let go while you still go up.', 'Do it the same way every time.'],
    look: kit('#1b3f8f', '#1b3f8f', '#f4b92e', '#b9835c', { number: '11', beard: true }),
    facts: [
      { label: 'Height', value: '196 cm', source: 'https://www.basketball-reference.com/players/t/thompkl01.html' },
      { label: 'Threes in one game', value: '14', source: 'https://en.wikipedia.org/wiki/Klay_Thompson' },
      { label: 'Points in one quarter', value: '37', source: 'https://en.wikipedia.org/wiki/Klay_Thompson' },
      { label: 'Career threes', value: '3,003, third all time', source: 'https://en.wikipedia.org/wiki/List_of_NBA_career_3-point_scoring_leaders' },
    ],
  },
  {
    id: 'ray', name: 'Ray Allen', short: 'Ray', number: '20', hand: 'right', heightCm: 196, teaches: ['Shooting'], skills: ['shot'],
    known: 'High jump, high release, perfect finish',
    basis: 'Rebuilt from film, frame by frame. Some angles between the key moments are estimates.',
    learn: ['Dip deep, then jump.', 'Set the ball above your head.', 'Let go at the top and hold your finish.'],
    look: kit('#0b6b3a', '#0b6b3a', '#f3f1ea', '#74452c', { number: '20', hair: '#0e0a08', hairStyle: 'shaved' }),
    facts: [
      { label: 'Height', value: '196 cm', source: 'https://www.basketball-reference.com/players/a/allenra02.html' },
      { label: 'Career threes', value: '2,973', source: 'https://en.wikipedia.org/wiki/List_of_NBA_career_3-point_scoring_leaders' },
      { label: 'Career free-throw share', value: '89.4%', source: 'https://www.basketball-reference.com/players/a/allenra02.html' },
      { label: 'Three-point contest', value: 'won 2001', source: 'https://en.wikipedia.org/wiki/Ray_Allen' },
    ],
  },
  {
    id: 'kd', name: 'Kevin Durant', short: 'KD', number: '35', hand: 'right', heightCm: 211, teaches: ['Shooting'], skills: ['shot'],
    known: 'So tall that nobody reaches the ball',
    basis: 'Rebuilt from public descriptions: ball over the head, quick dip, high release. No numbers are published, so the angles are estimates.',
    learn: ['Bring the ball above your head early.', 'Keep your elbow in place, under the ball.', 'Quick dip, then straight up.'],
    look: kit('#20242c', '#20242c', '#8fa3b8', '#7a4e36', { number: '35', beard: true }),
    facts: [
      { label: 'Height', value: '211 cm', source: 'https://www.basketball-reference.com/players/d/duranke01.html' },
      { label: 'Career points', value: 'over 33,000', source: 'https://en.wikipedia.org/wiki/Kevin_Durant' },
      { label: 'Scoring titles', value: 'four, 2010 to 2014', source: 'https://en.wikipedia.org/wiki/Kevin_Durant' },
      { label: '50–40–90 season', value: '2012–13', source: 'https://en.wikipedia.org/wiki/Kevin_Durant' },
    ],
  },
  {
    id: 'kobe', name: 'Kobe Bryant', short: 'Kobe', number: '24', hand: 'right', heightCm: 198, teaches: ['Shooting'], skills: ['shot'],
    known: 'The fadeaway: jump back, stretch, score',
    basis: 'Rebuilt from public descriptions of his fadeaway: tilted back, elbow in place. The angles are estimates.',
    learn: ['Jump up and a little away from the defender.', 'Keep your elbow under the ball, even when you lean.', 'Stretch one leg out to keep your balance.'],
    look: kit('#f0b429', '#f0b429', '#3b2466', '#8a5a3e', { number: '24', hairStyle: 'shaved' }),
    facts: [
      { label: 'Height', value: '198 cm', source: 'https://www.basketball-reference.com/players/b/bryanko01.html' },
      { label: 'Points in one game', value: '81', source: 'https://en.wikipedia.org/wiki/Kobe_Bryant' },
      { label: 'Career points', value: '33,643', source: 'https://en.wikipedia.org/wiki/Kobe_Bryant' },
      { label: 'Best known shot', value: 'the fadeaway jump shot', source: 'https://en.wikipedia.org/wiki/Kobe_Bryant' },
    ],
  },
  {
    id: 'dame', name: 'Damian Lillard', short: 'Dame', number: '0', hand: 'right', heightCm: 188, teaches: ['Shooting'], skills: ['shot'],
    known: 'Shoots from places nobody else dares',
    basis: 'Rebuilt from public descriptions: a higher release, shots from 9 to 10 metres. The angles are estimates.',
    learn: ['Far away? Use more legs, not more arm.', 'Let go a little higher for more arc.', 'Keep your finish up until the ball lands.'],
    look: kit('#17181b', '#17181b', '#c8102e', '#6b4430', { number: '0', beard: true, shoe: '#17181b', sole: '#c8102e' }),
    facts: [
      { label: 'Height', value: '188 cm', source: 'https://www.basketball-reference.com/players/l/lillada01.html' },
      { label: 'Three-point contest', value: 'won 2023, 2024 and 2026', source: 'https://en.wikipedia.org/wiki/Damian_Lillard' },
      { label: 'Career threes', value: '2,860, fifth all time', source: 'https://en.wikipedia.org/wiki/List_of_NBA_career_3-point_scoring_leaders' },
      { label: 'Best game', value: '71 points with 13 threes', source: 'https://en.wikipedia.org/wiki/Damian_Lillard' },
    ],
  },
  {
    id: 'book', name: 'Devin Booker', short: 'Book', number: '1', hand: 'right', heightCm: 196, teaches: ['Shooting'], skills: ['shot'],
    known: 'Square to the basket, smooth at the top',
    basis: 'Rebuilt from public descriptions: body square, release near the top of the jump. The angles are estimates.',
    learn: ['Point your chest at the hoop in the air.', 'Shoot near the top of your jump.', 'Land where you jumped.'],
    look: kit('#2a1f45', '#2a1f45', '#e56020', '#b98a66', { number: '1', beard: true }),
    facts: [
      { label: 'Height', value: '196 cm', source: 'https://www.basketball-reference.com/players/b/bookede01.html' },
      { label: 'Points in one game', value: '70, at age 20', source: 'https://en.wikipedia.org/wiki/Devin_Booker' },
      { label: 'Three-point contest', value: 'won 2018 with 28 points', source: 'https://en.wikipedia.org/wiki/Devin_Booker' },
      { label: 'Phoenix Suns', value: 'all-time leading scorer', source: 'https://en.wikipedia.org/wiki/Devin_Booker' },
    ],
  },
  {
    id: 'bird', name: 'Larry Bird', short: 'Larry', number: '33', hand: 'right', heightCm: 206, teaches: ['Shooting'], skills: ['shot'],
    known: 'Three contests, three wins',
    basis: 'Rebuilt from public descriptions: ball far back beside the head, hip turned to the basket. The angles are estimates.',
    learn: ['Turn your hip, elbow and shoulder toward the hoop.', 'A small jump is enough when your arm does it right.', 'Finish with your hand high.'],
    look: kit('#0b6b3a', '#0b6b3a', '#f3f1ea', '#e0b394', { number: '33', hair: '#b48a4c' }),
    facts: [
      { label: 'Height', value: '206 cm', source: 'https://www.basketball-reference.com/players/b/birdla01.html' },
      { label: 'Three-point contest', value: 'won 1986, 1987 and 1988', source: 'https://en.wikipedia.org/wiki/Larry_Bird' },
      { label: '50–40–90 seasons', value: '1987 and 1988', source: 'https://en.wikipedia.org/wiki/Larry_Bird' },
      { label: 'Career free-throw share', value: '88.6%', source: 'https://en.wikipedia.org/wiki/Larry_Bird' },
    ],
  },
  {
    id: 'caitlin', name: 'Caitlin Clark', short: 'Caitlin', number: '22', hand: 'right', heightCm: 183, teaches: ['Shooting'], skills: ['shot'],
    known: 'Logo threes, and more college points than anyone',
    basis: 'Rebuilt from public descriptions: steady at the top of the jump, very long range. The angles are estimates.',
    learn: ['Bend your knees well, the power comes from your legs.', 'Be calm at the top of your jump.', 'Step back only as far as your form stays good.'],
    look: kit('#12284b', '#12284b', '#f2b632', '#e0b394', { number: '22', hair: '#4a2e20' }),
    facts: [
      { label: 'Height', value: '183 cm', source: 'https://www.basketball-reference.com/wnba/players/c/clarkca02w.html' },
      { label: 'College points', value: '3,951, a Division I record', source: 'https://en.wikipedia.org/wiki/Caitlin_Clark' },
      { label: 'College threes', value: '548, a Division I record', source: 'https://en.wikipedia.org/wiki/Caitlin_Clark' },
      { label: 'Rookie season threes', value: '122, most in the league', source: 'https://en.wikipedia.org/wiki/Caitlin_Clark' },
    ],
  },
  {
    id: 'sabrina', name: 'Sabrina Ionescu', short: 'Sabrina', number: '20', hand: 'right', heightCm: 180, teaches: ['Shooting'], skills: ['shot'],
    known: '37 points in one three-point round',
    basis: 'Rebuilt from public descriptions: a quick start as soon as there is room. The angles are estimates.',
    learn: ['Have your feet ready before the ball comes.', 'Start your shot as soon as you catch it.', 'Same dip, same finish, every time.'],
    look: kit('#4f9e8f', '#1c1d21', '#1c1d21', '#d9ab8a', { number: '20', hair: '#241a17' }),
    facts: [
      { label: 'Height', value: '180 cm', source: 'https://www.basketball-reference.com/wnba/players/i/ionessa01w.html' },
      { label: 'Three-point contest', value: 'won 2023 and 2025', source: 'https://en.wikipedia.org/wiki/Sabrina_Ionescu' },
      { label: 'Best contest round', value: '37 points', source: 'https://en.wikipedia.org/wiki/Sabrina_Ionescu' },
      { label: 'Shots in that round', value: 'made 25 of final 27', source: 'https://en.wikipedia.org/wiki/Sabrina_Ionescu' },
    ],
  },
  {
    id: 'kyrie', name: 'Kyrie Irving', short: 'Kyrie', number: '11', hand: 'right', heightCm: 188, teaches: ['Handles'], skills: ['crossover', 'betweenlegs', 'behindback'],
    known: 'Holds the ball a moment longer, then it is gone',
    basis: 'The move is described in public. How his body moves here is the app\'s own drill at his height, not measured from him.',
    learn: ['Hold the ball on your side for a tiny moment.', 'Then push it across, low and fast.', 'Look ahead, not at the ball.'],
    look: kit('#1d4fa8', '#1d4fa8', '#c9ced6', '#a8754f', { number: '11', beard: true }),
    facts: [
      { label: 'Height', value: '188 cm', source: 'https://www.basketball-reference.com/players/i/irvinky01.html' },
      { label: '50–40–90 season', value: '2020–21', source: 'https://en.wikipedia.org/wiki/Kyrie_Irving' },
      { label: 'Three-point contest', value: 'won 2013', source: 'https://en.wikipedia.org/wiki/Kyrie_Irving' },
      { label: 'NBA champion', value: '2016', source: 'https://en.wikipedia.org/wiki/Kyrie_Irving' },
    ],
  },
  {
    id: 'iverson', name: 'Allen Iverson', short: 'AI', number: '3', hand: 'right', heightCm: 183, teaches: ['Handles'], skills: ['crossover', 'pound'],
    known: 'The crossover that everybody copied',
    basis: 'The move is described in public. How his body moves here is the app\'s own drill at his height, not measured from him.',
    learn: ['Take one hard step the other way first.', 'Cross the ball low, below your knees.', 'Go right after it.'],
    look: kit('#f3f1ea', '#f3f1ea', '#c8102e', '#8a5a3e', { number: '3', accent: '#c8102e' }),
    facts: [
      { label: 'Height', value: '183 cm', source: 'https://www.basketball-reference.com/players/i/iversal01.html' },
      { label: 'Scoring titles', value: 'four', source: 'https://en.wikipedia.org/wiki/Allen_Iverson' },
      { label: 'Shortest MVP', value: '6 feet tall', source: 'https://en.wikipedia.org/wiki/Allen_Iverson' },
      { label: 'Steals leader', value: '2001, 2002 and 2003', source: 'https://en.wikipedia.org/wiki/Allen_Iverson' },
    ],
  },
  {
    id: 'harden', name: 'James Harden', short: 'Harden', number: '13', hand: 'left', heightCm: 193, teaches: ['Handles'], skills: ['betweenlegs', 'crossover'],
    known: 'Left-handed, and always between the legs',
    basis: 'The move is described in public. How his body moves here is the app\'s own drill at his height, not measured from him.',
    learn: ['Step forward with one foot to make room.', 'Push the ball hard through the middle.', 'Catch it low with your other hand.'],
    look: kit('#b3121d', '#b3121d', '#f3f1ea', '#7d5038', { number: '13', beard: true, hair: '#0e0a08' }),
    facts: [
      { label: 'Height', value: '193 cm', source: 'https://www.nba.com/player/201935/james-harden' },
      { label: 'Scoring titles', value: '2018, 2019 and 2020', source: 'https://en.wikipedia.org/wiki/James_Harden' },
      { label: 'Assists leader', value: '2017 and 2023', source: 'https://en.wikipedia.org/wiki/James_Harden' },
      { label: 'Best known moves', value: 'Euro step and step-back jumper', source: 'https://en.wikipedia.org/wiki/James_Harden' },
    ],
  },
  {
    id: 'cp3', name: 'Chris Paul', short: 'CP3', number: '3', hand: 'right', heightCm: 183, teaches: ['Handles'], skills: ['inandout', 'pound'],
    known: 'Always in control, never in a hurry',
    basis: 'The move is described in public. How his body moves here is the app\'s own drill at his height, not measured from him.',
    learn: ['Pretend to cross over: hand to the inside.', 'Turn your wrist and bring it back out.', 'Your eyes sell the trick.'],
    look: kit('#0c2340', '#0c2340', '#c8a45a', '#7a4e36', { number: '3', beard: true }),
    facts: [
      { label: 'Height', value: '183 cm', source: 'https://www.basketball-reference.com/players/p/paulch01.html' },
      { label: 'Career assists', value: '12,552', source: 'https://en.wikipedia.org/wiki/Chris_Paul' },
      { label: 'Assists leader', value: 'five seasons', source: 'https://en.wikipedia.org/wiki/Chris_Paul' },
      { label: 'Steals leader', value: 'six seasons, a record', source: 'https://en.wikipedia.org/wiki/Chris_Paul' },
    ],
  },
  {
    id: 'crawford', name: 'Jamal Crawford', short: 'Jamal', number: '11', hand: 'right', heightCm: 196, teaches: ['Handles'], skills: ['behindback', 'crossover'],
    known: 'Behind the back and back again',
    basis: 'The move is described in public. How his body moves here is the app\'s own drill at his height, not measured from him.',
    learn: ['Pull the ball round your back with a long arm.', 'Let it bounce beside your other foot.', 'Stay low, so you can go at once.'],
    look: kit('#c8102e', '#c8102e', '#1d428a', '#9a6a4b', { number: '11' }),
    facts: [
      { label: 'Height', value: '196 cm', source: 'https://www.basketball-reference.com/players/c/crawfja01.html' },
      { label: 'Sixth Man award', value: '2010, 2014 and 2016', source: 'https://en.wikipedia.org/wiki/Jamal_Crawford' },
      { label: '50-point games', value: 'with four different teams', source: 'https://en.wikipedia.org/wiki/Jamal_Crawford' },
      { label: 'Nickname', value: 'J-Crossover', source: 'https://en.wikipedia.org/wiki/Jamal_Crawford' },
    ],
  },
  {
    id: 'jordan', name: 'Michael Jordan', short: 'MJ', number: '23', hand: 'right', heightCm: 198, teaches: ['Jumps'], skills: ['highjump'],
    known: 'Won a dunk contest from the free-throw line',
    basis: 'No measured jump of his was found. The height you see is an estimate.',
    learn: ['Swing both arms up as hard as you can.', 'Push until your toes leave the floor last.', 'Land soft on both feet.'],
    look: kit('#ba0c2f', '#ba0c2f', '#17181b', '#5f3a26', { number: '23', hairStyle: 'shaved', shoe: '#ba0c2f', sole: '#f1efe9' }),
    facts: [
      { label: 'Height', value: '198 cm', source: 'https://www.basketball-reference.com/players/j/jordami01.html' },
      { label: 'Dunk contest', value: 'won 1987 and 1988', source: 'https://en.wikipedia.org/wiki/Michael_Jordan' },
      { label: 'Winning dunk', value: 'from the free-throw line', source: 'https://en.wikipedia.org/wiki/Slam_Dunk_Contest' },
      { label: 'Scoring titles', value: '10, a record', source: 'https://en.wikipedia.org/wiki/Michael_Jordan' },
    ],
  },
  {
    id: 'lavine', name: 'Zach LaVine', short: 'Zach', number: '8', hand: 'right', heightCm: 196, teaches: ['Jumps'], skills: ['highjump'],
    known: '105 cm straight up, measured',
    basis: 'The height is the published 41.5 inches (105 cm) from the draft combine. The movement is the app\'s own jump at that height.',
    learn: ['Bend quickly, then explode.', 'Arms back first, then up with you.', 'Stretch your ankles at the end.'],
    look: kit('#0c2340', '#0c2340', '#78be20', '#a8754f', { number: '8', beard: true }),
    facts: [
      { label: 'Height', value: '196 cm', source: 'https://www.basketball-reference.com/players/l/lavinza01.html' },
      { label: 'Dunk contest', value: 'won 2015 and 2016', source: 'https://en.wikipedia.org/wiki/Zach_LaVine' },
      { label: 'Combine vertical jump', value: '41.5 inches (105 cm)', source: 'https://www.si.com/nba/2014/06/04/zach-lavine-46-inch-vertical-jump-nba-draft-workout-photo' },
      { label: 'Lakers workout jump', value: '46 inches (117 cm)', source: 'https://www.si.com/nba/2014/06/04/zach-lavine-46-inch-vertical-jump-nba-draft-workout-photo' },
    ],
  },
  {
    id: 'ja', name: 'Ja Morant', short: 'Ja', number: '12', hand: 'right', heightCm: 188, teaches: ['Jumps'], skills: ['highjump'],
    known: 'Floats over people twice his size',
    basis: 'The height is 44 inches (112 cm) as reported by NBA.com, not an official measurement. The movement is the app\'s own jump at that height.',
    learn: ['Arms, legs and toes push at the same moment.', 'Jump as if the floor were hot.', 'Bend your knees when you land.'],
    look: kit('#5d76a9', '#5d76a9', '#f5b112', '#6b4430', { number: '12', beard: true }),
    facts: [
      { label: 'Height', value: '188 cm', source: 'https://www.basketball-reference.com/players/m/moranja01.html' },
      { label: 'Rookie of the Year', value: '2020', source: 'https://en.wikipedia.org/wiki/Ja_Morant' },
      { label: 'Most Improved Player', value: '2022', source: 'https://en.wikipedia.org/wiki/Ja_Morant' },
      { label: 'Reported vertical jump', value: '44 inches (112 cm)', source: 'https://www.nba.com/article/2019/01/25/murray-state-ja-morant-diamond-rough' },
    ],
  },
  {
    id: 'keon', name: 'Keon Johnson', short: 'Keon', number: '45', hand: 'right', heightCm: 196, teaches: ['Jumps'], skills: ['highjump'],
    known: 'The highest jump in combine history: 122 cm',
    basis: 'The height is the published NBA combine record of 48 inches (122 cm). The movement is the app\'s own jump at that height.',
    learn: ['Dip fast. Slow dips waste your spring.', 'Throw your arms at the ceiling.', 'Practise a few big jumps, not many small ones.'],
    look: kit('#1c1d21', '#1c1d21', '#cebfad', '#6b4430', { number: '45' }),
    facts: [
      { label: 'Height', value: '196 cm', source: 'https://www.basketball-reference.com/players/j/johnske07.html' },
      { label: 'NBA combine record', value: '48-inch jump (122 cm)', source: 'https://www.nba.com/news/nba-draft-combine-highest-max-vertical-leaps' },
      { label: 'Old record', value: '45.5 inches, from 2001', source: 'https://www.nbcsports.com/nba/news/keon-johnson-sets-nba-draft-combine-record-with-48-inch-vertical-leap' },
    ],
  },
  {
    id: 'jones', name: 'Byron Jones', short: 'Byron', number: '31', hand: 'right', heightCm: 185, teaches: ['Jumps'], skills: ['broadjump', 'highjump'],
    known: '3.73 metres from a standing start',
    basis: 'The distance is the published NFL combine record of 12 ft 3 in (3.73 m), the height 44.5 inches (113 cm). The movement is the app\'s own jump at that size.',
    learn: ['Swing your arms far back, then forward.', 'Jump out and up, not just out.', 'Reach with your heels and bend when you land.'],
    look: kit('#0b2a5c', '#0b2a5c', '#aeb6bf', '#5f3a26', { number: '31' }),
    facts: [
      { label: 'Height', value: '185 cm', source: 'https://en.wikipedia.org/wiki/Byron_Jones_(American_football)' },
      { label: 'NFL combine record', value: '12 ft 3 in (3.73 m)', source: 'https://en.wikipedia.org/wiki/Byron_Jones_(American_football)' },
      { label: 'Old combine record', value: '11 ft 7 in (3.53 m)', source: 'https://en.wikipedia.org/wiki/Byron_Jones_(American_football)' },
      { label: 'Vertical jump', value: '44.5 inches (113 cm)', source: 'https://en.wikipedia.org/wiki/Byron_Jones_(American_football)' },
    ],
  },
];

export const playerOf = (id: string): Player | null => PLAYERS.find((p) => p.id === id) ?? null;
/** Everyone who shows this movement, best teacher first. */
export const playersFor = (skill: string): Player[] => PLAYERS.filter((p) => p.skills.includes(skill)).sort((a, b) => a.skills.indexOf(skill) - b.skills.indexOf(skill));
