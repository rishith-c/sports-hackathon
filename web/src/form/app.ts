import { Court } from '../arena/court';
import { loadProgress, saveProgress } from '../learn/storage';
import { drawForm } from '../screens/form';
import { film } from './film';
import { FormSession } from './session';
import type { FormState } from './types';

/** Joins the gym, the session and the screens. */
const court = new Court(document.getElementById('gym')!), host = document.getElementById('app')!;
const session = new FormSession({ progress: loadProgress(), save: saveProgress, tools: film, skill: new URLSearchParams(location.search).get('skill') ?? undefined });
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
