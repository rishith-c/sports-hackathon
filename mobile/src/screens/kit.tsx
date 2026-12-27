import { useContext, useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useReduceMotion } from './access';
import { Lanes } from './marks';
import { Icon, Still, T, useFeel, type Symbol } from './parts';
import { color, hue, motion, share, size, space, type Hue, type HueName } from './theme';

/**
 * A solid thing with a darker edge under it. Touching it pushes the face down onto that edge, at once, and letting go
 * brings it back. Buttons, path steps and answer cards are all this one thing.
 */
export function Chunk({ fill, edge, height = size.edge, radius = size.corner, border, onPress, label, hint, selected, disabled = false, role = 'button', style, face, children }: {
  fill: string; edge: string; height?: number; radius?: number; border?: string;
  onPress?: () => void; label?: string; hint?: string; selected?: boolean; disabled?: boolean; role?: 'button' | 'radio';
  style?: StyleProp<ViewStyle>; face?: StyleProp<ViewStyle>; children: ReactNode;
}) {
  const feel = useFeel();
  const down = useSharedValue(0);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: down.value * height }] }));
  const inside = (
    <>
      <View style={[StyleSheet.absoluteFill, { top: height, backgroundColor: edge, borderRadius: radius }]} />
      <Animated.View style={[{ backgroundColor: fill, borderRadius: radius }, border ? { borderWidth: size.line, borderColor: border } : null, styles.face, face, moved]}>{children}</Animated.View>
    </>
  );
  if (!onPress) return <View style={[{ paddingBottom: height }, style]}>{inside}</View>;
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ selected, disabled }}
      disabled={disabled} onPress={onPress}
      onPressIn={() => { down.value = withTiming(1, motion.down); feel.tap(); }} onPressOut={() => { down.value = withSpring(0, motion.up); }}
      style={[{ paddingBottom: height }, style]}>{inside}</Pressable>
  );
}

/** The one big button on a screen. `plain` is the white one beside or under it. */
export function Button({ title, onPress, tone = 'red', plain = false, disabled = false, busy = false, icon, hint, style }: {
  title: string; onPress: () => void; tone?: HueName; plain?: boolean; disabled?: boolean; busy?: boolean; icon?: Symbol; hint?: string; style?: StyleProp<ViewStyle>;
}) {
  const h: Hue = hue[tone];
  const off = disabled || busy;
  const word = off ? color.soft : plain ? h.text : h.onFill;
  return (
    <Chunk label={title} hint={hint} onPress={onPress} disabled={off} style={style} face={styles.button}
      fill={off ? color.locked : plain ? color.paper : h.fill} edge={off ? color.lockedEdge : plain ? h.line : h.edge} border={plain && !off ? h.line : undefined}>
      {icon && <Icon name={icon} tint={word} at={size.iconSmall} weight="heavy" />}
      <T kind="lead" numberOfLines={1} adjustsFontSizeToFit style={[styles.shrink, { color: word }]}>{title}</T>
    </Chunk>
  );
}

/** A white card that only shows something. */
export function Card({ tone, style, face, children }: { tone?: HueName; style?: StyleProp<ViewStyle>; face?: StyleProp<ViewStyle>; children: ReactNode }) {
  const h: Hue | null = tone ? hue[tone] : null;
  return <Chunk fill={h ? h.wash : color.paper} edge={h ? h.line : color.line} border={h ? h.line : color.line} height={size.cardEdge} style={style} face={[styles.card, face]}>{children}</Chunk>;
}

