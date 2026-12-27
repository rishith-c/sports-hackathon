import { Asset } from 'expo-asset';
import { type AudioPlayer, createAudioPlayer, setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { AppState } from 'react-native';
import { otherMusic } from '../../modules/sound-route';
import type { CueId } from '../ai/cues';
import { type Hit, HITS, type VoiceId, VOICE } from './clips';
import { Lane, type Line, RANK } from './lane';

/**
 * Everything the player hears and feels. Each call plays its sound and its touch together, and none of them throws: if
 * audio is not there, the app goes on without it.
 *
 * iOS can keep touch silent while the camera is on, so while filming the sound carries the message.
 */

type Say = Line<VoiceId>;
type Moment = 'dip' | 'takeoff' | 'top' | 'land' | 'end';
/** The coach's own lines, next to the cues. */
export type Phrase = 'ready' | 'got-it' | 'again' | 'last-one' | 'best' | 'cant-see' | 'cant-see-feet' | 'nice-set' | 'rest';

let soundOn = true;

const quietly = (run: () => unknown) => {
  try {
    const r = run();
    if (r instanceof Promise) r.catch(() => {});
  } catch {}
};

// ---- Touch ----

const { Light, Medium, Heavy, Soft, Rigid } = Haptics.ImpactFeedbackStyle;
const touch = (style: Haptics.ImpactFeedbackStyle, afterMs = 0) => {
  if (afterMs) setTimeout(() => quietly(() => Haptics.impactAsync(style)), afterMs);
  else quietly(() => Haptics.impactAsync(style));
};

// ---- Hits ----

/** True for the moment in which the audio session is closed to give other music its level back. A play() then is lost. */
let closed = false;
let ducking: Promise<unknown> = Promise.resolve();
const whenOpen = (run: () => void) => {
  if (closed) ducking.then(() => quietly(run));
  else quietly(run);
};

interface Slot {
  player: AudioPlayer;
  /** At the start of its clip, so play() is all it needs. */
  wound: boolean;
  rewind?: ReturnType<typeof setTimeout>;
}
const slots = new Map<Hit, { next: number; list: Slot[] }>();
let lastHit = 0;

function hit(name: Hit) {
  if (!soundOn) return;
  whenOpen(() => {
    const pool = slots.get(name);
    if (!pool) return;
    const slot = pool.list[pool.next++ % pool.list.length];
    clearTimeout(slot.rewind);
    if (!slot.wound) quietly(() => slot.player.seekTo(0, 0, 0));
    slot.wound = false;
    slot.player.play();
    lastHit = Date.now() + HITS[name].ms;
    slot.rewind = setTimeout(() => {
      quietly(() => slot.player.seekTo(0, 0, 0));
      slot.wound = true;
    }, HITS[name].ms + 60);
  });
}

// ---- Voice ----

const local = new Map<number, string>();
const source = (module: number) => ({ uri: local.get(module) ?? Asset.fromModule(module).uri });

/** Two players: one speaks while the other gets the next line ready. */
const mouths: { player: AudioPlayer; clip: VoiceId | null; until: number }[] = [];
const idle = () => mouths.reduce((a, b) => (b.until < a.until ? b : a));

/** Pass every field each time: expo-audio takes the ones left out as "off", and that would silence the app on silent. */
const mode = (duck: boolean) =>
  setAudioModeAsync({
    playsInSilentMode: true,
    interruptionMode: duck ? 'duckOthers' : 'mixWithOthers',
    allowsRecording: false,
    shouldPlayInBackground: false,
    shouldRouteThroughEarpiece: false,
  });

let wantDuck = false;
let ducked = false;
/**
 * Apple lowers other music when the session starts with that option, and gives it back when the session ends. So this only
 * touches the session when there is other music to lower.
 */
function duck(on: boolean) {
  wantDuck = on;
  ducking = ducking.then(async () => {
    if (wantDuck !== on || ducked === on) return;
    if (on) {
      if (!otherMusic()) return;
      ducked = true;
      await quietlyAsync(() => mode(true));
      await quietlyAsync(() => setIsAudioActiveAsync(true));
      return;
    }
    // Closing the session cuts off whatever is sounding, so wait for a quiet moment.
    while (Date.now() < Math.max(lastHit, ...mouths.map((m) => m.until)) + 150) await new Promise((r) => setTimeout(r, 60));
    if (wantDuck) return;
    closed = true;
    await quietlyAsync(() => setIsAudioActiveAsync(false));
    await quietlyAsync(() => mode(false));
    await quietlyAsync(() => setIsAudioActiveAsync(true));
    closed = false;
    ducked = false;
  });
}

const lane = new Lane<VoiceId>({
  now: Date.now,
  after(ms, fn) {
    const t = setTimeout(() => quietly(fn), ms);
    return () => clearTimeout(t);
  },
  length: (clip) => VOICE[clip].ms,
  load(clip) {
    if (!mouths.length) return;
    const m = idle();
    m.clip = clip;
    quietly(() => m.player.replace(source(VOICE[clip].file)));
  },
  play(clip) {
    if (!mouths.length || !soundOn) return;
    const m = mouths.find((x) => x.clip === clip && x.until <= Date.now()) ?? idle();
    if (m.clip !== clip) quietly(() => m.player.replace(source(VOICE[clip].file)));
    m.until = Date.now() + VOICE[clip].ms;
    whenOpen(() => m.player.play());
    m.clip = null;
  },
  hush() {
    for (const m of mouths) {
      m.until = 0;
      quietly(() => m.player.pause());
    }
  },
  talking: (on) => {
    if (soundOn || !on) duck(on);
  },
});

const has = (id: string): id is VoiceId => id in VOICE;
const line = (clip: VoiceId, rank: number, patience: number, then?: Say): Say => ({ clip, rank, patience, then });
const say = (l: Say) => quietly(() => soundOn && lane.say(l));
const cueLine = (id: CueId) => line(id, RANK.cue, 2500);

// ---- Getting ready ----

let ready: Promise<void> | null = null;
async function load() {
  await quietlyAsync(() => mode(false));
  await quietlyAsync(() => setIsAudioActiveAsync(true));
  const fetch = async (module: number) => {
    const a = await Asset.fromModule(module).downloadAsync();
    if (a.localUri) local.set(module, a.localUri);
  };
  const options = { updateInterval: 60_000, keepAudioSessionActive: true };
  await Promise.all(
    (Object.keys(HITS) as Hit[]).map((name) =>
      quietlyAsync(async () => {
        await fetch(HITS[name].file);
        const list = Array.from({ length: HITS[name].at_once }, () => ({ player: createAudioPlayer(source(HITS[name].file), options), wound: true }));
        slots.set(name, { next: 0, list });
      }),
    ),
  );
  quietly(() => {
    for (let i = 0; i < 2; i++) mouths.push({ player: createAudioPlayer(null, options), clip: null, until: 0 });
  });
  const clips = Object.entries(VOICE);
  const soon = clips.filter(([id]) => !/^n\d{2,3}$/.test(id));
  await Promise.all(soon.map(([, c]) => quietlyAsync(() => fetch(c.file))));
  // The bigger numbers come after, one by one: nobody needs them in the first seconds.
  void (async () => {
    for (const [, c] of clips) if (!local.has(c.file)) await quietlyAsync(() => fetch(c.file));
  })();
  AppState.addEventListener('change', (s) => {
    if (s === 'active') quietly(() => mode(ducked).then(() => setIsAudioActiveAsync(true)));
  });
}
async function quietlyAsync(run: () => Promise<unknown>) {
  try {
    await run();
  } catch {}
}

// ---- What the app calls ----

let counting: ((finished: boolean) => void) | null = null;
let lastCantSee = 0;
let lastXp = 0;

export const feel = {
  /** Loads the sounds. Call it once when the app opens; calling it again is free. */
  prepare(): Promise<void> {
    ready ??= load();
    return ready;
  },
  /** The switch in settings. Off keeps the touch and drops every sound. */
  setSound(on: boolean) {
    soundOn = on;
    if (!on) quietly(() => lane.stop());
  },

  // The lesson screens
  /** A button goes down. */
  tap() {
    hit('tap');
    touch(Soft);
  },
  right() {
    hit('right');
    quietly(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
  },
  /** Low and soft. Never the phone's "error" buzz. */
  wrong() {
    hit('wrong');
    touch(Soft);
  },
  star(n: 1 | 2 | 3) {
    hit(`star-${n}`);
    touch(n === 1 ? Light : n === 2 ? Medium : Heavy);
  },
  /** Once per step while XP counts up. Calls closer together than 70 ms are left out. */
  xp() {
    if (Date.now() - lastXp < 70) return;
    lastXp = Date.now();
    hit('xp');
    quietly(() => Haptics.selectionAsync());
  },
  lessonDone() {
    hit('lesson-done');
    touch(Light);
    touch(Light, 110);
    touch(Medium, 220);
    touch(Heavy, 360);
  },
  streak() {
    hit('streak');
    touch(Light);
    touch(Light, 70);
    touch(Light, 135);
    touch(Heavy, 200);
  },
  unlock() {
    hit('unlock');
    touch(Light, 50);
    touch(Medium, 250);
  },

  // The replay. Call each one as the picture shows it.
  moment(at: Moment) {
    if (at === 'dip') touch(Soft);
    else if (at === 'takeoff') {
      hit('takeoff');
      touch(Light);
      touch(Medium, 70);
    } else if (at === 'land') {
      hit('land');
      touch(Heavy);
    } else if (at === 'end') {
      hit('number');
      touch(Rigid);
    }
    // top: nothing on purpose. The quiet is the moment.
  },

  // The coach
  say(what: Phrase) {
    say(what === 'cant-see' || what === 'cant-see-feet' ? line(what, RANK.cue, 2500) : line(what, RANK.moment, 5000));
  },
  /** The one thing to change. */
  cue(id: CueId | null) {
    if (id && has(id)) say(cueLine(id));
  },
  /** Says a height or distance, 1 to 299. Pass the same rounded number the screen shows. */
  measured(value: number, best = false) {
    const id = `n${Math.round(value)}`;
    const after = best ? line('best', RANK.moment, 5000) : undefined;
    if (has(id)) say(line(id, RANK.moment, 5000, after));
    else if (after) say(after);
  },
  /** At most once every eight seconds, so it can be called on every frame. */
  cantSeeYou(feet = false) {
    if (Date.now() - lastCantSee < 8000) return;
    lastCantSee = Date.now();
    feel.say(feet ? 'cant-see-feet' : 'cant-see');
  },

  /**
   * Three, two, one, go: 3 at once, then one a second. The ticks run on their own clock, so they come even with no sound.
   * Gives true at go, false if stop() or a new countdown ended it.
   */
  countdown(onTick?: (n: 3 | 2 | 1 | 0) => void): Promise<boolean> {
    counting?.(false);
    return new Promise((done) => {
      const timers: ReturnType<typeof setTimeout>[] = [];
      const end = (finished: boolean) => {
        timers.forEach(clearTimeout);
        if (counting === end) counting = null;
        done(finished);
      };
      counting = end;
      const word = { 3: 'n3', 2: 'n2', 1: 'n1', 0: 'go' } as const;
      const tick = (n: 3 | 2 | 1 | 0) => {
        if (soundOn) quietly(() => lane.cutIn(line(word[n], RANK.moment, 0)));
        hit(n ? 'count' : 'number');
        touch(n ? Medium : Heavy);
        quietly(() => onTick?.(n));
        if (!n) end(true);
      };
      ([2, 1, 0] as const).forEach((n, i) => timers.push(setTimeout(() => tick(n), (i + 1) * 1000)));
      tick(3);
    });
  },
  /** Ends a countdown and whatever is being said. */
  stop() {
    counting?.(false);
    quietly(() => lane.stop());
  },

  // Squats and push-ups
  repGood() {
    hit('rep');
    touch(Medium);
  },
  repMissed(id: CueId | null) {
    hit('wrong');
    touch(Soft);
    feel.cue(id);
  },
  /** The number, if it can still be said in time. A cue goes first. */
  count(n: number) {
    const id = `n${n}`;
    if (has(id)) say(line(id, RANK.number, 600));
  },
  lastOne() {
    say(line('last-one', RANK.note, 900));
  },
  setDone(rest: boolean) {
    hit('number');
    touch(Heavy);
    say(line('nice-set', RANK.moment, 5000, rest ? line('rest', RANK.moment, 5000) : undefined));
  },
  restOver() {
    hit('unlock');
    touch(Medium);
  },
  gameDone() {
    feel.lessonDone();
  },
};

export type Feel = typeof feel;
