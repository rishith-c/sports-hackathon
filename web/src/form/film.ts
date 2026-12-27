import type { FilmTools } from './session';

/** The camera and film files. */
export const film: FilmTools = {
  open: () => Promise.reject(new Error('not ready')),
  read: () => Promise.reject(new Error('not ready')),
};
