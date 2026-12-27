import { Court } from '../arena/court';
import { newProgress } from '../learn';
import { loadProgress, saveProgress } from '../learn/storage';
import { drawForm } from '../screens/form';
import { film } from './film';
import { FormSession } from './session';
import type { FormState } from './types';

/** Joins the gym, the session and the screens. */
const court = new Court(document.getElementById('gym')!), host = document.getElementById('app')!;
/** The player's height stays on this laptop, like the progress. */
const HEIGHT = 'somatic.height';
const kept = () => { try { return Number(localStorage.getItem(HEIGHT)) || null; } catch { return null; } };
const keep = (cm: number | null) => { try { if (cm) localStorage.setItem(HEIGHT, String(cm)); else localStorage.removeItem(HEIGHT); } catch { /* Then it is only for now. */ } };
const asked = new URLSearchParams(location.search);
/** In development only: app.html?skill=shot&clip=https://... tries the whole round with a film from the web. Nothing of it is saved. */
const sample = import.meta.env.DEV ? asked.get('clip') : null;
// app.html?fresh starts at zero, for tests and before a demo.
if (import.meta.env.DEV && asked.has('fresh')) saveProgress(newProgress());
const session = new FormSession({
  progress: sample ? undefined : loadProgress(), save: sample ? () => true : saveProgress,
  tools: film, skill: asked.get('skill') ?? undefined, height: kept(), saveHeight: keep,
});
session.onLive((f) => court.live(f));

/** What the gym shows for a state. The result screen may change it when the player picks another attempt. */
function scene(s: FormState) {
  if (s.phase === 'record') return court.show({ live: true });
  if (s.phase === 'result' && s.attempts.length) {
    const best = [...s.attempts].sort((a, b) => (b.score ?? -1) - (a.score ?? -1))[0];
    return court.show({ attempt: best.attempt, beside: s.lesson.pro });
  }
  if (s.phase === 'lesson' && s.lesson.pro) return court.show({ pro: s.lesson.pro });
  court.show({ demo: s.skill.id });
}

let shown = '';
session.subscribe((s) => {
  const key = `${s.phase} ${s.skill.id} ${'lesson' in s ? s.lesson.id : ''}`;
  if (key !== shown && s.phase !== 'reading') { shown = key; scene(s); }
  court.inset(drawForm(host, s, session, court));
});
void court.load();
if (import.meta.env.DEV) Object.assign(window, { session, court });
if (sample) void fetch(sample).then((r) => r.blob()).then((b) => { session.check(); return session.clip(new File([b], 'clip', { type: b.type })); });
