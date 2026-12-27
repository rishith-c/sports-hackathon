export interface Song { id: string; title: string; file: Blob }
export type Repeat = 'off' | 'all' | 'one';
export interface Session { id: string; time: number; volume: number; repeat: Repeat }

export function readSession(raw: string | null): Session {
  let s: Partial<Session> = {};
  try { s = JSON.parse(raw ?? '{}') ?? {}; } catch { /* No previous session. */ }
  return {
    id: typeof s.id === 'string' ? s.id : '',
    time: Number.isFinite(s.time) && s.time! > 0 ? s.time! : 0,
    volume: Number.isFinite(s.volume) ? Math.min(1, Math.max(0, s.volume!)) : 0.7,
    repeat: s.repeat === 'all' || s.repeat === 'one' ? s.repeat : 'off',
  };
}

export function isAudio(f: Pick<File, 'type' | 'name' | 'size'>) {
  return f.size > 0 && (/^audio\//i.test(f.type) || ((!f.type || f.type === 'application/octet-stream') && /\.(mp3|m4a|wav|ogg|aac|flac|opus|aiff?)$/i.test(f.name)));
}

export function songTitle(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim() || 'Untitled track';
}

export function clock(time: number) {
  const n = Number.isFinite(time) ? Math.max(0, Math.floor(time)) : 0;
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
}

export function move<T>(songs: T[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= songs.length || to >= songs.length) return songs;
  const result = [...songs];
  result.splice(to, 0, ...result.splice(from, 1));
  return result;
}

/** Shuffle upcoming tracks without interrupting the current one. */
export function shuffle<T>(songs: T[], current: number, random = Math.random) {
  const result = move(songs, current, 0).slice();
  for (let i = result.length - 1; i > 1; i--) {
    const k = 1 + Math.floor(random() * i);
    [result[i], result[k]] = [result[k], result[i]];
  }
  return result;
}

/** Automatic playback stops at the end unless the player explicitly repeats. */
export function afterEnd(index: number, count: number, repeat: Repeat): number | null {
  if (index < 0 || index >= count) return null;
  if (repeat === 'one') return index;
  return index + 1 < count ? index + 1 : repeat === 'all' ? 0 : null;
}
