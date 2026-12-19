// Sahnelerin ortak parçaları: gökyüzü, dağ, sis, su, ot, ağaç, fener. Rastgelelik tohumludur, çıktı her seferinde aynıdır.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';

export const SECONDS = 18;
export const TAU = Math.PI * 2;
export const u = { value: 0 }; // döngüdeki yer, 0-1
export const C = (hex) => new THREE.Color(hex);

let seed = 1;
export const setSeed = (name) => { seed = [...name].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 2147483647, 7); };
export const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
export const between = (a, b) => a + (b - a) * random();

export const NOISE = `
  uniform float u;
  const float TAU = 6.28318530718;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= .5; } return s; }
  vec2 drift(float r) { return r * vec2(cos(TAU * u), sin(TAU * u)); }
`;

export function shader(fragmentShader, uniforms = {}, options = {}) {
  const wrapped = Object.fromEntries(Object.entries(uniforms).map(([name, value]) => [name, { value }]));
  return new THREE.ShaderMaterial({
    vertexShader: `varying vec2 vUv; varying vec3 vPos; void main() { vUv = uv; vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: NOISE + fragmentShader,
    uniforms: { u, ...wrapped },
    ...options,
  });
}

export const solid = (color, roughness = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color: C(color), roughness, ...extra });

export function add(parent, geometry, material, position = [0, 0, 0], rotation = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  parent.add(mesh);
  return mesh;
}

// Aynı küçük karenin binlerce kopyası; her kopyanın kendi verisi `attributes` ile gider.
function swarm(scene, quad, attributes, material) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = quad.index;
  for (const name of ['position', 'uv']) geometry.setAttribute(name, quad.attributes[name]);
  for (const [name, [data, size]] of Object.entries(attributes)) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), size));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
}

export function lights(scene, { sky: above, ground, ambient = 0.6, sun, sunPower = 1, from }) {
  scene.add(new THREE.HemisphereLight(C(above), C(ground), ambient));
  const light = new THREE.DirectionalLight(C(sun), sunPower);
  light.position.set(...from);
  scene.add(light);
}

export function sky(scene, { top, mid, low, moon, moonColor = '#fff3dc', moonSize = 0.05, glow: halo = 0.5, stars = 1, clouds = 0.4, cloudColor = low }) {
  const material = shader(`
    varying vec2 vUv; uniform vec3 top, mid, low, moonColor, cloudColor; uniform vec2 moon; uniform float moonSize, halo, stars, clouds;
    void main() {
      vec2 p = (vUv - .5) * vec2(320. / 180., 1.) * 2.;
      float y = clamp((vUv.y - .5) * 4., 0., 1.);
      vec3 c = mix(mix(low, mid, smoothstep(0., .45, y)), top, smoothstep(.3, 1., y));
      vec2 g = vUv * vec2(320., 180.) * 1.5, cell = floor(g);
      float r = hash(cell); vec2 at = vec2(hash(cell + 3.1), hash(cell + 7.7)) * .6 + .2;
      float star = smoothstep(.09 * r, .0, length(fract(g) - at)) * step(.93, r);
      star *= .55 + .45 * sin(TAU * (u * floor(2. + 4. * hash(cell + 1.7)) + r * 9.));
      float d = length(p - moon);
      float cl = smoothstep(.42, .85, fbm(p * vec2(4., 11.) + drift(.12) + 4.) * smoothstep(0., .25, y + .12)) * clouds;
      c += star * stars * smoothstep(.1, .5, y) * (1. - cl);
      c += moonColor * halo * (exp(-d * 7.) * .55 + exp(-d * 22.) * .5);
      c = mix(c, cloudColor + moonColor * exp(-d * 5.) * halo, cl);
      float disc = smoothstep(moonSize, moonSize - .0025, d), spots = fbm((p - moon) / moonSize * 1.6 + 9.);
      c = mix(c, moonColor * (1.25 - .75 * smoothstep(.35, .75, spots)), disc * (1. - cl * .55));
      gl_FragColor = vec4(c, 1.);
    }`, { top: C(top), mid: C(mid), low: C(low), moonColor: C(moonColor), cloudColor: C(cloudColor), moon: new THREE.Vector2(...moon), moonSize, halo, stars, clouds }, { depthWrite: false });
  add(scene, new THREE.PlaneGeometry(320, 180), material, [0, 0, -120]).renderOrder = -10;
}

// Sıradağ: tepe çizgisi gürültüden gelir, etekleri sise karışır.
export function ridge(scene, { z, height, rough = 0.5, scale = 0.05, trees = 0, color, haze, offset = 0, y = 0 }) {
  const material = shader(`
    varying vec3 vPos; uniform vec3 color, haze; uniform float height, rough, scale, trees, offset;
    void main() {
      float x = vPos.x + offset, y = vPos.y + 30.;
      float line = height * (1. - rough + rough * 2. * fbm(vec2(x * scale, offset)));
      float spike = abs(fract(x * .9 + noise(vec2(x * .7, 1.)) * 2.) - .5) * 2.;
      line += trees * ((.35 + .65 * noise(vec2(x * .8, 4.))) * (1. - spike) + .3 * noise(vec2(x * 7., 2.)));
      float a = smoothstep(line + .05, line - .05, y);
      if (a < .01) discard;
      float tone = fbm(vec2(x, y * 1.6) * .35 + offset) * .35;
      gl_FragColor = vec4(mix(haze, color * (1. + tone), smoothstep(0., height * .85, y)), a);
    }`, { color: C(color), haze: C(haze), height, rough, scale, trees, offset }, { transparent: true });
  add(scene, new THREE.PlaneGeometry(260, 60), material, [0, 30 + y, z]);
}

export function mist(scene, { z, y, width = 120, height = 8, color, alpha = 0.5, scale = 1, turns = 0.5 }) {
  const material = shader(`
    varying vec2 vUv; uniform vec3 color; uniform float alpha, scale, turns, start;
    void main() {
      vec2 p = vUv * vec2(9., 2.2) * scale + start;
      float a = smoothstep(.28, .8, fbm(p + drift(turns) * vec2(1., .25) + fbm(p * 1.7 - drift(turns * .6))));
      vec2 e = smoothstep(0., .35, vUv) * smoothstep(1., .55, vUv);
      gl_FragColor = vec4(color, a * e.x * e.y * alpha);
    }`, { color: C(color), alpha, scale, turns, start: random() * 50 }, { transparent: true, depthWrite: false });
  add(scene, new THREE.PlaneGeometry(width, height), material, [0, y, z]);
}

// Yansıtan su: dalga yansımayı büker, dikeyde yayılan örnekler ışığı uzatır.
export function water(scene, { deep, ripple = 1, mirror = 0.9 }) {
  const mesh = new Reflector(new THREE.PlaneGeometry(240, 240), {
    textureWidth: 1920, textureHeight: 1080, clipBias: 0.001, multisample: 4,
    shader: {
      name: 'Water',
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, u, deep: { value: C(deep) }, ripple: { value: ripple }, mirror: { value: mirror } },
      vertexShader: `uniform mat4 textureMatrix; varying vec4 vRef; varying vec3 vWorld;
        void main() { vRef = textureMatrix * vec4(position, 1.); vWorld = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: NOISE + `
        uniform sampler2D tDiffuse; uniform vec3 deep; uniform float ripple, mirror; varying vec4 vRef; varying vec3 vWorld;
        vec2 wave(vec2 p) {
          vec2 n = vec2(0.); float a = 1., f = .9;
          for (int i = 0; i < 9; i++) {
            float k = float(i), t = 2.4 * k + 1.3 * sin(k * 5.1); vec2 d = normalize(vec2(sin(t) * .8, cos(t)));
            n += d * a * cos(dot(d, p) * f * 3. + TAU * u * floor(2. + k * 1.1) + k * 2.7 + 1.5 * noise(p * f * .35 + k));
            a *= .8; f *= 1.42;
          }
          return n;
        }
        void main() {
          vec2 n = wave(vWorld.xz), bend = n * .0045 * ripple, uv = vRef.xy / vRef.w;
          vec3 c = vec3(0.); float total = 0.;
          for (int i = 0; i < 10; i++) {
            float k = float(i) / 9. - .5, w = 1. - abs(k);
            c += texture2D(tDiffuse, uv + bend * vec2(.7, 1.9) + vec2(0., k * .03 * ripple)).rgb * w; total += w;
          }
          c /= total;
          vec3 view = normalize(cameraPosition - vWorld);
          float fres = mix(.35, 1., pow(1. - max(view.y, 0.), 3.));
          gl_FragColor = vec4(mix(deep, c, fres * mirror) + c * max(0., n.y) * .05, 1.);
        }`,
    },
  });
  mesh.material.uniforms.u = u; // Reflector uniform'ları kopyalar, zaman ortak kalsın
  mesh.rotation.x = -Math.PI / 2;
  scene.add(mesh);
}

