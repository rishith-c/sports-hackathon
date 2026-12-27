import { NativeModule, requireNativeModule, requireNativeView } from 'expo';
import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';
import { isJump, type Exercise } from '../../../web/src/contract';
import type { BodyEvent } from '../../src/link';

export type BodyStatus = 'off' | 'starting' | 'on' | 'interrupted' | 'denied' | 'unavailable' | 'failed';

/** A jump was seen live and its film is saved. from and to are Date.now() milliseconds. */
export interface ClipEvent {
  uri: string;
  /** Film frames a second. */
  fps: number;
  from: number;
  to: number;
}

/** A measured film. All times are milliseconds: Date.now() for films made here, from 0 for any other film. */
export interface Film {
  /** The first one is the film's first picture. About 30 a second, and every film frame around take-off and landing, so the spacing is uneven. Metres. */
  events: BodyEvent[];
  fps: number;
  /** Feet leave the floor and touch it again. offMs is how far each one can be off. Null when that could not be told. */
  contact: { takeoff: number; land: number; offMs: number } | null;
  video: string;
  /** Time of the film's first picture. */
  startMs: number;
  /** The side nearest the camera: measure this one. Null when facing the camera or away from it. */
  side: 'left' | 'right' | null;
  /** Which way the player faces along x. 0 is towards or away from the camera. */
  facing: 1 | -1 | 0;
  /** How far the hips rose after take-off. A check on the height from the time in the air. */
  hipRiseCm: number | null;
  /** One plain sentence when it could not be measured. */
  problem: string | null;
}

export interface StartOptions {
  /** Back by default. */
  camera?: 'back' | 'front';
  /** Jumps are filmed at up to 240 frames a second. Everything else gets the widest view at 30 and no film. A jump when left out. */
  exercise?: Exercise;
  /** 175 when left out. Only the live frames use it: analyzeClip takes its own. */
  heightCm?: number;
}

declare class BodyPoseModule extends NativeModule<{
  body: (e: BodyEvent) => void;
  status: (e: { status: BodyStatus }) => void;
  clip: (e: ClipEvent) => void;
}> {
  requestPermission(): Promise<boolean>;
  start(o: { front: boolean; films: boolean; heightCm?: number }): Promise<BodyStatus>;
  stop(): void;
  getStatus(): BodyStatus;
  analyzeClip(uri: string, heightCm: number, jump: boolean): Promise<Film>;
}

const native = requireNativeModule<BodyPoseModule>('BodyPose');

/** Asks for the camera the first time. False when the player said no. */
export const requestPermission = () => native.requestPermission();

/** Never throws. 'unavailable' where there is no camera, as in the simulator. */
export function start(o: StartOptions = {}): Promise<BodyStatus> {
  return native.start({ front: o.camera === 'front', films: !o.exercise || isJump(o.exercise), heightCm: o.heightCm });
}

/** Camera, film, tracking and motion sensor all stop. They also stop by themselves in the background. */
export const stop = () => native.stop();

export const getStatus = () => native.getStatus();

function listen(sub: { remove(): void }) {
  return () => sub.remove();
}

/** About 30 a second while the camera runs, also when nobody is there: then confidence falls below 0.3 and seen is empty. */
export const onBody = (on: (e: BodyEvent) => void) => listen(native.addListener('body', on));
export const onStatus = (on: (s: BodyStatus) => void) => listen(native.addListener('status', (e) => on(e.status)));
/** About a second after each landing. Jumps only. */
export const onClip = (on: (c: ClipEvent) => void) => listen(native.addListener('clip', on));

const WHY: Partial<Record<BodyStatus, string>> = {
  denied: 'The camera is not allowed. You can turn it on in Settings.',
  unavailable: 'There is no camera here.',
  failed: 'The camera could not start.',
};

/** Starts the camera and hands over every tracked frame. Returns the function that stops it. */
export function watchBody(on: (e: BodyEvent) => void, fail: (why: string) => void, o?: StartOptions): () => void {
  let over = false;
  const tell = (s: BodyStatus) => {
    const why = WHY[s];
    if (why && !over) fail(why);
  };
  const offBody = onBody(on);
  const offStatus = onStatus(tell);
  start(o).catch(() => tell('failed'));
  return () => {
    over = true;
    offBody();
    offStatus();
    stop();
  };
}

/** Measures a saved film: one made here, or any other. */
export function analyzeClip(uri: string, heightCm: number, exercise: Exercise): Promise<Film> {
  return native.analyzeClip(uri, heightCm, isJump(exercise));
}

/** What the camera sees, always upright, mirrored for the front camera. whole shows all of the picture, otherwise it fills the view. */
export const BodyCameraView: ComponentType<ViewProps & { whole?: boolean }> = requireNativeView('BodyPose');
