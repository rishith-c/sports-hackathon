import type { Attempt } from './types';

/** The player's best attempt of every movement, so a new one can stand beside it. It stays on this laptop. */
export interface Best { attempt: Attempt; score: number }
export interface BestStore { load(skill: string): Best | null; save(skill: string, best: Best): void }

const KEY = 'somatic.best.';
/** More pictures than this say nothing new about one attempt. */
const MOST = 240;

export function small(a: Attempt): Attempt {
  const step = Math.max(1, Math.ceil(a.frames.length / MOST)), mm = (v: number) => Math.round(v * 1000) / 1000;
  return { ...a, frames: a.frames.filter((_, i) => i % step === 0 || i === a.frames.length - 1).map((f) => ({ t: Math.round(f.t), joints: f.joints.map(mm), footHeight: mm(f.footHeight) })) };
}
/** What was saved, or null when it is not a whole attempt. */
export function readBest(raw: unknown): Best | null {
  const b = raw as Best | null, a = b?.attempt;
  const ok = a && Number.isFinite(b.score) && typeof a.skill === 'string' && Array.isArray(a.moments) && a.moments.every((m) => typeof m?.label === 'string' && Number.isFinite(m.t))
    && Array.isArray(a.frames) && a.frames.length > 1 && a.frames.every((f) => Number.isFinite(f?.t) && Array.isArray(f.joints) && f.joints.length === 99 && f.joints.every(Number.isFinite));
  return ok ? b : null;
}

export const best: BestStore = {
  load(skill) { try { return readBest(JSON.parse(localStorage.getItem(KEY + skill) ?? 'null')); } catch { return null; } },
  save(skill, b) { try { localStorage.setItem(KEY + skill, JSON.stringify({ score: b.score, attempt: small(b.attempt) })); } catch { /* A full disk only costs the comparison. */ } },
};
