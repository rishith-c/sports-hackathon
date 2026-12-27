import { useState } from 'react';
import { StyleSheet, Switch, TextInput, View } from 'react-native';
import { FIRST, HeightRuler } from './Height';
import { Button, Card, Page, RoundIcon } from './kit';
import { Icon, T } from './parts';
import type { Pairing } from './props';
import { color, hue, size, space, type } from './theme';
import { feetWords } from './words';

export interface SettingsProps {
  heightCm: number | null; onHeight(cm: number): void;
  practice: boolean; onPractice(on: boolean): void;
  /** Leave both out when there is no sound to switch. */
  sound?: boolean; onSound?: (on: boolean) => void;
  pairing: Pairing; onPair(address: string, code: string): void; onUnpair(): void;
  onClose(): void;
}

export function SettingsScreen({ heightCm, onHeight, practice, onPractice, sound, onSound, pairing, onPair, onUnpair, onClose }: SettingsProps) {
  const [cm, setCm] = useState(heightCm ?? FIRST);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const changed = cm !== heightCm;
  return (
    <Page practice={practice} top={<View style={styles.top}><RoundIcon name="chevron.left" label="Back" onPress={onClose} /><T kind="heading" accessibilityRole="header" style={styles.name}>Settings</T><View style={styles.even} /></View>}>
      <View style={styles.all}>
        <Card>
          <View style={styles.row}><T kind="lead" style={styles.grow}>Your height</T><T kind="lead">{`${cm} cm`}</T></View>
          <T kind="small" tone="soft">{`${feetWords(cm)}. Distances are measured against it.`}</T>
          <HeightRuler value={heightCm ?? FIRST} now={cm} onChange={setCm} />
          {changed && <Button plain tone="court" title="Save height" onPress={() => onHeight(cm)} />}
        </Card>

        <Card>
          <T kind="lead">Astra, the film coach</T>
          <T kind="small" tone="soft">Astra is an AI run by OpenAI. It watches a film only when you send one, through your Mac. The app works without it.</T>
          {pairing.state === 'paired' ? (
            <>
              <View style={styles.row}><Icon name="checkmark.circle.fill" tint={hue.green.fill} /><T kind="strong" style={{ color: hue.green.text }}>Your Mac is connected</T></View>
              <Button plain tone="court" title="Disconnect" onPress={onUnpair} />
            </>
          ) : (
            <>
              <Field value={address} onChange={setAddress} label="Address on your Mac" example="172.20.10.2" />
              <Field value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} label="The 6 digits beside it" example="000000" digits />
              {pairing.state === 'failed' && <T kind="strong" accessibilityLiveRegion="polite" style={{ color: hue.red.text }}>{pairing.why ?? 'That did not work. Check both and try again.'}</T>}
              <Button tone="court" title={pairing.state === 'looking' ? 'Looking for your Mac' : 'Connect'} busy={pairing.state === 'looking'} disabled={!address.trim() || code.length < 6} onPress={() => onPair(address.trim(), code)} />
            </>
          )}
        </Card>

        {onSound && <Toggle title="Sounds" words="Touch stays on." on={!!sound} onChange={onSound} />}
        <Toggle title="Practice with made-up data" words="For looking around without a camera. Nothing from it is saved." on={practice} onChange={onPractice} />

        <Card face={styles.near}>
          <T kind="lead">What stays on your phone</T>
          <T kind="small" tone="soft">Your films, your numbers and your goals. There is no account. A film leaves only when you tap to send it to Astra.</T>
        </Card>
      </View>
    </Page>
  );
}

function Field({ value, onChange, label, example, digits = false }: { value: string; onChange(v: string): void; label: string; example: string; digits?: boolean }) {
  return (
    <View style={styles.near}>
      <T kind="smallStrong">{label}</T>
      <TextInput value={value} onChangeText={onChange} accessibilityLabel={label} placeholder={example} placeholderTextColor={color.lockedIcon} autoCapitalize="none" autoCorrect={false} spellCheck={false}
        keyboardType={digits ? 'number-pad' : 'url'} maxFontSizeMultiplier={type.strong.grow} selectionColor={color.courtLight} style={styles.input} />
    </View>
  );
}

function Toggle({ title, words, on, onChange }: { title: string; words: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <Card face={styles.row}>
      <View style={styles.grow}><T kind="lead">{title}</T><T kind="small" tone="soft">{words}</T></View>
      <Switch accessibilityLabel={title} value={on} onValueChange={onChange} trackColor={{ true: hue.green.fill, false: color.locked }} />
    </Card>
  );
}

const { grow: _, ...words } = type.strong;
const styles = StyleSheet.create({
  grow: { flex: 1 },
  all: { gap: space.x16 },
  top: { flexDirection: 'row', alignItems: 'center' },
  name: { flex: 1, textAlign: 'center' },
  even: { width: size.touch - space.x8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.x8 },
  near: { gap: space.x4 },
  input: { ...words, color: color.ink, minHeight: size.touch + space.x4, borderWidth: size.line, borderColor: color.line, borderRadius: size.corner, paddingHorizontal: space.x16, paddingVertical: space.x8, backgroundColor: color.paper },
});
