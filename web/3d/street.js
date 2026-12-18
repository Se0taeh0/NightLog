// 사당로30길의 지역 좌표. 도로 중심에서 동쪽으로 d, 북쪽으로 n (m).
import * as THREE from 'three';

export const angle = -Math.atan(0.0355);
export const axis = (n) => n * 0.0355 - 1.58;
export const sideDist = (x, n) => x - axis(n);
const junctions = [-94, -19, 69, 154];

// 기존 1열 필지의 길 쪽 경계를 정리하고 끊긴 구간만 가상 점포로 보간한다.
// [남, 북, 기존 건물 id 또는 가상 층수, 가게 id]. 교차로와 좁은 샛길은 비워 둔다.
const west = [
  [-210, -197, 3],
  [-196, -184, 82271],
  [-183, -170, 57499],
  [-169, -155, 89326, 'A'],
  [-154, -142, 84810],
  [-140, -127, 78589],
  [-126, -113, 96531],
  [-112, -99, 87660],
  [-90, -78, 4],
  [-76, -71, 70128],
  [-70, -59, 3, 'C'],
  [-58, -52, 2],
  [-51, -42, 94264],
  [-38, -30, 96410],
  [-29, -22.5, 22965],
  [-15, -2, 3],
  [0, 11, 58978],
  [12, 21, 8526],
  [24, 30, 48383],
  [31, 43, 4, 'E'],
  [44, 55, 2],
  [56, 65, 3],
  [73, 85, 3],
  [86, 98, 4],
  [100, 113, 5368],
  [116, 125, 9954],
  [129, 137, 24849],
  [138, 150, 3, 'G'],
  [158, 167, 49693],
  [168, 183, 2520],
  [187, 196, 17925],
  [198, 214, 4],
];
const east = [
  [-211, -199, 3],
  [-197, -187, 52998],
  [-186, -178, 2],
  [-177, -167, 71074],
  [-166, -154, 3],
  [-153, -142, 4],
  [-141, -136, 2],
  [-135, -123, 93649],
  [-122, -106, 81619, 'B'],
  [-105, -98, 3],
  [-90, -75, 10742],
  [-73, -58, 44430],
  [-56, -42, 65861],
  [-40, -26, 66324],
  [-15, -2, 94432, 'D'],
  [0, 14, 56469],
  [16, 29, 15005],
  [31, 44, 49504],
  [47, 55, 4],
  [56, 65, 45100],
  [73, 79, 2],
  [80, 92, 3, 'F'],
  [93, 100, 4],
  [101, 108, 59015],
  [110, 120, 3],
  [121, 133, 2],
  [135, 149, 4],
  [158, 172, 37961, 'H'],
  [174, 185, 3],
  [186, 197, 72211],
  [202, 216, 84192],
];

export function prepareStreet(data, stores, terrain, hash) {
  const byId = new Map(data.buildings.map((b) => [b.id, b]));
  const row = [];
  for (const side of [-1, 1]) {
    for (const [a, b, key, id] of side < 0 ? west : east) {
      const original = key > 5 ? byId.get(key) : null;
      const store = stores.find((s) => s.id === id);
      const mid = (a + b) / 2;
      // 야장은 주어진 위도를 사용하되 한 필지에 들어오게 맞춘다.
      const n = store ? THREE.MathUtils.clamp(store.n, a + 5.4, b - 5.4) : mid;
      const seed = original?.id ?? 900000 + row.length;
      const d = store ? 5.45 + hash(seed, 1) * 0.55 : 3.85 + hash(seed, 2) * 1.68;
      const back = original ? Math.max(...original.rings[0].filter((_, i) => !(i % 2)).map((x) => (x - axis(mid)) * side)) : 12.3;
      const floors = original ? THREE.MathUtils.clamp(Math.round(original.h / 3.15), 2, 5) : key;
      const h = 3.7 + (floors - 1) * (2.85 + hash(seed, 3) * 0.45);
      const x = axis(mid) + side * d;
      if (store) Object.assign(store, { n, fx: axis(n) + side * d, angle });
      row.push({
        id: seed,
        cls: 2,
        street: true,
        side,
        x,
        n: mid,
        length: b - a,
        store,
        floors,
        h,
        mh: 0,
        rings: [[axis(a) + side * d, a, axis(a) + side * back, a, axis(b) + side * back, b, axis(b) + side * d, b]],
        roof: [0, 1, 2, 0, 2, 3],
      });
      if (original) byId.delete(key);
    }
  }
  // 실제 경사 위에 8m 길이의 수평 야장 바닥을 두고 사이 구간에서 높이를 맞춘다.
  const levels = [];
  for (let n = -214; n <= 219; n++) {
    const shop = stores.find((s) => Math.abs(n - s.n) < 6);
    const z = shop?.n ?? n;
    levels.push(terrain(axis(z), z) + 0.26);
  }
  function level(n) {
    const i = THREE.MathUtils.clamp(n + 214, 0, levels.length - 1);
    return THREE.MathUtils.lerp(levels[Math.floor(i)], levels[Math.ceil(i)], i % 1);
  }
  for (const s of stores) s.y = level(s.n);
  for (const b of row) {
    b.by = data.y0 + level(b.n);
    b.bot = b.by - 0.9;
  }
  return { row, buildings: [...byId.values(), ...row], level };
}

