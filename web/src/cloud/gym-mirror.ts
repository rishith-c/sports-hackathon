import * as THREE from 'three';
import { BACK, KEY } from './gym-light';

/** Used by the tool in gym-bake.ts. What the athlete's metal mirrors: the gym itself, and a few tall soft lamps outside the picture that draw his edges. */
export function mirrorOf(renderer: THREE.WebGLRenderer, room: THREE.Object3D): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene(), home = room.parent, made: { dispose(): void }[] = [];
  const lamp = (w: number, h: number, at: [number, number, number], color: string, power: number) => {
    const g = new THREE.PlaneGeometry(w, h), m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Color(color).multiplyScalar(power) } },
      vertexShader: 'varying vec2 u; void main() { u = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec2 u; uniform vec3 c; void main() { vec2 e = smoothstep(vec2(1.), vec2(.35), abs(u)); gl_FragColor = vec4(c * e.x * e.y, 1.); }',
    }), o = new THREE.Mesh(g, m);
    o.position.set(...at); o.lookAt(0, 1.1, 0); o.renderOrder = 5; scene.add(o); made.push(g, m);
  };
  const side = (way: THREE.Vector3, far: number, y: number): [number, number, number] => [-way.z * far, y, way.x * far]; // toward where a light comes from, in world directions
  lamp(3.4, 4.4, side(KEY, 5.5, 3.2), '#fff6ee', 8);
  lamp(1.1, 5.5, side(BACK, 5.5, 2.6), '#c3d6e6', 12);
  lamp(0.7, 5, [-6.2, 2.4, -2.2], '#c3d6e6', 7); lamp(0.8, 5, [5.4, 2.4, -4.2], '#c3d6e6', 7);
  scene.add(room);
  const pmrem = new THREE.PMREMGenerator(renderer), map = pmrem.fromScene(scene, 0, 0.1, 60, { size: 256, position: new THREE.Vector3(0.4, 1.1, 0) });
  home?.add(room); pmrem.dispose(); for (const d of made) d.dispose();
  return map;
}