const texture = (width, height, paint) => {
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  paint(canvas.getContext('2d'));
  return new THREE.CanvasTexture(canvas);
};

const glowTexture = texture(128, 128, (g) => {
  const gradient = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [stop, a] of [[0, 1], [0.15, 0.55], [0.4, 0.16], [0.7, 0.04], [1, 0]]) gradient.addColorStop(stop, `rgba(255,255,255,${a})`);
  g.fillStyle = gradient;
  g.fillRect(0, 0, 128, 128);
});

const paper = texture(8, 128, (g) => {
  const gradient = g.createLinearGradient(0, 0, 0, 128);
  for (const [stop, v] of [[0, 70], [0.3, 170], [0.62, 255], [1, 120]]) gradient.addColorStop(stop, `rgb(${v},${v},${v})`);
  g.fillStyle = gradient;
  g.fillRect(0, 0, 8, 128);
  g.fillStyle = 'rgba(0,0,0,.28)';
  for (let y = 6; y < 128; y += 12) g.fillRect(0, y, 8, 2);
});

export function glow(parent, color, size, strength = 1, position = [0, 0, 0]) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture, color: C(color).multiplyScalar(strength), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  sprite.scale.setScalar(size);
  sprite.position.set(...position);
  parent.add(sprite);
  return sprite;
}

