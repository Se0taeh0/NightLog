// 나이트로그 3D — 사당로30길 밤 골목 (OSM 3D 조각 + 절차 생성 가게·야장)
// 건물·바닥·소품 위치: ddangkong/dusk-sky-seoul-map (© OpenStreetMap contributors, ODbL). 가게 8곳·이벤트는 2D 시뮬(app.js)과 같은 가상 시나리오.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { axis, angle, sideDist, prepareStreet, roadSurface, makeStreet } from './3d/street.js';
import { installCameras } from './3d/cameras.js';

const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const hhmm = t => { const m = (18 * 60 + Math.floor(t)) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
const MOBILE = matchMedia('(max-width: 720px)').matches || /Mobi|Android/i.test(navigator.userAgent);

// ---------- 좌표: 지역 평면(x=동, n=북, m) → three (x, y, -n) ----------
const LAT0 = 37.4792, LON0 = 126.98075;
const loc = (lat, lon) => ({ x: (lon - LON0) * 88237.4, n: (lat - LAT0) * 110574 });

// ---------- 2D 시뮬과 같은 가게·시나리오 ----------
const ROAD30 = [[37.477257,126.980648],[37.478353,126.980695],[37.479025,126.980725],[37.47982,126.980761],[37.48059,126.980795],[37.481191,126.980822]];
const lonAt = lat => { for (let i = 0; i < ROAD30.length - 1; i++) { const [a, b] = [ROAD30[i], ROAD30[i + 1]]; if (lat >= a[0] && lat <= b[0]) return a[1] + (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]); } return ROAD30.at(-1)[1]; };
const STORES = 'A호프 B포차 C치킨 D호프 E포차 F이자카야 G포차 H전집'.split(' ').map((name, i) => {
  const lat = 37.4777 + i * 0.00045, side = i % 2 ? 1 : -1;
  return { id: name[0], name, lat, side, i, kind: name.slice(1) };
});
const EVENTS = [
  { t: 30,  s: '*', k: 'fix',    m: '8곳 야장 시작 · 설치 기준 화면 확인' },
  { t: 223, s: 'B', k: 'out',    m: '의자가 허가선 밖 · 알림 기준 시간 넘김' },
  { t: 227, s: 'B', k: 'fix',    m: '자진 시정 — 4분 만에 안으로' },
  { t: 270, s: 'D', k: 'block',  m: '보도 2m 보행 확보 구역에 의자 · 통행 방해' },
  { t: 281, s: 'D', k: 'fix',    m: '보행로 다시 확보 (11분)' },
  { t: 310, s: 'F', k: 'gap',    m: '카메라 가림 → 기록 공백 시작' },
  { t: 314, s: 'F', k: 'fix',    m: '기록 재개 · 공백 4분은 리포트에 그대로 표시' },
  { t: 322, s: 'F', k: 'out',    m: '테이블·의자 일부가 허가선 밖 (손님 몰림)' },
  { t: 329, s: 'F', k: 'fix',    m: '자진 시정 — 7분 만에 안으로' },
  { t: 350, s: '*', k: 'warn',   m: '마감 10분 전 알림 → 8곳 사장님 폰' },
  { t: 368, s: 'B', k: 'closed', m: '철수 완료 00:08 · 구역 안 기물 0' },
  { t: 372, s: 'A', k: 'closed', m: '철수 완료 00:12' },
  { t: 376, s: 'C', k: 'closed', m: '철수 완료 00:16' },
  { t: 380, s: 'E', k: 'out',    m: '마감 후 20분 · 테이블이 아직 밖에 (철수 지연)' },
  { t: 384, s: 'D', k: 'closed', m: '철수 완료 00:24' },
  { t: 390, s: 'H', k: 'closed', m: '철수 완료 00:30' },
  { t: 396, s: 'E', k: 'closed', m: '철수 완료 00:36 (지연 36분 기록)' },
  { t: 412, s: 'G', k: 'out',    m: '구역 이탈 15분째 미시정 → 상인회 자체 조치 1단계' },
  { t: 431, s: 'G', k: 'closed', m: '철수 완료 01:11' },
  { t: 445, s: 'F', k: 'closed', m: '철수 완료 01:25' },
];
const stateOf = (id, T) => { if (T < 30) return 'pre'; let st = 'ok'; for (const e of EVENTS) { if (e.t > T) break; if (e.s === id) st = e.k === 'fix' ? 'ok' : e.k; } return st; };

// ---------- 렌더러·장면 ----------
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, MOBILE ? 1.25 : 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = !MOBILE; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1c2842);
// 먼 시가지의 산란광에서 머리 위의 짙은 남색으로 이어지는 밤하늘
const sky = new THREE.Mesh(new THREE.SphereGeometry(880,32,20), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite:false,
  vertexShader: `varying float altitude;
    void main() {
      altitude=normalize(position).y;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader: `varying float altitude;
    void main() {
      gl_FragColor=vec4(mix(vec3(.003,.006,.018),vec3(.052,.069,.128),exp(-5.*max(altitude,0.))),1.);
    }`
}));
scene.add(sky);
scene.fog = new THREE.FogExp2(0x27334a, 0.011);
const camera = new THREE.PerspectiveCamera(50, 1, 0.24, 1600);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 3; controls.maxDistance = 420;
scene.add(new THREE.HemisphereLight(0x4a5a8a, 0x14110c, 0.32));
const moon = new THREE.DirectionalLight(0x8fa6ff, 0.25); moon.position.set(-120, 200, 80); scene.add(moon);
const composer = new EffectComposer(renderer);
// 후처리를 쓰면 기본 프레임 버퍼의 MSAA가 장면에 적용되지 않는다.
if (!MOBILE) {
  composer.renderTarget1.samples = composer.renderTarget2.samples = Math.min(4,renderer.capabilities.maxSamples);
}
composer.addPass(new RenderPass(scene, camera));
if (!MOBILE) { try { const ao = new GTAOPass(scene, camera, innerWidth, innerHeight); ao.updateGtaoMaterial({ radius: 0.52, distanceExponent: 1.2, thickness: 1.5, scale: 1.3, samples: 12 }); ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 }); ao.blendIntensity = 1; composer.addPass(ao); } catch (e) { console.warn('AO off', e); } }
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.31, 0.93);
composer.addPass(bloom);
composer.addPass(new OutputPass());
function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
resize();

// ---------- 텍스처 ----------
const TL = new THREE.TextureLoader();
async function loadTexture(name, srgb) {
  const t = await TL.loadAsync(`3d/tex/${name}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const T = {};
const textureLoads = ['asphalt','pavers','plaster','brick','tile','ctile','shutter'].map(async k=>{
  [T[k],T[k+'N'],T[k+'A']]=await Promise.all([
    loadTexture(k+'_d',true),
    loadTexture(k+'_n',false),
    k==='pavers'?null:loadTexture(k+'_arm',false)
  ]);
});
// 밤 도시 HDRI(Poly Haven CC0) → 유리·금속·젖은 바닥 반사
{ const pm = new THREE.PMREMGenerator(renderer); const hdr = await new RGBELoader().loadAsync('3d/hdr/night.hdr'); hdr.mapping = THREE.EquirectangularReflectionMapping; scene.environment = pm.fromEquirectangular(hdr).texture; scene.environmentIntensity = 0.145; hdr.dispose(); }
// CC0 실물 스캔 모델 (Poly Haven)
const GLL = new GLTFLoader();
const loadM = n => GLL.loadAsync(`3d/models/${n}/${n}.gltf`).then(g => { g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g.scene; });
const [M_CHAIR, M_CRATE, M_AC, M_TABLE, M_STOOL] = await Promise.all(['plastic_monobloc_chair_01', 'plastic_crate_02', 'exterior_aircon_unit', 'round_wooden_table_02', 'metal_stool_02'].map(loadM));
function glowTex() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const GLOW = glowTex();

// ---------- 데이터 ----------
const [D, ROADS, POP] = await Promise.all([
  fetch('3d/sadang.json').then(r => r.json()),
  fetch('data/roads_lite.json').then(r => r.json()),
  fetch('data/sadang_pop.json').then(r => r.json()),
]);

await Promise.all(textureLoads);
const Y0 = D.y0;

// 높이 격자 (1m) — 보행자·가게·소품을 지형 위에 세우기
const G = { x0: -270, n0: -340, w: 540, h: 680 };
const HG = new Float32Array(G.w * G.h).fill(NaN);
for (const [mat, g] of Object.entries(D.ground)) {
  if (mat === '14') continue;
  const p = g.p, I = g.i;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], an = p[a + 2], bx = p[b], by = p[b + 1], bn = p[b + 2], cx = p[c], cy = p[c + 1], cn = p[c + 2];
    const minx = Math.max(0, Math.floor(Math.min(ax, bx, cx) - G.x0)), maxx = Math.min(G.w - 1, Math.ceil(Math.max(ax, bx, cx) - G.x0));
    const minn = Math.max(0, Math.floor(Math.min(an, bn, cn) - G.n0)), maxn = Math.min(G.h - 1, Math.ceil(Math.max(an, bn, cn) - G.n0));
    const den = (bn - cn) * (ax - cx) + (cx - bx) * (an - cn); if (Math.abs(den) < 1e-6) continue;
    for (let j = minn; j <= maxn; j++) for (let i = minx; i <= maxx; i++) {
      const x = i + G.x0 + 0.5, n = j + G.n0 + 0.5;
      const l1 = ((bn - cn) * (x - cx) + (cx - bx) * (n - cn)) / den, l2 = ((cn - an) * (x - cx) + (ax - cx) * (n - cn)) / den, l3 = 1 - l1 - l2;
      if (l1 >= -0.02 && l2 >= -0.02 && l3 >= -0.02) { const y = l1 * ay + l2 * by + l3 * cy; const k = j * G.w + i; if (!(HG[k] >= y)) HG[k] = y; }
    }
  }
}
const terrain = (x, n) => { const i = Math.max(0, Math.min(G.w - 1, Math.floor(x - G.x0))), j = Math.max(0, Math.min(G.h - 1, Math.floor(n - G.n0))); const v = HG[j * G.w + i]; return (Number.isNaN(v) ? Y0 : v) - Y0; };

