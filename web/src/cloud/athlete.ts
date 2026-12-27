import * as THREE from 'three';
import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import { SEG, SEGMENTS, Skeleton, type Model } from './skeleton';

/** The files of one figure. */
export interface Figure { model: Model; geometry: THREE.BufferGeometry }

/** An old-style request, because `fetch` refuses files that sit inside the phone app. */
function bytes(url: string): Promise<ArrayBuffer> {
  return new Promise((done, fail) => {
    const r = new XMLHttpRequest();
    r.open('GET', url); r.responseType = 'arraybuffer';
    r.onload = () => { const b = r.response as ArrayBuffer | null; if (b?.byteLength && r.status < 400) done(b); else fail(new Error(`Could not read ${url}`)); };
    r.onerror = () => fail(new Error(`Could not read ${url}`));
    r.send();
  });
}

export async function loadFigure(name: string, folder: string): Promise<Figure> {
  const [text, bin] = await Promise.all([bytes(`${folder}${name}.json`), bytes(`${folder}${name}.bin`)]);
  const model = JSON.parse(new TextDecoder().decode(text)) as Model;
  const n = model.vertices, at = model.at, raw = new Int16Array(bin, at.pos, n * 4), nor = new Int8Array(bin, at.nor, n * 4);
  const pos = new Float32Array(n * 3), normal = new Float32Array(n * 3), sheet = new Float32Array(n), open = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = (raw[i * 4 + k] / 32767) * model.box; normal[i * 3 + k] = nor[i * 4 + k] / 127; }
    sheet[i] = raw[i * 4 + 3]; open[i] = nor[i * 4 + 3] / 127;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('sheet', new THREE.BufferAttribute(sheet, 1));
  g.setAttribute('open', new THREE.BufferAttribute(open, 1));
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(bin, at.idx, n * 4), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(bin, at.wgt, n * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, at.tri, model.triangles * 3), 1));
  return { model, geometry: g };
}

/** Which measured part each segment belongs to, so a broken rule can colour it. */
const PART: (keyof Heat | null)[] = Array(SEGMENTS).fill(null);
PART[SEG.hips] = PART[SEG.waist] = PART[SEG.chest] = 'hip';
for (const k of [0, 4]) { PART[21 + k] = PART[22 + k] = 'knee'; PART[23 + k] = PART[24 + k] = 'elbow'; }
for (const s of [SEG.left, SEG.right]) { PART[s.thigh] = PART[s.shin] = 'knee'; PART[s.arm] = PART[s.fore] = 'elbow'; PART[s.hand] = 'hand'; }

/** Colours of the friendly athlete: the mascot's own. */
const KIT = { skin: '#1fdcab', kit: '#ffffff', navy: '#1c2c78', red: '#f0305a', ink: '#14265a', pink: '#ff94b2', wrong: '#ff2f55' };