// Yavaşça düşen ya da yükselen taneler: yaprak, kıvılcım, ateş böceği (fall: 0 yerinde süzülür).
export function particles(scene, { count, box, center, size, colors, fall = 1, sway = 0.6, soft = 0, blink = 0, strength = 1 }) {
  const at = [], rnd = [], tint = [];
  for (let i = 0; i < count; i++) {
    at.push(random(), random(), random());
    rnd.push(random(), random(), random(), random());
    const c = C(colors[Math.floor(random() * colors.length)]).multiplyScalar(strength);
    tint.push(c.r, c.g, c.b);
  }
  swarm(scene, new THREE.PlaneGeometry(1, 1), { at: [at, 3], rnd: [rnd, 4], tint: [tint, 3] }, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: soft ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { u, box: { value: new THREE.Vector3(...box) }, center: { value: new THREE.Vector3(...center) }, size: { value: size }, fall: { value: fall }, sway: { value: sway }, soft: { value: soft }, blink: { value: blink } },
    vertexShader: NOISE + `
      attribute vec3 at, tint; attribute vec4 rnd; uniform vec3 box, center; uniform float size, fall, sway, soft, blink; varying vec2 vUv; varying vec4 vColor;
      vec3 turn(vec3 p, vec3 a) {
        p.yz = mat2(cos(a.x), sin(a.x), -sin(a.x), cos(a.x)) * p.yz;
        p.xz = mat2(cos(a.y), sin(a.y), -sin(a.y), cos(a.y)) * p.xz;
        p.xy = mat2(cos(a.z), sin(a.z), -sin(a.z), cos(a.z)) * p.xy;
        return p;
      }
      void main() {
        vUv = uv; float t = fract(at.y - fall * u * floor(1. + rnd.x * 2.));
        vec3 p = (vec3(at.x, t, at.z) - .5) * box + center;
        p.x += sway * sin(TAU * (u * floor(1. + rnd.y * 3.) + rnd.z)); p.z += sway * .5 * cos(TAU * (u * floor(1. + rnd.z * 2.) + rnd.y));
        if (fall == 0.) p.y += sway * .6 * sin(TAU * (u * floor(1. + rnd.w * 3.) + rnd.x));
        float s = size * (.55 + .9 * rnd.w), a = fall == 0. ? 1. : smoothstep(0., .08, t) * smoothstep(1., .92, t);
        if (blink > 0.) a *= pow(.5 + .5 * sin(TAU * (u * floor(2. + rnd.y * 4.) + rnd.w)), 3.);
        vColor = vec4(tint, a);
        vec4 mv = modelViewMatrix * vec4(soft > 0. ? p : p + turn(position * s, TAU * (rnd.xyz + u * floor(1. + rnd.yzw * 3.))), 1.);
        if (soft > 0.) mv.xy += position.xy * s;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float soft; varying vec2 vUv; varying vec4 vColor;
      void main() {
        vec2 p = vUv * 2. - 1.;
        float a = soft > 0. ? pow(max(0., 1. - length(p)), 2.2) * 1.4 : smoothstep(1., .85, length(vec2(p.x * (1.5 + .5 * p.y), p.y)));
        if (a * vColor.a < .01) discard;
        gl_FragColor = vec4(vColor.rgb * (soft > 0. ? 1. : .8 + .3 * vUv.y), a * vColor.a);
      }`,
  }));
}

