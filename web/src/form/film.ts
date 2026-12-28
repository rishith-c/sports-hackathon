import { liveTracker, type LiveTracker } from './live-tracker';
import { delegateFor, openBody, type Body } from '../app/track';
import { Camera as Device, type CameraState } from '../camera';
import { J, type PoseFrame } from '../types';
import { CameraProblem, type Camera, type FilmTools } from './session';
import type { Picture } from './types';

/**
 * Films in and bodies out. Everything stays in this page: a recording and a clip are only ever a link inside it.
 * The camera itself is Rishith's camera.ts: an iPhone first, then the laptop's own.
 */

const LOST = 'The camera is gone. Bring the iPhone close, or pick another camera.';
const CHANGED = 'The camera changed. Stop and start a new recording.';
const STEP_BACK = 'Step back, your whole body has to fit in the picture.';
/** At a third of the picture's height the tracker sees nobody. */
const COME_CLOSER = 'Stand so that you fill at least half of the picture.';
const ALONE_MS = 1500;
const OPEN_MS = 30_000;
const TRACKER_FAILED = 'Body tracking could not start. Check your connection and try again.';
/** The longest film that is read, in seconds. */
const MOST_FILM = 60;
const TYPES = ['video/mp4;codecs=avc1.640028', 'video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

/** One tracker that is ready before anybody needs it: loading takes a second or two. */
let spare: Promise<LiveTracker> | null = null;
let release: ReturnType<typeof setTimeout> | undefined;
function dropSpare() {
  clearTimeout(release);
  void spare?.then(t => t.close(), () => {});
  spare = null;
}
function warm() {
  if (spare) return;
  const opening = spare = liveTracker();
  void opening.catch(() => { if (spare === opening) dropSpare(); });
  release = setTimeout(dropSpare, 30_000);
}
function takeTracker() {
  clearTimeout(release);
  const ready = spare ?? liveTracker();
  spare = null;
  return ready;
}

/** What to do when the camera was refused. Every browser keeps its switch in another place. */
const ALLOW = navigator.userAgent.includes('Chrome/')
  ? 'The camera is not allowed yet. Click the camera sign in the address bar, choose Allow, then press Try again.'
  : 'The camera is not allowed yet. Press Try again, then Allow. If nothing asks you, open System Settings, Privacy & Security, Camera, and turn on this app.';
const NO_CAMERA = 'No camera found. Bring the iPhone close, with Wi-Fi and Bluetooth on, or upload a clip.';
/** Asks for the camera while the player's own click still counts. A browser may refuse a question that comes later. */
async function ask() {
  if (!navigator.mediaDevices?.getUserMedia) throw new CameraProblem('This page can only use a camera on localhost or https. You can upload a clip.');
  try {
    // Hand this live stream to Camera. Reopening the same device can trigger a second prompt.
    const pending = navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } }, audio: false,
    });
    return await new Promise<MediaStream>((resolve, reject) => {
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        reject(new CameraProblem('Camera permission is still pending. Try again, or upload a clip.'));
      }, OPEN_MS);
      pending.then(stream => {
        clearTimeout(timer);
        if (late) stream.getTracks().forEach(t => t.stop());
        else resolve(stream);
      }, error => { clearTimeout(timer); reject(error); });
    });
  } catch (e) {
    if (e instanceof CameraProblem) throw e;
    const name = (e as { name?: string } | null)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new CameraProblem(ALLOW);
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new CameraProblem(NO_CAMERA);
    // Anything else, such as a camera that another app holds, may still work with one of the other cameras.
  }
}

/** One recording: the film and the bodies in it, both from the same moment on. */
class Take {
  readonly begun = performance.now();
  readonly frames: PoseFrame[] = [];
  private parts: Blob[] = [];
  private recorder: MediaRecorder | null = null;
  private ended: Promise<void> = Promise.resolve();

  constructor(readonly stream: MediaStream | null) {
    // Without a recorder the bodies are still graded. Only the film beside the athlete is missing then.
    try {
      const track = stream?.getVideoTracks()[0], type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      if (!track || !type) return;
      const recorder = new MediaRecorder(new MediaStream([track]), { mimeType: type, videoBitsPerSecond: 6_000_000 });
      recorder.ondataavailable = (e) => { if (e.data.size) this.parts.push(e.data); };
      this.ended = new Promise((done) => { recorder.onstop = () => done(); recorder.onerror = () => done(); });
      recorder.start(1000);
      this.recorder = recorder;
    } catch { this.recorder = null; }
  }

