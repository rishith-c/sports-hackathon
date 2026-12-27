// Measures any exercise from camera frames. Plain TypeScript, so the web page, the phone and a server can all use it.
// Jumps are measured by jump.ts and the basketball shot by analysis.ts. findMove says which one a goal needs.
export { HOLD_PIECE, MoveCounter, type CycleNumbers } from './counter';
export { findMove, MOVES, rulesFor, type Found, type MoveId } from './library';
export { checkMove, Move, MoveAnswer, type Checked, type JointName, type Position } from './move';
export { inPosition, notReady } from './body';
