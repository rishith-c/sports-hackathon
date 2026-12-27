import { memo, useMemo } from 'react';
import Svg from 'react-native-svg';
import { still } from './Actor';
import { REWARD, reward, type RewardName, type RewardState } from './rewards';
import { far, SETUP, setups, type Setup } from './setup';

const quiet = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/** Something earned: grey while locked, in colour when it can be won, with a tick (or opened) when done. */
export const Reward = memo(function Reward({ name, state = 'open', size }: { name: RewardName; state?: RewardState; size: number }) {
  return <Svg width={size} height={size} viewBox={`-4 -6 ${REWARD + 8} ${REWARD + 12}`} {...quiet}>{useMemo(() => still(reward(name, state)), [name, state])}</Svg>;
});

/** How to set the phone: leaning on something, or held by a friend. Side on. */
export const SetupPicture = memo(function SetupPicture({ kind, size }: { kind: Setup; size: number }) {
  const { near, close } = setups[kind], small = size < 120;
  return <Svg width={size} height={size} viewBox={small ? close : `0 0 ${SETUP} ${SETUP}`} {...quiet}>{useMemo(() => still(small ? near : [...far, ...near]), [near, small])}</Svg>;
});
