import { Court } from '../arena/court';
import { newProgress } from '../learn';
import { loadProgress, saveProgress } from '../learn/storage';
import { feel } from '../feel';
import { hush, speak } from '../feel/speak';
import { coachUpdates } from './corrections';
import { drawForm } from '../screens/form';
import { airpods } from './airpods';
import { best } from './best';
import { film } from './film';
import { FormSession } from './session';
import type { FormState } from './types';

/** Joins the gym, the session and the screens. */
const court = new Court(document.getElementById('gym')!), host = document.getElementById('app')!;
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
if (asked.has('check') && asked.get('skill') === session.state.skill.id) session.check(false);
session.onLive((f) => court.live(f));

/** Who the gym shows for a movement: the player being copied when they do it, Klay for a shot, otherwise the app's own demonstration. */
const teacher = (s: FormState, pro: string | null = null) => { const who = 'lesson' in s ? s.lesson.pro ?? pro : s.player ?? pro; return who ? { pro: who, skill: s.skill.id } : { demo: s.skill.id }; };
/** What the gym shows for a state. The result screen may change it when the player picks another attempt. */
function scene(s: FormState) {
  if (s.phase === 'record') return court.show({ live: true });
  if (s.phase === 'result' && s.attempts.length) {
    const top = [...s.attempts].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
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
