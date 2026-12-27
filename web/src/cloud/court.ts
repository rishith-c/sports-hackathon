import * as THREE from 'three';

/** Sky and floor meet in this colour, so the court has no visible end. */
export const FAR = new THREE.Color('#1d3db0');
const FLOOR = '#1c44c8', LANE = '#14329f', LINE = '#f4f7ff';
/** Round shapes that darken the floor under them: x, y, z and size. */
export const SHADES = 12;

/** Large soft lights, as in a photo studio. Only the figure and the floor see them. */
export function studio(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const panel = (w: number, h: number, at: [number, number, number], color: string, power: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(...at); m.lookAt(0, 1, 0); s.add(m);
  };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 p; void main(){ vec3 c = mix(vec3(0.10, 0.17, 0.52), vec3(0.32, 0.42, 0.78), smoothstep(-0.1, 0.7, p.y)); gl_FragColor = vec4(mix(vec3(0.05, 0.10, 0.42), c, smoothstep(-0.25, 0.02, p.y)), 1.0); }',
  })));
  panel(9, 5, [1, 9, 2], '#ffffff', 7);
  panel(2.2, 8, [-8, 4, 4.5], '#ffffff', 6);
  panel(1.4, 7, [8, 3.4, 3], '#dfe8ff', 4.5);
  panel(10, 1.6, [0, 4.5, -9], '#ffffff', 6);
  const g = new THREE.PMREMGenerator(renderer), t = g.fromScene(s, 0.02).texture;
  g.dispose();
  return t;
}

function numbers() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '800 210px "Saira Variable", Saira, "Arial Narrow", sans-serif';
  for (let i = 0; i < 4; i++) g.fillText(String(i), 128 + i * 256, 136);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}

/** A painted sports court with a soft reflection, a measuring lane from the take-off line, and real contact shade. */
export class Court {
  readonly mesh: THREE.Mesh;
  readonly shades = { value: Array.from({ length: SHADES }, () => new THREE.Vector4(0, -9, 0, 0)) };
  /** How far the measured strip has been drawn along the lane, in metres. */
  readonly tape = { value: 0 };
  /** 1 shows the lane with its marks. */
  readonly lane = { value: 1 };
  private target: THREE.WebGLRenderTarget;
  private eye = new THREE.PerspectiveCamera();
  private map = new THREE.Matrix4();

