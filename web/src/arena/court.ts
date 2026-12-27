import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { playerOf } from '../form/players';
import { realOf } from '../form/build';
import { skillOf } from '../form/skills';
import type { Attempt, CourtView, Inset, Showing, View } from '../form/types';
import type { PoseFrame } from '../types';
import { Cast, DEMO_LOOKS, type Actor } from './cast';
import { floorLines, gym, hoop } from './gym';
import { LiveBody } from './live';
import { Props } from './props';
import { hasShot } from './shooters';
import { playerDemo } from './styles';
import { attemptTrack, demoTrack, reachOf, shotTrack, together, turnOf, type Track } from './tracks';

const V3 = THREE.Vector3;
/** The bright studio of the home page, or the dark gym with ?dark. app.html decides before anything is drawn. */
const WHITE = document.documentElement.dataset.look !== 'dark', PAGE = WHITE ? '#f3f1ed' : '#0d0e10';
/** For shots: where the camera stands and what it looks at. The shooter stands at 0 and faces the hoop along +z. */
const VIEWS: Record<View | 'score', [THREE.Vector3, THREE.Vector3]> = {
  follow: [new V3(-3.5, 1.35, 2.7), new V3(0, 1.2, 0.1)], side: [new V3(-4.6, 1.45, 0.4), new V3(0, 1.3, 0.2)],
  front: [new V3(-1.5, 1.5, 4.5), new V3(0, 1.3, 0)], back: [new V3(-1.5, 1.9, -4.1), new V3(0, 1.75, 1.6)],
  score: [new V3(-2.3, 2.1, -3.6), new V3(0, 2.2, 3)],
};
/** For everything else: from the middle of the bodies to the camera. The second list is for bodies that are long, such as a push-up. */
const TURNS: Record<View, V> = { follow: [-0.62, 0.17, 0.78], side: [-1, 0.09, 0.03], front: [-0.16, 0.1, 1], back: [-0.35, 0.2, -1] };
const LONG: Record<View, V> = { follow: [-0.86, 0.32, 0.42], side: [-1, 0.24, 0], front: [-0.35, 0.3, 1], back: [-0.5, 0.35, -1] };
type V = [number, number, number];
const FOV = 38, TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

/** One athlete on the floor. */
interface Body {
  key: string; name: string; track: Track | null;
  /** This body's clock for the time on the bar. */
  clock(t: number): number;
  holder: THREE.Group; props: Props; actor: Actor | null;
}

