import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { BodyView } from './contract';
import { glow, ParticleBody, torsoCurve } from './particles';
import { J, sideJoints, type PoseFrame, type Side } from './types';

export interface Heat { knee: number; hip: number; elbow: number; hand: number }
export const COLD: Heat = { knee: 0, hip: 0, elbow: 0, hand: 0 };

const UP = new THREE.Vector3(0, 1, 0);
type Part = keyof Heat | null;

/** The body as solid shapes. The ghost uses it, and `setBody` can show it as the player. */
export class SolidBody implements BodyView {
  readonly group = new THREE.Group();
  private skin: THREE.Color;
  private materials = new Map<Part, THREE.MeshStandardMaterial>();
  private limbs: { mesh: THREE.Mesh; a: number; b: number }[] = [];
  private balls: { mesh: THREE.Mesh; at: number }[] = [];
  private torso: THREE.Mesh;
  private neck: THREE.Mesh;
  private head: THREE.Mesh;
  private hands: { mesh: THREE.Mesh; wrist: number; index: number }[] = [];

  constructor(side: Side, color: string, opacity = 1) {
    this.skin = new THREE.Color(color);
    const mat = (part: Part) => {
      let m = this.materials.get(part);
      if (!m) {
        m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.05, transparent: opacity < 1, opacity });
        this.materials.set(part, m);
      }
      return m;
    };
    const limb = (a: number, b: number, ra: number, rb: number, part: Part) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rb, ra, 1, 20, 1, true), mat(part));
      this.limbs.push({ mesh, a, b });
      this.group.add(mesh);
    };
    const ball = (at: number, r: number, part: Part) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat(part));
      this.balls.push({ mesh, at });
      this.group.add(mesh);
    };

    for (const s of ['left', 'right'] as const) {
      const j = sideJoints(s), arm: Part = s === side ? 'elbow' : null;
      const heel = s === 'left' ? J.leftHeel : J.rightHeel, foot = s === 'left' ? J.leftFoot : J.rightFoot;
      limb(j.hip, j.knee, 0.088, 0.058, 'knee');
      limb(j.knee, j.ankle, 0.058, 0.036, 'knee');
      ball(j.hip, 0.088, 'knee'); ball(j.knee, 0.058, 'knee'); ball(j.ankle, 0.036, null);
      limb(heel, foot, 0.036, 0.03, null); limb(j.ankle, heel, 0.036, 0.036, null);
      ball(heel, 0.036, null); ball(foot, 0.03, null);
      limb(j.shoulder, j.elbow, 0.052, 0.04, arm);
      limb(j.elbow, j.wrist, 0.04, 0.027, arm);
      ball(j.shoulder, 0.058, arm); ball(j.elbow, 0.04, arm); ball(j.wrist, 0.028, arm);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat(s === side ? 'hand' : null));
      this.hands.push({ mesh: hand, wrist: j.wrist, index: j.index });
      this.group.add(hand);
    }
    this.torso = new THREE.Mesh(torsoShape(), mat('hip'));
    this.neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.052, 1, 16, 1, true), mat(null));
    this.head = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 20), mat(null));
    this.head.scale.set(0.082, 0.112, 0.096);
    this.group.add(this.torso, this.neck, this.head);
  }

  /** Solid shapes cannot come apart, so form does not change them. */
  setForm() {}

  dispose() {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    for (const m of this.materials.values()) m.dispose();
  }

  pose(f: PoseFrame, heat: Heat) {
    const p = (i: number) => new THREE.Vector3(f.joints[i * 3], f.joints[i * 3 + 1], f.joints[i * 3 + 2]);
    const span = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
      const d = b.clone().sub(a), len = d.length() || 0.001;
      mesh.position.copy(a).addScaledVector(d, 0.5);
      mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
      mesh.scale.y = len;
    };
    for (const l of this.limbs) span(l.mesh, p(l.a), p(l.b));
    for (const b of this.balls) b.mesh.position.copy(p(b.at));
    for (const h of this.hands) {
      const w = p(h.wrist), d = p(h.index).sub(w).normalize();
      h.mesh.position.copy(w).addScaledVector(d, 0.085);
      h.mesh.quaternion.setFromUnitVectors(UP, d);
      h.mesh.scale.set(0.042, 0.095, 0.026);
    }

    const ls = p(J.leftShoulder), rs = p(J.rightShoulder), lh = p(J.leftHip), rh = p(J.rightHip);
    const chest = ls.clone().lerp(rs, 0.5), pelvis = lh.clone().lerp(rh, 0.5);
    const y = chest.clone().sub(pelvis), len = y.length() || 0.001;
    y.divideScalar(len);
    const across = ls.clone().sub(rs), width = across.length();
    const x = across.addScaledVector(y, -across.dot(y)).normalize();
    this.torso.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
    this.torso.position.copy(pelvis);
    this.torso.scale.set(Math.max(0.15, width / 2), len, 0.105);

    const head = p(J.leftEar).lerp(p(J.rightEar), 0.5);
    this.head.position.copy(head).addScaledVector(UP, 0.02);
    this.head.quaternion.copy(this.torso.quaternion);
    span(this.neck, chest, head);

    for (const [part, m] of this.materials) if (part) {
      glow(heat[part], m.emissive);
      // Darken the skin as it heats, so the glow keeps its colour and does not wash out to white.
      m.color.copy(this.skin).multiplyScalar(1 - 0.75 * heat[part]);
    }
  }
}

