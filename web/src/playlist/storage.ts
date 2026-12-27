import type { Song } from './queue';

// Audio stays in this browser. Reordering only writes a small list of IDs.
export async function openLibrary() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('somatic.playlist', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('songs', { keyPath: 'id' });
      request.result.createObjectStore('list');
    };
    request.onerror = request.onblocked = () => reject(new Error('Playlist storage unavailable'));
    request.onsuccess = () => resolve(request.result);
  });
  db.onversionchange = () => db.close();
  return {
    load: () => new Promise<Song[]>((resolve, reject) => {
      const tx = db.transaction(['songs', 'list']);
      const files = tx.objectStore('songs').getAll(), ids = tx.objectStore('list').get('order');
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        const byId = new Map<string, Song>();
        for (const s of files.result) {
          if (s?.file instanceof Blob && typeof s.id === 'string' && typeof s.title === 'string') byId.set(s.id, s);
        }
        const list: unknown[] = Array.isArray(ids.result) ? ids.result : [];
        resolve(list.flatMap(id => typeof id === 'string' ? byId.get(id) ?? [] : []));
      };
    }),
    save: (songs: Song[], added: Song[], removed?: string) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['songs', 'list'], 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      const files = tx.objectStore('songs');
      for (const s of added) files.put(s);
      if (removed) files.delete(removed);
      tx.objectStore('list').put(songs.map(s => s.id), 'order');
    }),
  };
}
