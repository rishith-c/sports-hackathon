// Only for looking: the fight without the rest of the app. ?practice for the made-up player, ?flat for drawn boxes in place of the 3D.
import { CourtStage } from '../cloud/scene';
import { loadAvatar } from '../cloud/avatar';
import { feel } from '../feel';
import { newProgress } from '../learn';
import { fightScreen, type FightView } from './page';
import type { FightState, Fighter } from './types';

const params = new URLSearchParams(location.search), flat = params.has('flat'), log: string[] = [], waits: number[] = [];
feel.prepare(); feel.setLive(true);
function boxes(): FightView {
  const c = document.createElement('canvas'), g = c.getContext('2d')!;
  document.getElementById('stage')!.append(c);
  const draw = (f: Fighter, colour: string) => {
    if (f.act === 'gone') return;
    const k = innerWidth / 11, X = (x: number) => innerWidth / 2 + x * k, Y = (y: number) => innerHeight * 0.66 - y * k;
    g.fillStyle = f.safe ? '#aaa' : colour; g.fillRect(X(f.x) - k * 0.2, Y(f.y + 1.8), k * 0.4, k * 1.8);
    const out = f.act === 'windup' ? -0.4 : f.act === 'punch' ? (f.since < f.lands ? f.since / f.lands : Math.max(0, 1 - (f.since - f.lands) / (f.length - f.lands))) * 0.95 : 0.15;
    g.fillRect(X(f.x + (f.facing > 0 ? 0 : -Math.max(0, out)) - (f.facing > 0 ? Math.max(0, -out) : 0)), Y(f.y + 1.5), Math.abs(out) * k, k * 0.14);
    g.fillStyle = '#5e5e5d'; g.font = '16px system-ui'; g.textAlign = 'center'; g.fillText(`${f.act}${f.big ? ' big' : ''}`, X(f.x), Y(f.y + 1.9));
  };
  return { frame: () => { throw new Error('flat'); }, take(s: FightState) { c.width = innerWidth; c.height = innerHeight; const k = innerWidth / 11; g.fillStyle = '#dddddb'; g.fillRect(innerWidth / 2 - 2.5 * k, innerHeight * 0.66, 5 * k, k * 0.2); draw(s.you, '#8f959c'); draw(s.bot, '#141414'); } };
}
let progress = newProgress();
const stage = flat ? null : new CourtStage(document.getElementById('stage')!, () => {});
const page = fightScreen(document.getElementById('screens')!, {
  practice: params.has('practice'), sound: feel, progress: () => progress, keep: (p) => { progress = p; log.push(`xp ${p.xp}`); }, air: () => (params.has('air') ? 'moving' : 'no-bridge'), camera: () => 'live', onBack: () => log.push('back'),
  avatar: loadAvatar(), stage: stage ?? { warm: async () => {}, show: () => {} },
  load: async () => { if (flat) return boxes(); await stage!.load(); const at = './stage'; return (await import(/* @vite-ignore */ `${at}.ts`)).FightView.load(); },
});
Object.assign(window, { lab: { page, log, waits, get progress() { return progress; } } });
