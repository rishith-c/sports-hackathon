import { useRef, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Mascot } from './art';
import { Button, Card, MadeUp } from './kit';
import { Icon, Pop, T } from './parts';
import type { GoalPath } from './props';
import { color, hue, picture, size, space } from './theme';

export interface BuildingProps { goal: string; path: GoalPath | null; building: boolean; practice: boolean; onShow(): void }

/** The AI writes the path in front of you: each lesson drops in the moment it is finished. */
export function BuildingScreen({ goal, path, building, practice, onShow }: BuildingProps) {
  const safe = useSafeAreaInsets();
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const lessons = path?.lessons ?? [];
  return (
    <View style={[styles.page, { paddingTop: safe.top + space.x16, paddingBottom: Math.max(safe.bottom, space.x16) + space.x4 }]}>
      <View style={styles.head}>
        <Mascot pose={building ? 'think' : 'cheer'} size={picture.building} />
        <View style={styles.grow}>
          <T kind="heading" accessibilityRole="header" accessibilityLiveRegion="polite">{building ? 'Building your path' : 'Your path is ready'}</T>
          <T tone="soft" numberOfLines={3}>{goal}</T>
        </View>
      </View>
      {practice && <MadeUp />}
      <ScrollView ref={list} style={styles.grow} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false} onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}>
        {lessons.map((l, i) => (
          <Pop key={l.id}>
            <Card face={styles.row}>
              <View style={styles.disc}><T kind="lead" style={styles.number}>{i + 1}</T></View>
              <View style={styles.grow}><T kind="lead">{l.title}</T><T kind="small" tone="soft">{l.teaches}</T></View>
            </Card>
          </Pop>
        ))}
        {building && (
          <View accessible accessibilityLabel="Writing the next lesson" style={styles.next}>
            <View style={[styles.disc, styles.blank]}><Icon name="pencil" tint={color.lockedIcon} at={size.iconSmall} /></View>
            <T tone="soft">{lessons.length ? 'Writing the next one' : 'Finding out what helps most'}</T>
          </View>
        )}
      </ScrollView>
      <T kind="small" tone="soft" style={styles.center}>{path?.source === 'saved' ? path.note ?? 'A ready-made path.' : 'Your phone writes this itself. Your goal is not sent anywhere.'}</T>
      <Button title={building ? 'One moment' : 'Show me'} busy={building} onPress={onShow} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.paper, paddingHorizontal: size.margin, gap: space.x12 },
  grow: { flex: 1 },
  center: { textAlign: 'center' },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.x12 },
  list: { gap: space.x8, paddingVertical: space.x8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.x12, paddingVertical: space.x12 },
  disc: { width: size.day, height: size.day, borderRadius: size.round, backgroundColor: hue.green.fill, alignItems: 'center', justifyContent: 'center' },
  number: { color: hue.green.onFill },
  blank: { backgroundColor: color.locked },
  next: { flexDirection: 'row', alignItems: 'center', gap: space.x12, minHeight: size.row, borderRadius: size.corner, borderWidth: size.line, borderStyle: 'dashed', borderColor: color.line, paddingHorizontal: space.x16 },
});