// 노면은 양 끝에서 원래 지형에 합류한다. 유색 포장·차선·과속방지턱도 같은 지오메트리.
export function roadSurface(scene, level, T, row, hash) {
  const geo = new THREE.PlaneGeometry(18, 433, 18, 433).rotateX(-Math.PI / 2);
  const { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    const n = 2.5 - position.getZ(i),
      d = position.getX(i);
    const drop = Math.max(0, Math.abs(d) - 7, -211 - n, n - 216) * 0.17;
    position.setXYZ(i, axis(n) + d, level(n) - drop, -n);
    uv.setXY(i, d / 3.8, n / 3.8);
  }
  geo.computeVertexNormals();
  // 점포 폭과 색에 따른 빛 번짐을 길 방향으로 저장. 아스팔트 법선으로 반사 무늬를 분산한다.
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 2;
  const g = c.getContext('2d');
  g.fillStyle = '#181925';
  g.fillRect(0, 0, 1024, 2);
  for (const b of row) {
    g.fillStyle = b.store ? '#ffc780' : ['#ffc991', '#fba181', '#9adcff', '#ffd690', '#ffd6ae'][Math.floor(hash(b.id, 43) * 5)];
    g.globalAlpha = b.store ? 1 : 0.45 + hash(b.id, 12) * 0.5;
    g.fillRect(((b.n - b.length / 2 + 215) * 1024) / 440, b.side > 0 ? 0 : 1, (b.length * 1024) / 440 - 2, 1);
  }
  const lights = new THREE.CanvasTexture(c);
  lights.colorSpace = THREE.SRGBColorSpace;
  lights.minFilter = THREE.LinearFilter;
  const mat = new THREE.MeshStandardMaterial({ map: T.asphalt, normalMap: T.asphaltN, roughnessMap: T.asphaltA, roughness: 0.67 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.spill = { value: lights };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D spill;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 street = vMapUv*3.8;
        float d = abs(street.x), n = street.y;
        // 작은 균열이 일정한 간격으로 나란히 반복되는 것을 피한다.
        vec2 crossUv = mat2(.8,-.6,.6,.8)*vMapUv*.79;
        float patchBlend = .5+.34*sin(n*.67+street.x*.48)+.14*sin(street.x*3.8+n*.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, texture2D(map,crossUv).rgb,patchBlend);
        float grit = diffuseColor.r;
        float joint = min(min(abs(n+94.),abs(n+19.)),min(abs(n-69.),abs(n-154.)));
        vec3 asphalt = mix(vec3(1.95,.68,.56),vec3(.98,.96,.91),smoothstep(148.,149.,n));
        float edge = smoothstep(2.42,2.44,d);
        float gutter = step(2.58,d)*step(d,2.88)*step(3.,joint);
        diffuseColor.rgb *= mix(asphalt,vec3(1.42,1.42,1.48),edge) * (1.-.46*gutter);
        float stripe = (1.-smoothstep(.048,.067,abs(d-2.29))) * step(3.1,joint);
        float bump = step(min(min(abs(n+184.),abs(n+46.)),min(abs(n-44.),abs(n-119.))),.88)*step(d,2.21);
        vec3 paint = mix(vec3(1.,.61,.055),vec3(.92),bump*step(.5,fract(street.x*1.32+.18*n)));
        diffuseColor.rgb = mix(diffuseColor.rgb,paint,clamp(grit*4.,.25,.88)*max(stripe,bump));`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        vec2 ripple = texture2D(normalMap,vMapUv).rg-.5;
        float glint = pow(clamp(.37+dot(ripple,vec2(3.6,1.1)),0.,1.),3.);
        float viewN = inverseTransformDirection( normalize(vViewPosition),viewMatrix ).z;
        for (int i=0;i<2;i++) {
          float side = float(i)*2.-1.;
          float depth = abs(4.8-side*street.x);
          float sampleN = n + viewN*depth*1.2 + ripple.x*3.;
          vec3 tint = texture2D(spill,vec2((sampleN+215.)/440.,float(i)*.5+.25)).rgb;
          float column = pow(.5+.5*cos(sampleN*1.68),4.);
          float wet = smoothstep(.025,.18,texture2D(map,vMapUv*.42).r);
          totalEmissiveRadiance += tint*(grit*.145 + wet*glint*(.27+column*1.18))/(1.+depth*depth*.11);
        }`
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  scene.add(mesh);
}

const names =
  '칼국수 생맥주 순두부 생선구이 분식 만두 삼겹살 카페 이발관 국수 떡볶이 숯불구이 해물탕 꽃집 사진관 부동산 세탁소 쌀국수 갈비 냉면 횟집 감자탕 곱창 철물'.split(
    ' '
  );
const upper = '당구장 노래연습장 헤어 요가 보컬연습실 탁구장 그림교실 피아노'.split(' ');
const menus = [
  ['생맥주', '먹태', '감자튀김'],
  ['소주', '어묵탕', '두부김치'],
  ['후라이드', '양념치킨', '포장'],
  ['생맥주', '골뱅이', '모둠튀김'],
  ['포차', '잔치국수', '오돌뼈'],
  ['사케', '꼬치구이', '나베'],
  ['소주', '닭발', '계란말이'],
  ['막걸리', '해물파전', '모둠전'],
];
const palettes = [
  ['#fff1d9', '#251813', '#c32816'],
  ['#182621', '#fff3d3', '#d6a95d'],
  ['#861c14', '#fff3dc', '#ffd85d'],
  ['#f6ddac', '#2c1513', '#ae1d0a'],
  ['#132645', '#e2f6ff', '#539fcd'],
  ['#eeeef2', '#142549', '#195896'],
  ['#2b1d19', '#ffdfae', '#e64624'],
  ['#f9ac24', '#28190c', '#ad290b'],
];
const font = '"Apple SD Gothic Neo","Malgun Gothic",sans-serif';
function drawSign(g, w, h, { name, pal, style, blade, second, featured, menu }) {
  const [bg, fg, accent] = pal;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const ink = (txt, x, y, size, col, width = w, face = font) => {
    g.fillStyle = col;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '900 ' + size + 'px ' + face;
    g.fillText(txt, x, y, width);
  };
  if (menu) {
    const neon = style === 0;
    if (neon) {
      g.shadowColor = fg;
      g.shadowBlur = 13;
    }
    g.strokeStyle = accent;
    g.lineWidth = 4;
    g.strokeRect(7, 7, w - 14, h - 14);
    ink(name, w * 0.5, h * 0.535, h * 0.63, fg, w * 0.89, style === 2 ? 'serif' : font);
    return;
  }
  if (blade) {
    const size = Math.min(w * 0.78, (h * 0.76) / name.length);
    g.fillStyle = accent;
    g.fillRect(0, h * 0.84, w, h * 0.16);
    ink(second ? '2F' : '1F', w / 2, h * 0.93, w * 0.33, 'white');
    [...name].forEach((v, i) => ink(v, w / 2, h * 0.44 + (i - (name.length - 1) / 2) * size, size * 0.95, fg));
  } else if (!second) {
    // 실제 골목 상가 간판처럼: 플렉스 면 + 물결/띠 그래픽 + 붓글씨 원형 포인트 + 홍보 문구 + 전화번호 + 알루미늄 테두리
    const seed = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const r = k => ((seed >>> (k * 3)) % 97) / 97;
    const light = r(1) < 0.62;
    const base = light ? ['#f7f8f6', '#fffdf3', '#f4f1e6'][seed % 3] : bg;
    const ink2 = light ? ['#1d2a5b', '#2a1a14', '#0f3d2a', '#7a1010'][seed % 4] : fg;
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, base); grad.addColorStop(0.5, base); grad.addColorStop(1, light ? '#dcdcd6' : '#000000');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    // 아래쪽 물결 띠
    g.fillStyle = accent; g.globalAlpha = 0.9;
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h * (0.8 + 0.06 * Math.sin(x / w * 7 + r(2) * 6)));
    g.lineTo(w, h); g.closePath(); g.fill();
    g.globalAlpha = 0.55; g.fillStyle = light ? '#4d8fd6' : '#ffffff';
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h * (0.88 + 0.04 * Math.sin(x / w * 11 + r(3) * 6)));
    g.lineTo(w, h); g.closePath(); g.fill(); g.globalAlpha = 1;
    // 이름 + 가운데 붓글씨 원
    const chars = [...name]; const mid = chars.length >= 3 ? Math.floor(chars.length / 2) : -1;
    const size = Math.min(h * 0.5, (w * 0.62) / Math.max(chars.length, 2));
    const x0 = w * 0.47 - (chars.length - 1) * size * 0.55;
    chars.forEach((c, i) => {
      const x = x0 + i * size * 1.1;
      if (i === mid) { g.beginPath(); g.arc(x, h * 0.49, size * 0.62, 0, Math.PI * 2); g.fillStyle = '#b8231a'; g.fill(); ink(c, x, h * 0.51, size * 0.82, '#ffffff', size, 'serif'); }
      else ink(c, x, h * 0.5, size, ink2, size * 1.05);
    });
    const tags = ['정성을 다하는 집', '국내산 재료만 씁니다', '24시간 영업', '포장·배달 환영', '원조의 맛 그대로', '단체석 완비', '저녁 5시 OPEN'];
    g.font = '700 ' + h * 0.11 + 'px ' + font; g.textAlign = 'left'; g.fillStyle = ink2; g.fillText(tags[seed % tags.length], w * 0.04, h * 0.17);
    g.textAlign = 'right'; g.font = '800 ' + h * 0.15 + 'px ' + font; g.fillStyle = light ? '#1f4fa8' : accent;
    g.fillText('02·555·' + String(1000 + (seed % 8999)), w * 0.965, h * 0.18);
    g.fillStyle = light ? '#333' : fg; g.font = '600 ' + h * 0.08 + 'px ' + font; g.fillText(['생고기 전문', '계절 메뉴', '사당동', '매일 손질'][seed % 4], w * 0.965, h * 0.74);
    // 알루미늄 테두리
    g.lineWidth = Math.max(4, h * 0.04); g.strokeStyle = '#b9bcc0'; g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, w - g.lineWidth, h - g.lineWidth);
    g.lineWidth = 1.5; g.strokeStyle = '#6b6e72'; g.strokeRect(h * 0.045, h * 0.045, w - h * 0.09, h - h * 0.09);
  } else {
    const crest = style % 2 === 0;
    const traditional = style === 1 || style === 2;
    if (crest) {
      g.beginPath();
      g.arc(w * 0.145, h * 0.5, h * 0.33, 0, Math.PI * 2);
      g.fillStyle = accent;
      g.fill();
      ink(featured ? name[0] : name.at(-1), w * 0.145, h * 0.55, h * 0.51, 'white', w * 0.17, 'serif');
    } else {
      g.fillStyle = accent;
      g.fillRect(0, h * 0.93, w, h * 0.07);
      g.fillRect(w * 0.045, h * 0.18, w * 0.009, h * 0.58);
    }
    const title = featured || traditional ? name : [...name].join(' ');
    ink(title, w * (crest ? 0.5 : 0.46), h * 0.55, h * 0.71, fg, w * (crest ? 0.51 : 0.68), traditional ? 'serif' : font);
    ink(second ? '2F ↗' : featured ? '야장' : '사당동', w * 0.884, h * 0.42, h * 0.24, accent, w * 0.19);
    ink(second ? '입구' : '사당로30길', w * 0.883, h * 0.69, h * 0.14, fg, w * 0.19);
  }
}

