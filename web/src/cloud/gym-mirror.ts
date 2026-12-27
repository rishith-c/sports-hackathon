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

/** Used by the tool in gym-bake.ts. What the metal mirrors in the white studio: a large skylight on the left, a slim light on the right, and black flags beside the camera and just outside the picture, so that white metal has dark edges before white paper. */
export function studioMirrorOf(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const scene = new THREE.Scene(), g = new THREE.SphereGeometry(10, 64, 48), m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    // Angles in degrees: turn 0 looks along z, 90 along x. The camera is between 15 and 75, so 45 is taken as its middle. up is the height over the horizon.
    fragmentShader: `varying vec3 d; vec2 a;
      float card(float turn, float up, float wide, float high, float soft) { vec2 q = vec2(abs(mod(a.x - turn + 180., 360.) - 180.), abs(a.y - up)); return smoothstep(wide + soft, wide - soft, q.x) * smoothstep(high + soft, high - soft, q.y); }
      void main() {
        vec3 n = normalize(d); a = degrees(vec2(atan(n.x, n.z), asin(clamp(n.y, -1., 1.))));
        vec3 c = mix(vec3(.62, .61, .59), vec3(.80, .81, .83), smoothstep(-20., 60., a.y)) * mix(1., .8, smoothstep(-10., -80., a.y));
        c *= mix(1., .34, card(45., 8., 48., 42., 22.));            // behind the camera the room is dim
        c = mix(c, vec3(.018, .019, .021), card(-62., 0., 26., 52., 7.)); // the flags
        c = mix(c, vec3(.018, .019, .021), card(150., 4., 24., 58., 7.));
        c = mix(c, vec3(5.6, 5.55, 5.4), card(-40., 60., 46., 19., 5.));   // the skylight
        c = mix(c, vec3(3.4, 3.5, 3.7), card(108., 22., 6.5, 46., 3.));    // the slim light
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  scene.add(new THREE.Mesh(g, m));
  const pmrem = new THREE.PMREMGenerator(renderer), map = pmrem.fromScene(scene, 0, 0.1, 60, { size: 256 });
  pmrem.dispose(); g.dispose(); m.dispose(); return map;
}
