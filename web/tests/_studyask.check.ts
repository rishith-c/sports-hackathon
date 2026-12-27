// Asks Astra once about the four real jumps, through the same code as the server.
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { shotsFor } from '../server/astra';
import { cutFilm } from '../server/cut';
import { astraOnStudy, readStudy } from '../server/study';
const REAL = '/private/tmp/claude-501/s/381978212814/scratchpad/real';
it('ask', { timeout: 120000 }, async () => {
  const all: any[] = JSON.parse(readFileSync(`${REAL}/times.json`, 'utf8')), signal = AbortSignal.timeout(110000);
  const jumps = await Promise.all([1, 2, 3, 4].map(async (n, i) => {
    const dir = mkdtempSync('/private/tmp/claude-501/s/381978212814/scratchpad/study/cut'); copyFileSync(`${REAL}/j${n}/clip.mp4`, `${dir}/clip.mp4`);
    const times = Array.isArray(all) ? all[i] : all[`j${n}`] ?? all[n], cut = await cutFilm(dir, (ms) => shotsFor({ exercise: 'broadjump', goal: '', teaches: '', times, numbers: {} }, ms), signal);
    return { times, sheets: cut.sheets.map((s) => ({ jpeg: readFileSync(s.file).toString('base64'), pictures: s.pictures.map((p) => ({ t: p.t })) })) };
  }));
  const body = JSON.stringify({ jumps }); writeFileSync('/private/tmp/claude-501/s/381978212814/scratchpad/study/ask.json', body);
  const began = Date.now(), study = await astraOnStudy(readStudy(JSON.parse(body)), signal);
  writeFileSync('/private/tmp/claude-501/s/381978212814/scratchpad/study/answer.txt', `${(body.length / 1e6).toFixed(2)} MB, ${Date.now() - began} ms ${JSON.stringify(study, null, 1)}`);
});