  constructor() {
    this.target = new THREE.WebGLRenderTarget(256, 512, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.62, metalness: 0, envMapIntensity: 0.35 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, {
        uShades: this.shades, uTape: this.tape, uLane: this.lane, uMirror: { value: this.target.texture }, uMap: { value: this.map }, uNumbers: { value: numbers() },
        cFloor: { value: new THREE.Color(FLOOR) }, cLane: { value: new THREE.Color(LANE) }, cLine: { value: new THREE.Color(LINE) }, cFar: { value: FAR }, cGold: { value: new THREE.Color('#ffbc32') },
      });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec4 vM; uniform mat4 uMap;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 w4 = modelMatrix * vec4(position, 1.0); vW = w4.xyz; vM = uMap * w4;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vW; varying vec4 vM; uniform sampler2D uMirror, uNumbers; uniform vec4 uShades[${SHADES}]; uniform float uTape, uLane;
        uniform vec3 cFloor, cLane, cLine, cFar, cGold;
        float band(float d, float half_) { float w = fwidth(d) * 0.75 + 1e-5; return 1.0 - smoothstep(half_ - w, half_ + w, abs(d)); }
        float inside(float a, float lo, float hi) { float w = fwidth(a) * 0.75 + 1e-5; return smoothstep(lo - w, lo + w, a) * (1.0 - smoothstep(hi - w, hi + w, a)); }
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
        .replace('#include <color_fragment>', `
          vec2 q = vW.xz; vec3 paint = cFloor; float line = 0.0;
          float inLane = inside(q.y, -0.75, 0.75) * uLane;
          paint = mix(paint, cLane, inLane);
          line = max(line, (band(q.y - 0.75, 0.025) + band(q.y + 0.75, 0.025)) * uLane);
          line = max(line, band(q.x, 0.03) * inLane);
          // Marks every 10 cm, longer at each half metre and metre.
          float along = inside(q.x, 0.05, 3.42) * uLane;
          float d10 = (fract(q.x * 10.0 + 0.5) - 0.5) / 10.0, d50 = (fract(q.x * 2.0 + 0.5) - 0.5) / 2.0, d100 = fract(q.x + 0.5) - 0.5;
          float near = 0.75 - q.y;
          float w10 = fwidth(q.x) * 0.75;
          line = max(line, (1.0 - smoothstep(0.006 - w10, 0.006 + w10, abs(d10))) * inside(near, 0.0, 0.09) * along * 0.85);
          line = max(line, (1.0 - smoothstep(0.008 - w10, 0.008 + w10, abs(d50))) * inside(near, 0.0, 0.16) * along);
          line = max(line, (1.0 - smoothstep(0.011 - w10, 0.011 + w10, abs(d100))) * inside(near, 0.0, 0.24) * along);
          float n = floor(q.x + 0.5);
          if (n >= 1.0 && n <= 3.0) {
            vec2 c = vec2((q.x - n) / 0.34 + 0.5, 1.0 - (q.y - 0.86) / 0.34);
            if (all(greaterThan(c, vec2(0.0))) && all(lessThan(c, vec2(1.0)))) line = max(line, textureGrad(uNumbers, vec2((n + c.x) / 4.0, c.y), dFdx(q) * vec2(0.735, -2.94), dFdy(q) * vec2(0.735, -2.94)).a * uLane);
          }
          // The court around it.
          float r = length(q - vec2(1.1, 0.0));
          line = max(line, band(r - 3.1, 0.03) * (1.0 - inLane));
          line = max(line, band(q.y + 3.9, 0.03));
          paint = mix(paint, cLane * 1.02, (1.0 - smoothstep(-3.93, -3.91, q.y)) * 0.55);
          paint = mix(paint, cGold, inside(q.x, 0.03, uTape) * inside(q.y, 0.55, 0.72) * uLane);
          float grain = hash(floor(vW.xz * 900.0)) - 0.5;
          paint *= 1.0 + grain * 0.05 * (1.0 - smoothstep(2.0, 7.0, length(vViewPosition)));
          paint = mix(paint, cLine, clamp(line, 0.0, 1.0));
          diffuseColor.rgb = paint;`)
        .replace('#include <opaque_fragment>', `
          float shade = 1.0;
          for (int i = 0; i < ${SHADES}; i++) {
            vec4 b = uShades[i]; vec3 d = b.xyz - vW; float l2 = dot(d, d) + 1e-4;
            shade *= 1.0 - 0.9 * clamp(b.w * b.w * max(d.y, 0.02) / (l2 * sqrt(l2)), 0.0, 0.92);
          }
          outgoingLight *= mix(vec3(0.16, 0.2, 0.42), vec3(1.0), shade);
          vec2 m = vM.xy / vM.w; vec3 seen = vec3(0.0);
          float far = clamp(length(vViewPosition) / 9.0, 0.0, 1.0);
          for (int i = 0; i < 4; i++) { float a = 6.2831 * (float(i) + hash(gl_FragCoord.xy)) / 4.0; seen += textureLod(uMirror, m + vec2(cos(a), sin(a)) * 0.004, 1.6).rgb; }
          float glance = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
          outgoingLight = mix(outgoingLight, seen * 0.25, clamp(0.10 + 0.55 * glance, 0.0, 0.6));
          float away = smoothstep(4.5, 13.0, length(vW.xz - vec2(1.1, 0.0)));
          outgoingLight = mix(outgoingLight, cFar, away);
          #include <opaque_fragment>`);
    };
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(26, 64).rotateX(-Math.PI / 2), m);
    this.mesh.receiveShadow = true;
  }

  size(w: number, h: number) { this.target.setSize(Math.round(w / 2), Math.round(h / 2)); }

  /** Draws the scene from under the floor, for the reflection. */
  mirror(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const e = this.eye, flip = (v: THREE.Vector3) => { v.y = -v.y; return v; };
    camera.updateMatrixWorld();
    const at = flip(new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld)), ahead = flip(new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld));
    e.position.copy(at); e.up.set(0, 1, 0).transformDirection(camera.matrixWorld); e.up.y = -e.up.y;
    e.lookAt(at.clone().add(ahead)); e.updateMatrixWorld();
    e.projectionMatrix.copy(camera.projectionMatrix); e.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.map.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(e.projectionMatrix).multiply(e.matrixWorldInverse);
    const tone = renderer.toneMapping, live = renderer.shadowMap.autoUpdate;
    this.mesh.visible = false; renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, e); renderer.setRenderTarget(null);
    this.mesh.visible = true; renderer.toneMapping = tone; renderer.shadowMap.autoUpdate = live;
  }
}
