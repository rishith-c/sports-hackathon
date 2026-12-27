// Measures any exercise from camera frames. Plain TypeScript, so the web page, the phone and a server can all use it.
// Jumps are measured by jump.ts. findMove says whether a goal is a jump or one of these moves.
export { HOLD_PIECE, MoveCounter, type CycleNumbers } from './counter';
export { findMove, MOVES, rulesFor, type Found, type MoveId } from './library';
export { checkMove, Move, MoveAnswer, type Checked, type JointName, type Position } from './move';
export { inPosition, notReady } from './body';
export { recognise, Recogniser, type Verdict } from './recognise';
export { frontOn, GET_DOWN, isPushup, NO_ARMS, NO_PLAYER, onHands, PushupCounter, pushupMissing, pushupSeen } from './pushup';