  add(f: PoseFrame) { const t = f.t - this.begun; if (t >= 0) this.frames.push({ ...f, t }); }

  /** The film as a link for this page, or null. Never fails and never hangs. */
  async end(): Promise<string | null> {
    if (!this.recorder) return null;
    try { if (this.recorder.state !== 'inactive') this.recorder.stop(); } catch { /* It ended by itself. */ }
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 3000);
      void this.ended.then(() => { clearTimeout(timer); done(); });
    });
    const film = new Blob(this.parts, { type: this.recorder.mimeType });
    return film.size ? URL.createObjectURL(film) : null;
  }
}

async function open(skill?: string): Promise<Camera> {
  const pushup = skill === 'pushup';
  const arms = ['shot', 'throw', 'pound', 'crossover', 'betweenlegs', 'behindback', 'inandout'].includes(skill ?? '');
  const jump = skill === 'broadjump' || skill === 'highjump';
  const mode = arms || jump ? 'partial' : pushup;
  const initial = await ask();
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.autoplay = true;
  let tracker: LiveTracker | null = null, state: CameraState | null = null, closed = false, settling = true, take: Take | null = null;
  let last = -Infinity, seenAt = performance.now(), near = false, picture = '', said = '';
  let tell: (f: PoseFrame | null) => void = () => {}, changed: ((c: { cameras: CameraState['cameras']; cameraId: string | null; hint: string | null }) => void) | null = null;
  let ready: () => void = () => {}, refuse: (e: Error) => void = () => {};
  const first = new Promise<void>((done, fail) => { ready = done; refuse = fail; });
  // A cached camera size lets start() finish before its first video frame.
  // Conversely, the first picture can arrive while the model is downloading.
  const checkReady = () => { if (tracker && state?.phase === 'live') ready(); };

  const say = () => {
    if (!state || !changed || closed) return;
    const hint = take && take.stream !== device.stream ? CHANGED : state.phase === 'lost' ? LOST : state.phase !== 'live' ? null : near || (tracker && performance.now() - seenAt > ALONE_MS)
      ? pushup ? 'Move so the camera can see your shoulders and arms.' : arms ? 'Keep your shoulders, hips and hands in view.'
      : jump && near ? 'Step back so your feet stay in view through landing.' : near ? STEP_BACK : COME_CLOSER
      : null;
    const next = { cameras: state.cameras, cameraId: state.current?.id ?? null, hint }, key = JSON.stringify(next);
    if (key !== said) { said = key; changed(next); }
  };
  const device = new Device(video, (t) => {
    if (!tracker || closed || t <= last) return;
    // A dead track can still be replaced during a hold. Its pictures are not in this film.
    if (take && take.stream !== device.stream) { tell(null); say(); return; }
    if (state?.phase !== 'live') return;
    // Another camera or another size: the floor is somewhere else now.
    const now = `${state?.current?.id} ${video.videoWidth} ${video.videoHeight}`;
    if (now !== picture) { picture = now; tracker.reset(); }
    last = t;
    const source = device.stream, recording = take;
    tracker.read(video, t, ({ frame: tracked, framing, hidden }) => {
      // A cropped ankle must not erase a release or a dribble. For jumps the
      // two-percent margin is guidance only. Keep actual gaps in the footage.
      const missing = (i: number) => hidden.includes(i);
      const cropped = arms ? [J.leftHip, J.rightHip, J.leftShoulder, J.rightShoulder].some(missing)
        || (missing(J.leftWrist) && missing(J.rightWrist))
        : jump && [J.leftHip, J.rightHip, J.leftKnee, J.rightKnee, J.leftAnkle, J.rightAnkle].some(missing);
      const frame = tracked && cropped ? null : tracked && hidden.length ? { ...tracked, hidden } : tracked;
      if (closed || source !== device.stream || picture !== now || recording !== take
          || frame === undefined || state?.phase !== 'live' || document.hidden) return;
      if (frame) { seenAt = performance.now(); recording?.add(frame); }
      near = cropped || (!frame && !!framing.tooClose);
      tell(frame); say();
    }, mode);
  }, (s) => {
    state = s;
    if (s.phase === 'live') checkReady();
    if (s.phase === 'blocked') refuse(new CameraProblem(ALLOW));
    if (s.phase === 'none') refuse(new CameraProblem(NO_CAMERA));
    if (s.phase === 'lost') { tell(null); refuse(new CameraProblem(LOST)); }
    say();
  });
  /** It shows a picture early, and may open the camera again to get more pictures a second. A recording has to wait for that. */
  const settle = async (run: Promise<void>) => { settling = true; try { await run; } finally { settling = false; } };
  const close = () => { if (closed) return; closed = true; device.hold = false; device.stop(); tracker?.close(); void take?.end().then((film) => film && URL.revokeObjectURL(film)); take = null; };

  const timeout = setTimeout(() => refuse(new CameraProblem(
    state?.phase === 'live' ? TRACKER_FAILED : 'No picture came. Try again, or upload a clip.',
  )), OPEN_MS);
  try {
    void settle(device.start(initial)).catch(refuse);
    void takeTracker().then((b) => {
      if (closed) return b.close();
      tracker = b; seenAt = performance.now(); checkReady();
    }, () => refuse(new CameraProblem(TRACKER_FAILED)));
    await first;
  } catch (e) { close(); throw e; }
  finally { clearTimeout(timeout); }
  return {
    video, close, busy: () => settling || !tracker || state?.phase !== 'live',
    onFrame: (t) => { tell = t; }, onChange: (t) => { changed = t; said = ''; say(); },
    use: async (id) => { if (!closed && !take) await settle(device.choose(id)); },
    record: () => {
      if (closed || take || state?.phase !== 'live') return;
      device.hold = true;
      take = new Take(device.stream);
    },
    stop: async () => {
      const done = take; take = null; device.hold = false;
      return done ? { frames: done.frames, film: await done.end(), start: done.begun } : { frames: [], film: null };
    },
  };
}

