import type { Move } from '../moves';
import type { PoseFrame } from '../types';
import type { Attempt } from './types';

export function findShots(_frames: PoseFrame[]): Attempt[] { return []; }
export function findThrows(_frames: PoseFrame[]): Attempt[] { return []; }
export function findJumps(_frames: PoseFrame[], _kind: 'broadjump' | 'highjump'): Attempt[] { return []; }
export function findReps(_frames: PoseFrame[], _move: Move, _skill: string): Attempt[] { return []; }
