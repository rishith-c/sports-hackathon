import { useContext, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path as Line } from 'react-native-svg';
import { useReduceMotion } from './access';
import { Mascot, pictureOf, SkillIcon } from './art';
import { AnswerCard, Button, Card, Chunk, MadeUp, ProgressBar, Sheet } from './kit';
import { Bolt, Finish, Flame, Star } from './marks';
import { Icon, Still, Swap, T } from './parts';
import { doneIn, pathView } from './logic';
import { smooth } from './paths';
import type { GoalPath, LessonStatus, PathLesson, Progress } from './props';
import { color, hue, motion, picture, size, space } from './theme';
import { countWords, placeWords, plural } from './words';

export interface PathProps {
  path: GoalPath;
  progress: Progress;
  now: Date;
  practice: boolean;
  onStart(lesson: PathLesson): void;
  /** All goals, for the list behind the title. */
  paths: GoalPath[];
  onOpen(id: string): void;
  onNew(): void;
  onYou(): void;
}

/** Where a step sits: a slow swing from side to side, five steps to a full turn. */
const spot = (i: number, width: number) => ({ x: width / 2 + Math.sin((i * 2 * Math.PI) / 5) * size.swing, y: size.pitch * (i + 0.5) });

/** Home. The lessons of one goal wind down a running track to its finish line. */
export function PathScreen({ path, paths, progress, now, practice, onStart, onOpen, onNew, onYou }: PathProps) {
  const safe = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { lessons } = path;
  const [picked, setPicked] = useState<string | null>(null);
  const [goals, setGoals] = useState(false);
  const { steps, next, shown, done, streak, today } = pathView(path, progress, now, picked);
  const wide = width - safe.left - safe.right;

  /** The plan in a few sentences stands above the first step, always. */
  const [intro, setIntro] = useState(0);
  // The open lesson is in view when the path opens.
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const at = Math.max(0, lessons.findIndex((l) => l.id === next?.id));
  useEffect(() => { if (at > 1) list.current?.scrollTo({ y: spot(at, wide).y + intro - size.pitch, animated: false }); }, [path.id, at, intro]);

  const points = lessons.map((_, i) => { const p = spot(i, wide); return { x: p.x, y: p.y + intro }; });
  const last = points[points.length - 1]!;
  const lane = [...points, { x: wide / 2, y: last.y + size.pitch }];
  const tall = last.y + size.pitch + size.pitch;
  const all = smooth([{ x: wide / 2, y: intro - space.x24 }, ...lane]);
  const run = all.split('C');
  const walked = [run[0], ...run.slice(1, next ? at + 2 : undefined)].join('C');

  return (
    <View style={styles.page}>
      <View style={[styles.head, { paddingTop: safe.top + space.x8, paddingLeft: Math.max(safe.left, size.margin), paddingRight: Math.max(safe.right, size.margin) }]}>
        <View style={styles.top}>
          <View accessible accessibilityLabel={`${plural(streak.days, 'day')} in a row${streak.doneToday ? '' : '. Train today to keep it'}`} style={styles.stat}>
            <Flame lit={streak.doneToday} /><T kind="lead" style={{ color: streak.doneToday ? hue.red.fill : color.soft }}>{streak.days}</T>
          </View>
          <View accessible accessibilityLabel={`${progress.xp} XP in all`} style={styles.stat}>
            <Bolt /><T kind="lead" style={{ color: hue.gold.text }}>{progress.xp}</T>
          </View>
          <View style={styles.grow}>
            <ProgressBar value={today.xp / today.goal} tone="gold" label={`${today.xp} of ${today.goal} XP today`} />
            <T kind="small" tone="soft" numberOfLines={1} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {today.reached ? 'Today’s goal is done' : `${today.xp} of ${today.goal} XP today`}
            </T>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="You" accessibilityHint="Your streak, best jumps and settings" onPress={onYou} hitSlop={space.x4} style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}>
            <Mascot pose="idle" size={size.avatar - space.x8} moves={false} />
          </Pressable>
        </View>
        <Chunk fill={hue.court.fill} edge={hue.court.edge} onPress={() => setGoals(true)} label={`${path.title}. ${done} of ${plural(lessons.length, 'lesson')} done`} hint="Shows all your goals" face={styles.goal}>
          <View style={styles.grow}>
            <T kind="lead" tone="onCourt" numberOfLines={2}>{path.title}</T>
            <T kind="small" tone="onCourtSoft">{`${done} of ${plural(lessons.length, 'lesson')} done`}</T>
          </View>
          <Icon name="chevron.up.chevron.down" tint={color.onCourt} at={size.iconSmall} />
        </Chunk>
        {practice && <MadeUp />}
      </View>

      <ScrollView ref={list} style={styles.grow} contentContainerStyle={{ height: tall }} showsVerticalScrollIndicator={false}>
        <Svg width={wide} height={tall} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Line d={all} stroke={color.line} strokeWidth={size.track} strokeLinecap="round" fill="none" />
          <Line d={all} stroke={color.panel} strokeWidth={size.track - size.trackLine * 2} strokeLinecap="round" fill="none" />
          <Line d={walked} stroke={hue.green.line} strokeWidth={size.track} strokeLinecap="round" fill="none" />
          <Line d={walked} stroke={hue.green.wash} strokeWidth={size.track - size.trackLine * 2} strokeLinecap="round" fill="none" />
        </Svg>
        <View style={styles.intro} onLayout={(e) => setIntro(e.nativeEvent.layout.height)}>
          <Card tone="court" face={styles.introWords}>
            <T kind="small">{path.why}</T>
            <T kind="small" tone="soft">{path.source === 'saved' ? path.note ?? 'A ready-made path.' : 'Written for you by Apple’s AI, on this phone.'}</T>
          </Card>
        </View>
        {steps.map((s, i) => <Step key={s.lesson.id} {...s} {...points[i]!} n={i + 1} width={wide} now={s.lesson === next} picked={s === shown} onPress={() => setPicked(s.lesson.id)} />)}
        <View style={[styles.finish, { top: last.y + size.pitch - space.x12 }]}>
          <Finish width={size.step} cell={space.x12} />
          <T kind="strong" tone="soft" style={styles.center}>{path.goal}</T>
        </View>
      </ScrollView>

      <View style={[styles.foot, { paddingBottom: Math.max(safe.bottom, space.x16) + space.x4, paddingLeft: Math.max(safe.left, size.margin), paddingRight: Math.max(safe.right, size.margin) }]}>
        <Swap id={shown.lesson.id}><About lesson={shown.lesson} status={shown.status} best={shown.stars} first={next?.title ?? null} onStart={() => onStart(shown.lesson)} /></Swap>
      </View>

      <Sheet open={goals} title="Your goals" onClose={() => setGoals(false)}>
        {paths.map((p) => {
          return <AnswerCard key={p.id} title={p.title} detail={`${doneIn(p, progress)} of ${plural(p.lessons.length, 'lesson')} done${p.source === 'saved' ? ', a ready-made path' : ''}`} picked={p.id === path.id} onPress={() => { setGoals(false); onOpen(p.id); }} />;
        })}
        <Button title="Add a goal" icon="plus" onPress={() => { setGoals(false); onNew(); }} />
      </Sheet>
    </View>
  );
}

