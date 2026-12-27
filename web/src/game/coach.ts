import type { GameSpec, GameState } from '../contract';
import { PUSHUP_GAME, SQUAT_GAME } from '../fixtures';
import { makePlayable } from './limits';

export function savedGame(goal: string) {
  const legs = /\b(squats?|squatting|legs?|jump(s|ing)?|lower[ -]?body)\b/i.test(goal);
  return { spec: legs ? SQUAT_GAME : PUSHUP_GAME, saved: true };
}

// Return on time even if the request ignores cancellation.
export async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DOMException('Timed out', 'TimeoutError'));
      controller.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function planGame(goal: string): Promise<{ spec: GameSpec; saved: boolean }> {
  try {
    return await withTimeout(17_000, async (signal) => {
      const res = await fetch('/api/plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goal }), signal,
      });
      if (!res.ok) return savedGame(goal);
      const data = await res.json();
      if (typeof data?.saved !== 'boolean') return savedGame(goal);
      const spec = makePlayable(data.spec);
      return spec ? { spec, saved: data.saved } : savedGame(goal);
    });
  } catch {
    return savedGame(goal);
  }
}

export function lineFor(before: GameState, after: GameState): string | null {
  if (!after.last || before.last === after.last) return null;
  if (after.phase === 'done') return `Done. ${after.score} points.`;
  if (after.phase === 'rest') return 'Rest';
  if (after.cue) return after.cue;
  if (after.streak > before.streak && (after.streak === 5 || after.streak === 10)) {
    return `${after.streak} in a row!`;
  }
  return String(after.rep);
}

export function say(text: string) {
  if (!globalThis.speechSynthesis || !globalThis.SpeechSynthesisUtterance) return;
  const line = new SpeechSynthesisUtterance(text);
  line.rate = 1.1;
  speechSynthesis.cancel();
  speechSynthesis.speak(line);
}