/** The gym behind the panels, with a player, the app's own demonstration, the person who trains, or two of them side by side. */
export class Court implements CourtView {
  playing = true;
  moments: { label: string; t: number }[] = [];
  private renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 60);
  private controls: OrbitControls;
  private composer: EffectComposer;
  private sun = new THREE.DirectionalLight('#fff1de', 2.3);
  private cast: Cast;
  private ball: Awaited<ReturnType<typeof hoop>> | null = null;
  private bodies: Body[] = [];
  private lines: ReturnType<typeof floorLines> | null = null;
  private skill = '';
  private spare = [0, 1].map(() => ({ holder: new THREE.Group(), props: new Props(), tag: document.createElement('span') }));
  private person = new LiveBody();
  private asked: Showing | null = null;
  private round = 0;
  private from = 0;
  private to = 0;
  private t = 0;
  private rate: number | null = null;
  private angle: View = 'follow';
  private box = new THREE.Box3(new V3(-0.6, 0, -0.5), new V3(0.6, 2, 0.5));
  private pad: Inset = { top: 0, bottom: 0, left: 0, right: 0 };
  private mine = false;
  private snap = true;
  private zoom = 1;
  private last = performance.now();
  private tell = new Set<(t: number, from: number, to: number) => void>();
  private watch: ResizeObserver;
  /** How many dots a point gets: never more than 1.5, and never more than 2 million dots in all. The meter lowers it on a slow laptop. */
  private crisp = Math.min(devicePixelRatio, 1.5);
  private size = '';
  private lying = false;

  constructor(private host: HTMLElement) {
    const { renderer, scene, camera, sun } = this;
    renderer.setPixelRatio(this.crisp);
    renderer.toneMapping = WHITE ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = WHITE ? 1 : 1.05; renderer.shadowMap.enabled = true;
    host.append(renderer.domElement);
    scene.background = new THREE.Color(PAGE);
    this.controls = new OrbitControls(camera, renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, minDistance: 1, maxDistance: 9, maxPolarAngle: 1.62 });
    this.controls.addEventListener('start', () => { this.mine = true; });
    const edge = new THREE.DirectionalLight('#ffd2a1', 2.2);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012;
    edge.position.set(3, 3.2, -3.5);
    scene.add(sun, sun.target, edge);
    for (const s of this.spare) {
      s.holder.add(s.props.group); scene.add(s.holder);
      s.tag.style.cssText = 'position:absolute;left:0;top:0;padding:3px 11px;border-radius:99px;background:var(--glass-deep);color:var(--text);font:600 14px/1.35 -apple-system,"SF Pro Text",system-ui,sans-serif;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .25s;will-change:transform';
      host.append(s.tag);
    }
    // Every shader is made before a body is seen, so nothing stops while it loads.
    this.cast = new Cast(scene, async (a) => { a.group.visible = true; try { await renderer.compileAsync(a.group, camera, scene); } finally { a.group.visible = false; } });
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, camera));
    if (!WHITE) this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.13, 0.5, 1.5));
    this.composer.addPass(new OutputPass());
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(host);
  }

  async load() {
    const [ball] = await Promise.all([hoop(this.scene, WHITE), WHITE ? import('../cloud/studio').then((m) => m.studio(this.renderer, this.scene)) : gym(this.renderer, this.scene)]);
    this.ball = ball; ball.ball.visible = false; if (WHITE) this.paper();
    this.snap = true; this.fit();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  /** Thin lines on the studio's sheet. */
  private paper() {
    this.lines = floorLines(Math.min(8, this.renderer.capabilities.getMaxAnisotropy())); this.scene.add(this.lines.court, ...this.lines.lanes); this.floor();
  }

  /** Shows the hoop for basketball only, and the measured lane under a broad jump. In the gym the hoop always stands there. */
  private floor() {
    if (!this.lines) return;
    const hoops = this.bodies.some((b) => b.track?.hoop), ball = hoops || ['Shooting', 'Handles'].includes(skillOf(this.skill)?.group ?? '');
    this.lines.court.visible = ball; if (this.ball) this.ball.stand.visible = ball;
    this.lines.lanes.forEach((lane, i) => {
      const b = this.bodies[i], f = this.skill === 'broadjump' && b?.track ? b.track.at(b.track.from).pose.joints : null; lane.visible = !!f; if (!f || !b) return;
      const toes = [31, 32].map((k) => new V3(f[k * 3], 0, f[k * 3 + 2]).applyAxisAngle(new V3(0, 1, 0), b.holder.rotation.y).add(b.holder.position));
      lane.position.set((toes[0].x + toes[1].x) / 2, 0, Math.max(toes[0].z, toes[1].z) + 0.02);
    });
  }

  dispose() {
    this.round++; this.renderer.setAnimationLoop(null); this.watch.disconnect(); this.controls.dispose(); this.tell.clear(); this.cast.dispose();
    for (const s of this.spare) s.tag.remove();
    this.renderer.dispose(); this.renderer.domElement.remove();
  }

  show(asked: Showing): void {
    // A lesson of a built path shows its real movement.
    const what: Showing = 'demo' in asked ? { ...asked, demo: realOf(asked.demo) } : 'pro' in asked && asked.skill ? { ...asked, skill: realOf(asked.skill) } : asked;
    // Asked again for the same thing: it just goes on.
    if (this.asked && Object.keys(what).length === Object.keys(this.asked).length && Object.entries(what).every(([k, v]) => (this.asked as Record<string, unknown>)[k] === v)) { this.playing = true; return; }
    this.asked = what;
    this.skill = 'attempt' in what ? what.attempt.skill : 'demo' in what ? what.demo : 'pro' in what ? what.skill ?? playerOf(what.pro)?.skills[0] ?? 'shot' : this.skill;
    const list: [key: string, name: string, track: Track | null][] = [];
    const demo = (id: string): typeof list[number] => {
      const who = DEMO_LOOKS[skillOf(id)?.group ?? 'Strength'] ?? DEMO_LOOKS.Strength, group = Object.keys(DEMO_LOOKS).find((k) => DEMO_LOOKS[k] === who)!;
      return [`demo:${group}`, '3D demo', demoTrack(id, skillOf(id) ?? undefined) ?? demoTrack('squat', skillOf('squat')!)];
    };
    const player = (id: string, skill?: string): typeof list[number] => {
      const p = playerOf(id), move = skill ?? p?.skills[0] ?? 'shot';
      // Nobody is shown doing something that is not theirs.
      if (!p?.skills.includes(move)) return demo(move === 'shot' ? 'squat' : move);
      if (move === 'shot' && hasShot(id)) return [id === 'klay' || id === 'ray' ? `${id}:shot` : id, p.short, shotTrack(id)];
      const own = playerDemo(id, move);
      return [id, p.short, demoTrack(move, skillOf(move) ?? undefined, own, own ? `${id}:${move}` : move)];
    };
    if ('pro' in what) list.push(player(what.pro, what.skill));
    else if ('demo' in what) list.push(what.demo === 'shot' ? player('klay', 'shot') : demo(what.demo));
    else if ('attempt' in what) {
      const { attempt, beside } = what; list.push(['you', 'You', attemptTrack(attempt)]);
      if (beside === 'demo') list.push(attempt.skill === 'shot' ? player('klay', 'shot') : demo(attempt.skill));
      else if (typeof beside === 'string') { const p = player(beside, attempt.skill); if (p[2]) list.push(p); }
      else if (beside) list.push(['you2', 'You, earlier', attemptTrack(beside)]);
    } else list.push(['you', 'You', null]);
    this.stand(list, 'attempt' in what ? what.attempt : null, 'attempt' in what && what.beside && typeof what.beside !== 'string' ? what.beside : null);
  }

  /** Puts everybody in their place. The bodies come as soon as they are loaded, and only for the newest wish. */
  private stand(list: [string, string, Track | null][], a: Attempt | null, b: Attempt | null) {
    const round = ++this.round, main = list[0][2];
    for (const old of this.bodies) if (old.actor) old.actor.group.visible = false;
    this.bodies = list.map(([key, name, track], i) => {
      const { holder, props } = this.spare[i], film = i ? b : a;
      holder.position.set(0, 0, 0); holder.rotation.y = film ? turnOf(film.frames) : 0; props.show(track?.props);
      return { key, name, track, holder, props, actor: null, clock: i && main && track ? together(main, track) : (t: number) => t };
    });
    for (let i = list.length; i < this.spare.length; i++) { this.spare[i].props.show(); this.spare[i].tag.style.opacity = '0'; }
    this.spare.forEach((s, i) => { s.tag.textContent = this.bodies[i]?.name ?? ''; });
    this.from = this.t = main?.from ?? 0; this.to = main?.to ?? 0; this.moments = main?.moments ?? [];
    this.playing = true; this.mine = false; this.lanes(); this.snap ||= !this.bodies.some((x) => x.actor);
    for (const body of this.bodies) {
      void this.cast.get(body.key).then((actor) => {
        if (round !== this.round) return;
        body.actor = actor; body.holder.add(actor.group); actor.group.visible = true;
        this.cast.tidy(this.bodies.map((x) => x.key));
      }, (e: unknown) => console.error('A body did not load', e));
    }
    if (this.ball) this.ball.ball.visible = false;
  }

  /** Side by side without touching: next to each other in the picture, or in two lanes when the bodies are long. */
  private lanes() {
    const { bodies } = this, hoops = bodies.some((b) => b.track?.hoop);
    this.box.makeEmpty();
    const reach = bodies.map((b) => {
      if (!b.track) return { min: [-0.62, 0, -0.5] as V, max: [0.62, 2.08, 0.5] as V };
      const r = reachOf(b.track, b.holder.rotation.y), start = this.start(b);
      b.holder.position.set(-start.x, 0, -start.z);
      return { min: [r.min[0] - start.x, 0, r.min[2] - start.z] as V, max: [r.max[0] - start.x, r.max[1], r.max[2] - start.z] as V };
    });
    this.lying = this.long(reach);
    if (bodies.length > 1) {
      const long = this.lying, across = hoops ? this.right() : this.angle === 'side' && !long ? new V3(0, 0, 1) : new V3(1, 0, 0), half = (i: number) => {
        const { min, max } = reach[i]; return Math.abs(across.x) * Math.max(-min[0], max[0]) + Math.abs(across.z) * Math.max(-min[2], max[2]);
      };
      // The one who shoots at the basket stays in front of it.
      const free = hoops && bodies[0].track?.hoop && bodies[1].track?.hoop ? 0 : 0, gap = hoops ? 1.25 : half(0) + half(1) + 0.22, move = across.clone().multiplyScalar(-gap);
      bodies[free].holder.position.add(move);
      for (const k of ['min', 'max'] as const) { reach[free][k][0] += move.x; reach[free][k][2] += move.z; }
    }
    for (const r of reach) this.box.union(new THREE.Box3(new V3(...r.min), new V3(...r.max)));
    const mid = this.box.getCenter(new V3()), wide = Math.max(2.8, this.box.getSize(new V3()).length() / 2 + 0.7), cam = this.sun.shadow.camera;
    this.floor();
    this.sun.target.position.set(mid.x, 0, mid.z); this.sun.position.set(mid.x - 2.2, 5, mid.z + 2.6);
    Object.assign(cam, { left: -wide, right: wide, top: wide, bottom: -wide, near: 0.5, far: 11 }); cam.updateProjectionMatrix();
  }

  private long(reach: { min: V; max: V }[]) { return reach.some((r) => r.max[2] - r.min[2] > 1.35 || r.max[0] - r.min[0] > 1.7); }

  /** Where the hips of a body are at the start, on the floor and as turned. */
  private start(b: Body) {
    if (!b.track || b.track.hoop && !this.isFilm(b) || b.track.loops) return new V3();
    const f = b.track.at(b.track.from).pose.joints;
    return new V3((f[69] + f[72]) / 2, 0, (f[71] + f[74]) / 2).applyAxisAngle(new V3(0, 1, 0), b.holder.rotation.y);
  }
  private isFilm(b: Body) { return b.key.startsWith('you'); }

  live(frame: PoseFrame | null) { this.person.push(frame); }
  play() { if (this.t >= this.to - 1) this.t = this.from; this.playing = true; }
  pause() { this.playing = false; }
  speed(rate: number) { this.rate = rate; }
  seek(t: number) { this.playing = false; this.t = THREE.MathUtils.clamp(t, this.from, this.to); }
  view(v: View) { this.angle = v; this.mine = false; if (this.bodies.length > 1) this.lanes(); }
  inset(px: Inset) { const p = this.pad; if (p.top === px.top && p.bottom === px.bottom && p.left === px.left && p.right === px.right) return; this.pad = px; this.fit(); }
  onTime(tell: (t: number, from: number, to: number) => void) { this.tell.add(tell); return () => { this.tell.delete(tell); }; }

  private right() {
    const [from, to] = VIEWS[this.angle];
    return to.clone().sub(from).setY(0).normalize().cross(new V3(0, 1, 0));
  }
  private get shoots() { return this.bodies.some((b) => b.track?.hoop && !this.isFilm(b)); }

  private wish(): { from: THREE.Vector3; to: THREE.Vector3; zoom: number } {
    const { clientWidth: w, clientHeight: h } = this.host, p = this.pad, freeW = Math.max(120, w - p.left - p.right) / h, freeH = Math.max(120, h - p.top - p.bottom) / h;
    if (this.shoots) {
      const pro = this.bodies.find((b) => b.track?.hoop && !this.isFilm(b))!, at = pro.track!.moments.find((m) => m.label === 'Release')?.t ?? Infinity;
      const scoring = this.angle === 'follow' && this.bodies.length === 1 && this.t > at + 80 && this.t < this.to - 250;
      const [from, to] = VIEWS[scoring ? 'score' : this.angle], between = this.bodies.length > 1 ? this.right().multiplyScalar(-0.62) : new V3();
      return { from: from.clone().add(between), to: to.clone().add(between), zoom: Math.min(1, freeH * 1.12, freeW / (this.bodies.length > 1 ? 1.02 : 0.62)) };
    }
    const live = this.bodies.some((b) => !b.track), size = this.box.getSize(new V3()).multiplyScalar(0.5), to = this.box.getCenter(new V3());
    const d = new V3(...(live && this.angle === 'follow' ? [0, 0.05, 1] as V : (this.lying ? LONG : TURNS)[this.angle])).normalize(), right = new V3(0, 1, 0).cross(d).normalize(), up = d.clone().cross(right);
    const along = (v: THREE.Vector3) => Math.abs(v.x) * size.x + Math.abs(v.y) * size.y + Math.abs(v.z) * size.z;
    const far = Math.max(along(up) / (TAN * freeH * 0.9), along(right) / (TAN * freeW * 0.9)) + along(d) * 0.72, room = Math.min(far, d.x < 0 ? (6.7 + to.x) / -d.x : Infinity, d.z < 0 ? (4.9 + to.z) / -d.z : (7 - to.z) / Math.max(0.01, d.z));
    return { from: to.clone().addScaledVector(d, room), to, zoom: Math.min(1, room / far) };
  }

  private aim(dt: number) {
    if (this.mine) return;
    const { from, to, zoom } = this.wish(), k = this.snap ? 1 : 1 - Math.exp(-dt / 340); this.snap = false;
    this.camera.position.lerp(from, k); this.controls.target.lerp(to, k);
    if (Math.abs(zoom - this.zoom) > 0.0005) { this.zoom += (zoom - this.zoom) * k; this.camera.zoom = this.zoom; this.camera.updateProjectionMatrix(); }
  }

  /** Moves the picture so the athletes stand in the middle of the space the panels leave free. New pictures are only made for a new size. */
  private fit() {
    const { clientWidth: w, clientHeight: h } = this.host, p = this.pad;
    if (!w || !h) return;
    this.camera.aspect = w / h; this.camera.zoom = this.zoom;
    this.camera.setViewOffset(w, h, -(p.left - p.right) / 2, -(p.top - p.bottom) / 2, w, h);
    this.camera.updateProjectionMatrix();
    const crisp = Math.max(0.75, Math.min(this.crisp, Math.sqrt(2e6 / (w * h)))), size = `${w} ${h} ${crisp.toFixed(3)}`;
    if (size === this.size) return;
    this.size = size; this.renderer.setPixelRatio(crisp); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(crisp); this.composer.setSize(w, h);
  }

  private pace() {
    const main = this.bodies[0]?.track; if (!main) return 0;
    if (main.loops) { const long = main.to - main.from; return this.rate === null || this.rate < 1 ? (long < 2600 ? 0.45 : 0.65) : 1; }
    const rate = this.rate ?? 0.25, m = main.moments, first = m[0]?.t ?? -Infinity, end = m.find((x) => x.label === 'Release')?.t ?? m[m.length - 1]?.t ?? Infinity;
    return this.t > first - 150 && this.t < end + 150 ? rate : Math.max(rate, 0.7);
  }

  private frame(now: number) {
    const dt = Math.min(50, now - this.last), long = now - this.last; this.last = now;
    if (document.hidden || this.renderer.getContext().isContextLost()) return;
    if (this.playing && this.to > this.from) {
      this.t += dt * this.pace();
      if (this.t > this.to) this.t = this.bodies[0]?.track?.loops ? this.from + ((this.t - this.from) % (this.to - this.from)) : this.from;
    }
    let ball = false;
    this.bodies.forEach((b, i) => {
      if (!b.track) { b.actor?.pose(this.person.at(now)); return this.name(i, b.actor ? 1.93 : 0, b); }
      const at = b.clock(this.t), shot = b.track.at(b.track.loops ? at : THREE.MathUtils.clamp(at, b.track.from, b.track.to));
      const reach = b.actor?.pose(shot.pose, shot.hands, at / 1000); b.props.follow(shot.pose);
      if (shot.ball && this.ball && b.actor) {
        ball = true; const o = this.ball.ball;
        o.position.set(...shot.ball); if (reach) o.position.addScaledVector(reach, shot.hands?.right.hold ?? 0);
        o.position.applyAxisAngle(new V3(0, 1, 0), b.holder.rotation.y).add(b.holder.position); o.scale.setScalar(shot.size ?? 1);
        o.quaternion.setFromAxisAngle(new V3(...(shot.axis ?? [1, 0, 0])).normalize(), shot.spin ?? 0);
        if (b.track.hoop) this.ball.swish(shot.scored ?? null, shot.ball[1]);
      }
      let top = 0; for (let k = 0; k < 33; k++) top = Math.max(top, k < 13 ? shot.pose.joints[k * 3 + 1] : 0);
      this.name(i, b.actor ? top + 0.3 : 0, b, shot.pose);
    });
    if (this.ball) this.ball.ball.visible = ball;
    for (const tell of this.tell) tell(this.t, this.from, this.to);
    this.aim(dt); this.controls.update(); this.composer.render();
    this.meter(now, long);
  }

  private spot = new V3();
  /** Writes the name over the head. */
  private name(i: number, y: number, b: Body, f?: PoseFrame) {
    const { tag } = this.spare[i];
    if (!y) { tag.style.opacity = '0'; return; }
    if (f) this.spot.set((f.joints[33] + f.joints[36]) / 2, y, (f.joints[35] + f.joints[38]) / 2); else this.spot.set(0, y, 0);
    this.spot.applyAxisAngle(new V3(0, 1, 0), b.holder.rotation.y).add(b.holder.position).project(this.camera);
    const { clientWidth: w, clientHeight: h } = this.host, x = (this.spot.x + 1) / 2 * w, py = (1 - this.spot.y) / 2 * h, on = this.spot.z < 1 && x > this.pad.left - 20 && x < w - this.pad.right + 20 && py > 4;
    tag.style.opacity = on ? '1' : '0'; tag.style.transform = `translate(${x.toFixed(1)}px, ${Math.max(this.pad.top + 14, py).toFixed(1)}px) translate(-50%, -100%)`;
  }

  /** Draws fewer dots when the laptop cannot keep up. With app.html?stats it also writes the speed to the console. */
  private seen = { n: 0, from: 0, slow: 0 };
  private meter(now: number, long: number) {
    const s = this.seen; s.n++; if (long > 200) s.slow++;
    if (now - s.from < 2500) return;
    const fps = (s.n * 1000) / (now - s.from);
    if (fps < 38 && s.n > 20 && !s.slow && !document.hidden) {
      if (this.crisp > 1) { this.crisp = Math.max(1, this.crisp * 0.8); this.fit(); }
      else for (const o of this.scene.children) if ((o as { isReflector?: boolean }).isReflector) o.visible = false; // then the floor stops to mirror
    }
    if (import.meta.env.DEV && location.search.includes('stats')) console.log(`fps ${fps.toFixed(0)} calls ${this.renderer.info.render.calls} textures ${this.renderer.info.memory.textures} dots ${this.renderer.domElement.width}x${this.renderer.domElement.height}`);
    Object.assign(s, { n: 0, from: now, slow: 0 });
  }
}