/** The friendly athlete. Skin, face and kit are painted from where a point sits on the body at rest. */
function friendly(heat: { value: number[] }, blink: { value: number }) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 1, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.22, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uHeat: heat, uBlink: blink });
    for (const [k, c] of Object.entries(KIT)) s.uniforms[`u_${k}`] = { value: new THREE.Color(c) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float sheet, open; uniform float uHeat[${SEGMENTS}]; varying vec3 vRest; varying float vHeat, vOpen; flat varying int vMat;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position; vMat = int(sheet + 0.5); vOpen = open;
        vHeat = 0.0; for (int i = 0; i < 4; i++) vHeat += uHeat[int(skinIndex[i] + 0.5)] * skinWeight[i];`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uBlink; ${Object.keys(KIT).map((k) => `uniform vec3 u_${k};`).join(' ')}
        varying vec3 vRest; varying float vHeat, vOpen; flat varying int vMat;
        float fill(float d) { float w = fwidth(d) * 0.8 + 1e-5; return 1.0 - smoothstep(-w, w, d); }
        float oval(vec2 p, vec2 r) { return (length(p / r) - 1.0) * min(r.x, r.y); }
        /** The Somatic bolt. */
        float bolt(vec2 p) {
          vec2 v[6]; v[0] = vec2(0.35, 1.0); v[1] = vec2(-0.62, -0.12); v[2] = vec2(-0.06, -0.12); v[3] = vec2(-0.35, -1.0); v[4] = vec2(0.62, 0.2); v[5] = vec2(0.08, 0.2);
          float d = dot(p - v[0], p - v[0]), s = 1.0;
          for (int i = 0, j = 5; i < 6; j = i, i++) {
            vec2 e = v[j] - v[i], w = p - v[i], b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
            d = min(d, dot(b, b));
            bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
            if (all(c) || all(not(c))) s = -s;
          }
          return s * sqrt(d);
        }`)
      .replace('#include <color_fragment>', `
        vec3 paint = u_kit; float rough = 0.55, coat = 0.0; vec3 p = vRest; float ax = abs(p.x);
        if (vMat == 0) {
          paint = u_skin; rough = 0.46; coat = 0.5;
          if (p.y > 1.5 && p.z > 0.0) {
            vec2 f = vec2(ax, p.y);
            paint = mix(paint, u_pink, 0.85 * (1.0 - smoothstep(-0.003, 0.003, oval(f - vec2(0.104, 1.612), vec2(0.022, 0.0125)))));
            float eye = fill(oval(f - vec2(0.063, 1.657), vec2(0.0235, max(0.0035, 0.0345 * uBlink))));
            paint = mix(paint, u_ink, eye);
            vec2 g = vec2(p.x - sign(p.x) * 0.063, p.y - 1.657);
            paint = mix(paint, vec3(1.0), eye * max(fill(length(g - vec2(0.0075, 0.0125)) - 0.0088), fill(length(g - vec2(-0.0075, -0.0135)) - 0.004)) * step(0.6, uBlink));
            // An open grin: flat along the top, round below, with a tongue.
            float u = clamp(p.x / 0.041, -1.0, 1.0), top = p.y - (1.6045 - 0.0065 * (1.0 - u * u)), low = (1.6045 - 0.043 * sqrt(max(0.0, 1.0 - u * u))) - p.y;
            float mouth = fill(max(max(top, low), ax - 0.0405));
            paint = mix(paint, u_ink, mouth);
            paint = mix(paint, u_red * 1.15, mouth * fill(oval(p.xy - vec2(0.0, 1.5625), vec2(0.024, 0.014))));
            coat = mix(coat, 1.0, max(eye, mouth)); rough = mix(rough, 0.25, max(eye, mouth));
          }
        } else if (vMat == 1) {
          rough = 0.82;
          paint = mix(paint, u_red, fill(0.323 - ax));
          paint = mix(paint, u_red, fill(abs(length(vec2(p.x, (p.z - 0.018) * 1.0)) - 0.085) - 0.0085) * step(1.405, p.y) * step(ax, 0.1));
          paint = mix(paint, u_red, fill(abs(p.z + 0.004) - 0.013) * step(p.y, 1.31) * step(0.1, ax));
          if (p.z > 0.0) paint = mix(paint, u_red, fill(bolt((p.xy - vec2(0.0, 1.262)) / 0.058) * 0.058));
        } else if (vMat == 2) {
          paint = u_navy; rough = 0.78;
          paint = mix(paint, u_kit, fill(abs(p.z - 0.012) - 0.011) * step(0.13, ax));
        } else if (vMat == 3) {
          paint = u_red; rough = 0.4; coat = 0.35;
          float lace = (abs(fract((p.z - 0.012) / 0.027) - 0.5) - 0.2) * 0.027;
          paint = mix(paint, u_kit, fill(max(max(lace, abs(p.z - 0.053) - 0.0405), abs(ax - 0.1) - 0.024)) * step(0.055, p.y));
          paint = mix(paint, u_kit, fill(abs((p.z + 0.012) + (p.y - 0.05) * 0.55) - 0.0095) * step(0.028, abs(ax - 0.1)) * step(p.y, 0.093));
        } else if (vMat == 4) { rough = 0.6; }
        else if (vMat == 5) { rough = 0.6; coat = 0.12; }
        else if (vMat == 6) { rough = 0.8; paint = mix(paint, u_red, fill(abs(p.y + 0.10 * (p.z - 0.012) - 1.724) - 0.0125)); }
        else if (vMat == 7) { paint = u_red; rough = 0.8; }
        else if (vMat == 8) { rough = 0.85; paint = mix(paint, u_red, fill(abs(p.y - 0.186) - 0.0065)); }
        else { rough = 0.2; coat = 1.0; }
        bool face = vMat == 0 && p.y > 1.5;
        if (!face && vMat < 9 && vMat != 6 && vMat != 7) paint = mix(paint, u_wrong, clamp(vHeat, 0.0, 1.0) * 0.8);
        float shade = mix(0.34, 1.0, smoothstep(0.0, 1.0, vOpen));
        paint *= mix(vec3(shade) * vec3(0.92, 0.95, 1.06), vec3(1.0), shade);
        diffuseColor.rgb = paint;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= coat * smoothstep(0.1, 0.7, vOpen);')
      .replace('#include <opaque_fragment>', `
        // Light that bleeds round the edge, as on a soft toy.
        float turnAway = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6);
        outgoingLight += paint * turnAway * 0.22 * vOpen;
        #include <opaque_fragment>`);
  };
  return m;
}

/** The solid athlete. It takes the same frames as every other body, so the web stage can use it too. */
export class Athlete implements BodyView {
  readonly group = new THREE.Group();
  readonly skeleton: Skeleton;
  readonly mesh: THREE.SkinnedMesh;
  /** 1 takes each frame as it comes. Live tracking uses less, which hides its trembling. */
  follow = 1;
  private bones: THREE.Bone[];
  private heat = { value: Array<number>(SEGMENTS).fill(0) };
  /** 1 is open, 0 is shut. */
  readonly blink = { value: 1 };

  constructor(readonly figure: Figure, look?: THREE.Material) {
    this.skeleton = new Skeleton(figure.model);
    this.bones = Array.from({ length: SEGMENTS }, () => new THREE.Bone());
    this.mesh = new THREE.SkinnedMesh(figure.geometry, look ?? friendly(this.heat, this.blink));
    this.mesh.bindMode = 'detached';
    this.mesh.bind(new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = !look;
    this.group.add(this.mesh);
  }

  pose(f: PoseFrame, heat: Heat) {
    this.skeleton.pose(f, this.follow);
    for (let i = 0; i < SEGMENTS; i++) {
      this.skeleton.matrix(i, this.bones[i].matrixWorld);
      const part = PART[i], want = part ? heat[part] : 0;
      this.heat.value[i] += (want - this.heat.value[i]) * 0.18;
    }
  }

  /** Solid shapes do not come apart. A broken rule shows as heat on its part. */
  setForm() {}

  /** Freezes another athlete in this one's pose. */
  copyTo(other: Athlete) {
    this.bones.forEach((b, i) => other.bones[i].matrixWorld.copy(b.matrixWorld));
    other.group.position.copy(this.group.position);
    other.group.quaternion.copy(this.group.quaternion);
  }

  /** A segment's joint in the scene. */
  place(seg: number, out = new THREE.Vector3()) { return out.copy(this.skeleton.at[seg]).applyQuaternion(this.group.quaternion).add(this.group.position); }

  dispose() { (this.mesh.material as THREE.Material).dispose(); this.mesh.skeleton.dispose(); }
}
