import type { Exercise, Rule } from '../../src/contract';
import type { SkillId } from '../goal/skills';

/**
 * What studies found about the movements we teach. Every source was opened and read on 2026-12-27: the whole paper where it is free,
 * or else its abstract. The planner, the coach that talks and Astra get their advice from here, and may only name ids from this table.
 * There is no study of the dink itself that tested a way to learn it, so those entries come from other racket sports and say so.
 */
export interface Evidence {
  movement: Exercise[];
  /** What to do, short enough to say out loud. */
  say: string;
  /** Something to practise for it. */
  drill: string;
  /** For the screen, after "Why:". What the study saw, in one breath. */
  why: string;
  /** Who was studied. */
  who: string;
  /** What they found, with its size. */
  effect: string;
  /** strong: many studies agree. some: a few studies, or one good trial. weak: tiny, disputed, or from another sport. */
  sure: 'strong' | 'some' | 'weak';
  source: string;
  year: number;
  link: string;
  /** Which lessons it speaks for, and which broken rules. */
  skills: SkillId[];
  faults: Rule['metric'][];
  /** Not about a fault but about how to practise. no-difference: it speaks against a lesson, so it never stands behind one on the screen. */
  about?: 'practice' | 'feedback' | 'no-difference';
}

const JUMPS: Exercise[] = ['broadjump', 'highjump'], FLOOR: Exercise[] = ['squat', 'pushup'], ALL: Exercise[] = [...JUMPS, ...FLOOR, 'dink', 'punch'];

