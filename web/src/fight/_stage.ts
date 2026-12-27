import { readAvatar } from '../cloud/avatar';
import { CourtStage } from '../cloud/scene';
import { FightView, still } from './stage';
import type { Act, Fighter, FightEvent, FightState, Hit, PunchKind, Who } from './types';
// Lab for the picture of the fight: a written fight that always goes the same way. Nobody plays here. ?look={"shell":"cobalt"}
const q = new URLSearchParams(location.search); let level = Number(q.get('level') ?? 1);
class Script {
  s: FightState = still(); private id = 0; private wall = 0; private todo: [number, () => void][] = [];
  constructor() {
    const { you, bot } = this.s; this.s.phase = 'fight'; this.s.level = level; const P = (at: number, f: () => void) => this.todo.push([at, f]);
    you.x = -1.2; bot.x = 1.2;
    P(300, () => { this.act(you, 'walk'); you.vx = 1.1; this.act(bot, 'walk'); bot.vx = -0.7; }); P(1050, () => { this.act(you, 'stand'); you.vx = 0; this.act(bot, 'stand'); bot.vx = 0; });
    P(1200, () => this.punch('you', 'jab', 'left', 'weak')); P(1650, () => this.punch('you', 'cross', 'right', 'solid')); P(2300, () => this.punch('you', 'hook', 'left', 'solid'));
    P(2900, () => { this.act(bot, 'windup', 450); bot.punch = 'cross'; bot.hand = 'left'; bot.big = true; }); P(3200, () => this.act(you, 'guard')); P(3350, () => this.punch('bot', 'cross', 'left', 'big', true));
    P(3900, () => { this.act(bot, 'windup', 420); bot.punch = 'jab'; bot.hand = 'right'; bot.big = false; }); P(4180, () => { this.act(you, 'dodge', 420); you.lean = 1; }); P(4320, () => this.punch('bot', 'jab', 'right', null));
    P(4900, () => { you.bar = 1; }); P(5250, () => { you.vx = 0; you.bar = 0; this.punch('you', 'cross', 'right', 'big', false, true); });
    P(8000, () => { this.act(bot, 'windup', 400); bot.punch = 'hook'; bot.hand = 'right'; bot.big = false; }); P(8400, () => this.punch('bot', 'hook', 'right', 'big'));
    P(10300, () => { this.s.phase = 'over'; this.s.phaseT = 0; this.s.winner = 'you'; this.act(you, 'won'); this.act(bot, 'lost'); this.tell({ k: 'end' }); });
  }
  private tell(e: object) { this.s.events.push({ id: ++this.id, t: this.s.t, ...e } as FightEvent); }
  private act(f: Fighter, act: Act, length = Infinity) { f.act = act; f.since = 0; f.length = length; }
  private punch(who: Who, punch: PunchKind, hand: 'left' | 'right', size: Hit['size'] | null, blocked = false, special = false) {
    const f = this.s[who], o = this.s[who === 'you' ? 'bot' : 'you'], strength = size === 'weak' ? 0.4 : size === 'solid' ? 0.8 : 1;
    Object.assign(f, { punch, hand, big: special || (who === 'bot' && size === 'big'), strength, lands: 90 }); this.act(f, 'punch', 360); this.tell({ k: 'swing', who });
    if (!size) return;
    this.todo.push([this.s.t + 90, () => {
      const hit: Hit = { id: this.id, t: this.s.t, by: who, punch, hand, size, strength, blocked, special, damage: 10, combo: 1, x: o.x - 0.12 * f.facing, y: 1.47 }; this.tell({ k: 'hit', hit });
      if (blocked) { o.vx = f.facing * 1.2; return; }
      if (size === 'big') { this.act(o, 'fly'); o.vx = f.facing * (special ? 8.5 : 1.9); o.vy = special ? 4.6 : 4.4; o.y = 0.03; if (special) this.wall = 420; } else { this.act(o, 'hurt', size === 'solid' ? 380 : 240); o.vx = f.facing * (size === 'solid' ? 1.4 : 0.5); }
    }]);
  }
  step(real: number): FightState {
    const s = this.s; s.events = []; this.wall -= real; s.pace = this.wall > 0 && this.wall < 380 ? 0.3 : 1; const ms = real * s.pace, dt = ms / 1000; s.t += ms; s.phaseT += ms;
    for (const f of [s.you, s.bot]) {
      f.since += ms; if (f.since >= f.length && (f.act === 'punch' || f.act === 'hurt' || f.act === 'dodge')) { this.act(f, 'stand'); f.vx = 0; }
      if (f.act === 'fly' || f.act === 'fall' || f.act === 'back') { f.vy -= 11 * dt; f.y += f.vy * dt; if (f.y <= 0 && Math.abs(f.x) < 2.5) { f.y = 0; f.vy = 0; f.vx = 0; this.act(f, 'stand'); } }
      if (f.act !== 'gone') f.x += f.vx * dt; if (f.act === 'stand' || f.act === 'guard') f.vx *= Math.exp(-dt * 8);
      if (f.act === 'fly' && Math.abs(f.x) > 2.5 && f.y < 0.4) { this.act(f, 'fall'); this.tell({ k: 'edge', who: f === s.you ? 'you' : 'bot' }); this.wall = 380; }
      if (f.act === 'fall' && (Math.abs(f.x) > 6.5 || f.y < -3.5)) { this.act(f, 'gone'); f.lives--; f.vx = f.vy = 0; this.tell({ k: 'gone', who: f === s.you ? 'you' : 'bot' }); }
      if (f.act === 'gone' && f.since > 350) { this.act(f, 'back'); f.x = f === s.you ? -0.8 : 0.9; f.y = 2.4; f.vy = -1; f.safe = true; this.tell({ k: 'back', who: f === s.you ? 'you' : 'bot' }); }
    }
    // The player stays at arm's length.
    if (s.phase === 'fight' && s.t > 1050 && (s.you.act === 'stand' || s.you.act === 'walk') && s.bot.y === 0 && s.bot.act !== 'gone' && s.bot.act !== 'fly') { const gap = s.bot.x - s.you.x - 1, go = Math.abs(gap) > 0.06; if (go !== (s.you.act === 'walk')) this.act(s.you, go ? 'walk' : 'stand'); s.you.vx = go ? Math.max(-2, Math.min(2, gap * 8)) : 0; }
    const due = this.todo.filter(([at]) => at <= s.t); this.todo = this.todo.filter((x) => !due.includes(x)); for (const [, f] of due) f();
    return s;
  }
}
let script = new Script(), clock = 0, fps = 0;
const stage = new CourtStage(document.getElementById('s')!, (m) => { if (m.k === 'fps') fps = m.v; });
const [view] = await Promise.all([FightView.load(), stage.load()]), look = readAvatar(JSON.parse(q.get('look') ?? '{}'));
if (q.has('look')) stage.wear(look); view.wear(look); await stage.warm([view]); stage.show(view);
const S = stage as any, frame = S.frame.bind(S) as (t: number) => void;
let last = 0; const feed = (now: number) => { const d = Math.min(50, now - last || 16); last = now; clock += d; if (clock > 14000 && !q.has('once')) again(); view.take(script.step(d), null); };
const again = () => { script = new Script(); clock = 0; stage.show(null); stage.show(view); };
const times: [at: number, gap: number, work: number][] = []; let was = 0;
const loop = (t: number) => { const a = performance.now(); feed(t); frame(t); times.push([clock, t - was, performance.now() - a]); was = t; if (times.length > 5000) times.length = 0; };
S.renderer.setAnimationLoop(loop);
if (q.has('still')) import.meta.hot?.on('vite:beforeFullReload', () => { throw new Error('skip reload'); });
// Pictures at given moments (ms of the wall's clock from the start), drawn into one sheet.
const strip = (times: number[], cols = 4, w = 720, notes: string[] = [], zoom = 1) => {
  S.renderer.setAnimationLoop(null); again(); const h = w * innerHeight / innerWidth, cv = document.createElement('canvas'); cv.width = cols * w; cv.height = Math.ceil(times.length / cols) * h; const g = cv.getContext('2d')!, draw = S.composer.render; let at = 0, now = performance.now(); S.last = now; last = now;
  times.forEach((t, k) => { while (at < t - 1) { const more = at + 1000 / 60 < t - 1; S.composer.render = more ? () => {} : draw; now += 1000 / 60; at += 1000 / 60; feed(now); frame(now); } S.composer.render = draw; const W = innerWidth / zoom, H = innerHeight / zoom, s = S.renderer.domElement.width / innerWidth; g.drawImage(S.renderer.domElement, (innerWidth - W) / 2 * s, (innerHeight - H) * 0.55 * s, W * s, H * s, (k % cols) * w, Math.floor(k / cols) * h, w, h); if (notes[k]) { g.fillStyle = '#14161a'; g.font = '500 22px -apple-system, system-ui'; g.fillText(notes[k], (k % cols) * w + 18, Math.floor(k / cols) * h + h - 18); } });
  document.getElementById('sheet')?.remove(); cv.id = 'sheet'; cv.style.cssText = 'position:fixed;left:0;top:0;z-index:9;width:100vw;background:#fff'; document.body.append(cv); return cv;
};
const bench = async (sec: number) => { const g: number[] = [], js: number[] = []; let l = 0; const t0 = performance.now(); while (performance.now() - t0 < sec * 1000) { const t = await new Promise<number>((r) => requestAnimationFrame(r)); if (l) g.push(t - l); l = t; } void js; g.sort((a, b) => a - b); return JSON.stringify({ fps: Math.round(1000 * g.length / g.reduce((a, b) => a + b, 0)), mid: g[g.length >> 1], p95: g[Math.floor(g.length * 0.95)], p99: g[Math.floor(g.length * 0.99)], worst: g.at(-1), ratio: S.ratio, own: fps }); };
Object.assign(window, { loop, times, against: (n: number) => { level = n; }, stage, view, strip, bench, again, ready: true, STRIP: [1130, 1310, 3440, 5390, 5560, 6000, 7150, 11300] });
