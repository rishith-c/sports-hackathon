import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { J, sideJoints, type PoseFrame, type Side } from './types';

export interface Heat { knee: number; hip: number; elbow: number; hand: number }
export const COLD: Heat = { knee: 0, hip: 0, elbow: 0, hand: 0 };

const UP = new THREE.Vector3(0, 1, 0);
const LOW = new THREE.Color('#ff9a1f'), HIGH = new THREE.Color('#ff1450');

/** Glow colour for 0 to 1. Values above 1 per channel are what the bloom pass picks up. */
function glow(h: number, out = new THREE.Color()) {
  return out.copy(LOW).lerp(HIGH, Math.min(1, h)).multiplyScalar(h * 2.4);
}

type Part = keyof Heat | null;

class Body {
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

/** A rounded trunk: narrow at the waist, wide at the shoulders. One unit tall, one unit half-width. */
function torsoShape() {
  const outline: [number, number][] = [[0, -0.16], [0.42, -0.14], [0.66, -0.06], [0.7, 0.06], [0.62, 0.28], [0.68, 0.5], [0.9, 0.78], [0.98, 0.94], [0.86, 1.04], [0.45, 1.09], [0, 1.1]];
  const curve = new THREE.SplineCurve(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.LatheGeometry(curve.getPoints(40).map((v) => v.setX(Math.max(0, v.x))), 32);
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
  private body!: Body;
  private ghost!: Body;
  private trail = new Trail();
  private shadow: THREE.Mesh;
  private ghostShadow: THREE.Mesh;
  private userMoved = false;
  private angle = 0.35;

  constructor(private host: HTMLElement, side: Side) {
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
    if (this.body) this.scene.remove(this.body.group, this.ghost.group);
    this.body = new Body(side, '#eef2ff');
    this.ghost = new Body(side, '#63e6cf', 0.5);
    this.body.group.visible = this.ghost.group.visible = false;
    this.scene.add(this.body.group, this.ghost.group);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h);
  }

  private aim() {
    const d = 5;
    this.camera.position.set(Math.sin(this.angle) * d, 1.55, Math.cos(this.angle) * d);
  }

  /** Swings the view toward `angle` (0 is front on) until the viewer drags it themselves. */
  look(angle: number, ease = 0.04) {
    if (this.userMoved) return;
    this.angle += (angle - this.angle) * ease;
    this.aim();
  }

  releaseCamera() { this.userMoved = false; }

  show(f: PoseFrame | null, heat: Heat, shift = 0) {
    this.place(this.body, this.shadow, f, heat, shift);
  }

  showGhost(f: PoseFrame | null, heat: Heat, shift: number) {
    this.place(this.ghost, this.ghostShadow, f, heat, shift);
  }

  private place(body: Body, shadow: THREE.Mesh, f: PoseFrame | null, heat: Heat, shift: number) {
    body.group.visible = shadow.visible = !!f;
    if (!f) return;
    body.pose(f, heat);
    body.group.position.x = shift;
    const x = (f.joints[J.leftHip * 3] + f.joints[J.rightHip * 3]) / 2, z = (f.joints[J.leftHip * 3 + 2] + f.joints[J.rightHip * 3 + 2]) / 2;
    shadow.position.set(x + shift, 0.004, z + 0.04);
    shadow.scale.setScalar(0.3 / (1 + f.footHeight * 1.5));
  }

  setTrail(points: [number, number, number][] | null, heat: number[], shift = 0) {
    if (!points) { this.trail.mesh.visible = false; return; }
    this.trail.set(points.map((p) => new THREE.Vector3(p[0] + shift, p[1], p[2])), heat);
  }

  revealTrail(u: number) { this.trail.reveal(u); }

  render() { this.controls.update(); this.composer.render(); }
}
