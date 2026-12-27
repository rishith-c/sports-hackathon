import { pass } from './_relay';

/** Up to three small sheets of pictures of one try. The page sends them only when the player switched that on. */
export const config = { maxDuration: 60 };
export const POST = (req: Request) => pass(req, 'look');
