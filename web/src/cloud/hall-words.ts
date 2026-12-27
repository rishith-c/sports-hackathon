import * as THREE from 'three';
import { MEANT } from './studio';

/**
 * Behind every word on the page the world fades into the white of the wall, so that nothing runs through the words.
 * It asks the page itself four times a second where its words are, so it fits every page and every size of the window.
 * Words that move with the world (the names on the runway, the marks of a replay) and words on a card have their own ground.
 */
interface Box { x: number; y: number; w: number; h: number; on: number; goal: number; to: [number, number, number, number] }
const MOST = 14, own = new WeakMap<Element, boolean>();
/** Does it stand on a ground of its own, like a card or a black button? */
function grounded(e: Element | null): boolean {
  if (!e || e === document.body) return false;
  let is = own.get(e);
  if (is === undefined) { const c = getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; is = (c.length < 4 || c[3] > 0.6) && e.clientWidth > 260; own.set(e, is); }
  return is || grounded(e.parentElement);
}
/** Where words are now, in pixels: [left, top, right, bottom], those of one block together. */
function places(): [number, number, number, number][] {
  const out: [number, number, number, number][] = [], range = document.createRange(), all = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const add = (r: DOMRect) => { if (r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) out.push([r.left, r.top, r.right, r.bottom]); };
  for (let n = all.nextNode(); n; n = all.nextNode()) {
    const e = n.parentElement; if (!e || !n.nodeValue?.trim() || e.closest('script, style, .home-names, .marks, #sheet, .so.bar') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || grounded(e)) continue;
    range.selectNodeContents(n); add(range.getBoundingClientRect());
  }
  for (const e of document.querySelectorAll('input[type=text], input:not([type])')) if (e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !grounded(e)) add(e.getBoundingClientRect());
  // Lines under one another and words beside one another are one block.
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j]; if (Math.max(a[0], b[0]) - Math.min(a[2], b[2]) > 44 || Math.max(a[1], b[1]) - Math.min(a[3], b[3]) > 34) continue;
    out[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; out.splice(j, 1); i = -1; break;
  }
  return out.slice(0, MOST);
}

export function veil(calm: boolean) {
  const g = new THREE.InstancedBufferGeometry(), flat = new THREE.PlaneGeometry(2, 2), box = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4), on = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
  g.index = flat.index; g.setAttribute('position', flat.attributes.position); g.setAttribute('box', box); g.setAttribute('on', on); g.instanceCount = 0;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide /* the page counts from the top, which turns them round */, uniforms: { size: { value: new THREE.Vector2(1, 1) }, soft: { value: new THREE.Vector2(1, 1) } },
    vertexShader: `attribute vec4 box; attribute float on; uniform vec2 size, soft; varying vec2 p; varying float show, low; flat varying vec2 rest;
      void main() { rest = box.zw + soft * .06; show = on; p = position.xy * (rest + soft); vec2 at = (box.xy + p) / size * 2. - 1.; low = at.y * .5 + .5; gl_Position = vec4(at.x, -at.y, 0., 1.); }`,
    fragmentShader: `varying vec2 p; varying float show, low; flat varying vec2 rest; uniform vec2 soft; ${MEANT}
      void main() { float d = length(max(abs(p) - rest, 0.) / soft), a = 1. - smoothstep(0., 1., d); if (a < .004) discard;
        gl_FragColor = vec4(meant(mix(vec3(.961, .957, .953), vec3(.988, .987, .985), smoothstep(.40, .72, low))), a * .96 * show);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = 60;
  const boxes: Box[] = []; let looked = -1e9;
  /** On the pier the caption has its own white already, and the numbers of the path stand close by. */
  m.userData.step = (t: number, dt: number, home: boolean) => {
    (m.material as THREE.ShaderMaterial).uniforms.soft.value.set(home ? 44 : 170, home ? 26 : 84);
    if (t - looked > 250) {
      looked = t; for (const b of boxes) b.goal = 0;
      for (const [l, u, r, d] of places()) {
        const to: Box['to'] = [(l + r) / 2, (u + d) / 2, (r - l) / 2, (d - u) / 2], was = boxes.find((b) => !b.goal && Math.abs(b.to[0] - to[0]) < 90 && Math.abs(b.to[1] - to[1]) < 60);
        if (was) { was.goal = 1; was.to = to; } else if (boxes.length < MOST) boxes.push({ x: to[0], y: to[1], w: to[2], h: to[3], on: 0, goal: 1, to });
      }
    }
    const k = calm ? 1 : 1 - Math.exp(-dt * 9);
    for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]; b.on += (b.goal - b.on) * k; b.x += (b.to[0] - b.x) * k; b.y += (b.to[1] - b.y) * k; b.w += (b.to[2] - b.w) * k; b.h += (b.to[3] - b.h) * k; if (!b.goal && b.on < 0.01) boxes.splice(i, 1); }
    boxes.forEach((b, i) => { box.setXYZW(i, b.x, b.y, b.w, b.h); on.setX(i, b.on); }); box.needsUpdate = on.needsUpdate = true; g.instanceCount = boxes.length;
    (m.material as THREE.ShaderMaterial).uniforms.size.value.set(innerWidth, innerHeight);
  };
  return m;
}
