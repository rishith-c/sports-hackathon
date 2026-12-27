import { pass } from './_relay';

/** Two small pictures per rep, only after the player opts in. */
export const config = { maxDuration: 60 };
export const POST = (req: Request) => pass(req, 'set');