// ---------- 바닥 ----------
const std = o => new THREE.MeshStandardMaterial(o);
const groundMat = mat => {
  const m = +mat;
  if (m === 0) return std({ map: T.asphalt, normalMap: T.asphaltN, roughnessMap: T.asphaltA, color: 0x8a8a92, roughness: 0.55, metalness: 0.05 }); // 비 온 뒤 살짝 젖은 아스팔트
  if ([1, 9, 10, 23, 24, 27, 28, 29, 30, 31, 32].includes(m)) return std({ map: T.pavers, normalMap: T.paversN, color: [24, 29].includes(m) ? 0xb88070 : 0xb0aca6, roughness: 0.8 });
  if ([2, 19, 33].includes(m)) return std({ map: T.tile, normalMap: T.tileN, color: 0x8a8a8e, roughness: 0.85 });
  const C = { 3: 0x2d4a2b, 4: 0x0e1c2a, 5: 0xa09d98, 6: 0xe8e8e8, 7: 0xe0b020, 8: 0xc8a030, 11: 0xc8a030, 12: 0x7a3434, 13: 0xe8e8e8, 14: 0x111111, 15: 0x4a3b2c, 16: 0xe8e8e8, 17: 0xe8e8e8, 18: 0xe8e8e8, 20: 0x262e1e, 21: 0x55524e, 22: 0x3e4a2a, 25: 0x6a6660, 26: 0x9a8a6a };
  const mk = [6, 7, 13, 16, 17, 18, 8, 11, 12].includes(m);
  return std({ color: C[m] ?? 0x6a6a6a, roughness: m === 4 ? 0.1 : 0.85, metalness: m === 4 ? 0.4 : 0, polygonOffset: mk, polygonOffsetFactor: -2, polygonOffsetUnits: -4, emissive: mk && m !== 12 ? 0x1a1a1a : 0 });
};
for (const [mat, g] of Object.entries(D.ground)) {
  const n = g.p.length / 3; if (!n) continue;
  const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) { const x = g.p[k * 3], y = g.p[k * 3 + 1] - Y0, z = g.p[k * 3 + 2]; pos[k * 3] = x; pos[k * 3 + 1] = y + (mat === '14' ? 0 : 0); pos[k * 3 + 2] = -z; uv[k * 2] = x / 3.5; uv[k * 2 + 1] = z / 3.5; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const idx = g.i.slice(); geo.setIndex(idx); geo.computeVertexNormals();
  let ny = 0; const nr = geo.attributes.normal.array; for (let k = 1; k < nr.length; k += 3) ny += nr[k];
  if (ny < 0) { for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]]; geo.setIndex(idx); geo.computeVertexNormals(); }
  const mesh = new THREE.Mesh(geo, groundMat(mat)); mesh.receiveShadow = true; mesh.renderOrder = [6, 7, 13, 16, 17, 18, 8, 11, 12].includes(+mat) ? 1 : 0; scene.add(mesh);
}

// ---------- 도로 중심선(사당로30길) ----------
const R30 = ROAD30.map(([la, lo]) => loc(la, lo));
const distSeg = (px, pn, a, b) => { const dx = b.x - a.x, dn = b.n - a.n, L = dx * dx + dn * dn; let t = L ? ((px - a.x) * dx + (pn - a.n) * dn) / L : 0; t = Math.max(0, Math.min(1, t)); const qx = a.x + dx * t - px, qn = a.n + dn * t - pn; return Math.sqrt(qx * qx + qn * qn); };
const distR30 = (x, n) => { let d = 1e9; for (let i = 0; i < R30.length - 1; i++) d = Math.min(d, distSeg(x, n, R30[i], R30[i + 1])); return d; };
const RL = ROADS.map(r => r.g.map(([la, lo]) => loc(la, lo))).filter(g => g.some(p => Math.abs(p.x) < 270 && Math.abs(p.n) < 340));
const distRoads = (x, n) => { let d = 1e9; for (const g of RL) for (let i = 0; i < g.length - 1; i++) d = Math.min(d, distSeg(x, n, g[i], g[i + 1])); return d; };

const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
for (const s of STORES) s.n = loc(s.lat, lonAt(s.lat)).n;
const street = prepareStreet(D, STORES, terrain, hash);
const hAt = (x,n) => Math.abs(sideDist(x,n)) < 7 && n > -214 && n < 219 ? street.level(n) : terrain(x,n);
roadSurface(scene, street.level, T, street.row, hash);

