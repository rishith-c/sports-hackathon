import '../ui/tokens.css';
import './playlist.css';
import { afterEnd, clock, isAudio, move, readSession, shuffle, songTitle, type Song } from './queue';
import { openLibrary } from './storage';

const paths = {
  close: 'M6 6l12 12M6 18L18 6',
  plus: 'M12 5v14M5 12h14',
  play: 'M7 4.5 19 12 7 19.5Z',
  pause: 'M8 5v14M16 5v14',
  prev: 'M5 5v14M19 5 8 12l11 7Z',
  next: 'M19 5v14M5 5l11 7-11 7Z',
  shuffle: 'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3.2-1.2 4.5-3M14 9c1.2-2 2.3-3 4-3h3m-3-3 3 3-3 3',
  repeat: 'M6 8 3 5l3-3M3 5h13a5 5 0 0 1 5 5v2m-3 4 3 3-3 3m3-3H8a5 5 0 0 1-5-5v-2',
  one: 'M6 8 3 5l3-3M3 5h13a5 5 0 0 1 5 5v2m-3 4 3 3-3 3m3-3H8a5 5 0 0 1-5-5v-2M10 10l2-1v6',
  volume: 'M3 9h4l5-4v14l-5-4H3ZM16 9q3 3 0 6m3-9q6 6 0 12',
  mute: 'M3 9h4l5-4v14l-5-4H3ZM16 10l5 5m-5 0 5-5',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  note: 'M9 17V6l11-2v11M9 9l11-2M9 17a3.5 2.6 0 1 1-7 0 3.5 2.6 0 1 1 7 0m11-2a3.5 2.6 0 1 1-7 0 3.5 2.6 0 1 1 7 0',
};
type Icon = keyof typeof paths;
function icon(name: Icon) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  s.dataset.icon = name;
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', paths[name]); s.append(p); return s;
}
function label(b: HTMLElement, title: string) {
  b.setAttribute('aria-label', title); b.title = title;
}
function button(title: string, name: Icon, click: () => void) {
  const b = document.createElement('button');
  b.type = 'button'; label(b, title); b.append(icon(name)); b.onclick = click; return b;
}

const KEY = 'somatic.playback';
const triggers = new Set<HTMLButtonElement>();

/** The player and its database stay unloaded until the first click. */
export function playlistButton() {
  const trigger = document.createElement('button');
  const word = document.createElement('span');
  word.textContent = 'Playlist';
  label(trigger, 'Workout playlist');
  trigger.append(icon('note'), word);
  mountPlaylist(trigger);
  return trigger;
}
let player: ReturnType<typeof createPlayer> | undefined;

/** Any number of pages can open the same queue without creating another player. */
export function mountPlaylist(trigger: HTMLButtonElement): void {
  if (triggers.has(trigger)) return;
  // Film panels replace their header when changing phases.
  for (const button of triggers) if (!button.isConnected) triggers.delete(button);
  triggers.add(trigger);
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.classList.add('playlist-trigger');
  trigger.addEventListener('click', () => {
    triggers.add(trigger);
    player ??= createPlayer();
    player.open(trigger);
  });
  if (player) player.describe(trigger);
}

