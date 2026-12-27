import { isThere, json, SHARED } from './_relay';

/** Is Astra there for the public page? Not called `ready`: that word also turns on the films and the ears, which only work on the laptop. */
export const GET = async (): Promise<Response> => json({ online: await isThere('health', 'astra') }, 200, SHARED);
