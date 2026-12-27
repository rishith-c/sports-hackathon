// Why a real jump was not counted: the tracked frames of a run of _real.check.ts, through the jump finder again. No browser. RAW=<raw.json> TIMES=<film-times.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { findContact, JumpFinder, JumpWatcher, legSeen, wholeSeen } from '../src/jump';
import type { PoseFrame } from '../src/types';
it.runIf(process.env.RAW)('why', () => {
  const R = JSON.parse(readFileSync(process.env.RAW!, 'utf8')) as { at: [number, number, number][]; tracked: { now: number; f: PoseFrame; seen: number[] | null }[] };
  const T = JSON.parse(readFileSync(process.env.TIMES!, 'utf8')) as { start: number; bottom: number; takeoff: number; land: number }[];
  const at = R.at.filter((a) => a[1] >= 0 && a[1] < 1000), first = at.findIndex((a, i) => a[1] === 0 || (i > 0 && at[i - 1][1] < 5 && a[1] >= 5)), A = at.slice(Math.max(0, first));
  const lines: string[] = [], console = { log: (...a: unknown[]) => lines.push(a.join(' ')) };
  const film = (t: number) => { let k = 0; while (k < A.length - 1 && A[k + 1][0] <= t) k++; return Math.round((A[k][1] * 1000) / 30 + Math.min(40, t - A[k][0])); };
  const all = R.tracked.map((x) => ({ ...x, film: film(x.now) })).filter((x) => x.now >= A[0][0]);
  console.log('bodies', all.length, 'film', all[0].film, 'to', all.at(-1)!.film);
  T.forEach((j, n) => {
    const near = all.filter((x) => x.film > j.start - 1500 && x.film < j.land + 1500), gaps = near.slice(1).map((x, i) => [Math.round(x.now - near[i].now), near[i].film]).filter((g) => g[0] > 60);
    console.log(`jump ${n + 1}: ${near.length} bodies, legs seen ${near.filter((x) => legSeen(x.f)).length}, whole ${near.filter((x) => wholeSeen(x.f)).length}, gaps ${JSON.stringify(gaps)}`);
    for (const [name, t] of [['dip', j.takeoff - 300], ['take-off', j.takeoff], ['landing', j.land]] as const) { const m = near.filter((x) => Math.abs(x.film - t) < 110); console.log(`   ${name}: ${m.filter((x) => wholeSeen(x.f)).length} of ${m.length} whole`); }
    const c = (() => { try { return findContact(near.filter((x) => legSeen(x.f)).map((x) => x.f), undefined, null); } catch (e) { return String(e); } })();
    console.log('   contact in this part alone', JSON.stringify(c));
  });
  // From the whole film, as the page does it, with another moment for "begin".
  for (const from of [0, 21_233]) {
    const w = new JumpWatcher({ exercise: 'broadjump', bodyHeightCm: 172 }), hits: string[] = []; let on = false;
    const finder = new JumpFinder();
    for (const x of all) { if (!on && x.film >= from) { w.begin(x.f.t); on = true; } const raw = finder.push(x.f, x.seen ?? undefined); if (raw) hits.push(`finder at ${x.film}: off ${film(x.now - (x.f.t - raw.takeoff))}, on ${film(x.now - (x.f.t - raw.land))}`); const c = w.push(x.f, x.seen ?? undefined); if (c) hits.push(`COUNTED at ${x.film}: ${c.rep.distanceCm} cm`); }
    console.log(`begin at ${from}:`, hits.join(' | '));
  }
  writeFileSync(`${process.env.RAW}.why.txt`, lines.join('\n'));
});