function createPlayer() {
  const panel = document.createElement('dialog');
  panel.className = 'so playlist';
  panel.setAttribute('aria-labelledby', 'playlist-title');
  // Only fixed UI goes here. File names always use textContent.
  panel.innerHTML = `
    <div class="pl-inside">
      <div class="pl-top"><h2 id="playlist-title">Workout playlist</h2></div>
      <input type="file" multiple accept="audio/*,.m4a,.mp3,.wav,.flac,.ogg,.opus,.aac,.aif,.aiff" hidden>
      <div class="pl-deck">
        <div class="pl-disc" aria-hidden="true"></div>
        <div class="pl-info" aria-live="polite" aria-atomic="true"><span></span><h3 dir="auto"></h3></div>
      </div>
      <div class="pl-player" hidden>
        <div class="pl-time"><span>0:00</span><input type="range" aria-label="Track position" step="0.1" min="0" value="0"><span>0:00</span></div>
        <div class="pl-controls"></div>
        <div class="pl-volume"><input type="range" aria-label="Volume" min="0" max="1" step="0.01"></div>
      </div>
      <div class="pl-head"><h3>Queue</h3></div>
      <ol aria-label="Playlist tracks"></ol>
      <div class="pl-message" role="status"></div>
      <p class="pl-privacy"></p>
    </div>`;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const audio = new Audio();
  audio.preload = 'metadata';
  const input = get<HTMLInputElement>('[type=file]'), position = get<HTMLInputElement>('.pl-time input');
  const volume = get<HTMLInputElement>('.pl-volume input'), rows = get('ol'), note = get('.pl-message');
  const deck = get('.pl-info'), privacy = get('.pl-privacy');
  get('.pl-disc').append(icon('note'));
  let songs: Song[] = [], current = -1, playing = false, url = '', resume = 0;
  let db: Awaited<ReturnType<typeof openLibrary>> | undefined;
  let prefs = readSession(null);
  try { prefs = readSession(localStorage.getItem(KEY)); } catch { /* Memory only. */ }
  let repeat = prefs.repeat, previousVolume = prefs.volume || 0.7, savedAt = 0;
  const persist = () => {
    const s = { id: songs[current]?.id ?? '', time: resume || audio.currentTime || 0, volume: audio.volume, repeat };
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* Playback still works. */ }
    savedAt = Date.now();
  };
  const temporary = () => {
    db = undefined;
    privacy.textContent = 'Browser storage is unavailable. Changes last for this tab only.';
  };
  const save = (added: Song[] = [], removed?: string) => {
    persist();
    void db?.save(songs, added, removed).catch(temporary);
  };
  const close = button('Close playlist', 'close', () => panel.close());
  const add = button('Add audio files', 'plus', () => input.click());
  add.className = 'pl-add'; add.append('Add music'); add.disabled = true;
  get('.pl-top').append(close); get('.pl-head').append(add);

  const play = button('Play', 'play', () => audio.paused ? start() : audio.pause());
  play.className = 'pl-play';
  const prev = button('Previous track', 'prev', () => step(-1)), next = button('Next track', 'next', () => step(1));
  const mix = button('Shuffle upcoming tracks', 'shuffle', () => {
    songs = shuffle(songs, current); current = 0; queue(); save();
  });
  const loop = button('Repeat all', 'repeat', () => {
    repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off'; showRepeat(); persist();
  });
  function showRepeat() {
    loop.setAttribute('aria-pressed', String(repeat !== 'off'));
    label(loop, repeat === 'off' ? 'Repeat all' : repeat === 'all' ? 'Repeating all. Repeat one' : 'Repeating one. Turn repeat off');
    loop.replaceChildren(icon(repeat === 'one' ? 'one' : 'repeat'));
  }
  get('.pl-controls').append(mix, prev, play, next, loop);
  const mute = button('Mute', 'volume', () => {
    if (audio.volume) { previousVolume = audio.volume; audio.volume = 0; }
    else audio.volume = previousVolume;
  });
  get('.pl-volume').prepend(mute);
  function showVolume() {
    volume.value = String(audio.volume);
    volume.setAttribute('aria-valuetext', Math.round(audio.volume * 100) + '%');
    mute.replaceChildren(icon(audio.volume ? 'volume' : 'mute'));
    label(mute, audio.volume ? 'Mute' : 'Unmute');
  }
  audio.volume = prefs.volume;
  volume.oninput = () => { audio.volume = Number(volume.value); };
  audio.onvolumechange = () => { showVolume(); if (!add.disabled) persist(); };

  function describe(b: HTMLButtonElement) {
    b.toggleAttribute('data-playing', playing);
    label(b, playing && songs[current] ? 'Playlist, playing ' + songs[current].title : 'Workout playlist');
  }
  // Headphone and keyboard media buttons are useful while exercising. Install
  // these handlers only after a deliberate Play, and release the empty queue.
  let mediaId = '';
  function media(song: Song | undefined) {
    if (!('mediaSession' in navigator) || (!mediaId && !playing)) return;
    const session = navigator.mediaSession;
    if (song?.id !== mediaId) {
      if (!mediaId || !song) {
        const actions: [MediaSessionAction, () => void][] = [
          ['play', start], ['pause', () => audio.pause()], ['previoustrack', () => step(-1)], ['nexttrack', () => step(1)],
        ];
        for (const [key, action] of actions) {
          try { session.setActionHandler(key, song ? action : null); } catch { /* Optional action. */ }
        }
      }
      mediaId = song?.id ?? '';
      if ('MediaMetadata' in window) session.metadata = song ? new MediaMetadata({ title: song.title, album: 'Workout playlist' }) : null;
    }
    session.playbackState = playing ? 'playing' : song ? 'paused' : 'none';
  }
  function status() {
    const s = songs[current];
    playing = !!s && !audio.paused && !audio.ended && !audio.error;
    try { media(s); } catch { /* The on-screen controls still work. */ }
    panel.toggleAttribute('data-playing', playing);
    label(play, playing ? 'Pause' : 'Play');
    play.replaceChildren(icon(playing ? 'pause' : 'play'));
    deck.firstElementChild!.textContent = s ? (playing ? 'Playing' : 'Ready') + ' · ' + (current + 1) + ' of ' + songs.length : 'Music from your device';
    deck.lastElementChild!.textContent = s?.title ?? 'Choose your training music';
    for (const b of triggers) { if (!b.isConnected) triggers.delete(b); else describe(b); }
    Array.from(rows.children).forEach((row, i) => {
      if (i === current) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
      label(row.firstElementChild as HTMLElement, (i === current && playing ? 'Pause ' : 'Play ') + songs[i].title);
    });
  }

  function timeline() {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    position.disabled = !duration; position.max = String(duration);
    position.value = String(resume || audio.currentTime || 0);
    const at = clock(Number(position.value)), end = clock(duration);
    position.setAttribute('aria-valuetext', at + ' of ' + end);
    position.previousElementSibling!.textContent = at;
    position.nextElementSibling!.textContent = end;
  }
  position.oninput = () => { resume = 0; audio.currentTime = Number(position.value); timeline(); };
  position.onchange = persist;
  function select(index: number, time = 0) {
    audio.pause();
    if (url) URL.revokeObjectURL(url);
    current = index; resume = time; url = ''; note.textContent = '';
    if (songs[index]) { url = URL.createObjectURL(songs[index].file); audio.src = url; }
    else { audio.removeAttribute('src'); audio.load(); }
    timeline();
  }
  function start() {
    if (!url) return;
    const src = url;
    if (audio.error) audio.load();
    note.textContent = '';
    void audio.play().catch((e: DOMException) => {
      if (url !== src || e.name === 'AbortError') return;
      note.textContent = e.name === 'NotAllowedError' ? 'Press Play to start the music.' : 'This track could not play. Try another audio file.';
      status();
    });
  }
  function step(delta: number) {
    if (!songs.length) return;
    select((current + delta + songs.length) % songs.length); status(); start(); persist();
  }
  audio.onloadedmetadata = () => {
    if (resume && resume < audio.duration) audio.currentTime = resume;
    resume = 0; timeline();
  };
  audio.ondurationchange = timeline;
  audio.ontimeupdate = () => { if (panel.open) timeline(); if (Date.now() - savedAt > 4000) persist(); };
  audio.onplay = audio.onpause = () => { status(); persist(); };
  audio.onerror = () => {
    if (url && audio.error) { note.textContent = 'This file cannot play here. Try an MP3 or WAV file.'; status(); }
  };
  audio.onended = () => {
    const i = afterEnd(current, songs.length, repeat);
    if (i === null) { audio.currentTime = 0; status(); persist(); return; }
    if (i === current) audio.currentTime = 0;
    else select(i);
    status(); start(); persist();
  };

  function queue() {
    const empty = !songs.length;
    panel.toggleAttribute('data-empty', empty);
    get('.pl-player').hidden = rows.hidden = empty;
    get('.pl-head h3').textContent = empty ? 'Select one or more audio files' : 'Queue';
    prev.disabled = next.disabled = songs.length < 2;
    mix.disabled = songs.length < 3;
    rows.replaceChildren(...songs.map((s, i) => {
      const li = document.createElement('li'), name = document.createElement('button');
      name.type = 'button'; name.className = 'pl-name';
      const n = document.createElement('span'), title = document.createElement('span');
      n.textContent = String(i + 1); title.dir = 'auto'; title.textContent = s.title; name.append(n, title);
      name.onclick = () => {
        if (current === i) { play.click(); return; }
        select(i); status(); start(); persist();
      };
      const shift = (delta: number) => {
        const active = songs[current];
        songs = move(songs, i, i + delta); current = songs.indexOf(active);
        queue(); save();
        const row = rows.children[i + delta];
        (row.querySelector('button:not(:disabled)[data-move="' + delta + '"]') as HTMLElement ?? row.firstElementChild as HTMLElement).focus();
      };
      const up = button('Move ' + s.title + ' up', 'up', () => shift(-1));
      const down = button('Move ' + s.title + ' down', 'down', () => shift(1));
      up.disabled = !i; down.disabled = i === songs.length - 1; up.dataset.move = '-1'; down.dataset.move = '1';
      const remove = button('Remove ' + s.title, 'close', () => {
        const resumePlayback = playing && current === i;
        songs.splice(i, 1);
        if (i === current) select(Math.min(i, songs.length - 1));
        else if (i < current) current--;
        queue(); save([], s.id);
        if (resumePlayback) start();
        ((rows.children[Math.min(i, songs.length - 1)]?.firstElementChild as HTMLElement) ?? add).focus();
      });
      li.append(name, up, down, remove); return li;
    }));
    status();
  }

  input.onchange = () => {
    const files = Array.from(input.files ?? []); input.value = '';
    if (!files.length) return;
    const added = files.filter(isAudio).map(file => ({ file, id: crypto.randomUUID(), title: songTitle(file.name) }));
    songs.push(...added);
    if (current < 0 && songs.length) select(0);
    if (files.length !== added.length) note.textContent = 'Some files were empty or were not audio.';
    queue(); save(added);
  };
  panel.onkeydown = e => e.stopPropagation();
  panel.onclick = e => { if (e.target === panel) panel.close(); };
  document.body.append(panel);
  showRepeat(); showVolume(); queue();
  privacy.textContent = 'Music stays in this browser.';
  void (async () => {
    try { db = await openLibrary(); songs = await db.load(); }
    catch { temporary(); }
    if (songs.length) {
      const i = songs.findIndex(s => s.id === prefs.id);
      select(Math.max(0, i), i < 0 ? 0 : prefs.time);
    }
    add.disabled = false; queue();
  })();
  window.addEventListener('pagehide', () => { if (!add.disabled) persist(); });
  return {
    describe,
    open(trigger: HTMLButtonElement) {
      timeline();
      if (!panel.open) panel.showModal();
      panel.onclose = () => { if (!add.disabled) persist(); trigger.focus(); };
      (songs.length ? play : add.disabled ? close : add).focus();
    },
  };
}