function torsoShape() {
  return new THREE.LatheGeometry(torsoCurve().getPoints(40).map((v) => v.setX(Math.max(0, v.x))), 32);
}

/** The path of the shooting hand. It gets thicker and hotter where the hand is turning faster. */
class Trail {
  readonly mesh: THREE.Mesh;
  private static RINGS = 160;
  private static SIDES = 8;

  constructor() {
    const { RINGS, SIDES } = Trail, index: number[] = [];
    for (let i = 0; i < RINGS - 1; i++) for (let k = 0; k < SIDES; k++) {
      const a = i * SIDES + k, b = i * SIDES + ((k + 1) % SIDES);
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(RINGS * SIDES * 3), 3));
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  set(points: THREE.Vector3[], heat: number[]) {
    const { RINGS, SIDES } = Trail;
    const pos = this.mesh.geometry.getAttribute('position'), col = this.mesh.geometry.getAttribute('color');
    const curve = new THREE.CatmullRomCurve3(points), c = new THREE.Color(), base = new THREE.Color('#9db4ff');
    for (let i = 0; i < RINGS; i++) {
      const u = i / (RINGS - 1), at = curve.getPoint(u), dir = curve.getTangent(u);
      const h = heat[Math.round(u * (heat.length - 1))];
      const n = new THREE.Vector3(1, 0, 0).cross(dir).normalize(), b = dir.clone().cross(n);
      glow(h, c).add(base.clone().multiplyScalar(0.55 * (1 - h)));
      for (let k = 0; k < SIDES; k++) {
        const a = (k / SIDES) * Math.PI * 2, r = 0.005 + 0.026 * h;
        const v = at.clone().addScaledVector(n, Math.cos(a) * r).addScaledVector(b, Math.sin(a) * r);
        pos.setXYZ(i * SIDES + k, v.x, v.y, v.z);
        col.setXYZ(i * SIDES + k, c.r, c.g, c.b);
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    this.mesh.visible = true;
  }

  reveal(u: number) {
    const { RINGS, SIDES } = Trail;
    this.mesh.geometry.setDrawRange(0, Math.floor(Math.min(1, Math.max(0, u)) * (RINGS - 1)) * SIDES * 6);
  }
}

/** 0 for an upright or leaning trunk, rising to 1 when it is close to level with the floor. */
function lyingDown(f: PoseFrame): number {
  const mid = (a: number, b: number, k: number) => (f.joints[a * 3 + k] + f.joints[b * 3 + k]) / 2;
  const [dx, dy, dz] = [0, 1, 2].map((k) => mid(J.leftShoulder, J.rightShoulder, k) - mid(J.leftHip, J.rightHip, k));
  const length = Math.hypot(dx, dy, dz);
  if (!(length > 0.05)) return 0;
  const upright = Math.abs(dy) / length;
  return 1 - THREE.MathUtils.smoothstep(upright, 0.4, 0.62);
}

function courtTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 2048;
  const g = c.getContext('2d')!, m = 2048 / 14; // 14 m of floor
  g.fillStyle = '#2442a6'; g.fillRect(0, 0, 2048, 2048);
  g.fillStyle = '#1b3390'; g.fillRect(1024 - 2.45 * m, 0, 4.9 * m, 1024 + 0.6 * m);
  g.strokeStyle = '#dfe7ff'; g.lineWidth = 0.05 * m;
  const line = 1024 + 0.6 * m;
  g.strokeRect(1024 - 2.45 * m, -20, 4.9 * m, line + 20);
  g.beginPath(); g.arc(1024, line, 1.8 * m, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(1024, 1024 - 3.6 * m, 6.75 * m, 0, Math.PI); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export class Stage {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  private controls: OrbitControls;
  /** The live player: whatever `setBody` was given, or this stage's own particles. */
  private body!: BodyView;
  private particles: ParticleBody | null = null;
  private ghost!: SolidBody;
  private form = 1;
  /** 0 when the player is upright, 1 when they lie flat, as in a push-up. Moves slowly between the two. */
  private flat = 0;
  /** Share of the window's height that words cover at the bottom: what `leaveRoom` asked for, and where the view is now. */
  private roomAsked = 0;
  private room = 0;
  private trail = new Trail();
  private shadow: THREE.Mesh;
  private ghostShadow: THREE.Mesh;
  private userMoved = false;
  private angle = 0.35;

  constructor(private host: HTMLElement, private side: Side) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);
    const sky = new THREE.Color('#152a78');
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 6, 13);
    this.scene.add(new THREE.HemisphereLight('#dfe7ff', '#2442a6', 1.5));
    const key = new THREE.DirectionalLight('#ffffff', 1.7);
    key.position.set(2.5, 4, 3);
    const rim = new THREE.DirectionalLight('#8fa8ff', 1.6);
    rim.position.set(-3, 2.5, -3);
    this.scene.add(key, rim);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ map: courtTexture() }));
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    const blob = () => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(1, 40), new THREE.MeshBasicMaterial({ color: '#0b1748', transparent: true, opacity: 0.5, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.004;
      m.visible = false;
      this.scene.add(m);
      return m;
    };
    this.shadow = blob(); this.ghostShadow = blob();
    this.scene.add(this.trail.mesh);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.12, 0);
    this.controls.enableDamping = true;
    this.controls.minDistance = 1.5; this.controls.maxDistance = 8;
    this.controls.maxPolarAngle = Math.PI * 0.52;
    this.controls.addEventListener('start', () => { this.userMoved = true; });
    this.aim();

    // Multisampled target: the composer would otherwise lose the renderer's antialiasing.
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.setSide(side);
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  setSide(side: Side) {
    this.side = side;
    if (this.ghost) { this.scene.remove(this.ghost.group); this.ghost.dispose(); }
    this.ghost = new SolidBody(side, '#63e6cf', 0.5);
    this.ghost.group.visible = false;
    this.scene.add(this.ghost.group);
    // A body from `setBody` stays. Only the stage's own particles are rebuilt for the other hand.
    if (!this.body || this.body === this.particles) this.setBody(null);
  }

  /**
   * Swaps the live player for any other body, or back to the stage's own particles with null.
   * Whoever made the body also disposes of it, and gives the stage a new one if the shooting hand changes.
   */
  setBody(body: BodyView | null) {
    const old = this.body;
    if (old) this.scene.remove(old.group);
    if (this.particles && this.particles !== body) { this.particles.dispose(); this.particles = null; }
    this.body = body ?? (this.particles = new ParticleBody(this.side));
    this.body.setForm(this.form);
    this.body.group.visible = false;
    this.scene.add(this.body.group);
  }

  /** How good the player's form is, 0 to 1. At 1 the particles hold together, at 0 they scatter. */
  setForm(form: number) {
    if (!Number.isFinite(form)) return;
    this.form = Math.min(1, Math.max(0, form));
    this.body.setForm(this.form);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h);
  }

  private aim() {
    // Someone lying down is low and wide, so the camera comes down, and as close as the window's shape allows.
    const wide = Math.min(8, Math.max(3.7, 4.2 / this.camera.aspect));
    const upright = 5 / (1 - this.room);
    const d = upright + (wide - upright) * this.flat;
    this.controls.target.y = 1.12 - 0.72 * this.flat;
    this.camera.position.set(Math.sin(this.angle) * d, 1.55 - 0.55 * this.flat, Math.cos(this.angle) * d);
    const { clientWidth: w, clientHeight: h } = this.host;
    if (w && h) this.camera.setViewOffset(w, h, 0, (h * this.room * (1 - 0.5 * this.flat)) / 2, w, h);
  }

  /**
   * Keeps the bottom of the window free for words, as a share of its height from 0 to 0.5.
   * A standing player gets smaller and moves up. Someone lying down only moves up a little.
   */
  leaveRoom(share: number) { this.roomAsked = Math.min(0.5, Math.max(0, share || 0)); }

  /** Swings the view toward `angle` (0 is front on) until the viewer drags it themselves. */
  look(angle: number, ease = 0.04) {
    if (this.userMoved) return;
    this.room += (this.roomAsked - this.room) * 0.06;
    this.angle += (angle - this.angle) * ease;
    this.aim();
  }

  releaseCamera() { this.userMoved = false; }

  show(f: PoseFrame | null, heat: Heat, shift = 0) {
    if (f) this.flat += (lyingDown(f) - this.flat) * 0.04;
    this.place(this.body, this.shadow, f, heat, shift);
  }

  showGhost(f: PoseFrame | null, heat: Heat, shift: number) {
    this.place(this.ghost, this.ghostShadow, f, heat, shift);
  }

  private place(body: BodyView, shadow: THREE.Mesh, f: PoseFrame | null, heat: Heat, shift: number) {
    body.group.visible = shadow.visible = !!f;
    if (!f) return;
    body.pose(f, heat);
    body.group.position.x = shift;
    const x = (f.joints[J.leftHip * 3] + f.joints[J.rightHip * 3]) / 2, z = (f.joints[J.leftHip * 3 + 2] + f.joints[J.rightHip * 3 + 2]) / 2;
    const flat = lyingDown(f), round = 0.3 / (1 + f.footHeight * 1.5);
    if (!flat) { shadow.position.set(x + shift, 0.004, z + 0.04); shadow.scale.setScalar(round); return; }
    // Under someone lying down, the shadow reaches from the head to the feet.
    const reach = (k: number) => {
      const ends = [J.nose, J.leftShoulder, J.rightShoulder, J.leftAnkle, J.rightAnkle].map((i) => f.joints[i * 3 + k]);
      return [Math.min(...ends), Math.max(...ends)];
    };
    const [x0, x1] = reach(0), [z0, z1] = reach(2), mix = THREE.MathUtils.lerp;
    shadow.position.set(mix(x, (x0 + x1) / 2, flat) + shift, 0.004, mix(z + 0.04, (z0 + z1) / 2, flat));
    shadow.scale.set(mix(round, Math.max(0.3, (x1 - x0) / 2), flat), mix(round, Math.max(0.3, (z1 - z0) / 2), flat), 1);
  }

  setTrail(points: [number, number, number][] | null, heat: number[], shift = 0) {
    if (!points) { this.trail.mesh.visible = false; return; }
    this.trail.set(points.map((p) => new THREE.Vector3(p[0] + shift, p[1], p[2])), heat);
  }

  revealTrail(u: number) { this.trail.reveal(u); }

  render() { this.controls.update(); this.composer.render(); }
}