/** What the picked step teaches, and the one button that starts it. */
function About({ lesson, status, best, first, onStart }: { lesson: PathLesson; status: LessonStatus; best: number; first: string | null; onStart: () => void }) {
  const facts = [countWords(lesson.spec), placeWords[lesson.place].short, status === 'done' ? `${plural(best, 'star')} so far` : `up to ${lesson.xp} XP`];
  return (
    <View style={styles.about}>
      <View>
        <T kind="heading">{lesson.title}</T>
        <T tone="soft">{status === 'locked' ? `Opens after ${first ? `“${first}”` : 'the one before it'}.` : `${lesson.teaches}. ${facts[0]}, ${facts[1]}, ${facts[2]}.`}</T>
      </View>
      <Button title={status === 'locked' ? 'Not open yet' : status === 'done' ? 'Go again' : 'Start lesson'} plain={status === 'done'} tone={status === 'done' ? 'court' : 'red'} disabled={status === 'locked'} onPress={onStart} />
    </View>
  );
}

function Step({ lesson, n, x, y, width, status, stars, now, picked, onPress }: {
  lesson: PathLesson; n: number; x: number; y: number; width: number; status: LessonStatus; stars: number; now: boolean; picked: boolean; onPress: () => void;
}) {
  const drawn = pictureOf(lesson.skill);
  const still = useContext(Still);
  const calm = useReduceMotion();
  const wide = now ? size.stepNow : size.step;
  const hop = useSharedValue(0);
  useEffect(() => {
    hop.value = 0;
    if (!now || still || calm) return;
    hop.value = withRepeat(withDelay(motion.hop.rest, withSequence(withTiming(motion.hop.up, motion.hop.rise), withTiming(0, motion.hop.fall), withTiming(motion.hop.up / 3, motion.press), withTiming(0, motion.press))), -1);
  }, [now, still, calm]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: hop.value }] }));

  const h = status === 'locked' ? { fill: color.locked, edge: color.lockedEdge } : now ? hue.red : hue.green;
  const right = x > width / 2 + 1; // The step is right of the middle, so its name goes on the left.
  const gap = wide / 2 + space.x16;
  const room = right ? { left: size.margin, right: width - x + gap } : { left: x + gap, right: size.margin };
  const said = status === 'locked' ? 'Not open yet' : now ? 'Next lesson' : `Done, ${plural(stars, 'star')}`;
  return (
    <>
      <View pointerEvents="none" style={[styles.beside, { top: y - size.pitch / 2, height: size.pitch }, room, right && styles.toRight]}>
        {now ? <Mascot pose="point" size={picture.next} flip={!right} /> : <T kind="strong" tone={status === 'locked' ? 'soft' : 'ink'} style={right && styles.wordsRight} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">{lesson.title}</T>}
      </View>
      <Animated.View style={[styles.step, { left: x - wide / 2, top: y - wide / 2, width: wide }, moved]}>
        {picked && <View pointerEvents="none" style={[styles.ring, { borderColor: status === 'locked' ? color.lockedEdge : now ? hue.red.line : hue.green.line }]} />}
        <Chunk fill={h.fill} edge={h.edge} height={size.stepEdge} radius={size.round} selected={picked} onPress={onPress} label={`Lesson ${n}, ${lesson.title}. ${said}`}
          face={[styles.round, { width: wide, height: wide }]}>
          {status === 'locked' ? <Icon name="lock.fill" tint={color.lockedIcon} at={size.icon + space.x4} weight="heavy" />
            : now ? <Icon name="play.fill" tint={color.onCourt} at={size.icon + space.x12} weight="heavy" />
              : drawn ? <SkillIcon skill={drawn} size={wide - space.x24} /> : <Icon name="checkmark" tint={color.onCourt} at={size.icon + space.x12} weight="heavy" />}
        </Chunk>
        {status === 'done' && (
          <View style={styles.stars} pointerEvents="none">
            {[1, 2, 3].map((i) => <View key={i} style={i === 2 && styles.starLow}><Star won={i <= stars} outline at={size.star + space.x4} /></View>)}
          </View>
        )}
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper },
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  head: { gap: space.x12, paddingBottom: space.x12, borderBottomWidth: size.line, borderColor: color.line, backgroundColor: color.paper, zIndex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.x16 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: space.x4 },
  avatar: { width: size.avatar, height: size.avatar, borderRadius: size.round, backgroundColor: color.panel, borderWidth: size.line, borderColor: color.line, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: color.line },
  goal: { flexDirection: 'row', alignItems: 'center', gap: space.x12, paddingHorizontal: space.x16, paddingVertical: space.x12 },
  intro: { paddingHorizontal: size.margin, paddingTop: space.x16, paddingBottom: space.x12 },
  introWords: { gap: space.x4, paddingVertical: space.x12 },
  step: { position: 'absolute', alignItems: 'center' },
  ring: { position: 'absolute', top: -space.x8, bottom: -space.x8, left: -space.x8, right: -space.x8, borderRadius: size.round, borderWidth: space.x4 },
  round: { alignItems: 'center', justifyContent: 'center' },
  stars: { position: 'absolute', bottom: -space.x8, flexDirection: 'row' },
  starLow: { transform: [{ translateY: space.x4 }] },
  beside: { position: 'absolute', justifyContent: 'center', alignItems: 'flex-start' },
  toRight: { alignItems: 'flex-end' },
  wordsRight: { textAlign: 'right' },
  finish: { position: 'absolute', left: size.margin, right: size.margin, alignItems: 'center', gap: space.x8 },
  foot: { paddingTop: space.x16, borderTopWidth: size.line, borderColor: color.line, backgroundColor: color.paper },
  about: { gap: space.x12 },
});
