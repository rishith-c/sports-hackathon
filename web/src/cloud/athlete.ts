import * as THREE from 'three';
import type { BodyView } from '../contract';
import type { Heat } from '../stage';
import type { PoseFrame } from '../types';
import { SEG, SEGMENTS, Skeleton, type Model } from './skeleton';

/** The files of one figure. */
export interface Figure { model: Model; geometry: THREE.BufferGeometry; surface: THREE.Texture; metal: THREE.Texture }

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

async function texture(url: string, anisotropy: number) {
  const image = await createImageBitmap(new Blob([await bytes(url)], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const t = new THREE.Texture(image);
  t.flipY = false; t.anisotropy = anisotropy; t.needsUpdate = true;
  return t;
}

export async function loadFigure(name: string, folder: string): Promise<Figure> {
  const [model, bin, surface, metal] = await Promise.all([
    bytes(`${folder}${name}.json`).then((b) => JSON.parse(new TextDecoder().decode(b)) as Model), bytes(`${folder}${name}.bin`),
    texture(`${folder}${name}_nr.webp`, 8), texture(`${folder}${name}_m.webp`, 2),
  ]);
  const n = model.vertices, at = model.at, raw = new Int16Array(bin, at.pos, n * 4), nor = new Int8Array(bin, at.nor, n * 4);
  const pos = new Float32Array(n * 3), normal = new Float32Array(n * 3), sheet = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) { pos[i * 3 + k] = (raw[i * 4 + k] / 32767) * model.box; normal[i * 3 + k] = nor[i * 4 + k] / 127; }
    sheet[i] = raw[i * 4 + 3];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(bin, at.uv, n * 2), 2, true));
  g.setAttribute('sheet', new THREE.BufferAttribute(sheet, 1));
  g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(new Uint8Array(bin, at.idx, n * 4), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(bin, at.wgt, n * 4), 4, true));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, at.tri, model.triangles * 3), 1));
  return { model, geometry: g, surface, metal };
}

/** Which measured part each segment belongs to, so a broken rule can colour it. */
const PART: (keyof Heat | null)[] = Array(SEGMENTS).fill(null);
PART[SEG.hips] = PART[SEG.waist] = PART[SEG.chest] = 'hip';
for (const s of [SEG.left, SEG.right]) { PART[s.thigh] = PART[s.shin] = 'knee'; PART[s.arm] = PART[s.fore] = 'elbow'; PART[s.hand] = 'hand'; }

const PAINT = { shell: '#f4f6ff', vest: '#58c7a2', band: '#d8174f', joint: '#1b2b70', sole: '#ffffff', short: '#1d2f86', wrong: '#ff2f55' };

function material(fig: Figure, heat: { value: number[] }) {
  const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 1, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.18, normalMap: fig.surface });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uHeat: heat, uMetal: { value: fig.metal }, uSheets: { value: fig.model.mats.length } });
    for (const [k, c] of Object.entries(PAINT)) s.uniforms[`u_${k}`] = { value: new THREE.Color(c) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float sheet; uniform float uHeat[${SEGMENTS}]; uniform float uSheets;
        varying vec3 vRest; varying float vHeat; flat varying int vSeg; varying vec2 vSheet;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position; vSeg = int(skinIndex.x + 0.5); vSheet = vec2((uv.x + sheet) / uSheets, uv.y);
        vHeat = 0.0; for (int i = 0; i < 4; i++) vHeat += uHeat[int(skinIndex[i] + 0.5)] * skinWeight[i];`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uMetal; ${Object.keys(PAINT).map((k) => `uniform vec3 u_${k};`).join(' ')}
        varying vec3 vRest; varying float vHeat; flat varying int vSeg; varying vec2 vSheet;`)
      .replace('#include <color_fragment>', `
        vec3 surface = texture2D(normalMap, vSheet).xyz;
        float joint = smoothstep(0.35, 0.65, texture2D(uMetal, vSheet).r);
        vec3 paint = u_shell;
        float edge = fwidth(vRest.y) + 0.0006;
        if (vSeg == ${SEG.chest}) paint = mix(paint, u_vest, 1.0);
        // Shorts: the pelvis shell and the top of the thighs, with a white hem.
        bool thigh = vSeg == ${SEG.left.thigh} || vSeg == ${SEG.right.thigh};
        if (vSeg == ${SEG.hips} || (vSeg == ${SEG.waist} && vRest.y < 1.07 && (vRest.y < 0.93 || length(vRest.xz) > 0.066))) paint = u_short;
        if (thigh) { float hem = 0.725; paint = mix(paint, mix(u_shell, u_short, smoothstep(hem + 0.014 - edge, hem + 0.014 + edge, vRest.y)), smoothstep(hem - edge, hem + edge, vRest.y)); }
        if (vSeg == ${SEG.head}) {
          float y = vRest.y + vRest.z * 0.16;
          paint = mix(paint, u_band, smoothstep(1.676 - edge, 1.676 + edge, y) * (1.0 - smoothstep(1.706 - edge, 1.706 + edge, y)));
        }
        if (vSeg == ${SEG.head} && vRest.z > 0.03) {
          // Two calm eyes, so you can tell where it looks.
          vec2 e = vec2(abs(vRest.x) - 0.031, vRest.y - 1.634) / vec2(0.0095, 0.0165);
          float d = length(e), w = fwidth(d) + 0.02;
          paint = mix(paint, u_joint * 0.35, 1.0 - smoothstep(1.0 - w, 1.0 + w, d));
        }
        if (vSeg == ${SEG.left.foot} || vSeg == ${SEG.right.foot}) paint = mix(u_sole, u_band, smoothstep(0.02 - edge, 0.02 + edge, vRest.y));
        paint = mix(paint, u_joint, joint);
        paint = mix(paint, u_wrong, clamp(vHeat, 0.0, 1.0) * 0.92 * (1.0 - joint));
        diffuseColor.rgb = paint;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(clamp(surface.z * 0.75 + 0.12, 0.2, 0.75), 0.34, joint);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.55 * joint;')
      .replace('#include <normal_fragment_maps>', `
        vec3 mapN = vec3(surface.xy * 2.0 - 1.0, 0.0); mapN.z = sqrt(max(0.0, 1.0 - dot(mapN.xy, mapN.xy)));
        normal = normalize(tbn * mapN);`);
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

  constructor(readonly figure: Figure, look?: THREE.Material) {
    this.skeleton = new Skeleton(figure.model);
    this.bones = Array.from({ length: SEGMENTS }, () => new THREE.Bone());
    this.mesh = new THREE.SkinnedMesh(figure.geometry, look ?? material(figure, this.heat));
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
