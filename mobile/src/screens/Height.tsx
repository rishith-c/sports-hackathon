import { useRef, useState, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Mascot } from './art';
import { Button, LessonBar, Page } from './kit';
import { Numeral } from './Numeral';
import { T } from './parts';
import { color, hue, picture, size, space } from './theme';
import { feetWords } from './words';

const LOW = 110, HIGH = 220;
/** Where the ruler starts for someone new. Only a place to slide from: it is saved when they tap. */
export const FIRST = 170;
const TICK = size.tick;

/** A ruler to slide. One tick is one centimetre. `value` is where it starts, and what VoiceOver reads. */
export function HeightRuler({ value: start, now, onChange }: { value: number; now: number; onChange(cm: number): void }) {
  const [half, setHalf] = useState(0);
  const at = useRef(start);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const move = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const cm = Math.min(HIGH, Math.max(LOW, LOW + Math.round(e.nativeEvent.contentOffset.x / TICK)));
    if (cm !== at.current) { at.current = cm; onChange(cm); }
  };
  /** VoiceOver moves the ruler, and the ruler sets the number. */
  const nudge = (by: number) => list.current?.scrollTo({ x: (Math.min(HIGH, Math.max(LOW, at.current + by)) - LOW) * TICK, animated: false });
  return (
    <View accessible accessibilityRole="adjustable" accessibilityLabel="Your height" accessibilityValue={{ text: `${now} centimetres` }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(e) => setHalf(e.nativeEvent.layout.width / 2)} style={styles.ruler}>
      {half > 0 && (
        <ScrollView ref={list} horizontal showsHorizontalScrollIndicator={false} snapToInterval={TICK} decelerationRate="fast" scrollEventThrottle={16} onScroll={move}
          contentOffset={{ x: (start - LOW) * TICK, y: 0 }} contentContainerStyle={{ paddingHorizontal: half - TICK / 2 }}>
          {Array.from({ length: HIGH - LOW + 1 }, (_, i) => {
            const ten = (LOW + i) % 10 === 0;
            return (
              <View key={i} style={styles.tick}>
                <View style={[styles.mark, ten ? styles.ten : (LOW + i) % 5 === 0 && styles.five]} />
                {ten && <T kind="small" tone="soft" maxFontSizeMultiplier={1} style={styles.label}>{LOW + i}</T>}
              </View>
            );
          })}
        </ScrollView>
      )}
      <View pointerEvents="none" style={styles.needle} />
    </View>
  );
}

export interface HeightProps { /** Null when it was never asked. */ cm: number | null; onSet(cm: number): void; onClose(): void }

/** Asked once, before the first jump: distances are measured against it. */
export function HeightScreen({ cm, onSet, onClose }: HeightProps) {
  const first = useRef(cm ?? FIRST).current;
  const [now, setNow] = useState(first);
  return (
    <Page top={<LessonBar value={0.25} label="Lesson progress" onClose={onClose} />} bottom={<Button title="That’s me" onPress={() => onSet(now)} />}>
      <View style={styles.all}>
        <T kind="title" accessibilityRole="header">How tall are you?</T>
        <T tone="soft">Your own height is the ruler. That is how the camera turns a film into centimetres.</T>
        <View style={styles.center}><Mascot pose="idle" size={picture.height} /></View>
        <View style={styles.center}>
          <Numeral value={now} unit="cm" spoken={`${now} centimetres`} steady />
          <T kind="lead" tone="soft">{feetWords(now)}</T>
        </View>
        <HeightRuler value={first} now={now} onChange={setNow} />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  all: { gap: space.x16 },
  center: { alignItems: 'center', gap: space.x8 },
  ruler: { height: size.ruler, marginHorizontal: -size.margin },
  tick: { width: TICK, alignItems: 'center' },
  mark: { width: size.trackLine, height: space.x16, borderRadius: size.round, backgroundColor: color.line },
  five: { height: space.x24 },
  ten: { height: space.x32, backgroundColor: color.soft },
  label: { position: 'absolute', top: space.x32 + space.x8, width: space.x48, textAlign: 'center' },
  needle: { position: 'absolute', left: '50%', marginLeft: -space.x4 / 2, top: -space.x4, width: space.x4, height: space.x48, borderRadius: size.round, backgroundColor: hue.red.fill },
});
