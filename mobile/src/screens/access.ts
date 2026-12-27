import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

/** The player's settings, live. Reanimated's own hook only reads Reduce Motion once, when the app starts. */
function setting(event: 'reduceMotionChanged' | 'reduceTransparencyChanged', read: () => Promise<boolean>) {
  let value = false;
  let started = false;
  const listeners = new Set<() => void>();
  const set = (next: boolean) => {
    if (next === value) return;
    value = next;
    listeners.forEach((l) => l());
  };
  const subscribe = (l: () => void) => {
    listeners.add(l);
    if (!started) {
      started = true;
      AccessibilityInfo.addEventListener(event, set);
      read().then(set, () => {});
    }
    return () => { listeners.delete(l); };
  };
  return () => useSyncExternalStore(subscribe, () => value);
}

export const useReduceMotion = setting('reduceMotionChanged', () => AccessibilityInfo.isReduceMotionEnabled());
export const useReduceTransparency = setting('reduceTransparencyChanged', () => AccessibilityInfo.isReduceTransparencyEnabled());
