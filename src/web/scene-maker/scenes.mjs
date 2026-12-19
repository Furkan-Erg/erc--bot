// Sitenin arka plan sahneleri. Her hareket döngü boyunca tam sayıda tekrar eder, video bu yüzden dikişsiz döner.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  C, SECONDS, TAU, NOISE, add, between, floatingLantern, glow, grass, hangingLantern, lights, mist, pagoda,
  particles, random, ridge, setSeed, shader, sky, solid, stoneLantern, torii, tree, u, water,
} from './parts.mjs';

const WIDTH = 1920;
const HEIGHT = 1080;

// Her sahne kamerayı kurar, parlaklık miktarını ve her karede çalışacak hareketleri döndürür.
const SCENES = {
  // Cüzdan: gece nehrinde yüzen altın fenerler
  cuzdan(scene, camera) {
    camera.position.set(0, 1.9, 10);
    camera.lookAt(0, 2.3, 0);
    sky(scene, { top: '#050818', mid: '#111a3d', low: '#4a3050', moon: [0.22, 0.31], moonSize: 0.032, moonColor: '#ffe2b0', glow: 0.35, clouds: 0.5, cloudColor: '#2c2748' });
    ridge(scene, { z: -70, height: 13, scale: 0.035, color: '#171a38', haze: '#3b2a4a', offset: 12 });
    ridge(scene, { z: -45, height: 5.5, scale: 0.06, trees: 1.6, color: '#0b0f22', haze: '#2a2138', offset: 41 });
    lights(scene, { sky: '#5a6bb0', ground: '#4a2510', sun: '#ffb765', sunPower: 1.2, from: [4, 3, 6] });
    water(scene, { deep: '#070a18' });
    mist(scene, { z: -34, y: 2.6, width: 110, height: 5.2, color: '#6b4a63', alpha: 0.35 });
    tree(scene, { position: [8.6, -0.4, 0.5], height: 8.5, lean: -0.28, bark: '#140b0a', leaves: ['#d98324', '#b4551a', '#e9a63a', '#8c3a17'], density: 20, leaf: 0.2, strength: 0.62 });
    tree(scene, { position: [-11.5, -0.4, -3], height: 9, lean: 0.2, bark: '#0d0809', leaves: ['#a14d1b', '#7c3416', '#c37a27'], density: 20, leaf: 0.2, strength: 0.42 });
    const moves = [[5.2, 4.1, 1], [3.9, 4.9, -0.8], [5.9, 3.2, 0.2]].map((p) => hangingLantern(scene, p, '#ff9a3c', 0.34));
    for (let i = 0; i < 34; i++) {
      const z = 3 - 41 * (i / 33) ** 1.35;
      const x = between(-1, 1) * (3.5 + (6 - z) * 0.42) + 1;
      moves.push(floatingLantern(scene, z > -5 ? Math.abs(x) + 0.4 : x, z, // sol alt köşe yazıya kalır
        ['#ffa040', '#ffb75a', '#ff8a2e'][i % 3], 0.42));
    }
    particles(scene, { count: 40, box: [22, 9, 12], center: [2, 4, -3], size: 0.15, colors: ['#e39a35', '#c2631f'], strength: 0.8 });
    return { bloom: 0.45, moves };
  },

  // Yedek (sitede kullanılmıyor): kızıl ay altında, rüzgârlı çayırda duran iki katana
  oyunlar(scene, camera) {
    camera.position.set(0, 1.15, 9);
    camera.lookAt(0, 2.5, 0);
    sky(scene, { top: '#12060f', mid: '#3c0f1c', low: '#b4431f', moon: [0.24, 0.17], moonSize: 0.17, moonColor: '#ff8a4a', glow: 0.42, stars: 0.5, clouds: 0.7, cloudColor: '#4a1420' });
    ridge(scene, { z: -80, height: 8, scale: 0.03, color: '#3a1018', haze: '#8f3420', offset: 5 });
    ridge(scene, { z: -50, height: 3.4, scale: 0.07, trees: 1.2, color: '#1b070e', haze: '#541a18', offset: 77 });
    lights(scene, { sky: '#6a2a30', ground: '#100306', sun: '#ff8a4a', sunPower: 3.2, from: [5, 4, -7] });
    mist(scene, { z: -26, y: 1.2, width: 90, height: 5, color: '#c4552c', alpha: 0.35 });
    add(scene, new THREE.PlaneGeometry(200, 60), new THREE.MeshBasicMaterial({ color: C('#0a0306') }), [0, -0.05, -20], [-Math.PI / 2, 0, 0]);
    const sword = (position, tilt, twist) => {
      const group = new THREE.Group();
      const steel = new THREE.MeshStandardMaterial({ color: C('#9aa0ad'), metalness: 0.15, roughness: 0.35, emissive: C('#7a4234'), emissiveIntensity: 0.55 });
      const blade = new THREE.BoxGeometry(0.1, 2.8, 0.03, 2, 30).translate(0, 1.2, 0);
      const p = blade.attributes.position;
      for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + 0.022 * (p.getY(i) - 1.6) ** 2);
      blade.computeVertexNormals();
      add(group, blade, steel);
      const brass = solid('#2b2018', 0.4, { metalness: 0.6 });
      add(group, new THREE.CylinderGeometry(0.24, 0.24, 0.05, 28), brass, [0.05, 2.62, 0]);
      add(group, new THREE.CylinderGeometry(0.062, 0.07, 1.05, 14), solid('#160b10'), [0.1, 3.16, 0], [0, 0, -0.09]);
      for (let i = 0; i < 7; i++) add(group, new THREE.TorusGeometry(0.068, 0.014, 6, 16), solid('#7a2a22'), [0.065 + i * 0.013, 2.76 + i * 0.14, 0], [Math.PI / 2 + (i % 2 ? 0.45 : -0.45), 0, 0]);
      add(group, new THREE.SphereGeometry(0.075, 12, 10), brass, [0.15, 3.7, 0]);
      group.position.set(...position);
      group.rotation.set(0, twist, tilt);
      scene.add(group);
    };
    sword([2.35, -0.1, 1.2], 0.16, 0.5);
    sword([4.1, -0.1, 0.4], -0.2, -0.4);
    grass(scene, { count: 60000, width: 34, near: 6.6, far: -30, height: 1.05, root: '#060205', tip: '#4a2014', wind: 0.5 });
    particles(scene, { count: 130, box: [26, 9, 16], center: [0, 4, -1], size: 0.11, colors: ['#ff9a4a', '#e2552a', '#ffc27a'], fall: -1, soft: 1, sway: 0.9, strength: 1.2 });
    particles(scene, { count: 50, box: [26, 9, 10], center: [0, 4, -3], size: 0.13, colors: ['#7c1f1a', '#a5331f'], sway: 1.4 });
    return { bloom: 0.35, moves: [] };
  },

  // Eğlence: göl üstünde havai fişekler ve ışıklı pagoda
  eglence(scene, camera) {
    camera.position.set(0, 1.8, 10);
    camera.lookAt(0, 3.4, 0);
    sky(scene, { top: '#060720', mid: '#1b1450', low: '#5a2f7a', moon: [0, 0], moonSize: 0, glow: 0, clouds: 0.35, cloudColor: '#2a1d55' });
    ridge(scene, { z: -80, height: 11, scale: 0.035, color: '#1a1445', haze: '#4b2c6e', offset: 31 });
    ridge(scene, { z: -42, height: 3.6, scale: 0.07, trees: 1.6, color: '#0a0822', haze: '#2a1a4a', offset: 9 });
    lights(scene, { sky: '#7a6ad0', ground: '#2a1030', sun: '#c8a0ff', sunPower: 1, from: [-5, 6, 8] });
    water(scene, { deep: '#080720', ripple: 1.1 });
    pagoda(scene, [11.5, 0.3, -20], 1.15);
    add(scene, new THREE.SphereGeometry(6, 32, 12), solid('#07061a'), [12, -5.3, -20]);
    for (let i = 0; i < 24; i++) glow(scene, '#ffb45c', between(0.5, 0.9), 0.8, [-26 + i * 2.3 + between(-0.7, 0.7), between(0.35, 1), -39]);
    const bursts = [[-9, 11, 0, '#ffd27a'], [3, 13.5, 0.1, '#ff8fb0'], [-16, 13, 0.2, '#8fd0ff'], [-3, 10.5, 0.31, '#ffb066'], [7, 12, 0.4, '#c9a2ff'], [-12, 14, 0.5, '#9fe6c4'], [1, 11.5, 0.6, '#ffe3a8'], [9, 14.5, 0.69, '#ff9a7a'], [-7, 14, 0.79, '#a8b8ff'], [4, 10.5, 0.89, '#ffd27a']];
    const center = [], dir = [], tint = [], info = [];
    for (const [x, y, start, color] of bursts) {
      const c = C(color);
      const reach = between(5.2, 7.2);
      for (let s = 0; s < 340; s++) {
        const a = random() * TAU, b = Math.acos(between(-1, 1)), v = reach * (0.86 + 0.14 * random());
        for (let k = 0; k < 26; k++) { // her kıvılcımın arkasında kısa bir iz
          center.push(x, y, -30);
          dir.push(v * Math.sin(b) * Math.cos(a), v * Math.cos(b), v * Math.sin(b) * Math.sin(a));
          tint.push(c.r, c.g, c.b);
          info.push(start, k, (s * 0.618) % 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, data] of [['position', center], ['dir', dir], ['tint', tint], ['info', info]]) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), 3));
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { u },
      vertexShader: NOISE + `attribute vec3 dir, tint, info; varying vec3 vC;
        void main() {
          float age = fract(u - info.x) * ${SECONDS}. - info.y * .019, life = 3.9 + info.z * .5, k = clamp(age / life, 0., 1.);
          vec3 p = position + dir * (1. - exp(-1.7 * max(age, 0.))) - vec3(0., .16 * age * age, 0.);
          float f = step(0., age) * step(age, life) * pow(1. - k, 1.7) * pow(1. - info.y / 26., 1.5);
          f *= 1. - .5 * step(.55, k) * step(.5, hash(vec2(info.z, floor(age * 14.))));
          vC = mix(tint, vec3(1.), .5 * exp(-max(age, 0.) * 3.)) * f;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
          gl_PointSize = f > 0. ? 4. - info.y * .08 : 0.;
        }`,
      fragmentShader: `varying vec3 vC; void main() { float d = length(gl_PointCoord - .5); if (d > .5) discard; gl_FragColor = vec4(vC * (1. - d * 1.6), 1.); }`,
    }));
    points.frustumCulled = false;
    scene.add(points);
    return { bloom: 0.6, moves: [] };
  },

  // Yedek (sitede kullanılmıyor): çatının tepesinde aya bakan, kuyruğunu sallayan kedi
  meme(scene, camera) {
    camera.position.set(0, 2.6, 9);
    camera.lookAt(0, 3, 0);
    sky(scene, { top: '#04121c', mid: '#0b3242', low: '#2f7f80', moon: [0.335, 0.13], moonSize: 0.175, moonColor: '#f3f4da', glow: 0.42, clouds: 0.7, cloudColor: '#174a55' });
    ridge(scene, { z: -70, height: 9, scale: 0.04, color: '#0d3441', haze: '#2a6d70', offset: 22 });
    ridge(scene, { z: -48, height: 4.5, scale: 0.07, trees: 1.6, color: '#07202b', haze: '#174a50', offset: 61 });
    water(scene, { deep: '#0a2a35', ripple: 0.8 });
    ridge(scene, { z: -31, height: 1.6, scale: 0.09, trees: 1.5, color: '#051a22', haze: '#0f3a42', offset: 33 });
    pagoda(scene, [-17, 0, -34], 1.5, { wall: '#10262c', roof: '#05151c' });
    mist(scene, { z: -29, y: 2.5, width: 100, height: 5, color: '#5fb0aa', alpha: 0.35 });
    lights(scene, { sky: '#4a98a0', ground: '#041016', ambient: 0.7, sun: '#e8f5dc', sunPower: 3, from: [4, 6, -7] });
    const tile = solid('#1c3a45', 0.5, { metalness: 0.15 });
    const roof = new THREE.Group();
    const pipe = new THREE.CylinderGeometry(0.15, 0.15, 7, 14);
    const ring = new THREE.CylinderGeometry(0.165, 0.165, 0.07, 14);
    for (let i = -30; i <= 30; i++) {
      add(roof, pipe, tile, [i * 0.46, 0, 3.5], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 9; k++) add(roof, ring, tile, [i * 0.46, 0, 0.5 + k * 0.75], [Math.PI / 2, 0, 0]);
    }
    add(roof, new THREE.BoxGeometry(40, 0.1, 7), solid('#0a1b22'), [0, -0.1, 3.5]);
    roof.position.set(0, 1.35, 0);
    roof.rotation.x = 0.42;
    scene.add(roof);
    for (const [r, y] of [[0.2, 1.46], [0.16, 1.7]]) add(scene, new THREE.CylinderGeometry(r, r, 40, 16), tile, [0, y, 0], [0, 0, Math.PI / 2]);
    const fur = solid('#0b1114', 0.9);
    const cat = new THREE.Group();
    const body = [[0, 0], [0.4, 0.02], [0.47, 0.18], [0.45, 0.4], [0.36, 0.68], [0.27, 0.92], [0.2, 1.06], [0, 1.12]].map((p) => new THREE.Vector2(...p));
    add(cat, new THREE.LatheGeometry(new THREE.SplineCurve(body).getPoints(40), 36), fur).scale.z = 0.8;
    const head = new THREE.Group();
    add(head, new THREE.SphereGeometry(0.27, 28, 22), fur).scale.set(1.08, 0.92, 0.95);
    for (const side of [-1, 1]) add(head, new THREE.ConeGeometry(0.105, 0.24, 14), fur, [side * 0.175, 0.265, 0], [0, 0, side * -0.28]).scale.z = 0.55;
    head.position.y = 1.2;
    cat.add(head);
    const tail = new THREE.Mesh(new THREE.BufferGeometry(), fur);
    cat.add(tail);
    cat.position.set(2.15, 1.82, 0);
    cat.scale.setScalar(1.15);
    scene.add(cat);
    const move = () => {
      const [a, b, c] = [0, 0.13, 0.26].map((late) => Math.sin(TAU * (u.value * 4 - late)));
      const points = [[0.3, 0.12, 0.15], [0.62, 0.02, 0.2], [0.86 + 0.03 * a, -0.22, 0.24], [0.94 + 0.1 * b, -0.55, 0.28], [1.04 + 0.24 * c, -0.82, 0.3]].map((p) => new THREE.Vector3(...p));
      tail.geometry.dispose();
      tail.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 40, 0.085, 12);
      head.rotation.set(-0.12 + 0.05 * Math.sin(TAU * (u.value + 0.2)), 0, 0.16 * Math.sin(TAU * u.value * 2) ** 3);
    };
    particles(scene, { count: 60, box: [24, 10, 12], center: [0, 4, -1], size: 0.13, colors: ['#bfe0c8', '#86b8ab'], sway: 1.1, strength: 0.7 });
    return { bloom: 0.3, moves: [move] };
  },

  // Müzik: ay ışığında sisli göl, tapınak kapısı ve çiçek açmış sakura
  muzik(scene, camera) {
    camera.position.set(0, 1.9, 10.5);
    camera.lookAt(0, 2.7, 0);
    sky(scene, { top: '#070d22', mid: '#1c2c55', low: '#6f6a94', moon: [-0.12, 0.36], moonSize: 0.065, moonColor: '#f6ecd8', glow: 0.4, stars: 0.6, clouds: 0.5, cloudColor: '#3a4470' });
    ridge(scene, { z: -95, height: 22, scale: 0.022, color: '#2a3763', haze: '#676a96', offset: 14 });
    ridge(scene, { z: -70, height: 11, scale: 0.035, trees: 1, color: '#1b2648', haze: '#53598a', offset: 52 });
    mist(scene, { z: -60, y: 5.5, width: 170, height: 11, color: '#8c8db8', alpha: 0.45, scale: 1.2 });
    ridge(scene, { z: -44, height: 4.2, scale: 0.06, trees: 2, color: '#0e1730', haze: '#3a4470', offset: 88 });
    lights(scene, { sky: '#93a4dc', ground: '#1a1f3a', ambient: 1.1, sun: '#ffe0cc', sunPower: 1.4, from: [4, 5, 5] });
    water(scene, { deep: '#0a1128', ripple: 0.6 });
    torii(scene, [4.3, -0.35, -2], 0.95, '#a8321f');
    mist(scene, { z: -8, y: 1.5, width: 46, height: 3, color: '#9a9cc4', alpha: 0.36, scale: 0.8 });
    const blossom = ['#f2a9c4', '#e588ad', '#fbd0de', '#c9668f'];
    tree(scene, { position: [-5.9, -0.4, -0.5], height: 6.6, lean: 0.14, bark: '#140d14', leaves: blossom, density: 24, leaf: 0.17, strength: 0.62 });
    tree(scene, { position: [9.9, -0.4, -5], height: 8, lean: -0.12, bark: '#120b12', leaves: blossom, density: 24, leaf: 0.17, strength: 0.45 });
    particles(scene, { count: 90, box: [24, 10, 12], center: [0, 4, -3], size: 0.13, colors: ['#f4b3cb', '#d97fa3'], strength: 0.8 });
    return { bloom: 0.3, moves: [] };
  },

  // Komutlar: bambu ormanında yol gösteren taş fenerler
  komutlar(scene, camera) {
    camera.position.set(0, 1.75, 9.5);
    camera.lookAt(0.3, 2.3, 0);
    scene.fog = new THREE.FogExp2(C('#1c4a38'), 0.042);
    const back = shader(`varying vec2 vUv; void main() { float d = length((vUv - vec2(.53, .525)) * vec2(1.75, 1.)); gl_FragColor = vec4(mix(vec3(.012, .05, .038), vec3(.16, .42, .29), exp(-d * 7.5)), 1.); }`, {}, { depthWrite: false });
    add(scene, new THREE.PlaneGeometry(300, 170), back, [0, 2, -110]).renderOrder = -10;
    lights(scene, { sky: '#7fd0a0', ground: '#06140e', ambient: 0.8, sun: '#c8ffd8', sunPower: 1.5, from: [2, 9, -6] });
    add(scene, new THREE.PlaneGeometry(120, 80), solid('#0b1a12', 1), [0, 0, -20], [-Math.PI / 2, 0, 0]);
    const path = (z) => 0.4 + 1.1 * Math.sin((z - 6) * 0.11);
    for (let i = 0; i < 26; i++) {
      const z = 7 - i * 1.25;
      add(scene, new THREE.CylinderGeometry(between(0.5, 0.75), 0.75, 0.12, 9), solid('#4b554d', 1), [path(z) + between(-0.2, 0.2), 0.03, z], [0, random() * 3, 0]).scale.z = 0.65;
    }
    const culms = Array.from({ length: 420 }, () => {
      const z = between(-32, 6.5);
      const side = random() < 0.5 ? -1 : 1;
      return { x: path(z) + side * (2.3 + (z > 1 ? 1.5 : 0) + random() ** 1.3 * (z > 1 ? 9 : 22)), z, r: between(0.055, 0.12), lean: between(-0.04, 0.04) };
    });
    const culm = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12).translate(0, 0.5, 0), solid('#4f8a4a', 0.55), culms.length);
    const knots = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 12), solid('#86b874', 0.6), culms.length * 18);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    culms.forEach((b, i) => {
      q.setFromEuler(e.set(0, 0, b.lean));
      culm.setMatrixAt(i, m.compose(new THREE.Vector3(b.x, 0, b.z), q, new THREE.Vector3(b.r, 14, b.r)));
      culm.setColorAt(i, C('#ffffff').multiplyScalar(between(0.45, 1.1)));
      for (let n = 0; n < 18; n++) {
        const y = 0.35 + n * 0.72;
        knots.setMatrixAt(i * 18 + n, m.compose(new THREE.Vector3(b.x - Math.sin(b.lean) * y, y, b.z), q, new THREE.Vector3(b.r * 1.14, 0.035, b.r * 1.14)));
      }
    });
    scene.add(culm, knots);
    for (const [z, y, alpha] of [[-26, 4, 0.5], [-14, 2.4, 0.35], [-5, 1.1, 0.25]]) mist(scene, { z, y, width: 60, height: 9, color: '#7fcfa0', alpha });

    const leaves = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    leaves.index = quad.index;
    for (const name of ['position', 'uv']) leaves.setAttribute(name, quad.attributes[name]);
    const at = [], rnd = [];
    for (let i = 0; i < 15000; i++) {
      const b = culms[Math.floor(random() * culms.length)];
      at.push(b.x + between(-1.1, 1.1), 2.9 + (random() + random()) * 3.4 + Math.max(0, 1.2 - Math.abs(b.x - path(b.z)) * 0.2), b.z + between(-0.9, 0.9));
      rnd.push(random(), random(), random(), random());
    }
    leaves.setAttribute('at', new THREE.InstancedBufferAttribute(new Float32Array(at), 3));
    leaves.setAttribute('rnd', new THREE.InstancedBufferAttribute(new Float32Array(rnd), 4));
    const foliage = new THREE.Mesh(leaves, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { u, haze: { value: C('#1c4a38') } },
      vertexShader: NOISE + `attribute vec3 at; attribute vec4 rnd; varying vec2 vUv; varying float vR, vD;
        void main() {
          vUv = uv; vR = rnd.x;
          float a = -1.5708 + (rnd.y - .5) * 1.9 + .12 * sin(TAU * (u * floor(2. + rnd.z * 3.) + rnd.w)), b = rnd.z * TAU;
          vec3 s = position * vec3(.5 + .25 * rnd.w, .085, 1.);
          vec3 q = vec3(s.x * cos(a) - s.y * sin(a), s.x * sin(a) + s.y * cos(a), 0.); q = vec3(q.x * cos(b), q.y, q.x * sin(b));
          vec3 p = at + q; p.x += .06 * sin(TAU * (u * 2. + at.z * .07 + at.y * .05));
          vec4 mv = modelViewMatrix * vec4(p, 1.); vD = -mv.z; gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 haze; varying vec2 vUv; varying float vR, vD;
        void main() {
          vec2 p = vUv * 2. - 1.; if (abs(p.y) > 1. - p.x * p.x) discard;
          vec3 c = mix(vec3(.018, .07, .035), vec3(.12, .3, .1), vR * vR);
          gl_FragColor = vec4(mix(haze, c, exp(-pow(vD * .042, 2.))), 1.);
        }`,
    }));
    foliage.frustumCulled = false;
    scene.add(foliage);
    const moves = [[2.5, 2.6], [-1.9, -2.6], [1.7, -5], [-1.6, -10], [1.3, -14], [-0.9, -19]].map(([dx, z]) => stoneLantern(scene, [path(z) + dx, 0, z], 0.8));
    grass(scene, { count: 16000, width: 26, near: 6.5, far: -22, height: 0.32, root: '#050f09', tip: '#2f6a35', wind: 0.2 });
    particles(scene, { count: 130, box: [18, 4.6, 18], center: [0, 2.4, -2], size: 0.13, colors: ['#eaff9a', '#c8ff7a'], fall: 0, soft: 1, blink: 1, sway: 0.7, strength: 2 });
    return { bloom: 0.45, moves };
  },

  // Sıralama: bulut denizinin üstünde karlı zirve, gün doğumu
  siralama(scene, camera) {
    camera.position.set(0, 6, 14);
    camera.lookAt(0, 7.2, 0);
    sky(scene, { top: '#0e1638', mid: '#4a3a72', low: '#e08a6a', moon: [-0.46, 0.33], moonSize: 0.018, moonColor: '#ffe9d8', glow: 0.1, stars: 0.6, clouds: 0.5, cloudColor: '#a8607a' });
    const peak = shader(`
      varying vec3 vPos;
      void main() {
        float x = vPos.x, y = vPos.y + 30.;
        float line = 28.5 * exp(-abs(x) / 23.) + (fbm(vec2(x * .5, 3.)) - .5) * 1.1;
        line = min(line, 24.6 + (fbm(vec2(x * 1.2, 8.)) - .5) * 1.6);
        float a = smoothstep(line + .06, line - .06, y); if (a < .01) discard;
        float gully = fbm(vec2(x * 1.5 / (1. + (28. - y) * .07), y * .22) + 5.);
        float snow = smoothstep(-1.2, 1., y - 15.5 - (gully - .5) * 17.);
        float lit = smoothstep(-4., 5., -x * .45 + (gully - .5) * 20.);
        vec3 rock = mix(vec3(.065, .05, .14), vec3(.23, .12, .19), lit), white = mix(vec3(.25, .23, .46), vec3(1., .62, .5), lit);
        gl_FragColor = vec4(mix(vec3(.62, .33, .36), mix(rock, white, snow), smoothstep(2., 15., y)), a);
      }`, {}, { transparent: true });
    add(scene, new THREE.PlaneGeometry(120, 60), peak, [9, 24, -62]).scale.y = 0.92;
    add(scene, new THREE.PlaneGeometry(300, 60), new THREE.MeshBasicMaterial({ color: C('#5d4272') }), [0, -27.5, -57]);
    ridge(scene, { z: -75, height: 13, scale: 0.04, color: '#4b3a66', haze: '#b96f72', offset: 18 });
    ridge(scene, { z: -50, y: -6, height: 10, scale: 0.05, trees: 1, color: '#2f2549', haze: '#6f4a70', offset: 70 });
    ['#f0a98c', '#d98a86', '#b57088', '#8f5f88', '#70507f', '#563f70', '#42325f', '#33284f', '#251e40'].forEach((color, i) => {
      mist(scene, { z: -56 + i * 7, y: 4.6 - i * 0.42, width: 150 - i * 10, height: 9.5, color, alpha: 0.95, scale: 1.5 - i * 0.09, turns: 0.35 });
    });
    particles(scene, { count: 70, box: [26, 12, 14], center: [0, 7, 2], size: 0.1, colors: ['#ffe2d2', '#ffc6b0'], soft: 1, sway: 1, strength: 0.5 });
    const ink = new THREE.MeshBasicMaterial({ color: C('#1a1430'), side: THREE.DoubleSide });
    const birds = Array.from({ length: 7 }, (_, i) => {
      const wings = new Float32Array([0, 0, 0.16, 0, 0, -0.16, 1, 0.1, -0.08, 0, 0, 0.16, 0, 0, -0.16, -1, 0.1, -0.08]);
      const bird = add(scene, new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(wings, 3)), ink);
      bird.frustumCulled = false;
      bird.scale.setScalar(0.42);
      return { bird, dx: -Math.ceil(i / 2) * 1.25, dy: -Math.ceil(i / 2) * 0.28 + (i % 2) * 0.75, phase: random() };
    });
    const move = () => birds.forEach(({ bird, dx, dy, phase }) => {
      const flap = Math.sin(TAU * (u.value * 26 + phase));
      const a = bird.geometry.attributes.position;
      a.setY(2, 0.1 + 0.42 * flap);
      a.setY(5, 0.1 + 0.42 * flap);
      a.needsUpdate = true;
      bird.position.set(-26 + 52 * u.value + dx, 11.6 + dy + 0.12 * flap + Math.sin(TAU * u.value) * 0.6, -16);
      bird.rotation.x = 0.5;
    });
    return { bloom: 0.25, moves: [move] };
  },
};