// ---------- 건물: PBR 외벽 + 가까운 골목은 진짜 창틀·유리·방범창·실외기·1층 상가 ----------
function facadeMat(k, color) {
  const m = new THREE.MeshStandardMaterial({ map: T[k], normalMap: T[k + 'N'], roughnessMap: T[k + 'A'], color, roughness: 1, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aFac; attribute float aSeed; attribute float aShop; attribute float aDet; varying vec2 vFac; varying float vSeed; varying float vShop; varying float vDet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFac = aFac; vSeed = aSeed; vShop = aShop; vDet = aDet;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFac; varying float vSeed; varying float vShop; varying float vDet;\nfloat h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float far = 1.0 - vDet;
        vec2 c = vFac; vec2 cell = floor(c); vec2 f = fract(c);
        float h = h12(cell + vec2(vSeed * 13.1, vSeed * 7.7));
        float upper = step(1.0, c.y);
        float win = far * step(0.24, f.x) * step(f.x, 0.76) * step(0.3, f.y) * step(f.y, 0.78) * upper;
        float lit = step(0.48, h) * step(fract(h * 13.7), 0.9);
        vec3 wc = mix(vec3(1.0, 0.7, 0.4), vec3(0.75, 0.86, 1.0), step(0.72, fract(h * 7.13)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.035, 0.05), win);
        totalEmissiveRadiance += win * lit * wc * (0.22 + 0.33 * fract(h * 31.0));
        float g = far * (1.0 - upper) * step(0.0, c.y);
        float shop = g * vShop * step(0.05, f.x) * step(f.x, 0.95) * step(0.04, f.y) * step(f.y, 0.8);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04), shop);
        totalEmissiveRadiance += shop * mix(vec3(1.0, 0.74, 0.46), vec3(1.0, 0.93, 0.82), h) * (0.28 + 0.3 * h);
      }`);
  };
  return m;
}
const FAC = [['brick', 0xffffff], ['tile', 0xf2ece4], ['plaster', 0xe6dfd4], ['ctile', 0xffffff]];
const MATS = FAC.map(([k, c]) => facadeMat(k, c));
const WB = MATS.map(() => ({ p: [], n: [], uv: [], fac: [], seed: [], shop: [], det: [] }));
const RB = { p: [], c: [] };
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const DET = { win: [], grille: [], ac: [], shop: [] };
for (const b of street.buildings) {
  const ring = b.rings[0], pts = [];
  for (let k = 0; k < ring.length; k += 2) pts.push([ring[k], ring[k + 1]]);
  const top = b.by - Y0 + b.h, base = b.mh > 0 ? b.by - Y0 + b.mh : b.bot - Y0, v0 = b.by - Y0;
  const hr = hash(b.id, 7);
  const mi = b.street ? (hr < .42 ? 0 : hr < .71 ? 1 : hr < .91 ? 2 : 3) : b.cls === 2 ? (hr < 0.45 ? 0 : hr < 0.75 ? 1 : hr < 0.88 ? 2 : 3) : (hr < 0.5 ? 3 : 1), W = WB[mi];
  const seed = (b.id % 997) / 997;
  let cx = 0, cn = 0; for (const p of pts) { cx += p[0]; cn += p[1]; } cx /= pts.length; cn /= pts.length;
  let per = 0;
  for (let k = 0; k < pts.length; k++) {
    const [x1, n1] = pts[k], [x2, n2] = pts[(k + 1) % pts.length];
    const L = Math.hypot(x2 - x1, n2 - n1); if (L < 0.05) continue;
    const mx = (x1 + x2) / 2, mn = (n1 + n2) / 2;
    const d30 = distR30(mx, mn), near30 = d30 < 9.5;
    const det = b.street || d30 < 18 ? 1 : 0;
    const shop = near30 || (b.id % 3 === 0 && distRoads(mx, mn) < 7) ? 1 : 0;
    const front = b.street && k === 3;
    const bottom = front ? v0+2.64 : base;
    const A = v3(x1, bottom, -n1), B = v3(x2, bottom, -n2), C = v3(x2, top, -n2), Dd = v3(x1, top, -n1);
    const nrm = v3(-(n2 - n1), 0, -(x2 - x1)).normalize(); if (nrm.x * (mx - cx) + nrm.z * (-(mn - cn)) < 0) nrm.negate();
    const tri = (P, Q, R, uP, uQ, uR) => { const cr = new THREE.Vector3().subVectors(Q, P).cross(new THREE.Vector3().subVectors(R, P)); if (cr.dot(nrm) < 0) { [Q, R] = [R, Q]; [uQ, uR] = [uR, uQ]; }
      for (const [V, U] of [[P, uP], [Q, uQ], [R, uR]]) { W.p.push(V.x, V.y, V.z); W.n.push(nrm.x, nrm.y, nrm.z); W.uv.push(U[0] / 2.4, U[1] / 2.4); W.fac.push(U[0] / 3.2, (U[1] - (v0 - base)) / 3.0); W.seed.push(seed); W.shop.push(shop); W.det.push(det); } };
    const ua = [per, bottom-base], ub = [per + L, bottom-base], uc = [per + L, top - base], ud = [per, top - base];
    tri(A, B, C, ua, ub, uc); tri(A, C, Dd, ua, uc, ud);
    per += L;
    if (!det || L < 1.8) continue;
    if (front) {
      const ry = -b.side*Math.PI/2 + angle;
      const bays = Math.max(2, Math.round(L/(2.4+hash(b.id,9)*1.75)));
      const step = (b.h-3.7)/(b.floors-1);
      const ribbon = hash(b.id,4)>.61;
      for (let f=1;f<b.floors;f++) {
        const wide = ribbon || (f===1 && hash(b.id,15)>.5);
        const offset = f===1 && hash(b.id,32)>.33;
        const y=v0+3.7+(f-.5)*step+(offset?.36:0);
        for(let j=0;j<bays;j++) {
          const a=((j+.5)/bays-.5)*L;
          const win={x:mx+a*Math.cos(ry),n:mn+a*Math.sin(ry),y,ry,nx:Math.sin(ry),nz:Math.cos(ry),
            sx:L/bays*(wide?.67:.37+hash(b.id,f)*.12),sy:offset?1.03:wide?1.56:1+hash(b.id,7)*.23,r:hash(b.id*11+j,f)};
          DET.win.push(win);
          if(!wide && f>1 && win.r>.7) DET.ac.push({...win,y:y-step*.5+.43,sx:1,sy:1});
        }
      }
      continue;
    }
    const tx = (x2 - x1) / L, tn = (n2 - n1) / L, ry = Math.atan2(nrm.x, nrm.z), nx = nrm.x, nz = nrm.z;
    const nb = Math.max(1, Math.floor((L - 0.6) / 3.1)), sp = L / nb, nf = Math.floor((top - v0) / 2.9);
    const shopWall = !b.street && distRoads(mx, mn) < 8 && L >= 3;
    for (let i = 0; i < nb; i++) {
      const at = (i + 0.5) * sp, px = x1 + tx * at, pn = n1 + tn * at;
      for (let f = 0; f < nf; f++) {
        const r = hash(b.id * 131 + k * 17 + i, f + 3);
        if (f === 0 && shopWall) { DET.shop.push({ x: px, n: pn, y: v0, ry, nx, nz, w: sp * 0.94, r, sg: Math.floor(hash(b.id + i, k) * 16) }); continue; }
        const y = v0 + f * 2.9 + 1.55; if (y + 0.75 > top - 0.25) continue;
        DET.win.push({ x: px, n: pn, y, ry, nx, nz, r });
        if (f <= 1 && r < 0.65) DET.grille.push({ x: px, n: pn, y, ry, nx, nz });
        if (f >= 1 && r > 0.7 && sp >= 2.8) DET.ac.push({ x: px + tx * 1.05, n: pn + tn * 1.05, y: y - 0.95, ry, nx, nz });
      }
    }
  }
  const rc = b.cls === 2 && b.id % 2 === 0 ? [0.16, 0.3, 0.22] : [0.17, 0.17, 0.18];
  for (let k = 0; k < b.roof.length; k += 3) {
    let [i1, i2, i3] = [b.roof[k], b.roof[k + 1], b.roof[k + 2]]; if (!pts[i1] || !pts[i2] || !pts[i3]) continue;
    let P = v3(pts[i1][0], top, -pts[i1][1]), Q = v3(pts[i2][0], top, -pts[i2][1]), R = v3(pts[i3][0], top, -pts[i3][1]);
    if (new THREE.Vector3().subVectors(Q, P).cross(new THREE.Vector3().subVectors(R, P)).y < 0) [Q, R] = [R, Q];
    for (const V of [P, Q, R]) { RB.p.push(V.x, V.y, V.z); RB.c.push(...rc); }
  }
}
WB.forEach((W, i) => { if (!W.p.length) return; const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(W.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(W.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(W.uv, 2));
  g.setAttribute('aFac', new THREE.Float32BufferAttribute(W.fac, 2)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(W.seed, 1)); g.setAttribute('aShop', new THREE.Float32BufferAttribute(W.shop, 1)); g.setAttribute('aDet', new THREE.Float32BufferAttribute(W.det, 1));
  const m = new THREE.Mesh(g, MATS[i]); m.receiveShadow = true; m.castShadow = true; scene.add(m); });
{ const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(RB.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(RB.c, 3)); g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, std({ vertexColors: true, roughness: 0.9 }))); }

// --- 외벽 디테일 인스턴스 ---
const dm = new THREE.Object3D();
function placeOn(geo, mat, list, off, opt = {}) {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  list.forEach((o, i) => { dm.position.set(o.x + o.nx * off, o.y + (opt.dy || 0), -o.n + o.nz * off); dm.rotation.set(0, o.ry, 0); dm.scale.set(opt.sx ? opt.sx(o) : o.sx || 1, o.sy || 1, 1); dm.updateMatrix(); m.setMatrixAt(i, dm.matrix); if (opt.col) m.setColorAt(i, opt.col(o)); });
  m.count = list.length; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.castShadow = !!opt.shadow; m.receiveShadow = true; scene.add(m); return m;
}
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
// 실내(창 안쪽): 천장 조명 + 커튼 주름
const roomTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, '#d9d0c4'); gr.addColorStop(1, '#6a6058'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 9) { g.fillStyle = `rgba(0,0,0,${0.05 + 0.08 * Math.abs(Math.sin(x * 0.7))})`; g.fillRect(x, 0, 4, h); } g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, h * 0.78, w * 0.4, h * 0.22); });
const shopTex = canvasTex(256, 128, (g, w, h) => { g.fillStyle = '#d8d6d0'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffffff'; g.fillRect(0, 4, w, 8);
  for (let x = 6; x < w; x += 40) { g.fillStyle = '#6a665e'; g.fillRect(x, 30, 30, 70); for (let y = 36; y < 100; y += 12) { g.fillStyle = ['#8a5a50', '#5a6a7a', '#a89a70', '#6a7a60', '#b8b4ac', '#3a3a40'][((x * 7 + y * 13) >> 3) % 6]; g.fillRect(x + 2 + ((y >> 2) % 3), y, 22 + ((x + y) % 5), 8); } }
  g.fillStyle = '#5a554e'; g.fillRect(0, 104, w, 24); });
// 창문: 알루미늄 미서기 창틀 + 유리 + 실내
const frameGeo = mergeGeometries([box(1.42, 0.07, 0.1, 0, 0.62, 0.05), box(1.42, 0.07, 0.1, 0, -0.62, 0.05), box(0.07, 1.3, 0.1, -0.675, 0, 0.05), box(0.07, 1.3, 0.1, 0.675, 0, 0.05), box(0.05, 1.2, 0.07, 0, 0, 0.06), box(1.58, 0.06, 0.2, 0, -0.68, 0.1)]);
const alu = new THREE.MeshStandardMaterial({ color: 0x827c78, metalness: 0.6, roughness: 0.45 });
const winCol = o => { const r = o.r; if (r < 0.32) return new THREE.Color(1.0, 0.7, 0.42).multiplyScalar(0.55 + r); if (r < 0.42) return new THREE.Color(0.72, 0.84, 1.0).multiplyScalar(0.6); if (r < 0.5) return new THREE.Color(0.75, 0.5, 0.3).multiplyScalar(0.5); return new THREE.Color(0.035, 0.053, 0.08); };
placeOn(new THREE.PlaneGeometry(1.32, 1.18).translate(0, 0, 0.015), new THREE.MeshBasicMaterial({ map: roomTex }), DET.win, 0, { col: winCol });
const glass = new THREE.MeshPhysicalMaterial({ color: 0x0c1018, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.38, envMapIntensity: 2.2, clearcoat: 1 });
placeOn(new THREE.PlaneGeometry(1.32, 1.18).translate(0, 0, 0.04), glass, DET.win, 0);
placeOn(frameGeo, alu, DET.win, 0, { shadow: true });
// 방범창(저층) — 서울 빌라의 상징
{ const bars = []; for (let x = -0.66; x <= 0.67; x += 0.11) bars.push(box(0.018, 1.34, 0.018, x, 0, 0.17)); for (const y of [-0.66, -0.2, 0.25, 0.66]) bars.push(box(1.36, 0.022, 0.022, 0, y, 0.17));
  placeOn(mergeGeometries(bars), new THREE.MeshStandardMaterial({ color: 0x3a3c40, metalness: 0.7, roughness: 0.5 }), DET.grille, 0, { shadow: true }); }
makeStreet(scene,street,T,hash,DET.ac);
// 실외기 (스캔 모델) + 받침대
{ const node = M_AC.children[0]; const parts = []; node.updateMatrixWorld(true); node.traverse(o => { if (o.isMesh) parts.push(o); });
  for (const pm of parts) { const g = pm.geometry.clone(); g.applyMatrix4(new THREE.Matrix4().makeTranslation(0.5, 0, 0).multiply(pm.matrixWorld)); placeOn(g, pm.material, DET.ac, 0.24, { shadow: true }); }
  placeOn(mergeGeometries([box(0.04, 0.04, 0.46, -0.3, -0.34, -0.02), box(0.04, 0.04, 0.46, 0.3, -0.34, -0.02)]), alu, DET.ac, 0.24); }
// 1층 상가: 통유리 + 실내 진열 + 간판 + 일부는 셔터 내림
const SHOPN = ['공인중개사', '세탁소', '편의점', '헤어', 'PC방', '코인노래', '약국', '분식', '정육점', '철물', '수선', '꽃집', '카페', '마트', '필라테스', '반찬가게'];
const SPAL = [['#1d4ed8', '#fff'], ['#ffffff', '#1d4ed8'], ['#0f766e', '#fff'], ['#b91c1c', '#fff'], ['#111827', '#fde047'], ['#f59e0b', '#111'], ['#166534', '#fff'], ['#f5f5f4', '#b91c1c']];
const signAtlas = canvasTex(1024, 1024, (g) => { SHOPN.forEach((n, i) => { const x = (i % 2) * 512, y = Math.floor(i / 2) * 128, [bg, fg] = SPAL[i % SPAL.length]; g.fillStyle = bg; g.fillRect(x, y, 512, 128); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x, y, 512, 40);
  g.font = '800 70px "Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.fillText(n, x + 256, y + 68); }); });
const shut = o => o.r > 0.72 && !STORES.some(st => Math.abs(st.n - o.n) < 7 && Math.abs(st.fx - o.x) < 4);
const openShops = DET.shop.filter(o => !shut(o)), closedShops = DET.shop.filter(shut);
placeOn(new THREE.PlaneGeometry(1, 2.45).translate(0, 1.32, 0.02), new THREE.MeshBasicMaterial({ map: shopTex }), openShops, 0, { sx: o => o.w * 0.96, col: o => new THREE.Color().setHSL(0.1 + o.r * 0.06, 0.18, 0.3 + o.r * 0.22) });
placeOn(new THREE.PlaneGeometry(1, 2.45).translate(0, 1.32, 0.05), glass, openShops, 0, { sx: o => o.w * 0.96 });
{ const shMat = new THREE.MeshStandardMaterial({ map: T.shutter, normalMap: T.shutterN, roughnessMap: T.shutterA, metalness: 0.6, color: 0xbfc3c8 }); placeOn(new THREE.PlaneGeometry(1, 2.6).translate(0, 1.3, 0.06), shMat, closedShops, 0, { sx: o => o.w }); }
placeOn(mergeGeometries([box(1, 0.12, 0.14, 0, 2.62, 0.06), box(1, 0.14, 0.14, 0, 0.07, 0.06), box(0.012, 2.6, 0.12, -0.49, 1.3, 0.06), box(0.012, 2.6, 0.12, 0.49, 1.3, 0.06), box(0.006, 2.5, 0.08, 0, 1.3, 0.06)]), new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.8, roughness: 0.35 }), DET.shop, 0, { sx: o => o.w, shadow: true });
placeOn(box(1, 0.9, 0.2, 0, 3.15, 0.1), new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0.5, roughness: 0.5 }), DET.shop, 0, { sx: o => o.w * 0.98 });
for (let k = 0; k < 16; k++) { const list = DET.shop.filter(o => o.sg === k); if (!list.length) continue; const t = signAtlas.clone(); t.needsUpdate = true; t.repeat.set(0.5, 0.125); t.offset.set((k % 2) * 0.5, 1 - (Math.floor(k / 2) + 1) * 0.125);
  placeOn(new THREE.PlaneGeometry(1, 0.78).translate(0, 3.15, 0.205), new THREE.MeshBasicMaterial({ map: t, color: 0xb8b8b8 }), list, 0, { sx: o => o.w * 0.94 }); }

// ---------- 소품 (인스턴스) ----------
const dummy = new THREE.Object3D();
function inst(geo, mat, list, fn) { const m = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); list.forEach((it, k) => { fn(it, dummy); dummy.updateMatrix(); m.setMatrixAt(k, dummy.matrix); }); m.count = list.length; scene.add(m); return m; }
const P = t => D.props.filter(p => (Array.isArray(t) ? t : [t]).includes(p[0])).map(([ty, x, y, z, a, s]) => ({ x, y: y - Y0, n: z, a, s: s || 1 }));
const place = (o, d, dy = 0, sc = 1) => { d.position.set(o.x, o.y + dy, -o.n); d.rotation.set(0, o.a, 0); d.scale.setScalar(sc); };
const trees = P([0, 7]);
inst(new THREE.CylinderGeometry(0.12, 0.18, 3, 6).translate(0, 1.5, 0), std({ color: 0x2a2018, roughness: 1 }), trees, (o, d) => place(o, d, 0, o.s));
inst(new THREE.IcosahedronGeometry(1.9, 1).translate(0, 4.1, 0), std({ color: 0x1d3a21, roughness: 1, flatShading: true }), trees, (o, d) => place(o, d, 0, o.s));
const lamps = P(1);
inst(new THREE.CylinderGeometry(0.07, 0.1, 7, 6).translate(0, 3.5, 0), std({ color: 0x3a3d42, metalness: 0.6, roughness: 0.5 }), lamps, (o, d) => place(o, d));
inst(new THREE.BoxGeometry(0.9, 0.16, 0.35).translate(0.4, 7, 0), std({ color: 0x222, emissive: 0xffe2b0, emissiveIntensity: 3.2 }), lamps, (o, d) => place(o, d));
const poolMat = new THREE.MeshBasicMaterial({ map: GLOW, color: 0xffc98a, transparent: true, opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -6 });
inst(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), poolMat, lamps, (o, d) => { d.position.set(o.x, hAt(o.x, o.n) + 0.06, -o.n); d.rotation.set(0, 0, 0); d.scale.setScalar(1); });
const sig = P(2);
inst(new THREE.CylinderGeometry(0.08, 0.08, 5, 6).translate(0, 2.5, 0), std({ color: 0x555 }), sig, (o, d) => place(o, d));
inst(new THREE.BoxGeometry(0.35, 1.1, 0.3).translate(0, 4.6, 0), std({ color: 0x111, emissive: 0xff3020, emissiveIntensity: 1.6 }), sig, (o, d) => place(o, d));
inst(new THREE.BoxGeometry(3.2, 2.6, 1.3).translate(0, 1.3, 0), std({ color: 0x334455, emissive: 0x9fd0ff, emissiveIntensity: 0.35, transparent: true, opacity: 0.75 }), P(3), (o, d) => place(o, d));
inst(new THREE.BoxGeometry(3, 2.8, 5).translate(0, 1.4, 0), std({ color: 0x2a2f36, emissive: 0x2bd46a, emissiveIntensity: 0.25 }), P(4), (o, d) => place(o, d));
const cars = P(5);
{ const body = new THREE.BoxGeometry(4.4, 0.75, 1.8).translate(0, 0.6, 0), cab = new THREE.BoxGeometry(2.3, 0.62, 1.62).translate(-0.2, 1.28, 0);
  const pal = [0xe6e6e6, 0x1a1a1c, 0x9a9ea4, 0x5a5e64, 0x1f2c48, 0x6e1f1f, 0xf0f0f0];
  const mb = inst(body, std({ color: 0xffffff, roughness: 0.35, metalness: 0.55 }), cars, (o, d) => place(o, d));
  inst(cab, std({ color: 0x101418, roughness: 0.15, metalness: 0.7 }), cars, (o, d) => place(o, d));
  cars.forEach((c, k) => mb.setColorAt(k, new THREE.Color(pal[k % pal.length]))); mb.instanceColor.needsUpdate = true; }
const poles = P(6).filter(p=>distR30(p.x,p.n)>7);
for (const p of P(6)) {
  if(distR30(p.x,p.n)>7 || STORES.some(s=>s.side===1 && Math.abs(s.n-p.n)<5.8)) continue;
  p.a=angle; p.x = axis(p.n)+3.07; p.y = street.level(p.n); poles.push(p);
}
function buildPoles() {
  const main=poles.filter(p=>Math.abs(sideDist(p.x,p.n))<4).sort((a,b)=>a.n-b.n);
  const concrete=std({color:0x85827e,roughness:.95}), steel=std({color:0x555756,metalness:.45});
  const rubber=std({color:0x171619}), bands=std({color:0xffb416,emissive:0x422900});
  const install=(geo,mat,list=main)=>inst(geo,mat,list,(o,d)=>place(o,d));
  const cylinder=(r,h,x,y)=>new THREE.CylinderGeometry(r,r,h,12).translate(x,y,0);
  install(new THREE.CylinderGeometry(.13,.18,10,10).translate(0,5,0),concrete,poles);
  install(box(1.84,.12,.12,0,9.2),steel,poles);
  install(mergeGeometries([-.7,0,.7].map(x=>cylinder(.068,.25,x,9.38))),rubber);
  install(mergeGeometries([cylinder(.195,1.35,0,.73),cylinder(.18,.55,0,6.53),cylinder(.18,.15,0,8.1)]),rubber);
  install(mergeGeometries([.24,.54,.84,1.14].map(y=>cylinder(.201,.14,0,y))),bands);
  const power=main.filter((p,i)=>i%3!==1);
  install(mergeGeometries([cylinder(.29,.86,.43,7.66),box(.85,.12,.36,.3,7.18),box(.36,.59,.24,-.26,5.85)]),concrete,power);
  install(mergeGeometries([cylinder(.32,.07,.43,8.09),cylinder(.32,.045,.43,7.3),cylinder(.065,.24,.34,8.23),cylinder(.055,.24,.57,8.23)]),steel,power);
  // 전력선과 저층 통신선은 별개의 높이와 처짐을 가진다.
  const cables=[];
  function cable(a,b,x,ya,yb,sag,r) {
    const points=[];
    for(let j=0;j<=8;j++) {
      const t=j/8;
      points.push(v3(THREE.MathUtils.lerp(a.x+x,b.x+x,t),THREE.MathUtils.lerp(a.y+ya,b.y+yb,t)-4*t*(1-t)*sag,-THREE.MathUtils.lerp(a.n,b.n,t)));
    }
    cables.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points),12,r,4,false));
  }
  for(let i=1;i<main.length;i++) {
    const a=main[i-1],b=main[i],span=Math.min(1,(b.n-a.n)/30);
    for(const x of [-.7,0,.7]) cable(a,b,x,9.48,9.48,span*(.9+x*.18),.014);
    for(let k=0;k<6;k++) cable(a,b,.12*Math.sin(k),6.28+k*.081,6.28+k*.081,span*(.36+hash(i,k)*.8),k===2?.043:.019);
    const wall=street.row.find(w=>w.side===Math.sign(sideDist(b.x,b.n))&&Math.abs(w.n-b.n)<7);
    if(wall) cable(b,{x:wall.x,n:wall.n,y:wall.by-Y0},0,6.31,5.98,.51,.024);
  }
  scene.add(new THREE.Mesh(mergeGeometries(cables),rubber));
}

// ---------- 가게·야장 (전부 절차 생성) ----------
const lineMat = c => new THREE.LineDashedMaterial({ color: c, dashSize: 0.5, gapSize: 0.3, linewidth: 2 });
// 포차 빨간 플라스틱 의자(스캔) · 스테인리스 원형 테이블 · 초록 소주병
// 원형 상판의 연마 자국과 반사광. 상판 원판의 UV 중심은 (0.5, 0.5).
const brushed = canvasTex(512,512,(g,w,h)=>{
  g.fillStyle='#d4d8de';g.fillRect(0,0,w,h);
  for(let r=1;r<=256;r++){
    const value=168+Math.round(68*hash(r,82));
    g.strokeStyle=`rgb(${value},${value+4},${value+8})`;
    g.beginPath();g.arc(w/2,h/2,r,0,Math.PI*2);g.stroke();
  }
});
const steel = std({ map:brushed, metalness:.88, roughness:.275, envMapIntensity:2.3 });
const steelTable = mergeGeometries([new THREE.CylinderGeometry(0.46, 0.46, 0.025, 40).translate(0, 0.71, 0), new THREE.TorusGeometry(0.46, 0.012, 6, 40).rotateX(Math.PI / 2).translate(0, 0.71, 0), new THREE.CylinderGeometry(0.035, 0.035, 0.7, 12).translate(0, 0.35, 0), new THREE.CylinderGeometry(0.28, 0.3, 0.02, 32).translate(0, 0.01, 0)]);
const bottleGeo = new THREE.LatheGeometry([[0, 0], [0.034, 0], [0.036, 0.01], [0.036, 0.14], [0.03, 0.17], [0.014, 0.2], [0.012, 0.23], [0.013, 0.235], [0, 0.235]].map(([x, y]) => new THREE.Vector2(x, y)), 16);
const bottleMat = new THREE.MeshPhysicalMaterial({ color: 0x2e9a52, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.78, clearcoat: 1, envMapIntensity: 2 });
const beerMat = new THREE.MeshPhysicalMaterial({ color: 0xe0a030, roughness: 0.05, transparent: true, opacity: 0.8, emissive: 0x4a2a00, clearcoat: 1 });
const plateGeo = new THREE.CylinderGeometry(0.13, 0.1, 0.025, 24), plateMat = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.25 });
const cupMat = std({color:0xc6e3e2,metalness:.26,roughness:.19});
const foodMat = new THREE.MeshStandardMaterial({ color: 0xb8742a, roughness: 0.7 });
const tintClone = (src, col) => { const o = src.clone(true); if (col != null) o.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.set(col); } }); return o; };
const seatGeo = new THREE.CapsuleGeometry(0.2, 0.32, 3, 8), headGeo = new THREE.SphereGeometry(0.12, 10, 8);
const shade = new THREE.MeshBasicMaterial({color:0x0b0807,map:GLOW,transparent:true,opacity:.73,depthWrite:false});
const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8,1.52,.65) });
const bulbGeo = new THREE.SphereGeometry(0.06, 6, 5);
const skin = std({ color: 0x9a7058, roughness: 0.75 });
const shirts = [0x2b2b30, 0x4a5a78, 0x7a2a2a, 0xd8d8d8, 0x3a4a3a, 0x6a5a48, 0x1c2c4c, 0x8a7a6a];
for (const s of STORES) {
  const grp = new THREE.Group(); grp.position.set(s.fx, s.y, -s.n); grp.rotation.y = s.angle; scene.add(grp); s.grp = grp;
  const out = -s.side; // 도로 쪽 x 방향
  // 허가 구역(벽에서 2.4m, 길이 8m) + 보행 확보 띠(그 밖 1.6m)
  const DEP = 2.4, LEN = 8, CL = 1.6; s.DEP = DEP; s.LEN = LEN;
  const rect = (d0, d1, col) => { const pts = [[d0, -LEN / 2], [d1, -LEN / 2], [d1, LEN / 2], [d0, LEN / 2], [d0, -LEN / 2]].map(([d, l]) => v3(out * d, 0.016, -l)); const g = new THREE.BufferGeometry().setFromPoints(pts); const L = new THREE.Line(g, lineMat(col)); L.computeLineDistances(); return L; };
  s.zone = rect(0.05, DEP, 0x3ddc84); grp.add(s.zone);
  const zf = new THREE.Mesh(new THREE.PlaneGeometry(DEP, LEN).rotateX(-Math.PI / 2).translate(out * DEP / 2, .009, 0), new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.09, depthWrite: false })); grp.add(zf); s.zf = zf;
  const cf = new THREE.Mesh(new THREE.PlaneGeometry(CL, LEN).rotateX(-Math.PI / 2).translate(out * (DEP + CL / 2), .009, 0), new THREE.MeshBasicMaterial({ color: 0xff9f1c, transparent: true, opacity: 0.0, depthWrite: false })); grp.add(cf); s.cf = cf;
  // 카메라에서는 시야를 가리는 차양만 걷고 가게 안쪽 조명은 남긴다.
  const canopy = new THREE.Group();
  grp.add(canopy); s.canopy=canopy;
  const tent = s.kind==='포차';
  const cloth = std({color:tent?0xc73610:s.kind==='이자카야'?0x471019:0x233331,
    emissive:tent?0x491200:0x030305,roughness:.87,side:THREE.DoubleSide});
  const depth=tent?DEP:1.13;
  const roof=new THREE.Mesh(box(depth,.047,LEN,out*depth/2,0).rotateZ(-out*.115),cloth);
  roof.position.y=2.69; canopy.add(roof);
  canopy.add(new THREE.Mesh(box(.045,.18,LEN,out*depth,2.61-depth*.115),cloth));
  const supports=[];
  for(const z of [-4,4]) {
    supports.push(box(.05,2.44,.05,out*2.34,1.22,z),box(2.36,.055,.055,out*1.18,2.44,z));
    if(tent) {
      canopy.add(new THREE.Mesh(box(DEP,.59,.03,out*1.2,.295,z),cloth));
      canopy.add(new THREE.Mesh(box(DEP,1.78,.024,out*1.2,1.48,z),std({color:0xd7aa72,roughness:.36,transparent:true,opacity:.23})));
      supports.push(box(.038,2.38,.038,out*1.23,1.19,z));
    }
  }
  canopy.add(new THREE.Mesh(mergeGeometries(supports),alu));
  const bulbs=[], cords=[];
  for (const dd of tent?[.67]:[1.06,2.17]) {
    const pts=[];
    for(let k=0;k<=12;k++){
      const f=k/12, p=v3(out*dd,2.44-.22*4*f*(1-f),-4+8*f);
      pts.push(p);bulbs.push(bulbGeo.clone().translate(p.x,p.y-.06,p.z));
    }
    cords.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),18,.013,5));
  }
  canopy.add(new THREE.Mesh(mergeGeometries(cords),std({color:0x181612})),new THREE.Mesh(mergeGeometries(bulbs),bulbMat));
  if(s.kind==='이자카야') for(const l of [-2.6,0,2.6]){
    const lantern=new THREE.Mesh(new THREE.SphereGeometry(.23,18,12).scale(1,1.4,1),new THREE.MeshBasicMaterial({color:0xef3727}));
    lantern.position.set(out*.54,2.26,l);grp.add(lantern);
    grp.add(new THREE.Mesh(box(.03,.15,.03,out*.54,2.625,l),alu));
    grp.add(new THREE.Mesh(mergeGeometries([2,2.56].map(y=>new THREE.CylinderGeometry(.145,.145,.082,12).translate(out*.54,y,l))),alu));
  }
  // 테이블 3개(+ 넘치는 1개) · 의자 · 손님
  s.tables = [];
  const pocha = s.kind === '포차' || s.kind === '전집', izk = s.kind === '이자카야';
  // 맥주 상자 더미(벽 쪽)
  for (let c = 0; c < 3; c++) { const cr = tintClone(M_CRATE, c % 2 ? 0x2f8a3c : 0xf0c020); cr.position.set(out * 0.3, c * 0.254, LEN / 2 + 0.33); grp.add(cr); }
  for (let t = 0; t < 4; t++) {
    const tg = new THREE.Group(); grp.add(tg);
    tg.add(new THREE.Mesh(new THREE.PlaneGeometry(2.44,2.44).rotateX(-Math.PI/2).translate(0,.013,0),shade));
    if (izk) tg.add(M_TABLE.clone(true)); else { const tb = new THREE.Mesh(steelTable, steel); tb.castShadow = tb.receiveShadow = true; tg.add(tb); }
    const ty = izk ? 0.746 : 0.7225;
    for (let q = 0; q < 2 + (t % 2); q++) { const bt = new THREE.Mesh(bottleGeo, s.kind === '호프' || s.kind === '치킨' ? beerMat : bottleMat); bt.position.set(-0.12 + q * 0.1, ty, 0.14 - q * 0.05); bt.castShadow = true; tg.add(bt);
      const label = new THREE.Mesh(new THREE.CylinderGeometry(.0368,.0368,.067,14),plateMat);
      label.position.copy(bt.position);label.position.y+=.084;tg.add(label);
    }
    { const pl = new THREE.Mesh(plateGeo, plateMat); pl.position.set(0.12, ty + 0.012, -0.08); tg.add(pl); const fd = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8).scale(1, 0.32, 1), foodMat); fd.position.set(0.12, ty + 0.035, -0.08); fd.castShadow = true; tg.add(fd); }
    // 작은 잔과 젓가락, 손님마다 조금씩 다른 의자 간격
    const extras=[];
    for(const dir of [-1,1]) {
      extras.push(new THREE.CylinderGeometry(.03,.022,.065,12).translate(.185*dir,ty+.0325,.216*dir));
      for(const d of [0,.017])extras.push(box(.005,.005,.214,dir*(.305+d),ty+.003,0));
    }
    tg.add(new THREE.Mesh(mergeGeometries(extras),cupMat));
    const seats = [], contacts = [];
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4 + (hash(s.i+t*8,k)-.5)*.17, R = izk ? .68 : .74+.06*hash(s.i*11+k,t);
      const st = izk ? M_STOOL.clone(true) : tintClone(M_CHAIR, pocha ? 0xf22413 : s.kind === '호프' ? 0x5a8ee0 : null);
      if(!izk) st.scale.setScalar(.93);
      st.position.set(Math.cos(a) * R, 0, Math.sin(a) * R); st.rotation.y = Math.atan2(-st.position.x, -st.position.z); tg.add(st);
      contacts.push(new THREE.PlaneGeometry(.84,.84).rotateX(-Math.PI/2).translate(st.position.x,.015,st.position.z));
      const guy = new THREE.Group(); const body = new THREE.Mesh(seatGeo, std({ color: shirts[(s.i * 5 + t * 4 + k) % shirts.length], roughness: 0.8 })); body.castShadow=true; body.position.y = 0.755; const head = new THREE.Mesh(headGeo, skin); head.position.y = 1.12; guy.add(body, head); guy.position.set(st.position.x * 1.02, pocha ? -0.02 : 0, st.position.z * 1.02); tg.add(guy); seats.push(guy); }
    tg.add(new THREE.Mesh(mergeGeometries(contacts),shade));
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); ring.position.y = .024; tg.add(ring);
    s.tables.push({ g: tg, seats, ring });
  }
}
const cameras = installCameras(scene,STORES,street.level,poles,canvasTex);
buildPoles();
// 가장 가까운 가게의 조명만 동적으로 계산한다. 고정된 야장 배치의 그림자 맵은 재사용.
const lampsNear = [-2.65,0,2.65].map(() => new THREE.PointLight(0xffcf95,3.35,8,1.6));
scene.add(...lampsNear);
const spot = new THREE.SpotLight(0xffd69e,16,12,1.22,.74,1.6);
scene.add(spot,spot.target);
spot.castShadow=!MOBILE;
spot.shadow.mapSize.set(1024,1024);
spot.shadow.bias=-.0004;spot.shadow.normalBias=.015;
spot.shadow.autoUpdate=false;
let shadowKey;
function updateLight(s,occ) {
  const key=s.id+stateOf(s.id,Tm)+occ;
  if(key===shadowKey) return;
  shadowKey=key;
  const out=-s.side;
  lampsNear.forEach((l,i)=>{
    l.color.set(s.kind==='포차'?0xffab65:s.kind==='호프'?0xffdeaa:0xffc383);
    l.position.copy(s.grp.localToWorld(v3(out*1.5,2.48,(i-1)*2.65)));
  });
  spot.position.copy(s.grp.localToWorld(v3(out*2.8,4.1,0)));
  spot.target.position.copy(s.grp.localToWorld(v3(out*1.25,0,0)));
  spot.shadow.needsUpdate=true;
}
// 상태 → 배치
function layoutStore(s, st, occ, tt) {
  const out = -s.side, slots = [-2.7, 0, 2.7];
  s.dimSign(st==='closed'||st==='pre');
  s.zone.material.color.set(st === 'out' ? 0xff4d4f : st === 'block' ? 0xff9f1c : 0x3ddc84);
  s.zf.material.color.set(st === 'out' ? 0xff4d4f : 0x3ddc84); s.zf.material.opacity = st === 'out' ? 0.16 + 0.08 * Math.sin(tt * 6) : 0.09;
  s.cf.material.opacity = st === 'block' ? 0.28 + 0.12 * Math.sin(tt * 6) : 0.05;
  s.tables.forEach((T, k) => {
    let vis = st !== 'pre' && st !== 'closed', d = 1.25, l = slots[k] ?? 0, bad = 0;
    if (k === 3) { vis = vis && (st === 'out' || st === 'block') && s.id !== 'E'; d = st === 'out' ? s.DEP + 1.3 : s.DEP + 0.55; l = st === 'out' ? 1.2 : -1.35; bad = 1; }
    if (st === 'out' && s.id === 'E' && k < 3) { vis = k === 0; d = s.DEP + 1.1; bad = k === 0 ? 1 : 0; } // 마감 후 남은 테이블
    T.g.visible = vis; T.g.position.set(out * d, 0, l);
    T.ring.material.opacity = bad && vis ? 0.55 + 0.35 * Math.sin(tt * 7) : 0;
    T.ring.material.color.set(st === 'block' ? 0xff9f1c : 0xff3b3b);
    T.seats.forEach((g, j) => { g.visible = (s.id === 'E' && st === 'out') ? false : ((k * 4 + j * 7 + s.i * 3) % 10) / 10 < occ; });
  });
}

// ---------- 보행자 (생활인구 비례) ----------
const popAt = t => { const h = (18 + Math.floor(t / 60)) % 24, h2 = (h + 1) % 24, f = (t % 60) / 60; const a = POP[h] || POP[4], b = POP[h2] || POP[4]; return a.fri_sat + (b.fri_sat - a.fri_sat) * f; };
const roadLen = RL.map(g => { let L = 0; for (let i = 0; i < g.length - 1; i++) L += Math.hypot(g[i + 1].x - g[i].x, g[i + 1].n - g[i].n); return L; });
const w30 = RL.map(g => g.some(p => distR30(p.x, p.n) < 3) ? 6 : 1);
const MAXW = MOBILE ? 160 : 320;
const wBody = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.22, 0.95, 3, 8), std({ color: 0xffffff, roughness: 0.8 }), MAXW);
const wHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 10, 8), skin, MAXW);
scene.add(wBody, wHead);
function pickRoad() { let tot = 0; for (let i = 0; i < RL.length; i++) tot += roadLen[i] * w30[i]; let x = random() * tot; for (let i = 0; i < RL.length; i++) { x -= roadLen[i] * w30[i]; if (x < 0) return i; } return 0; }
const walkers = [];
let seed=391;
const random=()=>hash(++seed, 31);
function newWalker() { const r = pickRoad(), g = RL[r]; return { r, seg: Math.floor(random() * (g.length - 1)), f: random(), dir: random() < .5 ? 1 : -1, sp: 1.0 + random() * 0.6, off: (random() < .5 ? -1 : 1) * (1.6 + random() * 1.6), ph: random() * 6 }; }
for (let k = 0; k < MAXW; k++) { walkers.push(newWalker()); wBody.setColorAt(k, new THREE.Color(shirts[k % shirts.length]).multiplyScalar(1.4)); }
wBody.instanceColor.needsUpdate = true;
function stepWalkers(dt, count, tt) {
  for (let k = 0; k < count; k++) { const w = walkers[k], g = RL[w.r]; let a = g[w.seg], b = g[w.seg + 1]; const L = Math.max(0.1, Math.hypot(b.x - a.x, b.n - a.n));
    w.f += w.dir * w.sp * dt / L;
    if (w.f > 1) { w.seg++; w.f = 0; if (w.seg >= g.length - 1) { w.seg = g.length - 2; w.f = 1; w.dir = -1; } }
    else if (w.f < 0) { w.seg--; w.f = 1; if (w.seg < 0) { w.seg = 0; w.f = 0; w.dir = 1; } }
    a = g[w.seg]; b = g[w.seg + 1]; const dx = b.x - a.x, dn = b.n - a.n, l = Math.hypot(dx, dn) || 1;
    const n=a.n+dn*w.f+(dx/l)*w.off*.5;
    let x=a.x+dx*w.f-(dn/l)*w.off*.5;
    // 허가선 밖 테이블이 있을 때도 보행자가 의자를 관통하지 않도록 길 가운데로 비킨다.
    for(const s of STORES) {
      const along=Math.abs(n-s.n), across=sideDist(x,n)*s.side;
      if(along>6 || across<0 || across>2.4 || !s.tables[3].g.visible && !(s.id==='E' && stateOf('E',Tm)==='out')) continue;
      x-=s.side*Math.max(0,across-.4)*THREE.MathUtils.smoothstep(6-along,0,3);
    }
    const y=hAt(x,n);
    const bob = Math.abs(Math.sin(tt * 8 * w.sp + w.ph)) * 0.05;
    dummy.position.set(x, y + 0.7 + bob, -n); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); wBody.setMatrixAt(k, dummy.matrix);
    dummy.position.y = y + 1.51 + bob; dummy.updateMatrix(); wHead.setMatrixAt(k, dummy.matrix); }
  wBody.count = wHead.count = count; wBody.instanceMatrix.needsUpdate = wHead.instanceMatrix.needsUpdate = true;
}

// ---------- 시점 ----------
const views = $('#views');
const VIEWS = new Map();
function addView(key,label,fn,group) {
  if(group) {
    const title=document.createElement('b');
    title.textContent=group; views.appendChild(title);
  }
  const bt=document.createElement('button');
  bt.textContent=label;
  bt.onclick=()=>selectView(key);
  views.appendChild(bt); VIEWS.set(key,{bt,fn});
}
function selectView(key,store) {
  if(!VIEWS.has(key)) key='overview';
  for(const [id,{bt}] of VIEWS) bt.classList.toggle('on',id===key);
  walkCam=false; cctvStore=null;
  VIEWS.get(key).fn(store);
  controls.enabled=!cctvStore && !walkCam;
  $('#cctv').classList.toggle('on',!!cctvStore);
  camera.updateProjectionMatrix();
}
let walkCam=false, walkF=0, cctvStore=null;
function pose(pos,target,fov) {
  camera.position.copy(pos);
  controls.target.copy(target);
  camera.fov=fov;
  camera.lookAt(target);
}
addView('overview','🛰 골목 전경',()=>pose(v3(-5.9,16.8,138),v3(-4.5,3.5,111),52),'보기');
addView('eye','🌃 사람 눈높이',()=>{
  const n=STORES[1].n-10.6;
  pose(v3(axis(n)-.62,street.level(n)+1.65,-n),v3(axis(n+20)+.6,street.level(n+20)+2.85,-n-20),63);
});
addView('walk','🚶 골목 걷기',()=>{ walkCam=true; walkF=.024;camera.fov=65; });
for(const cam of cameras) {
  addView('cctv'+cam.id,'CCTV '+cam.id,(s=cam.primary)=>{
    cctvStore=s;
    const {pos,target}=cam.aim(s);
    pose(pos,target,THREE.MathUtils.radToDeg(2*Math.atan(Math.max(3.78,5.45/camera.aspect)/pos.distanceTo(target))));
  },cam.id===1?'골목 CCTV':null);
}
function walkPose(f) { // R30 따라 남→북
  const segs = []; let tot = 0; for (let i = 0; i < R30.length - 1; i++) { const L = Math.hypot(R30[i + 1].x - R30[i].x, R30[i + 1].n - R30[i].n); segs.push(L); tot += L; }
  let d = (f % 1) * tot, i = 0; while (i < segs.length - 1 && d > segs[i]) { d -= segs[i]; i++; }
  const a = R30[i], b = R30[i + 1], t = d / segs[i]; const x = a.x + (b.x - a.x) * t + 1.2, n = a.n + (b.n - a.n) * t;
  return { p: v3(x, hAt(x, n) + 1.65, -n), dir: v3(b.x - a.x, 0, -(b.n - a.n)).normalize() };
}

// ---------- 시간·이벤트 ----------
const params = new URLSearchParams(location.search);
const start = Number(params.get('t') ?? 200);
let Tm = Number.isFinite(start) ? THREE.MathUtils.clamp(start,0,480) : 200;
let playing = params.get('pause')!=='1', speed = 3, lastEv = -1;
$('#slider').value=Tm;
$('#play').textContent=playing?'❚❚':'▶';
const SPEEDS = [1, 3, 8];
$('#play').onclick = () => { playing = !playing; $('#play').textContent = playing ? '❚❚' : '▶'; };
$('#speed').onclick = () => { speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]; $('#speed').textContent = '×' + speed; };
$('#slider').oninput = e => { Tm = +e.target.value; lastEv = EVENTS.filter(x => x.t <= Tm).length - 1; renderFeed(); };
function renderFeed() { const f = $('#feed'); f.innerHTML = '';
  EVENTS.filter(e => e.t <= Tm).slice(-7).reverse().forEach(e => { const d = document.createElement('div'); d.className = 'ev ' + e.k; const nm = e.s === '*' ? '전체' : STORES.find(s => s.id === e.s).name; d.innerHTML = `<small>${hhmm(e.t)}</small><b>${nm}</b> ${e.m}`; if (e.s !== '*') d.onclick = () => { const s = STORES.find(x => x.id === e.s); selectView('cctv'+s.cam.id,s); }; f.appendChild(d); }); }
renderFeed();

// ---------- 루프 ----------
const clock = new THREE.Clock();
selectView(params.get('view'));
addEventListener('resize',()=>{
  resize();
  if(cctvStore) selectView('cctv'+cctvStore.cam.id,cctvStore);
});
let tt=0;
function frame() {
  const dt = Math.min(0.05, clock.getDelta()) * Number(playing); tt+=dt;
  if (playing) { Tm += dt * speed; if (Tm > 480) Tm = 0; $('#slider').value = Tm | 0; }
  const nEv = EVENTS.filter(x => x.t <= Tm).length - 1; if (nEv !== lastEv) { lastEv = nEv; renderFeed(); }
  $('#t').textContent = hhmm(Tm);
  const pop = popAt(Tm); $('#pop').textContent = `사당제1동 생활인구 ${Math.round(pop).toLocaleString()}명(금·토 평균) → 보행자 수`;
  const occ = Tm < 30 ? 0 : Tm < 90 ? 0.35 : Tm < 330 ? 0.85 : Tm < 360 ? 0.55 : 0.3;
  for (const s of STORES) layoutStore(s, stateOf(s.id, Tm), occ, tt);
  stepWalkers(dt, Math.max(20, Math.min(MAXW, Math.round((pop - 22000) / 32))), tt);
  if (walkCam) { walkF += dt * 0.006; const w = walkPose(walkF); camera.position.copy(w.p); controls.target.copy(w.p.clone().add(w.dir.multiplyScalar(8)).add(v3(0, -0.3, 0))); }
  if (cctvStore) { const s = cctvStore, st = stateOf(s.id, Tm); $('#recTxt').textContent = `REC · CCTV ${s.cam.id} · ${s.name} · ${hhmm(Tm)}`;
    const J = { ok: ['🟢 구역 안 — 정상 기록', '#1f8a4c'], out: ['🔴 허가선 밖 기물 감지 → 사장님 폰 알림', '#b3261e'], block: ['🟠 보행 확보 구역 위 의자 → 알림', '#b36b00'], gap: ['⚫ 카메라 가림 — 기록 공백', '#444'], closed: ['🔵 철수 완료 — 구역 안 기물 0', '#1d4ed8'], pre: ['영업 전', '#333'] }[st] || ['', '#333'];
    $('#judge').textContent = J[0]; $('#judge').style.background = J[1]; }
  for (const s of STORES) s.canopy.visible = cctvStore !== s;
  const gapNow = cctvStore && stateOf(cctvStore.id, Tm) === 'gap'; $('#cctv').style.background = gapNow ? 'rgba(0,0,0,.93)' : '';
  if(controls.enabled) controls.update();
  else camera.lookAt(controls.target);
  const closest = cctvStore || STORES.reduce((a,b)=>Math.abs(a.n+camera.position.z)<Math.abs(b.n+camera.position.z)?a:b);
  updateLight(closest,occ);
  for(const cam of cameras) cam.dot.visible=!(gapNow && cam===cctvStore.cam);
  sky.position.copy(camera.position);
  composer.render();
  if(!window.__ready) {
    $('#loading').style.opacity=0;
    setTimeout(()=>$('#loading').remove(),700);
    window.__ready=true;
  }
  requestAnimationFrame(frame);
}
frame();
