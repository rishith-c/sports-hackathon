import { useContext, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import type { JumpClip } from '../../../web/src/contract';
import type { Earned } from '../../../web/src/learn';
import { Mascot } from './art';
import { Hops } from './Hops';
import { Button, Card, Page, ProgressBar } from './kit';
import { Bolt, Flame, Star } from './marks';
import { Enter, Pop, Still, T, useCount, useFeel } from './parts';
import type { Day } from './props';
import { color, hue, motion, picture, size, space } from './theme';
import { completeWords, markOf, weekOf } from './words';

export interface CompleteProps {
  title: string;
  earned: Earned;
  today: { xp: number; goal: number };
  /** The last seven days, today last. */
  days: Day[];
  jumps: JumpClip[];
  /** The best jump of this lesson, and how it compares with the best before it. */
  best: { jump: JumpClip; isNew: boolean; words: string | null } | null;
  /** Push-ups and squats have no jump to show: how many met every rule. */
  clean: { of: string; n: number } | null;
  /** The title of the lesson that just opened. */
  opened: string | null;
  practice: boolean;
  onDone(): void;
  onAgain(): void;
}

/** The end of a lesson: stars land, XP counts up, the streak grows, the next lesson opens. */
export function CompleteScreen({ title, earned, today, days, jumps, best, clean, opened, practice, onDone, onAgain }: CompleteProps) {
  const passed = earned.finished && earned.stars > 0;
  const still = useContext(Still);
  const stars = passed ? motion.done : motion.stagger * 4;
  const after = stars + motion.star * 3;
  const feel = useFeel();
  const xp = useCount(earned.xp, after, feel.xp);
  useEffect(() => {
    if (!passed || still) return;
    feel.lessonDone();
    if (!opened) return;
    const id = setTimeout(feel.unlock, after + motion.count + motion.done);
    return () => clearTimeout(id);
  }, []);
  const { said, more } = completeWords(title, earned, opened);
  return (
    <Page practice={practice} lanes="top" bottom={
      <View style={styles.actions}>
        <Button title={passed ? 'Continue' : 'Try again'} onPress={passed ? onDone : onAgain} />
        {!passed && <Button plain tone="court" title="Back to the path" onPress={onDone} />}
      </View>
    }>
      <View style={styles.all}>
        <View style={styles.party}>
          {earned.finished && earned.measured && (
            <View accessible accessibilityLabel={`${earned.stars} of 3 stars`} style={styles.stars}>
              {[1, 2, 3].map((i) => (
                <Pop key={i} drop after={stars + motion.star * (i - 1)} onLand={i <= earned.stars ? () => feel.star(i as 1 | 2 | 3) : undefined} style={i === 2 ? styles.starTop : styles.starSide}>
                  <Star won={i <= earned.stars} outline at={i === 2 ? size.starBig : size.starBig - space.x16} />
                </Pop>
              ))}
            </View>
          )}
          <Mascot pose={passed ? 'cheer' : earned.finished && earned.measured ? 'coach' : 'idle'} size={picture.complete} />
        </View>
        <View>
          <T kind="title" accessibilityRole="header" style={styles.center}>{said}</T>
          <T tone="soft" style={styles.center}>{more}</T>
        </View>

        {earned.finished && earned.measured && (
          <Enter after={after}>
            <Card>
              <View accessible accessibilityLabel={`${earned.xp} XP earned. ${today.xp} of ${today.goal} XP today`} style={styles.row}>
                <Bolt at={size.badge} />
                <T kind="heading" style={[styles.grow, { color: hue.gold.text, fontVariant: ['tabular-nums'] }]}>{`+${xp} XP`}</T>
                <T kind="small" tone="soft">{today.xp >= today.goal ? 'Today’s goal is done' : `${today.xp} of ${today.goal} today`}</T>
              </View>
              <ProgressBar value={today.xp / today.goal} from={(today.xp - earned.xp) / today.goal} after={after} tone="gold" label={`${today.xp} of ${today.goal} XP today`} />
            </Card>
          </Enter>
        )}

        {earned.finished && earned.measured && (
          <Enter after={after + motion.stagger * 2}>
            <Card>
              <View style={styles.row}>
                <Pop after={after + motion.count} onLand={earned.streakGrew ? feel.streak : undefined}><Flame at={size.badge} lit={earned.streak > 0} /></Pop>
                <T kind="heading" style={[styles.grow, { color: hue.red.text }]}>{earned.streak === 1 ? '1 day' : `${earned.streak} days in a row`}</T>
              </View>
              <Week days={days} />
            </Card>
          </Enter>
        )}

        {clean && earned.measured && (
          <Enter after={after + motion.stagger * 4}>
            <Card><T kind="heading">{`${clean.n} of ${clean.of}`}</T><T kind="small" tone="soft">met every goal</T></Card>
          </Enter>
        )}

        {best && (
          <Enter after={after + motion.stagger * 4}>
            <Card>
              <View style={styles.row}>
                <View style={styles.grow}>
                  <T kind="heading">{`${markOf(best.jump)?.value ?? 0} cm`}</T>
                  <T kind="small" tone="soft">{best.words ?? markOf(best.jump)?.sure}</T>
                </View>
                {best.isNew && !practice && <View style={styles.pill}><T kind="smallStrong" style={{ color: hue.gold.onFill }}>Your best ever</T></View>}
              </View>
              <Hops jumps={jumps} best={best.jump.rep.n} />
            </Card>
          </Enter>
        )}
      </View>
    </Page>
  );
}

/** Seven days, a filled one for each day trained. */
export function Week({ days }: { days: Day[] }) {
  return (
    <View style={styles.week}>
      {weekOf(days).map((d) => (
        <View key={d.day} accessible accessibilityLabel={`${d.name}, ${d.trained ? 'trained' : 'not trained'}`} style={styles.day}>
          <T kind="small" tone={d.today ? 'ink' : 'soft'}>{d.short}</T>
          <View style={[styles.dot, d.trained ? styles.dotOn : styles.dotOff, d.today && !d.trained && styles.dotToday]}>{d.trained && <Flame at={size.icon} />}</View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  all: { gap: space.x16 },
  actions: { gap: space.x12 },
  party: { alignItems: 'center' },
  stars: { flexDirection: 'row', alignItems: 'flex-end', gap: space.x4, marginBottom: -space.x8 },
  starTop: { marginBottom: space.x16 },
  starSide: {},
  row: { flexDirection: 'row', alignItems: 'center', gap: space.x8 },
  pill: { backgroundColor: hue.gold.fill, borderRadius: size.round, paddingHorizontal: space.x12, paddingVertical: space.x4 },
  week: { flexDirection: 'row', justifyContent: 'space-between' },
  day: { alignItems: 'center', gap: space.x4 },
  dot: { width: size.day, height: size.day, borderRadius: size.round, alignItems: 'center', justifyContent: 'center' },
  dotOn: { backgroundColor: hue.gold.wash },
  dotOff: { backgroundColor: color.panel },
  dotToday: { borderWidth: size.line, borderColor: color.line },
});