const post = (path, body) => fetch(path, { method: 'POST', body });

async function main() {
  const query = new URLSearchParams(location.search);
  const name = query.get('scene');
  setSeed(name);
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setSize(WIDTH, HEIGHT);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, WIDTH / HEIGHT, 0.1, 400);
  const { bloom, moves } = SCENES[name](scene, camera);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { type: THREE.HalfFloatType, samples: 8 }));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(WIDTH, HEIGHT), bloom, 0.7, 0.75));
  composer.addPass(new OutputPass());
  // Kenar kararması ve koyu geçişlerdeki renk basamaklarını gizleyen sabit ince gren.
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main() {
        vec2 p = vUv - .5; vec3 c = texture2D(tDiffuse, vUv).rgb * (1. - dot(p, p) * .55);
        float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) - .5;
        gl_FragColor = vec4(c + n * 2.5 / 255., 1.);
      }`,
  }));

  const draw = async (t) => {
    u.value = t;
    moves.forEach((move) => move());
    composer.render();
    await post('/frame', await new Promise((r) => renderer.domElement.toBlob(r, 'image/jpeg', 0.96)));
  };
  if (query.has('still')) await draw(Number(query.get('still')));
  else {
    const frames = SECONDS * Number(query.get('fps'));
    for (let i = 0; i < frames; i++) await draw(i / frames);
  }
  await post('/done');
}

// Shader hatası görünmez pencerede kaybolmasın, terminale düşsün.
console.error = (...args) => post('/log', args.join(' ').slice(0, 1500));
main().catch((err) => post('/fail', String(err.stack ?? err)));