export function grass(scene, { count, width, near, far, height, root, tip, wind }) {
  const at = [], rnd = [];
  for (let i = 0; i < count; i++) {
    const z = near + (far - near) * random() ** 1.6;
    at.push((random() - 0.5) * width * (1 + (near - z) * 0.05), 0, z);
    rnd.push(random(), random(), random(), random());
  }
  swarm(scene, new THREE.PlaneGeometry(1, 1, 1, 5).translate(0, 0.5, 0), { at: [at, 3], rnd: [rnd, 4] }, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { u, height: { value: height }, wind: { value: wind }, root: { value: C(root) }, tip: { value: C(tip) } },
    vertexShader: NOISE + `attribute vec3 at; attribute vec4 rnd; uniform float height, wind; varying float vY; varying float vR;
      void main() {
        float y = position.y, h = height * (.5 + .8 * rnd.x); vY = y; vR = rnd.y;
        float gust = sin(TAU * (u * 3. - at.x * .035 - at.z * .02)) * .6 + sin(TAU * (u * 5. + rnd.z - at.x * .11)) * .3;
        vec3 p = at + vec3(position.x * .035 * (1. - y * .92), y * h, 0.);
        float bend = (rnd.w - .5) * .9 + wind * (1. + gust);
        p.x += bend * y * y * h * .6; p.y -= abs(bend) * y * y * h * .22;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `uniform vec3 root, tip; varying float vY; varying float vR; void main() { gl_FragColor = vec4(mix(root, tip * (.55 + .7 * vR), vY * vY), 1.); }`,
  }));
}

// Dallanan ağaç; yapraklar dal uçlarında küme küme durur ve hafifçe sallanır.
export function tree(scene, { position, height, bark, leaves, lean = 0, density, leaf, spread = 0.55, strength = 1 }) {
  const wood = solid(bark, 1);
  const tips = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (from, direction, length, radius, depth) => {
    let at = from.clone();
    const dir = direction.clone();
    for (let i = 0; i < 3; i++) {
      dir.add(new THREE.Vector3(between(-1, 1), between(-0.5, 0.7), between(-1, 1)).multiplyScalar(0.16)).normalize();
      const to = at.clone().addScaledVector(dir, length / 3);
      const part = add(scene, new THREE.CylinderGeometry(radius * (1 - (i + 1) * 0.12), radius * (1 - i * 0.12), (length / 3) * 1.06, 7), wood, at.clone().lerp(to, 0.5).toArray());
      part.quaternion.setFromUnitVectors(up, dir);
      at = to;
      if (depth < 3) tips.push(at.clone());
    }
    if (depth === 0) return;
    const n = depth > 3 ? 3 : 2 + Math.round(random());
    for (let i = 0; i < n; i++) {
      const next = dir.clone().add(new THREE.Vector3(between(-1, 1), between(-0.35, 0.75), between(-1, 1)).multiplyScalar(spread * 1.5)).normalize();
      grow(at, next, length * between(0.66, 0.86), radius * 0.62, depth - 1);
    }
  };
  grow(new THREE.Vector3(...position), new THREE.Vector3(lean, 1, 0).normalize(), height * 0.36, height * 0.035, 5);

  const at = [], rnd = [], tint = [];
  for (const tip of tips) for (let i = 0; i < density; i++) {
    const r = height * 0.075 * Math.cbrt(random()), a = random() * TAU, b = Math.acos(between(-1, 1));
    at.push(tip.x + r * Math.sin(b) * Math.cos(a), tip.y + r * Math.cos(b) * 0.7, tip.z + r * Math.sin(b) * Math.sin(a));
    rnd.push(random(), random(), random(), random());
    const c = C(leaves[Math.floor(random() * leaves.length)]).multiplyScalar(strength * between(0.5, 1.15));
    tint.push(c.r, c.g, c.b);
  }
  swarm(scene, new THREE.PlaneGeometry(1, 1), { at: [at, 3], rnd: [rnd, 4], tint: [tint, 3] }, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { u, leaf: { value: leaf } },
    vertexShader: NOISE + `attribute vec3 at, tint; attribute vec4 rnd; uniform float leaf; varying vec2 vUv; varying vec3 vTint;
      void main() {
        vUv = uv; vTint = tint;
        float a = rnd.x * TAU, b = rnd.y * TAU + .5 * sin(TAU * (u * floor(2. + rnd.z * 4.) + rnd.w));
        vec3 q = position * leaf * (.6 + .8 * rnd.z);
        q = vec3(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a), 0.); q = vec3(q.x * cos(b), q.y, q.x * sin(b));
        vec3 p = at + q;
        p.x += .05 * sin(TAU * (u * 2. + at.y * .12)) + .02 * sin(TAU * (u * 5. + rnd.w)); p.y += .02 * sin(TAU * (u * 3. + at.x * .2));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vTint;
      void main() { vec2 p = vUv * 2. - 1.; if (length(p) > .62 + .36 * cos(atan(p.y, p.x) * 5.)) discard; gl_FragColor = vec4(vTint, 1.); }`,
  }));
}

export function torii(scene, position, scale, color) {
  const gate = new THREE.Group();
  const red = solid(color, 0.7);
  const black = solid('#12100f', 0.8);
  for (const side of [-1, 1]) {
    add(gate, new THREE.CylinderGeometry(0.17, 0.22, 5, 20), red, [side * 1.9, 2.5, 0], [0, 0, side * 0.035]);
    add(gate, new THREE.CylinderGeometry(0.27, 0.3, 0.5, 20), black, [side * 1.98, 0.25, 0]);
  }
  add(gate, new THREE.BoxGeometry(4.9, 0.28, 0.2), red, [0, 3.95, 0]);
  add(gate, new THREE.BoxGeometry(0.34, 0.75, 0.16), black, [0, 4.5, 0.02]);
  // Üst kiriş uçlara doğru yukarı kıvrılır.
  for (const [width, height, depth, y, material] of [[6, 0.28, 0.32, 5, red], [6.5, 0.2, 0.46, 5.24, black]]) {
    const geometry = new THREE.BoxGeometry(width, height, depth, 40);
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + 0.0275 * p.getX(i) ** 2);
    geometry.computeVertexNormals();
    add(gate, geometry, material, [0, y, 0]);
  }
  gate.position.set(...position);
  gate.scale.setScalar(scale);
  scene.add(gate);
}

export function pagoda(scene, position, scale, { wall = '#2a1714', roof = '#0c0d16', light = '#ffb45c' } = {}) {
  const tower = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const w = 2.3 - i * 0.27, y = i * 1.25;
    add(tower, new THREE.BoxGeometry(w, 0.9, w), solid(wall), [0, y + 0.45, 0]);
    for (const x of [-0.3, 0, 0.3]) add(tower, new THREE.PlaneGeometry(w * 0.2, 0.46), new THREE.MeshBasicMaterial({ color: C(light).multiplyScalar(0.9) }), [x * w, y + 0.45, w / 2 + 0.01]);
    const geometry = new THREE.CylinderGeometry(w * 0.36, w * 1.18, 0.5, 4, 5);
    const p = geometry.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) + 0.09 * (Math.hypot(p.getX(k), p.getZ(k)) / w) ** 4);
    geometry.computeVertexNormals();
    add(tower, geometry, solid(roof), [0, y + 1.12, 0], [0, Math.PI / 4, 0]);
  }
  add(tower, new THREE.CylinderGeometry(0.03, 0.07, 1.7, 8), solid(roof), [0, 7.1, 0]);
  tower.position.set(...position);
  tower.scale.setScalar(scale);
  scene.add(tower);
}

export function hangingLantern(scene, [x, y, z], color, size) {
  const group = new THREE.Group();
  const outline = Array.from({ length: 13 }, (_, i) => new THREE.Vector2(0.55 + 0.45 * Math.sin((i / 12) * Math.PI) ** 0.7, (i / 12 - 0.5) * 2.3));
  const dark = solid('#0b0808');
  add(group, new THREE.LatheGeometry(outline, 28), new THREE.MeshBasicMaterial({ map: paper, color: C(color).multiplyScalar(1.7) }));
  for (const end of [-1.2, 1.2]) add(group, new THREE.CylinderGeometry(0.56, 0.56, 0.16, 24), dark, [0, end, 0]);
  add(group, new THREE.CylinderGeometry(0.02, 0.02, 6, 5), dark, [0, 4.2, 0]);
  glow(group, color, 7, 0.4);
  const pivot = new THREE.Group();
  pivot.position.set(x, y + size * 7, z);
  group.position.y = -7;
  pivot.add(group);
  pivot.scale.setScalar(size);
  scene.add(pivot);
  const phase = random();
  return () => { pivot.rotation.z = 0.035 * Math.sin(TAU * (u.value * 3 + phase)); };
}

export function floatingLantern(scene, x, z, color, size) {
  const group = new THREE.Group();
  const wood = solid('#1b0f08');
  add(group, new THREE.BoxGeometry(1, 1.15, 1), new THREE.MeshBasicMaterial({ map: paper, color: C(color).multiplyScalar(1.15) }), [0, 0.72, 0]);
  add(group, new THREE.BoxGeometry(1.35, 0.14, 1.35), wood, [0, 0.07, 0]);
  for (const a of [-0.5, 0.5]) for (const b of [-0.5, 0.5]) add(group, new THREE.BoxGeometry(0.07, 1.25, 0.07), wood, [a, 0.75, b]);
  glow(group, color, 5.5, 0.35, [0, 0.8, 0]);
  group.scale.setScalar(size);
  scene.add(group);
  const [p, q, r] = [random(), random(), random()];
  return () => {
    const t = u.value;
    group.position.set(x + 0.35 * Math.sin(TAU * (t + p)), 0.035 * size * Math.sin(TAU * (4 * t + q)), z + 0.2 * Math.cos(TAU * (t + p)));
    group.rotation.set(0.03 * Math.sin(TAU * (3 * t + r)), q * 3 + 0.25 * Math.sin(TAU * (t + r)), 0.04 * Math.sin(TAU * (4 * t + p)));
  };
}

export function stoneLantern(scene, position, scale, light = '#ffca7a') {
  const stone = solid('#59615b', 1);
  const group = new THREE.Group();
  add(group, new THREE.CylinderGeometry(0.42, 0.5, 0.22, 6), stone, [0, 0.11, 0]);
  add(group, new THREE.CylinderGeometry(0.15, 0.2, 1.1, 12), stone, [0, 0.75, 0]);
  add(group, new THREE.CylinderGeometry(0.42, 0.26, 0.2, 6), stone, [0, 1.38, 0]);
  add(group, new THREE.CylinderGeometry(0.27, 0.27, 0.42, 6), new THREE.MeshBasicMaterial({ color: C(light).multiplyScalar(1.7) }), [0, 1.69, 0]);
  for (let i = 0; i < 6; i++) add(group, new THREE.BoxGeometry(0.09, 0.44, 0.09), stone, [0.28 * Math.sin((i * TAU) / 6), 1.69, 0.28 * Math.cos((i * TAU) / 6)]);
  add(group, new THREE.CylinderGeometry(0.1, 0.62, 0.36, 6), stone, [0, 2.06, 0]);
  add(group, new THREE.SphereGeometry(0.11, 12, 10), stone, [0, 2.3, 0]);
  const halo = glow(group, light, 4.6, 0.4, [0, 1.7, 0]);
  const lamp = new THREE.PointLight(C(light), 0, 9, 1.7);
  lamp.position.set(0, 1.7, 0.5);
  group.add(lamp);
  group.position.set(...position);
  group.scale.setScalar(scale);
  scene.add(group);
  const phase = random();
  return () => {
    const flicker = 1 + 0.1 * Math.sin(TAU * (5 * u.value + phase)) + 0.06 * Math.sin(TAU * (11 * u.value + phase));
    lamp.intensity = 4 * flicker;
    halo.material.color.copy(C(light)).multiplyScalar(0.4 * flicker);
  };
}
