import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';

const PREFS = { 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true, 'browser.shell.checkDefaultBrowser': false, 'browser.aboutwelcome.enabled': false, 'datareporting.policy.dataSubmissionEnabled': false, 'app.update.auto': false, 'media.volume_scale': '0.0' };
/** Starts a headless Firefox with a new empty profile. close() ends only this one. */
export async function start(folder: string, port = 9333) {
  mkdirSync(folder, { recursive: true });
  const profile = mkdtempSync(`${folder}/profile-`);
  writeFileSync(`${profile}/user.js`, Object.entries(PREFS).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
  const own = spawn('/Applications/Firefox.app/Contents/MacOS/firefox', ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', String(port)], { stdio: ['ignore', 'ignore', 'pipe'] });
  await new Promise<void>((ok, no) => { let text = ''; const t = setTimeout(() => no(new Error(`Firefox did not start: ${text}`)), 20000); own.stderr.on('data', (d) => { text += d; if (text.includes('BiDi listening')) { clearTimeout(t); ok(); } }); });
  return { close: () => own.kill() };
}


// Drives the separate headless Firefox of the camera work (own empty profile, port 9333). Not part of the tests.
export async function firefox(port = 9333) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/session`), wait = new Map<number, [(v: any) => void, (e: Error) => void]>(), on: ((d: any) => void)[] = [];
  let id = 0;
  await new Promise<void>((a, b) => { ws.addEventListener('open', () => a(), { once: true }); ws.addEventListener('error', b, { once: true }); });
  ws.addEventListener('message', (m) => { const d = JSON.parse(String(m.data)), w = wait.get(d.id); if (w) { wait.delete(d.id); if (d.type === 'error') w[1](new Error(`${d.error}: ${d.message}`)); else w[0](d.result); } else on.forEach((f) => f(d)); });
  const send = (method: string, params = {}) => new Promise<any>((a, b) => { wait.set(++id, [a, b]); ws.send(JSON.stringify({ id, method, params })); });
  await send('session.new', { capabilities: {} });
  const js = async (context: string, code: string) => { const r = await send('script.evaluate', { expression: `(async () => { ${code} })()`, target: { context }, awaitPromise: true, userActivation: true }); if (r.type === 'exception') throw new Error(r.exceptionDetails.text); return r.result?.value; };
  return { send, js, on: (f: (d: any) => void) => on.push(f), undo: async () => { await send('session.end').catch(() => {}); ws.close(); } };
}
