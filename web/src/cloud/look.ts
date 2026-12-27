/**
 * Which room the athlete stands in: Mario's basketball hall, the dark gym with ?dark, or the white studio with ?studio.
 * index.html decides before anything is drawn. A page that does not say gets the studio, or the gym when it is dark.
 */
const page = globalThis.document?.documentElement?.dataset;
export const ROOM = (page?.room ?? (page?.look === 'dark' ? 'gym' : 'studio')) as 'hall' | 'gym' | 'studio';
export const HALL = ROOM === 'hall', WHITE = ROOM === 'studio';
