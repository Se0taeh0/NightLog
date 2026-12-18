// 관제 3D → CCTV 실영상 전환 후 브라우저 YOLOv8(yolo-worker.js)로 영상 속 테이블·의자를 판정한다.
// 영상: media/cctv02.mp4 = AI 생성 시뮬레이션 영상(실제 장소·인물 아님). 사람은 검출 후 버리고 저장·전송하지 않는다.
// 허가선은 '설치 때 한 번 지정'하는 값: 왼쪽은 바닥의 노란 점선, 오른쪽은 시연용 가정선(영상 좌표 0~1).
import { $ } from './ui.js';

const W = 1280, H = 720;
const px = ([x, y]) => [x / W, y / H];
// CCTV별 설정: 영상(AI 생성 시뮬레이션) · 허가선(설치 때 한 번 지정) · 담당 가게 · 영상 첫 시각(21시 기준 초)
const CONF = {
  2: { video: 'media/cctv02.mp4?v=vj2143', store: 'B포차', t0: 43 * 60, split: 0.55,
    sides: [
      { key: 'L', name: '왼쪽 야장', line: [[747 / W, 156 / H], [150 / W, 750 / H]], store: [0, 1], basis: '바닥 노란 점선',
        cap: [[747 / W, 156 / H], [650 / W, 114 / H]], // cap = 판정 범위 끝(이보다 먼 기물은 판정 제외)
        poly: [[150 / W, 750 / H], [747 / W, 156 / H], [650 / W, 114 / H], [650 / W, 0], [0, 0], [0, 750 / H]],
        edges: [[0, 1], [1, 2], [2, 3]] },
      { key: 'R', name: '오른쪽 야장', line: [[930 / W, 0], [1239 / W, 1]], store: [1, 0.5], basis: '판정선' },
    ],
    tiles: [[0, 0.18, 0.56, 0.82], [0.44, 0.18, 0.56, 0.82]] },
  1: { video: 'media/cctv01.mp4?v=vj1', store: 'A호프', t0: 44 * 60, split: 0.5,
    sides: [
      { key: 'L', name: '왼쪽 야장', line: [px([700, 125]), px([286, 720])], store: [0, 0.5], basis: '바닥 흰 점선', cap: [px([0, 125]), px([640, 125])] },
      { key: 'R', name: '오른쪽 야장', line: [px([805, 125]), px([1030, 720])], store: [1, 0.5], basis: '바닥 흰 점선', cap: [px([640, 125]), px([1280, 125])] },
    ],
    tiles: [[0, 0.15, 0.56, 0.85], [0.44, 0.15, 0.56, 0.85], [380 / W, 110 / H, 330 / W, 200 / H, 0.22], [700 / W, 110 / H, 330 / W, 200 / H, 0.22]] },
  4: { video: 'media/cctv04.mp4?v=vj1', store: 'D호프', t0: 44 * 60, split: 2,
    sides: [
      { key: 'L', name: '왼쪽 야장', line: [px([862, 165]), px([186, 720])], store: [0, 0.5], basis: '바닥 흰 점선', cap: [px([0, 160]), px([1280, 160])] },
    ],
    tiles: [[0, 0.2, 0.5, 0.8], [0.3, 0.2, 0.5, 0.8], [500 / W, 130 / H, 360 / W, 210 / H, 0.22], [300 / W, 230 / H, 400 / W, 230 / H, 0.25]] },
};
export const VIDEO_CAMS = new Set(Object.keys(CONF).map(Number));
let C = CONF[2], CAM = 2, SIDES = C.sides, TILES = C.tiles;
const HOLD = 3000; // 허가선 밖이 3초 이어지면 사장님 알림(시연 배속)
const side = (p, [a, b]) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
const iou = (a, b) => {
  const x = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), y = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  return x * y / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - x * y + 1e-9);
};
const inside = ([x, y], poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[i], [p, q] = poly[j];
    if ((b > y) !== (q > y) && x < (p - a) * (y - b) / (q - b) + a) c = !c;
  }
  return c;
};
const clock = v => { const s = C.t0 + Math.floor(v.currentTime); return `21:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

let shownAt = 0, zoneAt = 0; // 영상 첫 프레임이 보인 시각(performance.now), 0 = 아직
const ZONE_DELAY = 500, BOX_DELAY = 1300;
const ba = () => zoneAt ? Math.min(1, Math.max(0, (performance.now() - zoneAt - BOX_DELAY) / 400)) : 0;
let loops = 0, lastCT = 0, looping = false, root, vid, cv, ctx, hud, worker, loading, running = false, items = [], history = [], badSince = null, alerted = false, seq = 0;
const wait = new Map();

function build() {
  root = document.createElement('div');
  root.id = 'vj';
  root.innerHTML = `<video muted playsinline loop preload="auto"></video><canvas></canvas>
    <div id="vjDim"></div><div id="vjPhone" aria-live="polite" role="button" tabindex="0" aria-label="사장님 폰 크게 보기"><iframe class="ph-app-frame" title="사장님 앱" loading="lazy"></iframe><div class="ph-notch"></div><div class="ph-time"></div><div class="ph-date">12월 18일 금요일 · <span class="ph-store">B포차</span> 사장님 폰</div>
      <div class="ph-card"><div class="ph-app">🌙 나이트로그 · 지금</div><b>보행자 통행을 위해 테이블·의자를 조금만 안으로 옮겨 주세요</b><p><span class="ph-cam">CCTV-02</span> · 허가선 밖 기물 <span class="ph-n"></span>개 · 선 안으로 정리해 주시면 '자진 시정'으로 기록돼요. 협조 감사합니다 🙏</p><p class="ph-meta">구청에는 업소 이름 없이 건수만 보여요</p></div></div>
    <aside id="vjHud">
      <div class="vjHead"><span class="vjLive"><i></i>LIVE</span><span class="vjCam"></span><button id="vjBack" class="vjX" title="3D 관제로">✕</button></div>
      <h2 class="vjTitle">실영상 판정</h2>
      <div class="vjSrc">AI 생성 시뮬레이션 영상 · 실제 장소·인물 아님</div>
      <div id="vjStatus" class="wait">영상 연결 중</div>
      <div id="vjCount"><span><b class="out">–</b>허가선 밖</span><span><b class="ok">–</b>안</span><span><b>–</b>인식</span></div>
      <div id="vjHold"><i></i></div>
      <div class="vjSec">판정 기록</div>
      <ol id="vjLog"></ol>
      <div class="vjFoot"><span id="vjState">인식 모델 준비 중…</span></div>
      <details class="vjNote"><summary>판정 기준</summary>테이블·의자만 판정(박스 중심) · 사람은 검출 즉시 버림 · 영상은 이 기기 밖으로 나가지 않음 · 초록 점선 = 허가 구역(설치 때 한 번 지정)</details>
    </aside>`;
  $('#board').append(root);
  vid = root.querySelector('video');
  cv = root.querySelector('canvas');
  ctx = cv.getContext('2d');
  hud = id => root.querySelector('#' + id);
}

function loadModel() {
  if (loading) return loading;
  worker = new Worker('yolo-worker.js?v=y1');
  worker.onmessage = e => { const f = wait.get(e.data.id ?? 'load'); if (f) { wait.delete(e.data.id ?? 'load'); f(e.data); } };
  loading = new Promise((ok, no) => {
    wait.set('load', r => r.type === 'error' ? no(new Error(r.error)) : ok(r.backend));
    worker.postMessage({ type: 'load', url: 'models/yolov8s_640_fp16.onnx?v=y1', size: 640, ep: new URLSearchParams(location.search).get('ep') });
  });
  return loading;
}
const call = msg => new Promise(r => { const id = ++seq; wait.set(id, r); worker.postMessage({ ...msg, id }); });

// 영상(cover 배치) 좌표 ↔ 화면 좌표
function fit() {
  // 넓은 화면은 꽉 채우고(cover), 세로 화면은 영상 전체를 위쪽에 둔다(contain)
  const w = root.clientWidth, h = root.clientHeight, narrow = w < 800;
  const s = narrow ? Math.min(w / W, h / H) : Math.max(w / W, h / H);
  return { w, h, s, ox: (w - W * s) / 2, oy: narrow ? 64 : (h - H * s) / 2 };
}

async function detect() {
  const tile = document.createElement('canvas'), tctx = tile.getContext('2d', { willReadFrequently: true });
  const found = [];
  for (const [x, y, w, h, ms = 0.3] of TILES) {
    const sw = w * vid.videoWidth, sh = h * vid.videoHeight, k = Math.min(1, 720 / Math.max(sw, sh));
    tile.width = Math.round(sw * k); tile.height = Math.round(sh * k);
    tctx.drawImage(vid, x * vid.videoWidth, y * vid.videoHeight, sw, sh, 0, 0, tile.width, tile.height);
    const r = await call({ type: 'detect', img: tctx.getImageData(0, 0, tile.width, tile.height), minScore: ms });
    if (r.type === 'error') throw new Error(r.error);
    for (const p of r.preds) {
      const [a, b, c, d] = p.bbox, X = v => x + v / tile.width * w, Y = v => y + v / tile.height * h;
      found.push({ c: p.class === 'dining table' ? 'table' : 'chair', s: p.score, b: [X(a), Y(b), X(a + c), Y(b + d)] });
    }
  }
  found.sort((a, b) => b.s - a.s);
  const keep = [];
  for (const f of found) if (keep.every(k => k.c !== f.c || iou(k.b, f.b) < 0.4)) keep.push(f);
  return keep.map(it => {
    const p = [(it.b[0] + it.b[2]) / 2, (it.b[1] + it.b[3]) / 2]; // 판정 기준점 = 박스 중심
    const sd = p[0] < C.split || SIDES.length < 2 ? SIDES[0] : SIDES[1];
    if (sd.cap && side(p, sd.cap) !== side([0.1, 1], sd.cap)) return { ...it, p, side: sd.key, v: 'excluded' };
    const ok = sd.poly ? inside(p, sd.poly) : side(p, sd.line) === side(sd.store, sd.line);
    return { ...it, p, side: sd.key, v: ok ? 'ok' : 'out' };
  });
}

function setStatus(k, text) { const e = hud('vjStatus'); e.className = k; e.textContent = text; }
// ②→③: 폰을 가운데로 끌어와 확대하고, 알림을 누른 것처럼 사장님 앱(알림·내 가게 영상)을 연다
export function expandPhone(on = true) {
  const p = hud('vjPhone'); if (!p) return;
  // ②가 끝나기 전(알림 전)에 '다음'을 누르면 ③으로 섞이지 않게: 알림이 뜬 뒤에 확대한다.
  if (on && !p.classList.contains('on')) { expandPhone.pending = true; document.body.classList.add('phoneWait'); return; }
  expandPhone.pending = false; document.body.classList.remove('phoneWait');
  const f = p.querySelector('.ph-app-frame');
  if (on && !f.src) f.src = 'owner.html?store=B&embed=1';
  p.classList.toggle('big', on); hud('vjDim').classList.toggle('on', on);
  document.body.classList.toggle('phoneBig', on);
  clearTimeout(expandPhone.t);
  p.classList.remove('app', 'tuck');
  if (on) expandPhone.t = setTimeout(() => { p.classList.add('app'); expandPhone.t = setTimeout(() => p.classList.add('tuck'), 5500); }, 1300);
}
window.NL_expandPhone = expandPhone;
function showPhone(n, delay = 600) {
  const p = hud('vjPhone');
  p.querySelector('.ph-time').textContent = clock(vid).slice(0, 5);
  p.querySelector('.ph-n').textContent = n;
  setTimeout(() => {
    p.classList.add('on');
    if (expandPhone.pending) setTimeout(() => expandPhone(true), 1500);
  }, delay);
}
function log(text, tone = '') {
  const li = document.createElement('li');
  li.className = tone;
  li.innerHTML = `<time>${clock(vid)}</time>${text}`;
  hud('vjLog').prepend(li);
}

async function loop() {
  if (!running) { looping = false; return; }
  looping = true;
  if (vid.readyState >= 2 && zoneAt && performance.now() - zoneAt > BOX_DELAY - 600) {
    try {
      const t0 = performance.now();
      items = await detect();
      const judged = items.filter(o => o.v !== 'excluded');
      const ms = Math.round(performance.now() - t0);
      // 깜빡임을 줄이려고 최근 4회 중앙값으로 센다
      const bad = items.filter(o => o.v === 'out');
      history = [...history.slice(-3), { out: bad.length, L: bad.filter(o => o.side === 'L').length, all: judged.length }];
      const med = k => [...history.map(h => h[k])].sort((a, b) => a - b)[Math.floor(history.length / 2)];
      const out = med('out'), left = med('L');
      hud('vjState').textContent = `YOLOv8s · 브라우저 추론 ${ms}ms · 업로드 0B`;
      hud('vjCount').innerHTML = `<span><b class="out">${out}</b>허가선 밖</span><span><b class="ok">${med('all') - out}</b>안</span><span><b>${med('all')}</b>인식</span>`;
      if (vid.currentTime < lastCT) loops++;
      lastCT = vid.currentTime;
      const now = (loops * vid.duration + vid.currentTime) * 1000; // 영상 시간 기준(탭이 느려도 3초 = 영상 3초)
      if (out > 0) {
        if (ba() < 1) { setTimeout(loop, 120); return; }
        if (badSince == null) { badSince = now; log(`허가선 밖 기물 ${out}개 감지`, 'out'); }
        if (!alerted && now - badSince >= HOLD) { alerted = true; log(`3초 지속 → 사장님께 정리 요청 알림 발송`, 'alert'); showPhone(bad.length); if (new URLSearchParams(location.search).get('phone') === '1') setTimeout(() => expandPhone(true), 1400); }
      }
      const holdP = out > 0 && badSince != null ? Math.min(1, (now - badSince) / HOLD) : 0;
      hud('vjHold').style.setProperty('--p', alerted ? 1 : holdP);
      if (alerted) setStatus('alert', '사장님께 정리 요청 알림 발송');
      else if (out > 0) setStatus('out', `허가선 밖 ${out}개 · ${Math.max(0, Math.ceil((HOLD - (now - (badSince ?? now))) / 1000))}초 뒤 알림`);
      else setStatus('ok', '정상 · 모든 기물이 허가선 안');
      if (out > 0) {} else if (badSince != null && now - badSince > 1500) {
        if (alerted) log('허가선 안으로 정리됨 → 시정 완료 기록', 'ok');
        badSince = null; alerted = false;
      }
    } catch (e) { hud('vjState').textContent = '인식 오류: ' + e.message; }
  }
  setTimeout(loop, 120);
}

function draw() {
  if (!running) return;
  const { w, h, s, ox, oy } = fit(), d = devicePixelRatio || 1;
  Object.assign(vid.style, { left: ox + 'px', top: oy + 'px', width: W * s + 'px', height: H * s + 'px' });
  if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const P = ([x, y]) => [ox + x * W * s, oy + y * H * s];
  const t = performance.now();
  if (!zoneAt && vid.readyState >= 3 && vid.currentTime > 0.15) { zoneAt = t + ZONE_DELAY; root.classList.add('live'); setStatus('wait', '허가 구역 확인 · 판정 시작'); }
  const za = zoneAt ? Math.min(1, Math.max(0, (t - zoneAt) / 500)) : 0;
  const ba = zoneAt ? Math.min(1, Math.max(0, (t - zoneAt - BOX_DELAY) / 400)) : 0;
  ctx.globalAlpha = za;
  ctx.lineWidth = 3;
  for (const sd of SIDES) {
    // 가게 쪽을 옅은 초록으로, 선은 초록 점선
    ctx.setLineDash([14, 8]); ctx.strokeStyle = '#3ddc84'; ctx.fillStyle = '#3ddc841f';
    if (sd.poly) {
      const q = sd.poly.map(P);
      ctx.beginPath(); q.forEach((v, i) => i ? ctx.lineTo(...v) : ctx.moveTo(...v)); ctx.closePath(); ctx.fill();
      for (const [i, j] of sd.edges) { ctx.beginPath(); ctx.moveTo(...q[i]); ctx.lineTo(...q[j]); ctx.stroke(); }
    } else {
      const [a, b] = sd.line.map(P), edge = sd.key === 'L' ? 0 : w;
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(edge, b[1]); ctx.lineTo(edge, a[1]); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#3ddc84';
      }
  ctx.globalAlpha = ba;
  for (const it of items) {
    if (it.v === 'excluded') continue; // 판정 범위 밖(먼 기물)은 표시하지 않음
    const [x0, y0] = P(it.b), [x1, y1] = P([it.b[2], it.b[3]]), col = it.v === 'ok' ? '#3ddc84' : '#ff6468';
    ctx.strokeStyle = col; ctx.lineWidth = it.v === 'ok' ? 1.5 : 2.5;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    const [fx, fy] = P(it.p);
    ctx.beginPath(); ctx.arc(fx, fy, 4, 0, 7); ctx.fillStyle = col; ctx.fill();
    if (false) { ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = col; ctx.fillText(it.c === 'table' ? '테이블 밖' : '의자 밖', x0, y0 - 4); }
  }
  ctx.globalAlpha = 1;
  if (!zoneAt || t < zoneAt) {
    if (!zoneAt) { ctx.font = '14px sans-serif'; ctx.fillStyle = '#9fb0c6'; ctx.textAlign = 'center'; ctx.fillText(`CCTV-0${CAM} 영상 연결 중…`, w / 2, h / 2); ctx.textAlign = 'start'; }
    requestAnimationFrame(draw); return;
  }
  ctx.font = 'bold 15px sans-serif'; ctx.fillStyle = '#fff';
  ctx.fillText(`CCTV-0${CAM} · 2026-12-18 ${clock(vid)}`, Math.max(ox, 0) + 14, Math.min(h, oy + H * s) - 14);
  requestAnimationFrame(draw);
}

export function showVideoJudge(onBack, cam = 2) {
  if (!root) build();
  CAM = CONF[cam] ? cam : 2; C = CONF[CAM]; SIDES = C.sides; TILES = C.tiles;
  if (!vid.src.includes(C.video.split('?')[0])) vid.src = C.video;
  const tag = 'CCTV-0' + CAM;
  root.querySelector('.vjCam').textContent = `${tag} · ${C.store}`;
  setStatus('wait', '영상 연결 중'); hud('vjHold').style.setProperty('--p', 0);
  hud('vjCount').innerHTML = '<span><b class="out">–</b>허가선 밖</span><span><b class="ok">–</b>안</span><span><b>–</b>인식</span>';
  root.querySelector('.ph-store').textContent = C.store;
  root.querySelector('.ph-cam').textContent = tag;
  hud('vjBack').onclick = onBack;
  root.classList.add('on');
  document.body.classList.add('vj');
  vid.currentTime = 0;
  vid.play().catch(() => {});
  zoneAt = 0; root.classList.remove('live');
  items = []; history = []; badSince = null; alerted = false; loops = 0; lastCT = 0;
  hud('vjLog').replaceChildren(); hud('vjPhone').classList.remove('on'); expandPhone(false); expandPhone.pending = false; document.body.classList.remove('phoneWait');
  hud('vjPhone').onclick = () => expandPhone(!hud('vjPhone').classList.contains('big'));
  hud('vjPhone').onkeydown = e => (e.key === 'Enter' || e.key === ' ') && hud('vjPhone').onclick();
  hud('vjDim').onclick = () => expandPhone(false);
  log(`3D 관제 → CCTV-0${CAM} 실영상 전환`);
  if (!running) { running = true; requestAnimationFrame(draw); }
  loadModel().then(b => { window.NL_BACKEND_VJ = b; if (!looping) loop(); }).catch(e => { hud('vjState').textContent = '모델을 불러오지 못했어요: ' + e.message; });
}
export function hideVideoJudge() {
  if (!root) return;
  running = false;
  root.classList.remove('on');
  document.body.classList.remove('vj');
  vid.pause();
}
export function prefetchVideoJudge(cam = 2) { if (!root) build(); if (!vid.src) vid.src = (CONF[cam] || CONF[2]).video; }
