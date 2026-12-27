import { type NativeModule, requireNativeView, requireOptionalNativeModule } from 'expo';
import { createElement } from 'react';
import type { ColorValue, ViewProps } from 'react-native';

/** bluetooth: AirPods or another wireless speaker. phone: the phone's own speaker. other: a cable or AirPlay. */
export type Route = 'bluetooth' | 'phone' | 'other';

declare class SoundRouteModule extends NativeModule<{ change: (e: { to: Route }) => void }> {
  now(): Route;
  otherMusic(): boolean;
}

const native = requireOptionalNativeModule<SoundRouteModule>('SoundRoute');

/** Where the sound goes right now. Never asks for the microphone. */
export const soundRoute = (): Route => native?.now() ?? 'phone';

/** True while another app, such as Music, is playing. */
export const otherMusic = (): boolean => native?.otherMusic() ?? false;

/** Calls back each time that changes. Returns a function that stops it. */
export function onSoundRoute(changed: (to: Route) => void): () => void {
  const sub = native?.addListener('change', (e) => changed(e.to));
  return () => sub?.remove();
}

const Native = native ? requireNativeView<ViewProps & { tint?: ColorValue }>('SoundRoute') : null;

/** Apple's button that opens the list of places to play sound. Give it a size of at least 44 by 44. */
export const OutputButton = (props: ViewProps & { tint?: ColorValue }) => (Native ? createElement(Native, props) : null);