export const EVIDENCE = {
  'far-target': {
    movement: ['broadjump'], say: 'Look at a spot far ahead and jump towards it.', drill: 'Put a shoe far in front of you and jump towards it.',
    why: 'beginners jumped 17 cm further looking at a far spot',
    who: '30 men, new to the jump', effect: '217 cm looking at a cone 5 m ahead, 200 cm with no cue, 204 cm thinking of the knee', sure: 'some',
    source: 'Standing Long Jump Performance Is Enhanced When Using an External as Well as Holistic Focus of Attention: A Kinematic Study', year: 2024, link: 'https://www.mdpi.com/1424-8220/24/17/5602',
    skills: ['angle'], faults: ['takeoffAngle', 'distanceCm'],
  },
  'no-body-talk': {
    movement: ['broadjump'], say: 'Think about where you go, not about your knees.', drill: 'Do one jump thinking only of the far spot.',
    why: 'thinking about body parts made jumps shorter',
    who: '29 male students, not trained in the jump', effect: 'Thinking of toes, knees, hips or arms was worse than no cue at all; knees 192 cm, arms 199 cm', sure: 'some',
    source: 'The location of an internal focus of attention differentially affects motor performance', year: 2023, link: 'https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0294246',
    skills: [], faults: [],
  },
  'focus-doubt': {
    movement: ALL, say: 'Try the cue. Keep it only if it helps you.', drill: 'Do two tries with the cue and two without, and keep the better way.',
    why: 'on average, where you focus changes very little',
    who: 'All studies of outside and inside focus together', effect: 'After correcting for studies that were never published, the average gain is close to none (g 0.01)', sure: 'strong',
    source: 'Reporting bias, not external focus: A robust Bayesian meta-analysis and systematic review of the external focus of attention literature', year: 2024, link: 'https://doi.org/10.1037/bul0000451',
    skills: [], faults: [], about: 'feedback',
  },
  'arms-far': {
    movement: ['broadjump'], say: 'Swing both arms back, then throw them forward.', drill: 'Swing your arms back and forward three times, then jump on the third.',
    why: 'three men jumped 37 cm further with their arms',
    who: 'Three men', effect: '209 cm with the arms, 172 cm without', sure: 'weak',
    source: 'Role of arm motion in the standing long jump', year: 2002, link: 'https://doi.org/10.1016/s0021-9290(02)00239-7',
    skills: ['arms'], faults: ['armSwing'],
  },
  'arms-high': {
    movement: ['highjump'], say: 'Swing your arms up as your legs push.', drill: 'Swing your arms from behind you to overhead, and rise onto your toes with them.',
    why: 'children jumped about 15 % higher with their arms',
    who: '42 boys and girls of about 12', effect: 'About 15 to 17 % higher with an arm swing', sure: 'some',
    source: 'Influences of the Stretch-Shortening Cycle and Arm Swing on Vertical Jump Performance in Children and Adolescents', year: 2022, link: 'https://doi.org/10.1519/jsc.0000000000003647',
    skills: ['arms'], faults: ['armSwing'],
  },
  'dip-own': {
    movement: ['highjump'], say: 'Dip as deep as feels natural, not less.', drill: 'Dip and jump in one move, with no stop at the bottom.',
    why: 'a shallow dip cost 8 % of the height',
    who: 'Ten healthy men', effect: 'A shallow dip cost 8 % of the height. A deeper one than their own gave nothing extra here, but did help 29 trained men in a study from 2018', sure: 'weak',
    source: 'Effect of Countermovement Depth on the Neuromechanics of a Vertical Jump', year: 2024, link: 'https://doi.org/10.1155/2024/7113900',
    skills: ['dip'], faults: ['lowAngle'],
  },
  'flat-angle': {
    movement: ['broadjump'], say: 'Jump out more than up.', drill: 'Lean forward a little and jump over a line on the floor.',
    why: 'five men took off steeper than was best for them',
    who: 'Five active men', effect: 'The best take-off was 19 to 27 degrees. They chose 31 to 39 by themselves', sure: 'weak',
    source: 'Optimum take-off angle in the standing long jump', year: 2005, link: 'https://doi.org/10.1016/j.humov.2004.12.001',
    skills: ['angle'], faults: ['takeoffAngle'],
  },
  'land-soft': {
    movement: JUMPS, say: 'Land softly and let your knees bend.', drill: 'Make small jumps, land quietly and hold still.',
    why: 'simple landing tips made knees bend more',
    who: '974 adult athletes in 31 studies, most of them amateurs', effect: 'Simple instruction and feedback, with jump training, made knees bend more on landing (g 0.77)', sure: 'some',
    source: 'Training interventions to reduce the risk of injury to the lower extremity joints during landing movements in adult athletes: a systematic review and meta-analysis', year: 2023, link: 'https://bmjopensem.bmj.com/content/9/2/e001508',
    skills: ['landing'], faults: ['landAngle', 'impact'],
  },
  'far-jumps-train-far': {
    movement: ['broadjump'], say: 'Practise forward jumps, two days a week.', drill: 'Do three to five sets of five forward jumps.',
    why: 'untrained boys gained 21 cm in 8 weeks of forward jumps',
    who: '100 untrained boys of 13 and 14', effect: 'In 8 weeks 21 cm further with forward jumps, 12 cm with upward jumps, 3 cm without training', sure: 'some',
    source: 'Effect of vertical and horizontal plyometric training on physical fitness performance in 13-14-year-old untrained boys', year: 2026, link: 'https://doi.org/10.1186/s13102-026-01562-7',
    skills: ['angle', 'legs', 'arms'], faults: ['distanceCm'], about: 'practice',
  },
  'high-jumps-train-high': {
    movement: ['highjump'], say: 'Start with five sets of five jumps.', drill: 'Do five jumps, rest a minute, and do that five times.',
    why: 'eight inactive men jumped a quarter higher in 8 weeks',
    who: 'Eight inactive young men, and five who did not train', effect: 'About 25 % better in 8 weeks, three days a week, with a minute of rest between sets', sure: 'weak',
    source: 'Low-Volume Squat Jump Training Improves Functional Performance Independent of Myofibre Changes in Inactive Young Male Individuals', year: 2022, link: 'https://www.mdpi.com/2227-9032/10/7/1217',
    skills: ['legs', 'dip'], faults: ['heightCm'], about: 'practice',
  },
  'fewer-jumps': {
    movement: JUMPS, say: 'More jumps are not better. Stop while they are good.', drill: 'End the set as soon as a jump gets clearly shorter.',
    why: 'about 50 jumps a session did as much as 100',
    who: '31 young male basketball players', effect: 'About 49 jumps a session worked as well as 99, over 6 weeks', sure: 'some',
    source: 'Effects of Plyometric Training Volume on Physical Performance in Youth Basketball Players', year: 2024, link: 'https://doi.org/10.1519/jsc.0000000000004779',
    skills: [], faults: [], about: 'practice',
  },
  'one-day-counts': {
    movement: JUMPS, say: 'One good jump day a week already helps.', drill: 'Pick one fixed day a week for your jumps.',
    why: 'one day a week did as much as two',
    who: '24 male soccer players of about 19', effect: 'One day a week gained as much as two in 7 weeks, with the same number of jumps', sure: 'some',
    source: 'Evaluating the Effects of Consecutive Phases of Plyometric Jump Training on Athletic Performance in Male Soccer Players', year: 2024, link: 'https://doi.org/10.1519/jsc.0000000000004756',
    skills: [], faults: [], about: 'practice',
  },
  'squat-deep': {
    movement: ['squat'], say: 'Go as low as you can control.', drill: 'Sit down to a low chair, touch it, and stand up.',
    why: 'the full movement built more strength',
    who: '16 studies of strength training', effect: 'The full movement built more strength than part of it (effect 0.56)', sure: 'strong',
    source: 'Effects of range of motion on resistance training adaptations: A systematic review and meta-analysis', year: 2021, link: 'https://doi.org/10.1111/sms.14006',
    skills: ['squatDeep'], faults: ['lowAngle'],
  },
  'squat-no-weight': {
    movement: ['squat'], say: 'Your own weight is enough to begin. Two days a week.', drill: 'When a squat gets easy, move to a harder kind.',
    why: 'squats without weights made legs stronger in 6 weeks',
    who: '13 inactive young women', effect: 'In 6 weeks, twice a week, squats without a bar made legs as much stronger as squats with one', sure: 'weak',
    source: 'Effects of progressive body-weight versus barbell back squat training on strength, hypertrophy and body fat among sedentary young women', year: 2023, link: 'https://doi.org/10.1038/s41598-023-40319-x',
    skills: ['squatDeep'], faults: [], about: 'practice',
  },
  'push-deep': {
    movement: ['pushup'], say: 'Lower your chest all the way, then push the floor away.', drill: 'Put your hands on a table edge and go all the way down.',
    why: 'the full movement built more strength',
    who: '16 studies of strength training, not only push-ups', effect: 'The full movement built more strength than part of it (effect 0.56)', sure: 'some',
    source: 'Effects of range of motion on resistance training adaptations: A systematic review and meta-analysis', year: 2021, link: 'https://doi.org/10.1111/sms.14006',
    skills: ['pushDeep'], faults: ['lowAngle'],
  },
  'push-steps': {
    movement: ['pushup'], say: 'Start with an easier push-up and move up a step.', drill: 'Hands on a table, then on a chair, then on the floor.',
    why: 'harder and harder push-ups built strength in 4 weeks',
    who: '23 moderately trained men', effect: 'In 4 weeks, three days a week, harder and harder push-ups built strength like the bench press, and push-ups improved more', sure: 'some',
    source: 'Effect of Progressive Calisthenic Push-up Training on Muscle Strength and Thickness', year: 2018, link: 'https://doi.org/10.1519/jsc.0000000000002345',
    skills: ['pushDeep'], faults: [], about: 'practice',
  },
  'tempo-free': {
    movement: FLOOR, say: 'Slow or fast, both build muscle. Keep control.', drill: 'Do the set at the speed you can keep the same.',
    why: 'slow and fast built about the same muscle',
    who: 'Healthy adults in 14 studies', effect: 'Slow and fast repetitions built about the same muscle (difference 0.09)', sure: 'strong',
    source: 'How Slow Should You Go? A Systematic Review With Meta-Analysis of the Effect of Resistance Training Repetition Tempo', year: 2025, link: 'https://doi.org/10.1519/jsc.0000000000005302',
    skills: ['squatSlow', 'squatSmooth', 'pushSlow', 'pushSmooth'], faults: ['downMs', 'upMs'], about: 'no-difference',
  },
  'little-is-enough': {
    movement: FLOOR, say: 'One or two sets, once a week, is a real start.', drill: 'Pick one day and do two sets.',
    why: 'one short session a week made beginners stronger',
    who: 'Beginners and inactive people, in a review', effect: 'One session a week with fewer than three sets gave strength in the first 12 weeks', sure: 'some',
    source: 'Minimalist Training: Is Lower Dosage or Intensity Resistance Training Effective to Improve Physical Fitness? A Narrative Review', year: 2024, link: 'https://doi.org/10.1007/s40279-023-01949-3',
    skills: [], faults: [], about: 'practice',
  },
  'more-sets-later': {
    movement: FLOOR, say: 'Later, do more sets on two or three days.', drill: 'Add one set when the last one feels easy.',
    why: 'more sets on more days built more strength',
    who: '5097 healthy adults in 178 studies', effect: 'Every kind of strength training beat none. Heavier, more sets and three days a week ranked first', sure: 'strong',
    source: 'Resistance training prescription for muscle strength and hypertrophy in healthy adults: a systematic review and Bayesian network meta-analysis', year: 2023, link: 'https://doi.org/10.1136/bjsports-2023-106807',
    skills: [], faults: [], about: 'practice',
  },
  'dink-target': {
    movement: ['dink'], say: 'Look at the spot where the ball should land.', drill: 'Put a towel just over the net and drop the ball on it.',
    why: 'racket beginners hit better thinking of the target',
    who: '452 players in 9 studies of other racket sports, most of them beginners', effect: 'Thinking of the ball or the target was usually more accurate than thinking of the arm. The studies are not of high quality, and none is about the dink', sure: 'weak',
    source: 'Attentional focus strategies in racket sports: A systematic review', year: 2024, link: 'https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0285239',
    skills: [], faults: [],
  },
  'dink-smooth': {
    movement: ['dink'], say: 'Feel one smooth, easy push.', drill: 'Play soft shots and think only of how smooth they feel.',
    why: 'table tennis beginners did best thinking of smoothness',
    who: '80 students with little skill, table tennis', effect: 'Those who thought of a smooth, flowing stroke improved the most, also some time later', sure: 'weak',
    source: 'Is holistic focus of attention equally effective to external focus in performing accuracy table tennis forehand stroke in low-skilled players?', year: 2025, link: 'https://doi.org/10.1186/s13102-025-01133-2',
    skills: [], faults: [],
  },
  'mix-it-up': {
    movement: ['dink', 'punch'], say: 'Once it works, mix your shots.', drill: 'Change where you aim after every try.',
    why: 'mixed practice is remembered a little better',
    who: '54 studies of all kinds of skills', effect: 'Mixed practice was remembered better in the lab, but almost no better in real sport', sure: 'weak',
    source: 'High contextual interference improves retention in motor learning: systematic review and meta-analysis', year: 2024, link: 'https://doi.org/10.1038/s41598-024-65753-3',
    skills: [], faults: [], about: 'practice',
  },
  'jab-target': {
    movement: ['punch'], say: 'Punch through the target, fast and hard.', drill: 'Pick a spot on the wall far away and punch towards it.',
    why: 'boxers hit 5 % harder thinking of the target',
    who: '15 trained boxers and kickboxers', effect: 'Thinking of the target made punches 4 % faster and 5 % harder than thinking of the arm', sure: 'some',
    source: 'The effects of attentional focus instructions on punching velocity and impact forces among trained combat athletes', year: 2017, link: 'https://ro.ecu.edu.au/ecuworkspost2013/2723',
    skills: [], faults: ['handSpeed'],
  },
  'jab-number': {
    movement: ['punch'], say: 'Beat the number of your last punch.', drill: 'Do a few jabs and try to beat the last one each time.',
    why: 'hearing a number helped the jab a little',
    who: '8 beginners and 8 experts', effect: 'Hearing how hard each jab was may help a little (d 0.29 to 0.41)', sure: 'weak',
    source: 'The Effects of Biofeedback on Performance and Technique of the Boxing Jab', year: 2021, link: 'https://doi.org/10.1177/00315125211013251',
    skills: [], faults: ['handSpeed'], about: 'feedback',
  },
  'show-the-number': {
    movement: [...JUMPS, ...FLOOR], say: 'See your number after every try, then beat it.', drill: 'Look at your last result before the next try.',
    why: 'a number after every try made people faster',
    who: '20 studies, those over weeks mostly on trained athletes', effect: 'Feedback after every repetition gave the fastest ones, about 8 % faster. Better jumps after weeks are likely but not proven', sure: 'some',
    source: 'The Effect of Feedback on Resistance Training Performance and Adaptations: A Systematic Review and Meta-analysis', year: 2023, link: 'https://doi.org/10.1007/s40279-023-01877-2',
    skills: [], faults: [], about: 'feedback',
  },
  'ask-for-it': {
    movement: ALL, say: 'Ask for a tip when you want one.', drill: 'Try three on your own, then ask what to change.',
    why: 'people who asked for tips remembered more',
    who: '1147 people in 29 studies', effect: 'People who chose when to get feedback remembered more later (0.63 to 0.70), but missing studies may make that look too big', sure: 'some',
    source: 'Self-Controlled Feedback and Behavioral Outcomes in Motor Skill Learning: A Meta-Analysis', year: 2025, link: 'https://www.mdpi.com/2076-328X/15/9/1291',
    skills: [], faults: [], about: 'feedback',
  },
  'feet-forward': {
    movement: ['broadjump'], say: 'Reach both feet out in front as you land.', drill: 'Jump at half power and put your feet down far in front of you.',
    why: 'the longer jumps landed with the feet 12 cm further ahead',
    who: '15 trained boys of about 15', effect: 'Holding weights they jumped 223 cm, without 206 cm. The feet landed 36 cm ahead of the body, not 24 cm. Nobody tested this as a cue', sure: 'weak',
    source: 'Acute Effects of Handheld Loading on Standing Broad Jump in Youth Athletes', year: 2021, link: 'https://www.mdpi.com/1660-4601/18/9/5046',
    skills: [], faults: [],
  },
  'number-every-jump': {
    movement: JUMPS, say: 'Look at your number after every jump.', drill: 'Jump, look at the number, and try to beat it.',
    why: 'a number after every jump gave the biggest gain',
    who: '34 people, jumping down from a box and up again', effect: 'Jump height grew 14 % with the number after every jump, 10 % after half of them, 6 % with none', sure: 'some',
    source: 'Jump performance and augmented feedback: immediate benefits and long-term training effects', year: 2014, link: 'https://doi.org/10.1016/j.humov.2014.04.007',
    skills: [], faults: [], about: 'feedback',
  },
  'warm-up-first': {
    movement: ['broadjump'], say: 'Do a few practice jumps before one counts.', drill: 'Do three easy jumps first, each a bit further.',
    why: 'adults jumped 12 cm further on the second test',
    who: '410 adults', effect: 'They jumped 12 cm further on the second test, only from getting used to it. Before a learning period a change under 29 cm can be chance', sure: 'some',
    source: 'Criterion-related validity and reliability of the standing long jump test in adults: The Adult-Fit project', year: 2024, link: 'https://doi.org/10.1002/ejsc.12182',
    skills: [], faults: [], about: 'practice',
  },
  'weeks-not-days': {
    movement: ['broadjump'], say: 'Give it weeks, not days.', drill: 'Come back on two days every week.',
    why: 'four sessions were too few to jump further',
    who: '27 people', effect: 'After four sessions they took off faster but did not jump measurably further', sure: 'some',
    source: 'The Effects of Differential Learning on the Standing Broad Jump', year: 2024, link: 'https://doi.org/10.1177/00315125231218465',
    skills: [], faults: [], about: 'practice',
  },
} as const satisfies Record<string, Evidence>;

export type EvidenceId = keyof typeof EVIDENCE;
export const EVIDENCE_IDS = Object.keys(EVIDENCE) as EvidenceId[];
export const isEvidence = (id: string): id is EvidenceId => Object.hasOwn(EVIDENCE, id);
export const evidenceOf = (id: EvidenceId): Evidence => EVIDENCE[id];
