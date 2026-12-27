import { useEffect, useState } from 'react';
import { Keyboard, StyleSheet, TextInput, View } from 'react-native';
import { Mascot, SkillPicture, type Skill } from './art';
import { AnswerCard, Button, Page, RoundIcon } from './kit';
import { Enter, T } from './parts';
import { color, motion, picture, size, space, type } from './theme';

export interface GoalProps {
  practice: boolean;
  /** Null when this is the first goal: then there is nothing to go back to. */
  onClose: (() => void) | null;
  onGoal(goal: string): void;
  /** The field was touched: a good moment to wake the AI up. */
  onWarm?: () => void;
}

const EXAMPLES: { goal: string; skill: Skill }[] = [
  { goal: 'Add 10 cm to my broad jump', skill: 'forward' },
  { goal: 'Jump higher', skill: 'up' },
  { goal: 'Land softer', skill: 'soft' },
];
/** Longer than any goal needs, and short enough for the AI. */
const MOST = 160;

/** Where it all starts: what do you want? */
export function GoalScreen({ practice, onClose, onGoal, onWarm }: GoalProps) {
  const [text, setText] = useState('');
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const on = Keyboard.addListener('keyboardWillShow', () => setTyping(true));
    const off = Keyboard.addListener('keyboardWillHide', () => setTyping(false));
    return () => { on.remove(); off.remove(); };
  }, []);
  const goal = text.trim();
  const go = () => { if (goal) { Keyboard.dismiss(); onGoal(goal); } };
  return (
    <Page practice={practice} lanes="bottom" top={<View style={styles.top}>{onClose && <RoundIcon name="xmark" label="Back to your path" onPress={onClose} />}</View>}
      bottom={<Button title="Build my path" disabled={!goal} onPress={go} />}>
      <View style={styles.all}>
        <View style={styles.center}><Mascot pose={typing ? 'think' : 'jump'} size={typing ? picture.goalTyping : picture.goal} /></View>
        <View>
          <T kind="title" accessibilityRole="header" style={styles.words}>What’s your goal?</T>
          <T tone="soft" style={styles.words}>{typing ? 'Rather say it? Tap the microphone on the keyboard.' : 'Say it your way. You get short lessons that build up to it.'}</T>
        </View>
        <View style={[styles.field, typing && styles.active]}>
          <TextInput value={text} onChangeText={setText} onFocus={onWarm} placeholder="I want to…" placeholderTextColor={color.soft} accessibilityLabel="Your goal" maxLength={MOST} maxFontSizeMultiplier={type.lead.grow}
            multiline submitBehavior="blurAndSubmit" returnKeyType="go" onSubmitEditing={go} selectionColor={color.courtLight} style={styles.input} />
        </View>
        {!typing && (
          <View style={styles.examples}>
            {EXAMPLES.map((e, i) => (
              <Enter key={e.goal} after={motion.stagger * i}>
                <AnswerCard title={e.goal} picture={<SkillPicture skill={e.skill} size={picture.goalCard} moving={false} />} picked={goal === e.goal} onPress={() => setText(e.goal)} />
              </Enter>
            ))}
          </View>
        )}
      </View>
    </Page>
  );
}

const { grow: _, ...words } = type.lead;
const styles = StyleSheet.create({
  top: { minHeight: size.touch, justifyContent: 'center' },
  all: { gap: space.x16 },
  center: { alignItems: 'center' },
  words: { textAlign: 'center' },
  field: { borderWidth: size.line, borderBottomWidth: size.line + size.cardEdge, borderColor: color.line, borderRadius: size.corner, backgroundColor: color.paper, minHeight: size.row, justifyContent: 'center' },
  active: { borderColor: color.courtLight },
  input: { ...words, color: color.ink, paddingHorizontal: space.x16, paddingVertical: space.x12 },
  examples: { gap: space.x8 },
});