/** Thick, round, with a light stripe on top. It slides, so filling it lays nothing out again. */
export function ProgressBar({ value, from, tone = 'green', on = 'paper', after = 0, label, style }: {
  value: number; /** Where it starts from, when it fills in front of the player. */ from?: number; tone?: HueName; on?: 'paper' | 'court'; after?: number; label: string; style?: StyleProp<ViewStyle>;
}) {
  const still = useContext(Still);
  const calm = useReduceMotion();
  const part = (v: number) => Math.min(1, Math.max(0, v));
  const v = part(value);
  const [width, setWidth] = useState(0);
  const at = useSharedValue(still ? v : part(from ?? value));
  useEffect(() => {
    if (still || calm) { at.value = v; return; }
    const id = setTimeout(() => { at.value = withSpring(v, motion.fill); }, after);
    return () => clearTimeout(id);
  }, [v, calm, still]);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: -width + (at.value <= 0 ? 0 : Math.max(size.bar, at.value * width)) }] }));
  const h: Hue = hue[tone];
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.track, { backgroundColor: on === 'court' ? color.courtDeep : color.locked }, style]}>
      <Animated.View style={[styles.filled, { width, backgroundColor: h.fill }, moved]}>
        <View style={[styles.shine, { backgroundColor: h.shine }]} />
      </Animated.View>
    </View>
  );
}

/** One answer to pick. The picked one turns blue; after checking it turns green or red. With a picture it stands tall. */
export function AnswerCard({ title, detail, picture, picked = false, checked, tall = false, onPress, style }: {
  title: string; detail?: string; picture?: ReactNode; picked?: boolean; checked?: 'green' | 'red'; tall?: boolean; onPress: () => void; style?: StyleProp<ViewStyle>;
}) {
  const h: Hue | null = checked ? hue[checked] : picked ? hue.blue : null;
  return (
    <Chunk role="radio" label={detail ? `${title}. ${detail}` : title} selected={picked} onPress={onPress} disabled={!!checked} style={style} height={size.cardEdge}
      face={[styles.answer, tall && styles.tall]} fill={h ? h.wash : color.paper} border={h ? h.fill : color.line} edge={h ? h.fill : color.line}>
      {picture}
      <View style={tall ? styles.tallWords : styles.grow}>
        <T kind={tall ? 'lead' : 'strong'} style={[h && { color: h.text }, tall && styles.center]}>{title}</T>
        {detail && <T kind="small" tone="soft" style={[h && { color: h.text }, tall && styles.center]}>{detail}</T>}
      </View>
    </Chunk>
  );
}

export type SheetTone = 'green' | 'red' | 'court';
/**
 * Slides up from the bottom to say how it went, with the one next step in the same colour.
 * green: right. red: not yet. court: could not be measured, which is nobody's fault.
 */
export function ResultSheet({ open, tone, title, action, onAction, more, children, onHeight }: {
  open: boolean; tone: SheetTone; title: string; action: string; onAction: () => void;
  more?: { title: string; onPress: () => void }; children?: ReactNode; onHeight?: (points: number) => void;
}) {
  const still = useContext(Still);
  const calm = useReduceMotion();
  const safe = useSafeAreaInsets();
  const [shown, setShown] = useState(open);
  const [tall, setTall] = useState(0);
  const away = useSharedValue(still && open ? 0 : 1);
  const h: Hue = hue[tone];
  if (open && !shown) setShown(true);

  const gone = () => setShown(false);
  useEffect(() => {
    if (open && tall) away.value = still ? 0 : calm ? withTiming(0, motion.arrive) : withSpring(0, motion.sheet);
    if (!open) away.value = withTiming(1, motion.sheetLeave, (done) => { if (done) scheduleOnRN(gone); });
  }, [open, tall > 0, calm, still]);
  const moved = useAnimatedStyle(() => (calm ? { opacity: 1 - away.value } : { opacity: tall ? 1 : 0, transform: [{ translateY: away.value * tall }] }));

  if (!shown) return null;
  const sign: Symbol = tone === 'green' ? 'checkmark' : tone === 'red' ? 'arrow.up' : 'eye.slash.fill';
  return (
    <Animated.View accessibilityLiveRegion="assertive" onLayout={(e) => { setTall(e.nativeEvent.layout.height); onHeight?.(e.nativeEvent.layout.height); }}
      style={[styles.sheet, { backgroundColor: h.wash, paddingBottom: Math.max(safe.bottom, space.x16) + space.x4 }, moved]}>
      <View style={styles.sheetTop}>
        <View style={[styles.badge, { backgroundColor: h.fill }]}><Icon name={sign} tint={h.onFill} at={size.iconSmall} weight="heavy" /></View>
        <T kind="heading" accessibilityRole="header" style={[styles.grow, { color: h.text }]}>{title}</T>
      </View>
      {children}
      <View style={styles.sheetActions}>
        <Button title={action} tone={tone} onPress={onAction} />
        {more && <Button title={more.title} tone={tone} plain onPress={more.onPress} />}
      </View>
      {/* The spring passes its rest by a few points: this keeps the page from showing under it. */}
      <View style={[styles.under, { backgroundColor: h.wash }]} />
    </Animated.View>
  );
}

