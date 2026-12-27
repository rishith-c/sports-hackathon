import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { levelOf, streakOn } from '../../../web/src/learn';
import { Mascot } from './art';
import { Button, Card, Page, ProgressBar, RoundIcon } from './kit';
import { Bolt, Flame } from './marks';
import { Icon, T } from './parts';
import { smooth } from './paths';
import type { DayBest, GoalPath, Progress } from './props';
import { color, hue, picture, size, space } from './theme';
import { badgesOf, monthOf, plural, shortDay } from './words';

export interface YouProps {
  progress: Progress; paths: GoalPath[]; history: DayBest[];
  /** Days trained, such as 2026-12-27. */
  days: string[];
  now: Date; practice: boolean;
  onClose(): void; onSettings(): void;
}

/** What you have earned. Everything here comes from days trained and jumps measured. */
export function YouScreen({ progress, paths, history, days, now, practice, onClose, onSettings }: YouProps) {
  const streak = streakOn(progress, now);
  const level = levelOf(progress.xp);
  const month = monthOf(now, days);
  const badges = badgesOf(progress, paths, history);
  const kinds = (['broadjump', 'highjump'] as const).flatMap((e) => { const h = history.filter((d) => d.exercise === e); return h.length ? [{ e, h }] : []; });
  return (
    <Page practice={practice} top={
      <View style={styles.top}><RoundIcon name="chevron.left" label="Back to your path" onPress={onClose} /><T kind="heading" accessibilityRole="header" style={[styles.grow, styles.center]}>You</T><RoundIcon name="gearshape.fill" label="Settings" onPress={onSettings} /></View>
    }>
      <View style={styles.all}>
        <Card tone="court" face={styles.me}>
          <Mascot pose={streak.doneToday ? 'cheer' : streak.days ? 'idle' : 'sleep'} size={picture.you} />
          <View style={[styles.grow, styles.level]}>
            <T kind="heading">{`Level ${level.level}`}</T>
            <ProgressBar value={level.into / level.needed} tone="gold" label={`${level.into} of ${level.needed} XP to level ${level.level + 1}`} />
            <View style={styles.row}><Bolt at={size.star} /><T kind="small" tone="soft">{`${level.needed - level.into} XP to level ${level.level + 1}`}</T></View>
          </View>
        </Card>

        <Card>
          <View style={styles.row}>
            <Flame at={size.badge} lit={streak.days > 0} />
            <T kind="heading" style={[styles.grow, { color: streak.days ? hue.red.text : color.ink }]}>{streak.days ? `${plural(streak.days, 'day')} in a row` : 'Start a streak today'}</T>
            {progress.bestStreak > 1 && <T kind="small" tone="soft">{`Best: ${progress.bestStreak}`}</T>}
          </View>
          <T kind="strong">{month.name}</T>
          <View accessible accessibilityLabel={`Trained on ${plural(month.trained, 'day')} in ${month.name}`} style={styles.month}>
            {month.cells.map((c, i) => (
              <View key={i} style={styles.cell}>
                {c && <View style={[styles.date, c.trained && styles.dateOn, c.today && styles.dateToday]}><T kind="small" maxFontSizeMultiplier={1.1} style={{ color: c.trained ? hue.gold.onFill : c.ahead ? color.lockedIcon : color.soft }}>{c.n}</T></View>}
              </View>
            ))}
          </View>
        </Card>

        {kinds.length ? kinds.map(({ e, h }) => <BestCard key={e} exercise={e} history={h} />) : (
          <Card face={styles.empty}><T kind="lead">No jumps yet</T><T tone="soft">Your longest and highest jumps land here, with the day you made them.</T></Card>
        )}

        <T kind="heading" accessibilityRole="header">Badges</T>
        <View style={styles.badges}>
          {badges.map((b) => (
            <View key={b.title} accessible accessibilityLabel={`${b.title}. ${b.got ? 'Earned' : 'Not yet'}. ${b.how}`} style={styles.badge}>
              <View style={[styles.medal, b.got ? { backgroundColor: hue[b.tone].fill, borderColor: hue[b.tone].edge } : { backgroundColor: color.locked, borderColor: color.lockedEdge }]}>
                <Icon name={b.icon} tint={b.got ? hue[b.tone].onFill : color.lockedIcon} at={size.badge} weight="heavy" />
              </View>
              <T kind="smallStrong" tone={b.got ? 'ink' : 'soft'} style={styles.center}>{b.title}</T>
              <T kind="small" tone="soft" style={styles.center}>{b.how}</T>
            </View>
          ))}
        </View>
      </View>
    </Page>
  );
}