// 거리의 고정 소품은 재질별 인스턴스로 묶고 간판은 한 장의 아틀라스에 그린다.
export function makeStreet(scene, street, T, hash, ac) {
  const { row, level } = street;
  const box = new THREE.BoxGeometry(),
    cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);
  const orb = new THREE.SphereGeometry(0.5, 8, 6);
  const solid = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0.15 });
  const lit = new THREE.MeshBasicMaterial();
  const glass = new THREE.MeshStandardMaterial({
    color: 0x536875,
    transparent: true,
    opacity: 0.26,
    roughness: 0.13,
    metalness: 0.45,
    envMapIntensity: 2.8,
    depthWrite: false,
  });
  const shutter = new THREE.MeshStandardMaterial({ map: T.shutter, normalMap: T.shutterN });
  const cone = new THREE.CylinderGeometry(0.035, 0.18, 0.68, 12),
    stripe = new THREE.CylinderGeometry(0.079, 0.104, 0.108, 12);
  const batches = new Map(),
    obj = new THREE.Object3D(),
    coord = new THREE.Object3D();
  const atlas = document.createElement('canvas');
  atlas.width = atlas.height = 4096;
  const ctx = atlas.getContext('2d');
  const pos = [],
    uv = [],
    colors = [];
  const signGeo = new THREE.BufferGeometry();
  let panels = 0,
    blades = 0;
  function origin(x, y, n, ry) {
    coord.position.set(x, y, -n);
    coord.rotation.y = ry;
    coord.updateMatrix();
  }
  function put(geo, mat, color, x, y, z, w, h, d, ry = 0, rz = 0, rx = 0) {
    obj.position.set(x, y, z);
    obj.rotation.set(rx, ry, rz, 'YXZ');
    obj.scale.set(w, h, d);
    obj.updateMatrix();
    const matrix = obj.matrix.clone().premultiply(coord.matrix);
    const section = Math.floor((matrix.elements[14] + 20) / 65);
    const key = geo.id + '-' + mat.id + '-' + section;
    if (!batches.has(key)) batches.set(key, { geo, mat, items: [] });
    batches.get(key).items.push([matrix, new THREE.Color(color)]);
  }
  const block = (...args) => put(box, solid, ...args);
  const tube = (color, x, y, z, d, h) => put(cyl, solid, color, x, y, z, d, h, d);
  const glow = (...args) => put(box, lit, ...args);
  const sign = (spec, x, y, z, w, h, brightness = 1) => {
    const vertical = spec.blade;
    const W = vertical ? 100 : 480,
      H = vertical ? 320 : 96;
    const idx = vertical ? blades++ : panels++;
    const u = vertical ? 3360 + (idx % 7) * 104 : (idx % 7) * 480,
      v = vertical ? Math.floor(idx / 7) * 324 : Math.floor(idx / 7) * 100;
    ctx.save();
    ctx.translate(u, v);
    drawSign(ctx, W, H, spec);
    ctx.restore();
    for (const dir of vertical ? [-1, 1] : [1]) {
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 0],
        [1, 1],
        [0, 1],
      ]) {
        const p = new THREE.Vector3(
          x + (vertical ? 0.106 * dir : (a - 0.5) * w),
          y + (b - 0.5) * h,
          z - (vertical ? (a - 0.5) * w * dir : 0)
        ).applyMatrix4(coord.matrix);
        pos.push(p.x, p.y, p.z);
        uv.push((u + 2 + a * (W - 4)) / 4096, 1 - (v + 2 + (1 - b) * (H - 4)) / 4096);
        colors.push(brightness, brightness, brightness);
      }
    }
  };
  function planter(x, z, r) {
    const w = 0.52 + r * 0.45;
    block(0x71402b, x, 0.2, z, w, 0.4, 0.42);
    block(0xb28666, x, 0.39, z, w + 0.035, 0.055, 0.46);
    for (let j = 0; j < 14; j++) {
      const a = hash(j, r * 131) * Math.PI * 2;
      put(
        orb,
        solid,
        [0x497521, 0x748b38, 0x1d5329, 0x315423][j % 4],
        x + w * 0.38 * Math.cos(a),
        0.52 + hash(j, 15) * 0.19,
        z + 0.16 * Math.sin(a),
        0.14,
        0.55,
        0.16,
        -a,
        0.9 * Math.sin(j)
      );
    }
  }
  const metal = 0x8e8a80,
    dark = 0x272525;
  for (const b of row) {
    const { side, id, x, n, length: L, floors, h, store } = b;
    const rand = (k) => hash(id, k);
    const ry = (-side * Math.PI) / 2 + angle;
    const stone = [0xead8bd, 0xb6aba1, 0x7c7066, 0x454443, 0xb99b87][Math.floor(rand(91) * 5)];
    origin(x, level(n), n, ry);
    // 층간 띠와 배관, 옥상 두겁 및 난간
    const step = (h - 3.7) / (floors - 1);
    for (let f = 1; f < floors; f++) {
      const y = 3.7 + (f - 1) * step;
      block(stone, 0, y, 0, L, f === 1 ? 0.24 : 0.12, 0.33);
      block(0x443c38, 0, y - 0.12, 0, L, 0.045, 0.39);
    }
    block(stone, 0, h + 0.18, -0.09, L, 0.42, 0.24);
    block(metal, 0, h + 0.42, -0.09, L + 0.07, 0.065, 0.34);
    if (rand(52) < 0.55) {
      block(metal, 0, h + 1, -0.09, L, 0.05, 0.055);
      for (let j = 0; j <= Math.ceil(L / 1.6); j++) block(metal, L * (j / Math.ceil(L / 1.6) - 0.5), h + 0.7, -0.09, 0.04, 0.6, 0.045);
    }
    tube(0x685953, -L / 2 + 0.09, h / 2, 0.15, 0.104, h);
    for (let y = 0.44; y < h; y += 2.4) tube(metal, -L / 2 + 0.09, y, 0.15, 0.135, 0.055);
    // 옥상 계단실, 외곽 난간, 물탱크
    const depth = Math.abs(b.rings[0][2] - b.rings[0][0]);
    for (const a of [-1, 1]) block(stone, (a * L) / 2, h + 0.16, -depth / 2, 0.16, 0.35, depth);
    block(stone, 0, h + 0.16, -depth, L, 0.35, 0.16);
    if (rand(78) > 0.3) {
      const corner = (L / 2 - 2) * Math.sign(rand(2) - 0.5);
      block(stone, corner, h + 1.15, -depth + 2.1, 3, 2.3, 3.1);
      block(dark, corner, h + 2.32, -depth + 2.1, 3.27, 0.13, 3.34);
      block(0x46484d, corner + 0.54, h + 0.97, -depth + 0.49, 0.89, 1.94, 0.15);
      if (rand(4) < 0.55) {
        tube(0x425864, corner, h + 3.07, -depth + 2.1, 1.56, 1.36);
        for (const dy of [2.5, 2.94, 3.4, 3.77]) tube(metal, corner, h + dy, -depth + 2.1, 1.6, 0.055);
      }
    }
    const second = rand(32) > 0.33;
    const upperSpec = {
      name: upper[Math.floor(rand(18) * upper.length)],
      pal: palettes[Math.floor(rand(27) * 8)],
      style: 1,
      second: true,
    };
    if (second) {
      const width = L * (0.42 + 0.46 * rand(391));
      block(dark, (L - width) * 0.35, 4.22, 0.14, width, 0.84, 0.26);
      sign(upperSpec, (L - width) * 0.35, 4.22, 0.28, width - 0.07, 0.76, 0.54);
    }
    // 쇼윈도 너머에 바·진열대와 병, 펜던트, 메뉴판을 실제 깊이로 배치
    const units = store ? 1 : Math.max(1, Math.round(L / (5.7 + rand(93) * 3)));
    for (let j = 0; j < units; j++) {
      const width = L / units - 0.14,
        c = ((j + 0.5) * L) / units - L / 2;
      const spec = {
        name: store?.name ?? names[Math.floor(rand(101 + j) * names.length)],
        pal: palettes[store ? [1, 2, 7, 0, 6, 1, 2, 3][store.i] : Math.floor(rand(43 + j) * 8)],
        style: Math.floor(rand(15 + j) * 4),
        featured: !!store,
      };
      const closed = !store && rand(67 + j) < 0.16;
      const frame = rand(53 + j) > 0.5 ? 0x332923 : 0x161a20;
      const signWidth = store ? Math.min(width, 9.5) : width;
      const offset = store ? -side * (store.n - n) : 0;
      block(frame, c, 3.13, 0.095, width, 0.94, 0.23);
      const start = colors.length;
      sign(spec, c + offset, 3.13, 0.218, signWidth - 0.07, 0.86, closed ? 0.18 : store ? 1.04 : 0.73);
      if ((j === 0 && rand(7) < 0.78) || store) {
        const px = c + width * 0.5 - 0.29,
          py = 4.45 + rand(24) * 0.67;
        const tall = second && rand(1) < 0.47 && !store;
        const panel = tall ? upperSpec : spec;
        const height = Math.min(2.9, 1.5 + panel.name.length * 0.26);
        for (const dy of [-0.69, 0.69]) block(metal, px, py + dy, 0.33, 0.1, 0.086, 0.64);
        block(0xa9a59b, px, py, 0.79, 0.21, height + 0.07, 0.83);
        sign({ ...panel, blade: true }, px, py, 0.79, 0.79, height, closed ? 0.24 : 1.09);
      }
      if (store) {
        const end = colors.length,
          initial = colors.slice(start, end);
        let dimmed = false;
        store.dimSign = (dim) => {
          if (dimmed === dim) return;
          dimmed = dim;
          const attr = signGeo.getAttribute('color');
          for (let k = 0; k < initial.length; k++) attr.array[start + k] = initial[k] * (dim ? 0.2 : 1);
          attr.needsUpdate = true;
        };
      }
      if (closed) {
        put(box, shutter, 0xb4a899, c, 1.31, 0.03, width, 2.68, 0.09);
        continue;
      }
      const light = store
        ? [0xffca73, 0xff9c53, 0xffdc91, 0x99dbff, 0xffd894, 0xff9447, 0xffae69, 0xffdb91][store.i]
        : [0xffd795, 0xffb561, 0xbfe3ff, 0xff9952, 0xffcc8e][Math.floor(rand(79 + j) * 5)];
      const tone = new THREE.Color(light).multiplyScalar(store ? 0.4 : 0.14 + 0.26 * rand(57 + j));
      const wood = [0x6c4935, 0xa37754, 0x55362b, 0x674039][Math.floor(rand(14 + j) * 4)];
      const span = Math.ceil(width / (store ? 0.96 : 1.23)),
        gap = width / span;
      const slats = rand(53 + j) < 0.5;
      if (slats) for (let l = 0; l < 9; l++) block(wood, c - gap / 2, 0.16 + l * 0.095, 0.17, width - gap, 0.084, 0.05);
      if (store) {
        // 쇼윈도에 업종별 메뉴와 네온, 입구에는 개점 표지
        const items = menus[store.i];
        const neon = [
          ['#17151e', '#ff8646', '#f53925'],
          ['#0f1722', '#7bfaff', '#00aebf'],
        ];
        items.forEach((name, m) => {
          const px = c + offset + (store.i % 2 ? 1 : -1) * (m - 1) * gap * 2.2;
          const led = m === 0;
          const pal = led ? neon[store.i % 2] : store.i % 3 === 2 ? palettes[2] : palettes[3];
          const w = gap * (led ? 1.66 : 0.81),
            h = led ? 0.39 : 0.32;
          const py = led ? 1.83 : 1.45;
          block(dark, px, py, 0.176, w + 0.025, h + 0.026, 0.032);
          sign({ menu: true, name, pal, style: led ? 0 : 2 }, px, py, 0.195, w, h, led ? 2.22 : 0.61);
        });
        const door = c + (width - gap) / 2;
        sign({ menu: true, name: '출입구', pal: palettes[2], style: 1 }, door, 1.62, 0.135, 0.52, 0.22, 0.7);
        if (store.kind === '이자카야' || store.kind === '전집') {
          for (let k = 0; k < span - 1; k++) {
            const px = c - width / 2 + (k + 0.5) * gap;
            block(store.i === 5 ? 0x462025 : 0xb78e59, px, 2.32, 0.157, gap - 0.045, 0.5, 0.046);
            block(0xe1d3ba, px, 2.11, 0.186, gap - 0.045, 0.028, 0.025);
          }
        }
      }
      glow(tone, c, 1.31, -2.15, width, 2.7, 0.09);
      block(wood, c, 0.02, -1.08, width, 0.12, 2.24);
      glow(tone.clone().multiplyScalar(0.55), c, 2.65, -1.03, width, 0.12, 2.2);
      for (const side of [-1, 1]) block(wood, c + (side * width) / 2, 1.31, -1.05, 0.15, 2.7, 2.24);
      for (let k = 0; k < span; k++) {
        const px = c - width / 2 + (k + 0.5) * gap;
        const decor = rand(k + 483);
        if (decor < 0.36) {
          // 세로 루버, 환기 후드 또는 반투명 블라인드
          const vertical = rand(164) < 0.5;
          for (let f = 0; f < 12; f++) {
            const u = (f - 5.5) / 12;
            if (vertical) block(wood, px + gap * u, 1.66, -1.67, 0.042, 1.52, 0.093);
            else block(stone, px, 1.65 + u * 1.46, -0.26, gap, 0.096, 0.045);
          }
        } else if (decor < 0.62) {
          for (let q = -1; q <= 1; q++) {
            const p = px + q * gap * 0.28;
            glow(0xffebbf, p, 1.68, -1.99, gap * 0.24, 0.78, 0.05);
            for (let z = 0; z < 5; z++) block(z ? dark : 0xba321c, p, 1.94 - z * 0.11, -1.94, 0.11, 0.05, 0.04);
          }
        } else {
          for (let t = 0; t < 3; t++) {
            block(wood, px, 0.91 + t * 0.45, -1.84, gap, 0.055, 0.39);
            for (let m = 0; m < 7; m++) {
              const p = px + gap * (m / 7 - 0.43),
                y = 0.95 + t * 0.45;
              const col = [0x1d3930, 0x793318, 0xbe9761, 0x433126][(m + k + t) % 4];
              tube(col, p, y + 0.11, -1.79, 0.099, 0.22);
              tube(col, p, y + 0.24, -1.79, 0.049, 0.09);
              tube(0xebd7ab, p, y + 0.105, -1.79, 0.102, 0.085);
            }
          }
        }
        if ((k + id) % 2 === 0) {
          tube(dark, px, 2.45, -0.81, 0.019, 0.39);
          tube(frame, px, 2.24, -0.81, 0.32, 0.15);
          put(orb, lit, new THREE.Color(light).multiplyScalar(2.8), px, 2.15, -0.81, 0.22, 0.16, 0.22);
        }
        block(frame, px - gap * 0.5, 1.31, 0.09, 0.064, 2.68, 0.13);
        if (k === span - 1) {
          block(metal, px + 0.32, 1.19, 0.19, 0.042, 0.62, 0.058);
          block(metal, px + 0.32, 1.43, 0.13, 0.042, 0.044, 0.14);
        } else {
          block(wood, px, 0.48, -1.16, gap, 0.89, 0.35);
          block(0xb4865b, px, 0.96, -1.08, gap, 0.075, 0.66);
          tube(frame, px, 0.38, -0.62, 0.08, 0.74);
          tube(wood, px, 0.75, -0.62, 0.36, 0.12);
          block(frame, px, 0.27, 0.055, gap, 0.46, 0.08);
          if (rand(k + 51) > 0.53) block(stone, px, 1.15, 0.148, gap, 0.055, 0.02);
        }
      }
      block(frame, c + width / 2, 1.3, 0.09, 0.072, 2.65, 0.14);
      for (const y of [0.06, 2.19, 2.6]) block(frame, c, y, 0.09, width, 0.093, 0.14);
      put(box, glass, 0xffffff, c, 1.34, 0.035, width, 2.58, 0.024);
      if (!store && rand(90 + j) > 0.42) {
        const cloth = [0x234643, 0x883532, 0x393737, 0x274465][Math.floor(rand(2) * 4)];
        block(cloth, c, 2.55, 0.48, width, 0.055, 0.95, 0, 0, 0.23);
        block(cloth, c, 2.34, 0.93, width, 0.22, 0.06);
      }
    }
    // 모서리 소품은 경사면에서 건물 중심과 다른 높이를 쓴다.
    const edgeN = n + (-L / 2 + 0.65) * Math.sin(ry);
    origin(x, level(edgeN), n, ry);
    if (rand(7) > 0.24 || store) planter(-L / 2 + 0.65, 0.51, rand(52));
    const rightY = level(n + (L / 2 - 0.59) * Math.sin(ry));
    origin(x, rightY, n, ry);
    if (rand(89) > 0.47) {
      const px = L / 2 - 0.59;
      ac.push({ x: x + px * Math.cos(ry), n: n + px * Math.sin(ry), nx: Math.sin(ry), nz: Math.cos(ry), y: rightY + 0.4, ry });
      block(metal, px, 0.04, 0.26, 0.88, 0.08, 0.5);
    } else {
      for (let j = 0; j < 2; j++) {
        const p = L / 2 - 0.42 - j * 0.41;
        tube(metal, p, 0.41, 0.41, 0.35, 0.78);
        put(orb, solid, metal, p, 0.8, 0.41, 0.35, 0.21, 0.35);
        tube(dark, p, 0.93, 0.41, 0.14, 0.1);
        tube(0xce5940, p, 0.65, 0.41, 0.36, 0.064);
      }
    }
    if (!store && rand(9) < 0.64) {
      const p = -L / 2 + 1.87;
      origin(x, level(n + p * Math.sin(ry)), n, ry);
      block(0x392016, p, 0.75, 0.9, 0.74, 1.5, 0.11);
      sign({ name: '메 뉴', pal: palettes[1], style: 1 }, p, 1.31, 0.97, 0.67, 0.27);
      for (let j = 0; j < 3; j++) {
        put(orb, solid, 0xf8eace, p, 0.99 - j * 0.34, 0.96, 0.55, 0.28, 0.05);
        put(orb, solid, j === 1 ? 0xcb6325 : 0xae4120, p, 0.99 - j * 0.34, 0.99, 0.43, 0.21, 0.035);
      }
    }
  }
  for (const [key, arr, size] of [
    ['position', pos, 3],
    ['uv', uv, 2],
    ['color', colors, 3],
  ])
    signGeo.setAttribute(key, new THREE.Float32BufferAttribute(arr, size));
  signGeo.computeVertexNormals();
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  scene.add(new THREE.Mesh(signGeo, new THREE.MeshBasicMaterial({ map, vertexColors: true })));
  // 배수구, 반사띠 볼라드와 주차 금지 콘
  for (let n = -207; n < 215; n += 7) {
    for (const side of [-1, 1]) {
      if (junctions.some((j) => Math.abs(n - j) < 4)) continue;
      origin(axis(n) + side * 2.72, level(n), n, angle);
      block(0x242224, 0, 0.008, 0, 0.27, 0.02, 0.72);
      for (let j = -6; j <= 6; j++) block(metal, 0, 0.022, j * 0.052, 0.25, 0.015, 0.017);
      if (street.row.some((b) => b.store && Math.abs(n - b.store.n) < 6)) continue;
      const r = hash(n, side);
      if (r < 0.27) {
        block(dark, side * 0.42, 0.03, 0, 0.42, 0.06, 0.42);
        put(cone, solid, 0xff4718, side * 0.42, 0.38, 0, 1, 1, 1);
        put(stripe, solid, 0xeeeeef, side * 0.42, 0.455, 0, 1, 1, 1);
      } else if (r < 0.49) {
        tube(dark, side * 0.37, 0.42, 0, 0.14, 0.84);
        for (let y of [0.61, 0.73]) tube(0xffb519, side * 0.37, y, 0, 0.15, 0.067);
      }
    }
  }
  for (const { geo, mat, items } of batches.values()) {
    const m = new THREE.InstancedMesh(geo, mat, items.length);
    items.forEach(([matrix, col], i) => {
      m.setMatrixAt(i, matrix);
      m.setColorAt(i, col);
    });
    m.receiveShadow = mat === solid;
    scene.add(m);
  }
}