/** A white sheet over the page, for picking one thing. A tap beside it closes it. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const still = useContext(Still);
  const calm = useReduceMotion();
  const safe = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [shown, setShown] = useState(open);
  const away = useSharedValue(still && open ? 0 : 1);
  if (open && !shown) setShown(true);
  const gone = () => setShown(false);
  useEffect(() => {
    if (still) { away.value = open ? 0 : 1; if (!open) setShown(false); return; }
    away.value = open ? (calm ? withTiming(0, motion.arrive) : withSpring(0, motion.sheet)) : withTiming(1, motion.sheetLeave, (done) => { if (done) scheduleOnRN(gone); });
  }, [open]);
  const veil = useAnimatedStyle(() => ({ opacity: 1 - away.value }));
  const moved = useAnimatedStyle(() => (calm ? { opacity: 1 - away.value } : { transform: [{ translateY: away.value * height * share.sheet }] }));
  if (!shown) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.over]} accessibilityViewIsModal onAccessibilityEscape={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color.veil }, veil]}><Pressable accessibilityLabel="Close" accessibilityRole="button" style={styles.grow} onPress={onClose} /></Animated.View>
      <Animated.View style={[styles.picker, { maxHeight: height * share.sheet, paddingBottom: Math.max(safe.bottom, space.x16) }, moved]}>
        <View style={styles.pickerTop}><T kind="heading" accessibilityRole="header" style={styles.grow}>{title}</T><RoundIcon name="xmark" label="Close" onPress={onClose} /></View>
        <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.pickerList}>{children}</ScrollView>
        <View style={[styles.under, { backgroundColor: color.paper }]} />
      </Animated.View>
    </View>
  );
}

/** Says that the body and the numbers are made up. On every step while practice data is on. */
export function MadeUp({ on = 'paper' }: { on?: 'paper' | 'court' }) {
  const court = on === 'court';
  return (
    <View style={[styles.madeUp, { backgroundColor: court ? color.courtDeep : hue.gold.wash }]}>
      <T kind="smallStrong" style={{ color: court ? hue.gold.fill : hue.gold.text }}>Practice: made-up data</T>
    </View>
  );
}

/** Closing on the left, how far you are in the middle. The same on every step of a lesson. */
export function LessonBar({ value, tone = 'green', on = 'paper', label, onClose, right }: { value: number; tone?: HueName; on?: 'paper' | 'court'; label: string; onClose: () => void; right?: ReactNode }) {
  return (
    <View style={styles.bar}>
      <RoundIcon name="xmark" label="Leave this lesson" on={on} onPress={onClose} />
      <ProgressBar value={value} tone={tone} on={on} label={label} style={styles.grow} />
      {right}
    </View>
  );
}

export function RoundIcon({ name, label, on = 'paper', onPress }: { name: Symbol; label: string; on?: 'paper' | 'court'; onPress: () => void }) {
  const feel = useFeel();
  const down = useSharedValue(0);
  const moved = useAnimatedStyle(() => ({ transform: [{ scale: 1 - down.value * motion.shrink }] }));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={space.x4} style={styles.round}
      onPressIn={() => { down.value = withTiming(1, motion.down); feel.tap(); }} onPressOut={() => { down.value = withSpring(0, motion.up); }}>
      <Animated.View style={moved}><Icon name={name} tint={on === 'court' ? color.onCourt : color.soft} at={size.icon} weight="heavy" /></Animated.View>
    </Pressable>
  );
}

