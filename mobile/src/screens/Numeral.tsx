import { useContext, useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReduceMotion } from './access';
import { Still } from './parts';
import { color, hue, motion, numeral, space } from './theme';

/**
 * A huge number, cut to the exact height of its digits, so it lines up with the words around it.
 * It is as wide as its digits, so it can stand in the middle.
 * With `lands` it drops into place once. `best` is gold.
 */
export function Numeral({ value, unit, spoken, at = 'near', ink = color.ink, lands = false, onLand, best = false, steady = false }: {
  value: number; unit?: string; spoken: string;
  at?: keyof typeof numeral.sizes; ink?: string;
  lands?: boolean;
  /** Runs on the frame it touches down, for the haptic. */
  onLand?: () => void;
  best?: boolean;
  /** Digits of one width, for a number that keeps changing. */
  steady?: boolean;
}) {
  const calm = useReduceMotion();
  const still = useContext(Still);
  const arriving = lands && !still;
  const away = useSharedValue(arriving ? 1 : 0);
  const seen = useSharedValue(arriving ? 0 : 1);
  const touched = useSharedValue(!arriving);

  useEffect(() => {
    if (!arriving) return;
    seen.value = withTiming(1, motion.press);
    away.value = calm ? 0 : withSpring(0, motion.land.spring);
  }, []);

  const land = () => onLand?.();
  useAnimatedReaction(() => away.value, (v) => {
    if (touched.value || v > 0.02) return;
    touched.value = true;
    scheduleOnRN(land);
  });

  const moved = useAnimatedStyle(() => ({
    opacity: seen.value,
    transform: [{ translateY: away.value * motion.land.drop }, { scale: 1 + away.value * (motion.land.from - 1) }],
  }));
  const tint = best ? hue.gold.fill : ink;

  const text = String(value);
  const px = numeral.sizes[at][text.length] ?? numeral.sizes[at][3]!;
  const start = -(numeral.bearing[text[0]!] ?? 0) * px;
  return (
    <View accessible accessibilityRole="text" accessibilityLabel={spoken} style={{ height: numeral.cap * px }}>
      <Animated.View style={[styles.row, { marginTop: -(numeral.ascent - numeral.cap) * px, marginLeft: start }, moved]}>
        <Text allowFontScaling={false} numberOfLines={1}
          style={[styles.digits, { fontSize: px, letterSpacing: numeral.tracking * px }, steady && styles.steady, { color: tint }]}>{text}</Text>
        {unit && <Text allowFontScaling={false} style={[styles.unit, { fontSize: numeral.unit * px, color: tint }]}>{unit}</Text>}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'baseline', transformOrigin: 'left bottom' },
  digits: { fontFamily: numeral.family },
  steady: { fontVariant: ['tabular-nums'] },
  unit: { fontFamily: numeral.family, marginLeft: space.x4 },
});
