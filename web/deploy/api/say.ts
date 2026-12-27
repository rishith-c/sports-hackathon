import { isThere, json, pass, SHARED } from './_relay';

/** The coach's voice, made with VoiceStudio on the Mac. GET says whether it is there and loads it, POST turns one sentence into sound. */
export const config = { maxDuration: 60 };
export const GET = async (): Promise<Response> => json({ ready: await isThere('say', 'ready') }, 200, SHARED);
export const POST = (req: Request) => pass(req, 'say');
