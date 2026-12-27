import { newProgress, readProgress, type Progress } from './progress';

/** Keeps progress in the browser. Web only. */
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const KEY = 'somatic.progress';

export function loadProgress(store?: Store): Progress {
  try { return readProgress((store ?? localStorage).getItem(KEY)); } catch { return newProgress(); }
}

/** False when the browser would not save, for example because storage is full or switched off. */
export function saveProgress(p: Progress, store?: Store): boolean {
  try { (store ?? localStorage).setItem(KEY, JSON.stringify(p)); return true; } catch { return false; }
}