/** The best jump of each day, drawn as one line. The axis starts where the jumps are, and both ends say their number. */
function BestCard({ exercise, history }: { exercise: DayBest['exercise']; history: DayBest[] }) {
  const [width, setWidth] = useState(0);
  const last = history.slice(-10);
  const best = history.reduce((a, b) => (b.cm > a.cm ? b : a));
  const low = Math.min(...last.map((d) => d.cm)), high = Math.max(...last.map((d) => d.cm));
  const tall = size.chart, pad = space.x12;
  const p = last.map((d, i) => ({ x: pad + ((width - pad * 2) * i) / Math.max(1, last.length - 1), y: tall - pad - ((tall - pad * 2) * (d.cm - low)) / Math.max(1, high - low), d }));
  return (
    <Card>
      <View style={styles.row}>
        <View style={styles.grow}>
          <T kind="strong" tone="soft">{exercise === 'broadjump' ? 'Longest broad jump' : 'Highest jump'}</T>
          <T kind="title">{`${Math.round(best.cm)} cm`}</T>
        </View>
        <T kind="small" tone="soft" style={styles.right}>{`${shortDay(best.day)}${best.offCm ? `\ngive or take ${Math.max(1, Math.round(best.offCm))} cm` : ''}`}</T>
      </View>
      {last.length > 1 && (
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessible accessibilityLabel={last.map((d) => `${shortDay(d.day)}, ${Math.round(d.cm)} centimetres`).join('. ')}>
          {width > 0 && (
            <Svg width={width} height={tall}>
              <Line x1={0} x2={width} y1={tall - 1} y2={tall - 1} stroke={color.line} strokeWidth={size.line} />
              <Path d={smooth(p)} stroke={hue.blue.fill} strokeWidth={size.chartLine} strokeLinecap="round" strokeLinejoin="round" fill="none" />
              {p.map(({ x, y, d }) => <Circle key={d.day} cx={x} cy={y} r={d === best ? size.dotBest : size.dot} fill={d === best ? hue.gold.fill : color.paper} stroke={d === best ? hue.gold.edge : hue.blue.edge} strokeWidth={size.dotRing} />)}
            </Svg>
          )}
          <View style={styles.row}><T kind="small" tone="soft" style={styles.grow}>{`${shortDay(last[0]!.day)}: ${Math.round(last[0]!.cm)} cm`}</T><T kind="small" tone="soft">{`${shortDay(last[last.length - 1]!.day)}: ${Math.round(last[last.length - 1]!.cm)} cm`}</T></View>
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  right: { textAlign: 'right' },
  all: { gap: space.x16 },
  top: { flexDirection: 'row', alignItems: 'center' },
  me: { flexDirection: 'row', alignItems: 'center' },
  level: { gap: space.x8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.x8 },
  month: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.x4 },
  cell: { width: `${100 / 7}%`, alignItems: 'center' },
  date: { width: size.day, height: size.day, borderRadius: size.round, alignItems: 'center', justifyContent: 'center' },
  dateOn: { backgroundColor: hue.gold.fill },
  dateToday: { borderWidth: size.line, borderColor: color.ink },
  empty: { gap: space.x4 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.x24 },
  badge: { width: `${100 / 3}%`, alignItems: 'center', gap: space.x4, paddingHorizontal: space.x4 },
  medal: { width: size.step, height: size.step, borderRadius: size.round, borderWidth: size.line, borderBottomWidth: size.stepEdge, alignItems: 'center', justifyContent: 'center' },
});
