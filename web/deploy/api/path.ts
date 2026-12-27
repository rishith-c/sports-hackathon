import { pass } from './_relay';

export const config = { maxDuration: 60 };
export const POST = (req: Request) => pass(req, 'path');