/**
 * Every white screen: a fixed top, a middle that scrolls when it has to, and the one main button at the bottom.
 * On a wide screen the middle keeps to one column.
 */
export function Page({ top, bottom, practice = false, lanes, middle = 'top', children }: {
  top?: ReactNode; bottom?: ReactNode; practice?: boolean; lanes?: 'top' | 'bottom'; middle?: 'top' | 'center'; children: ReactNode;
}) {
  const safe = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const side = { paddingLeft: Math.max(safe.left, size.margin), paddingRight: Math.max(safe.right, size.margin) };
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.page}>
      {lanes && <Lanes width={width} corner={lanes} />}
      <View style={[side, { paddingTop: safe.top + space.x8 }]}>
        {top}
        {practice && <View style={styles.practice}><MadeUp /></View>}
      </View>
      <ScrollView style={styles.grow} contentContainerStyle={[side, styles.middle, middle === 'center' && styles.centered]} alwaysBounceVertical={false} showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <View style={styles.column}>{children}</View>
      </ScrollView>
      {bottom && <View style={[side, { paddingBottom: Math.max(safe.bottom, space.x16) + space.x4 }, styles.bottom]}><View style={styles.column}>{bottom}</View></View>}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  center: { textAlign: 'center' },
  face: { overflow: 'hidden', flexGrow: 1 },
  button: { minHeight: size.button, paddingHorizontal: space.x16, flexDirection: 'row', gap: space.x8, alignItems: 'center', justifyContent: 'center' },
  card: { padding: space.x16, gap: space.x12 },
  answer: { minHeight: size.row, paddingHorizontal: space.x16, paddingVertical: space.x12, flexDirection: 'row', gap: space.x16, alignItems: 'center' },
  tall: { flexDirection: 'column', justifyContent: 'space-between', paddingHorizontal: space.x8, paddingVertical: space.x16, gap: space.x12 },
  tallWords: { gap: space.x4, alignSelf: 'stretch' },
  track: { height: size.bar, borderRadius: size.bar / 2, overflow: 'hidden' },
  filled: { height: size.bar, borderRadius: size.bar / 2 },
  shine: { position: 'absolute', top: size.barShine, left: size.bar / 2, right: size.bar / 2, height: size.barShine, borderRadius: size.barShine / 2 },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: space.x24, paddingHorizontal: size.margin, gap: space.x12, borderTopLeftRadius: space.x24, borderTopRightRadius: space.x24 },
  sheetTop: { flexDirection: 'row', alignItems: 'center', gap: space.x12 },
  badge: { width: size.badge, height: size.badge, borderRadius: size.round, alignItems: 'center', justifyContent: 'center' },
  sheetActions: { marginTop: space.x4, gap: space.x12 },
  under: { position: 'absolute', left: 0, right: 0, top: '100%', height: space.x48 },
  over: { zIndex: 2 },
  picker: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: color.paper, borderTopLeftRadius: space.x24, borderTopRightRadius: space.x24, paddingTop: space.x16 },
  pickerTop: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: size.margin },
  pickerList: { paddingHorizontal: size.margin, paddingVertical: space.x12, gap: space.x12 },
  madeUp: { alignSelf: 'center', borderRadius: size.round, paddingHorizontal: space.x12, paddingVertical: space.x4 },
  bar: { minHeight: size.touch, flexDirection: 'row', alignItems: 'center', gap: space.x8 },
  round: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center', marginLeft: -space.x8 },
  page: { flex: 1, backgroundColor: color.paper },
  practice: { marginTop: space.x8 },
  middle: { flexGrow: 1, paddingTop: space.x16, paddingBottom: space.x24 },
  centered: { justifyContent: 'center' },
  bottom: { paddingTop: space.x12 },
  column: { width: '100%', maxWidth: size.column, alignSelf: 'center' },
});