const once = (video: HTMLVideoElement, name: 'loadeddata' | 'seeked' | 'durationchange', ms: number) => new Promise<boolean>((done, fail) => {
  const end = (then: () => void) => { clearTimeout(timer); video.removeEventListener(name, yes); video.removeEventListener('error', no); then(); };
  const yes = () => end(() => done(true)), no = () => end(() => fail(new Error('This browser cannot play the film.'))), timer = setTimeout(() => end(() => done(false)), ms);
  video.addEventListener(name, yes); video.addEventListener('error', no);
});
async function seek(video: HTMLVideoElement, t: number) { const there = once(video, 'seeked', 5000); video.currentTime = t; return there; }

/** Reads a film picture by picture. It seeks and does not play, so a busy laptop is only slower and loses nothing. */
async function read(file: File, tell: (done: number, soFar: PoseFrame[]) => void, stopped: () => boolean, skill?: string): Promise<{ frames: PoseFrame[]; film: string | null }> {
  const url = URL.createObjectURL(file), video = document.createElement('video'), frames: Picture[] = [];
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  // A browser may skip the pictures of a film that is not on the page.
  video.style.cssText = 'position:fixed;left:0;bottom:0;width:4px;height:4px;opacity:.01;pointer-events:none';
  let tracker: Body | null = null, whole = false;
  try {
    document.body.append(video);
    const loaded = once(video, 'loadeddata', 20_000);
    video.src = url;
    if (!(await loaded)) throw new Error('The film did not load.');
    // A film recorded in a browser does not say how long it is until somebody goes to its end.
    if (!Number.isFinite(video.duration)) await seek(video, 1e7);
    const long = Math.min(MOST_FILM, Number.isFinite(video.duration) ? video.duration : video.currentTime);
    if (!(long > 0)) throw new Error('The film is empty.');
    dropSpare();
    tracker = await openBody();
    const rate = Math.min(delegateFor(navigator.userAgent) === 'CPU' ? 20 : 30, long <= 20 ? 30 : long <= 40 ? 20 : 15), count = Math.max(1, Math.floor(long * rate));
    let missed = 0;
    for (let i = 0; i < count; i++) {
      if (stopped()) return { frames, film: null };
      const t = ((i + 0.5) / rate);
      if (!(await seek(video, t))) { if (++missed > 3) throw new Error('The film stopped.'); continue; }
      const { frame, hidden } = tracker.read(video, t * 1000 + 1, skill === 'pushup' ? 'pushup' : false);
      if (frame) frames.push(hidden.length ? { ...frame, t: t * 1000, hidden } : { ...frame, t: t * 1000 });
      tell((i + 1) / count, frames);
    }
    whole = true;
    return { frames, film: url };
  } finally {
    tracker?.close(); video.removeAttribute('src'); video.load(); video.remove();
    if (!whole) URL.revokeObjectURL(url);
  }
}

export const film: FilmTools = { open, read, warm };
