import { NativeModule, requireNativeModule } from 'expo';
import type { AirPodsEvent } from '../../src/link';

declare class AirPodsMotionModule extends NativeModule<{ packet: (e: AirPodsEvent) => void }> {
  start(): void;
  stop(): void;
}

const native = requireNativeModule<AirPodsMotionModule>('AirPodsMotion');

/** Starts reading AirPods. Each packet is the Mac bridge's JSON. Returns a function that stops it. */
export function listenToAirPods(onPacket: (e: AirPodsEvent) => void): () => void {
  const sub = native.addListener('packet', onPacket);
  native.start();
  return () => {
    sub.remove();
    native.stop();
  };
}
