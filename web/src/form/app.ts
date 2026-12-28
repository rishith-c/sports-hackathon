import { Court } from '../arena/court';
import { newProgress } from '../learn';
import { loadProgress, saveProgress } from '../learn/storage';
import { feel } from '../feel';
import { hush, speak } from '../feel/speak';
import { coachUpdates } from './corrections';
import { recoverCourt } from './court-recovery';
import { drawForm } from '../screens/form';
import { airpods } from './airpods';
import { best } from './best';
import { film } from './film';
import { FormSession } from './session';
import type { FormState } from './types';

/** Joins the gym, the session and the screens. */
const gym = document.getElementById('gym')!, host = document.getElementById('app')!;
const notice = document.createElement('p');
notice.className = 'sf-message';
notice.setAttribute('role', 'status');
notice.textContent = '3D unavailable. You can still record or upload a clip for a form check.';
function filmOnly() {
  if (!gym.hidden) return;
  if (!notice.isConnected) host.querySelector('.sf-header')?.after(notice);
  const video = host.querySelector<HTMLVideoElement>('video.sf-film');
  if (video && !video.controls) video.controls = true;
}
const court = recoverCourt(() => new Court(gym), error => {
  console.warn('Somatic could not display the 3D view.', error);
  gym.hidden = true;
  const style = document.createElement('style');
  style.textContent = `
    #gym[hidden], #app :is(.sf-playback,.sf-tools,.sf-watch-steps),
    #app .sf-root:not(:has(.sf-film)) .sf-coach-review button { display: none; }
    #app .sf-film { pointer-events: auto; width: calc(100% - var(--rail) - 2 * var(--gap)); max-height: calc(100dvh - 130px); }
    @media(max-width:760px) { #app .sf-film { width: calc(100% - 18px); max-height: calc(46dvh - 64px); } }`;
  document.head.append(style);
  filmOnly();
}, ms => {
  // A phase change creates its video after show(). Keep the attempt selector and cue jumps useful.
  queueMicrotask(() => {
    const video = host.querySelector<HTMLVideoElement>('video.sf-film');
    if (video && !video.error) { video.pause(); video.currentTime = Math.max(0, ms / 1000); }
  });
});
/** The player's height and the player they copy stay on this laptop, like the progress. */
const HEIGHT = 'somatic.height', COPY = 'somatic.copy';
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const keep = (key: string, value: string | null) => { try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* Then it is only for now. */ } };
const asked = new URLSearchParams(location.search);
/** In development only. clip: grade a film from the web. pretend: use it as the camera. Nothing of either is saved. */
const sample = import.meta.env.DEV ? asked.get('clip') : null, camera = import.meta.env.DEV ? asked.get('pretend') : null, trying = !!(sample || camera);
// app.html?fresh starts at zero, for tests and before a demo.
if (import.meta.env.DEV && asked.has('fresh')) saveProgress(newProgress());
const session = new FormSession({
  progress: trying ? undefined : loadProgress(), save: trying ? () => true : saveProgress,
  tools: film, skill: asked.get('skill') ?? undefined,
  height: Number(read(HEIGHT)) || null, saveHeight: (cm) => keep(HEIGHT, cm ? String(cm) : null),
  player: asked.get('player') ?? read(COPY), savePlayer: (id) => keep(COPY, id),
  best: trying ? undefined : best, air: airpods(),
});
// A named check opens Record / Upload without requesting permission on navigation.
if (asked.has('compete') && !trying) session.compete(asked.get('compete')!);
else if (asked.has('check') && asked.get('skill') === session.state.skill.id) session.check(false);
session.onLive((f) => court.live(f));

/** Who the gym shows for a movement: the player being copied when they do it, Klay for a shot, otherwise the app's own demonstration. */
const teacher = (s: FormState, pro: string | null = null) => { const who = 'lesson' in s ? s.lesson.pro ?? pro : s.player ?? pro; return who ? { pro: who, skill: s.skill.id } : { demo: s.skill.id }; };
/** What the gym shows for a state. The result screen may change it when the player picks another attempt. */
function scene(s: FormState) {
  if (s.phase === 'record') return court.show({ live: true });
  if (s.phase === 'result' && s.attempts.length) {
    const index = s.match?.marks[s.match.player]?.index;
    const top = index != null ? s.attempts[index] : [...s.attempts].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    return court.show({ attempt: top.attempt, beside: s.lesson.pro ?? 'demo' });
  }
  court.show(teacher(s, s.skill.id === 'shot' ? 'klay' : null));
}

// Prepare the recorded voice before the first click, including clip uploads.
feel.prepare();
const coach = coachUpdates((cue, options) => { if (!document.hidden) speak(cue, options); }, hush);
let shown = '';
session.subscribe((s) => {
  coach(s);
  const key = `${s.phase} ${s.skill.id} ${'lesson' in s ? `${s.lesson.id} ${s.lesson.pro}` : s.player}`;
  if (key !== shown && s.phase !== 'reading') { shown = key; scene(s); }
  court.inset(drawForm(host, s, session, court));
  filmOnly();
});
// Finish only the part actually recorded. Never keep a countdown running off-screen.
function leaveCamera() {
  hush();
  const s = session.state;
  if (s.phase !== 'record') return;
  if (s.seconds !== null) void session.stop();
  else if (s.camera === 'on' || s.countdown !== null) session.again();
}
document.addEventListener('visibilitychange', () => { if (document.hidden) leaveCamera(); });
addEventListener('pagehide', () => {
  leaveCamera();
  if (session.state.phase === 'record') session.back();
});
void court.load();
if (import.meta.env.DEV) Object.assign(window, { session, court });
if (camera) void import('./pretend').then((p) => p.pretend(camera));
if (sample) void fetch(sample).then((r) => r.blob()).then((b) => { session.check(false); return session.clip(new File([b], 'clip', { type: b.type })); });
