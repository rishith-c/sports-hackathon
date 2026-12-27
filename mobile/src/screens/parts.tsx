import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReduceMotion } from './access';
import { color, motion, size, space, type, type TypeName } from './theme';

/** True in the gallery, so a screenshot shows the finished screen and not the middle of an entrance. */
export const Still = createContext(false);

/** What a screen can make the player feel and hear. src/feel has the real one; without it the screens are silent. */
export interface ScreenFeel { tap(): void; right(): void; wrong(): void; star(n: 1 | 2 | 3): void; xp(): void; streak(): void; unlock(): void; lessonDone(): void }
const quiet = () => {};
export const Feels = createContext<ScreenFeel>({ tap: quiet, right: quiet, wrong: quiet, star: quiet, xp: quiet, streak: quiet, unlock: quiet, lessonDone: quiet });
export const useFeel = () => useContext(Feels);

export type Tone = 'ink' | 'soft' | 'onCourt' | 'onCourtSoft' | 'lockedIcon';
export type Symbol = Extract<SymbolViewProps['name'], string>;

export function T({ kind = 'text', tone = 'ink', style, ...rest }: TextProps & { kind?: TypeName; tone?: Tone }) {
  const { grow, ...text } = type[kind];
  return <Text maxFontSizeMultiplier={grow} {...rest} style={[text, { color: color[tone] }, style]} />;
}

export function Icon({ name, tint = color.ink, at = size.icon, weight = 'bold' }: { name: Symbol; tint?: string; at?: number; weight?: 'medium' | 'semibold' | 'bold' | 'heavy' }) {
  return <SymbolView name={name} size={at} weight={weight} tintColor={tint} style={{ width: at, height: at }} />;
}

/** Three kinds of touch only: this quiet one for words and icons, the chunky button, and cards. */
export function Press({ onPress, label, hint, style, children }: { onPress: () => void; label: string; hint?: string; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const down = useSharedValue(0);
  const moved = useAnimatedStyle(() => ({ opacity: 1 - down.value * motion.fade }));
  const feel = useFeel();
  const to = (v: number) => { down.value = withTiming(v, motion.press); if (v) feel.tap(); };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} hitSlop={space.x8}
      onPressIn={() => to(1)} onPressOut={() => to(0)} onPress={onPress} style={[styles.touch, style]}>
      <Animated.View style={moved}>{children}</Animated.View>
    </Pressable>
  );
}

/** Arrives once, a little from below. Reduce Motion keeps the fade and drops the travel. */
export function Enter({ after = 0, style, children }: { after?: number; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const still = useContext(Still);
  const calm = useReduceMotion();
  const v = useSharedValue(still ? 1 : 0);
  useEffect(() => { if (!still) v.value = withDelay(after, withTiming(1, motion.arrive), motion.arrive.reduceMotion); }, []);
  const moved = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: calm ? 0 : (1 - v.value) * motion.rise }] }));
  return <Animated.View style={[moved, style]}>{children}</Animated.View>;
}

/** Something earned pops in with a squash, once. `onLand` runs as it touches down, for the tap and the sound. */
export function Pop({ after = 0, drop = false, onLand, style, children }: { after?: number; drop?: boolean; onLand?: () => void; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  const still = useContext(Still);
  const calm = useReduceMotion();
  const v = useSharedValue(still ? 1 : 0);
  const seen = useSharedValue(still ? 1 : 0);
  useEffect(() => {
    if (still) return;
    seen.value = withDelay(after, withTiming(1, motion.press), motion.press.reduceMotion);
    v.value = withDelay(after, withSpring(1, drop ? motion.land.spring : motion.pop.spring), motion.press.reduceMotion);
    const id = setTimeout(() => onLand?.(), after + motion.stagger * 2);
    return () => clearTimeout(id);
  }, []);
  const from = drop ? motion.land.from : motion.pop.from;
  const moved = useAnimatedStyle(() => ({
    opacity: seen.value,
    transform: calm ? [] : [{ translateY: drop ? (1 - v.value) * motion.land.drop : 0 }, { scale: from + v.value * (1 - from) }],
  }));
  return <Animated.View style={[moved, style]}>{children}</Animated.View>;
}

/** Counts up to a number once. Reduce Motion and the gallery show the end at once. */
export function useCount(to: number, after = 0, onStep?: () => void): number {
  const still = useContext(Still);
  const calm = useReduceMotion();
  const [n, setN] = useState(still ? to : 0);
  useEffect(() => {
    if (still || calm) { setN(to); return; }
    let frame = 0, last = 0;
    const begin = Date.now() + after;
    const step = () => {
      const k = Math.min(1, Math.max(0, (Date.now() - begin) / motion.count));
      const now = Math.round(to * (1 - (1 - k) ** 3));
      if (now !== last) { last = now; setN(now); onStep?.(); }
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to, after, still, calm]);
  return n;
}

/**
 * Shows one thing at a time. When `id` changes, the old one leaves completely before the new one arrives, so two things
 * never sit on top of each other. A change that comes mid-way simply wins.
 */
export function Swap({ id, style, travel = true, pointerEvents, children }: {
  id: string; style?: StyleProp<ViewStyle>; travel?: boolean; pointerEvents?: 'none' | 'box-none'; children: ReactNode;
}) {
  const calm = useReduceMotion();
  const still = useContext(Still);
  const [shown, setShown] = useState(id);
  const held = useRef<ReactNode>(children);
  const wanted = useRef(id);
  const v = useSharedValue(still ? 1 : 0);
  /** 1 while arriving from below, -1 while leaving upward. */
  const way = useSharedValue(1);
  wanted.current = id;
  if (shown === id) held.current = children;
  const swap = () => setShown(wanted.current);

  useEffect(() => {
    if (still) { v.value = 1; setShown(id); return; }
    if (id === shown) {
      way.value = 1;
      v.value = withTiming(1, motion.arrive);
    } else {
      way.value = -1;
      v.value = withTiming(0, motion.leave, (done) => { if (done) scheduleOnRN(swap); });
    }
  }, [id, shown, still]);

  const moved = useAnimatedStyle(() => ({
    opacity: v.value,
    transform: [{ translateY: calm || !travel ? 0 : (1 - v.value) * motion.rise * way.value }],
  }));
  return <Animated.View pointerEvents={pointerEvents} style={[moved, style]}>{shown === id ? children : held.current}</Animated.View>;
}

const styles = StyleSheet.create({
  touch: { minHeight: size.touch, minWidth: size.touch, justifyContent: 'center' },
});
