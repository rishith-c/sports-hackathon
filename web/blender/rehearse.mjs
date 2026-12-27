// Works out every motion for every person and writes public/people/<name>.moves and moves.json. Do this again after the bodies or the recordings change.
//
//     node blender/rehearse.mjs <work folder of make_moves.py> [name ...]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rolldown } from 'rolldown';

const web = resolve(fileURLToPath(import.meta.url), '../..'), work = resolve(process.argv[2]), out = join(web, 'public/people');
const names = process.argv.slice(3).filter((a) => !a.startsWith('--')), only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const people = names.length ? names : ['leo', 'maya', 'dev', 'nia', 'sam', 'ana', 'tane', 'rosa'];
const bundle = await rolldown({
  input: join(web, 'blender/rehearse.ts'), platform: 'node',
  // The tool runs from another folder, so files next to the source are looked up from there.
  plugins: [{ name: 'here', transform: (code, id) => (/tests[\\/]bodies\.ts$/.test(id) ? code.replaceAll('import.meta.url', JSON.stringify(pathToFileURL(id).href)) : null) }],
});
const file = join(work, 'rehearse.bundle.mjs');
await bundle.write({ file, format: 'esm' });
const codes = await Promise.all(people.map((who) => new Promise((done) => spawn(process.execPath, [file, who, work, out, ...(only ? [only] : [])], { stdio: 'inherit' }).on('exit', done))));
if (codes.some(Boolean)) process.exit(1);
if (!only) {
  const { points, ...about } = JSON.parse(readFileSync(join(work, 'recorded.json'), 'utf8'));
  about.bones.push('LeftHandThumb1', 'RightHandThumb1'); // The same as THUMBS in rehearse.ts.
  writeFileSync(join(out, 'moves.json'), `${JSON.stringify(about, null, 1)}\n`);
}
