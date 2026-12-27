import { describe, expect, it, vi } from 'vitest';
import { afterEnd, clock, isAudio, move, readSession, shuffle, songTitle } from '../src/playlist/queue';
import { openLibrary } from '../src/playlist/storage';

describe('local workout playlist', () => {
  it('accepts local audio with or without a known MIME type and rejects unrelated files', () => {
    const good = { name: 'workout.M4A', size: 64000, type: 'audio/mp4' };
    expect(isAudio(good)).toBe(true);
    expect(isAudio({ ...good, type: '' })).toBe(true);
    expect(isAudio({ ...good, type: 'application/octet-stream' })).toBe(true);
    expect(isAudio({ ...good, type: 'video/mp4' })).toBe(false);
    expect(isAudio({ ...good, type: '', name: 'player.mov' })).toBe(false);
    expect(isAudio({ ...good, size: 0 })).toBe(false);
  });

  it('uses a plain filename for display even without tag metadata', () => {
    expect(songTitle('Warm_up.1.mp3')).toBe('Warm up.1');
    expect(songTitle('Warm Up')).toBe('Warm Up');
    expect(songTitle('.mp3')).toBe('Untitled track');
  });

  it('formats the playhead before metadata, while playing, and for long sessions', () => {
    expect([NaN, Infinity, -1, 7.8, 59, 60, 3666].map(clock)).toEqual(['0:00', '0:00', '0:00', '0:07', '0:59', '1:00', '61:06']);
  });

  it('keeps the selected song by identity on reorder, including duplicate titles', () => {
    const list = [{ title: 'A' }, { title: 'A' }, { title: 'B' }];
    const result = move(list, 1, 0);
    expect(result[0]).toBe(list[1]);
    expect(result[1]).toBe(list[0]);
    expect(move(list, 0, -1)).toEqual(list);
    expect(move(list, 2, 3)).toEqual(list);
  });

  it('shuffles the rest without losing, duplicating or replacing the current track', () => {
    const list = ['a', 'b', 'c', 'd'];
    const result = shuffle(list, 2, () => 0);
    expect(result[0]).toBe('c');
    expect(result.slice(1)).not.toEqual(['a', 'b', 'd']);
    expect([...result].sort()).toEqual(list);
    expect(shuffle([], -1)).toEqual([]);
    expect(shuffle(['solo'], 0)).toEqual(['solo']);
  });

  it('stops automatically at the end and respects both repeat modes', () => {
    expect(afterEnd(0, 2, 'off')).toBe(1);
    expect(afterEnd(1, 2, 'off')).toBeNull();
    expect(afterEnd(1, 2, 'all')).toBe(0);
    expect(afterEnd(1, 2, 'one')).toBe(1);
    expect(afterEnd(0, 0, 'all')).toBeNull();
  });

  it('recovers the playback position with no autoplay flag and rejects corrupt state', () => {
    const s = { id: 'a', time: 25.5, volume: 0, repeat: 'one' };
    expect(readSession(JSON.stringify({ ...s, autoplay: true }))).toEqual(s);
    expect(readSession(null)).toEqual(readSession('???'));
    expect(readSession('{"id":7,"time":-1,"volume":3,"repeat":"wrong"}')).toEqual({ id: '', time: 0, volume: 1, repeat: 'off' });
    expect(readSession('null').volume).toBe(0.7);
  });

  it('reports unavailable storage so the player can continue in memory', async () => {
    vi.stubGlobal('indexedDB', undefined);
    try { await expect(openLibrary()).rejects.toThrow(); }
    finally { vi.unstubAllGlobals(); }
  });
});
