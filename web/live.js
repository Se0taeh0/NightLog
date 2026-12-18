// 나이트로그 실시간 판정 — 이 기기 카메라·마이크로 판정하고 숫자만 해시 체인에 남긴다(영상·소리 전송 0바이트)
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const clock = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const vid = $('#vid'), ov = $('#ov'), octx = ov.getContext('2d');
const DET_W = 640; // 판정 해상도: 두 줄 둘레만 잘라 긴 변 640px로 모델에 넣는다(320px이던 COCO-SSD는 의자가 많으면 놓쳤다)
// 인식 모델: 브라우저용 YOLOv8(onnxruntime-web, Web Worker). 기본 s, WebGPU 없는 폰은 n. ?model=n|s|coco 로 고정 가능
const QM = new URLSearchParams(location.search).get('model');
const YMODEL = QM === 'n' || QM === 's' ? QM : (navigator.gpu ? 's' : 'n');
const USE_COCO = QM === 'coco' || QM === 'lite_mobilenet_v2' || QM === 'mobilenet_v2';
const det = document.createElement('canvas'), dctx = det.getContext('2d', { willReadFrequently: true });
const tiny = document.createElement('canvas'); tiny.width = 17; tiny.height = 16; const tctx = tiny.getContext('2d', { willReadFrequently: true });
const KIND = { chair: 'chair', 'dining table': 'table', bench: 'bench' }; // 사람(person)은 인식 대상에서 뺀다
const NAME = { chair: '의자', table: '테이블', bench: '벤치' };

let model = null, stream = null, base = null, items = [], res = [], blind = null, music = false, lastDb = null, lastFlat = null;
const N = () => +$('#nSel').value;
const step = NL.tracker(N), stepMic = NL.tracker(N); // 소리는 카메라 없이도 판정되게 따로 센다

// ---------- 줄: 끝점=기울기, 가운데=평행 이동. 한 번 그으면 이 기기에 기억(재세팅 없음) ----------
const DEMO = new URLSearchParams(location.search).has('demo'), LKEY = DEMO ? 'nl-lines-demo' : 'nl-lines'; // 시연 줄은 실제 카메라 줄을 덮어쓰지 않게 따로
const saved = JSON.parse(localStorage.getItem(LKEY) || 'null');
const lines = saved || (DEMO ? { zone: [[0.42, 0.74], [0.8, 0.74]], walk: [[0.42, 0.86], [0.8, 0.86]] }  // pocha1 의자 접지점 바로 아래
  : { zone: [[0.05, 0.55], [0.95, 0.55]], walk: [[0.05, 0.8], [0.95, 0.8]] });
const saveLines = () => localStorage.setItem(LKEY, JSON.stringify(lines));
const evPt = ev => { const r = ov.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
const distSeg = (p, [a, b], r) => { const ax = a[0] * r.width, ay = a[1] * r.height, bx = b[0] * r.width, by = b[1] * r.height, px = p[0] * r.width, py = p[1] * r.height;
  const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1))); return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)); };
let dragLn = null, drag = -1, dragLast = null;
ov.addEventListener('pointerdown', ev => { const p = evPt(ev), r = ov.getBoundingClientRect(), hit = ev.pointerType === 'touch' ? 32 : 24; dragLn = null; // 손가락은 더 넓게
  for (const ln of [lines.zone, lines.walk]) { const i = ln.findIndex(([x, y]) => Math.hypot((x - p[0]) * r.width, (y - p[1]) * r.height) < hit); if (i >= 0) { dragLn = ln; drag = i; break; } }
  if (!dragLn) for (const ln of [lines.zone, lines.walk]) if (distSeg(p, ln, r) < hit) { dragLn = ln; drag = 2; break; }
  if (dragLn) { dragLast = p; ov.setPointerCapture(ev.pointerId); ev.preventDefault(); } });
ov.addEventListener('pointermove', ev => { if (!dragLn) return; const p = evPt(ev), cl = v => Math.max(0, Math.min(1, v));
  if (drag === 2) { const dx = p[0] - dragLast[0], dy = p[1] - dragLast[1]; dragLn.forEach(q => { q[0] = cl(q[0] + dx); q[1] = cl(q[1] + dy); }); dragLast = p; }
  else dragLn[drag] = [cl(p[0]), cl(p[1])]; });
ov.addEventListener('pointerup', () => { if (dragLn) saveLines(); dragLn = null; drag = -1; });

// ---------- 카메라 + 모델 ----------
// 모델 로더: YOLOv8은 워커에서(화면 스레드 버벅임 없음), ?model=coco면 예전 COCO-SSD
const addScript = src => new Promise((ok, no) => { const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = no; document.head.appendChild(t); });
async function loadModel() {
  if (USE_COCO) {
    await addScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
    await addScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
    const m = await cocoSsd.load({ base: QM === 'lite_mobilenet_v2' ? QM : 'mobilenet_v2' });
    window.NL_BACKEND = 'COCO-SSD ' + tf.getBackend();
    return { detect: c => m.detect(c, 20, 0.3) };
  }
  const w = new Worker('yolo-worker.js?v=y1'); let seq = 0; const wait = new Map();
  w.onmessage = e => { const f = wait.get(e.data.id ?? 'load'); if (f) { wait.delete(e.data.id ?? 'load'); f(e.data); } };
  const call = (msg, id) => new Promise(r => { wait.set(id, r); w.postMessage({ ...msg, id }); });
  const L = await new Promise(r => { wait.set('load', r); w.postMessage({ type: 'load', url: `models/yolov8${YMODEL}_640_fp16.onnx?v=y1`, size: 640, ep: new URLSearchParams(location.search).get('ep') }); });
  if (L.type === 'error') throw new Error('모델을 불러오지 못했어요: ' + L.error);
  window.NL_BACKEND = `YOLOv8${YMODEL} · ${L.backend}`;
  return { detect: async c => { const id = ++seq; const r = await call({ type: 'detect', img: c.getContext('2d').getImageData(0, 0, c.width, c.height), minScore: 0.3 }, id);
    if (r.type === 'error') throw new Error(r.error); window.NL_MS = r.ms; return r.preds; } };
}
let netBase = 0;
$('#camBtn').onclick = async () => {
  try {
    if (DEMO) { // 시연: 카메라 대신 포차 밤 영상을 끝없는 카메라처럼 넣는다
      vid.src = 'media/pocha1.mp4?v=fb1'; vid.loop = true; await vid.play();
      stream = { getVideoTracks: () => [{ readyState: 'live' }] };
    } else {
      $('#net').textContent = '카메라 권한을 요청합니다…';
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
      vid.srcObject = stream; await vid.play();
    }
    $('#net').textContent = USE_COCO ? '인식 모델(COCO-SSD)을 받는 중… (한 번만)' : `인식 모델(YOLOv8${YMODEL}, ${YMODEL === 's' ? '22' : '6'}MB)을 받는 중… (한 번만, 이후 캐시)`;
    model = model || await loadModel();
    netBase = performance.getEntriesByType('resource').length;
    $('#camBtn').disabled = true; $('#micBtn').disabled = false; $('#baseBtn').disabled = false;
    $('#verdict').textContent = '📌 설치 기준 화면을 등록하면 가림·화각 변경도 감시합니다';
    detectLoop();
    if (DEMO) setTimeout(() => $('#baseBtn').onclick(), 1500);
  } catch (e) { $('#net').textContent = '카메라를 켤 수 없어요: ' + e.message + ' (https 주소와 카메라 권한이 필요합니다)'; }
};
// 휴대폰에서 화면이 꺼지거나 앱을 내리면 판정이 멈춘다 → 그 시간을 기록 공백으로 그대로 남긴다
let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (!stream) return;
  if (document.hidden) hiddenAt = new Date();
  else if (hiddenAt) { append('gap', `기기 화면 꺼짐·앱 전환 ${clock(hiddenAt)}~${clock()} · 기록 공백 ${Math.round((Date.now() - hiddenAt) / 1000)}초`); hiddenAt = null; }
});

// ---------- 시연 모드(?demo=1): 카메라 없이 URL만으로 체험 ----------
let cover = false, cleared = false;
if (DEMO) {
  document.body.classList.add('demo');
  $('#coverBtn').onclick = () => { cover = !cover; $('#vbox').classList.toggle('covered', cover); $('#coverBtn').textContent = cover ? '✋ 손 떼기' : '✋ 카메라 가려 보기'; };
  $('#clearBtn').onclick = () => { cleared = !cleared; $('#vbox').classList.toggle('cleared', cleared); $('#clearBtn').textContent = cleared ? '🪑 다시 펼치기' : '🧹 철수 흉내'; };
  addEventListener('load', () => $('#camBtn').onclick());
}

function snapGray() { // 17x16 밝기 배열 → dHash·평균·분산
  tctx.drawImage(vid, 0, 0, 17, 16); if (cover) tctx.fillRect(0, 0, 17, 16); // 시연의 '가려 보기' = 렌즈를 손으로 덮은 화면
  const d = tctx.getImageData(0, 0, 17, 16).data, g = new Array(272);
  for (let i = 0; i < 272; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return { ...NL.stats(g), hash: NL.dhash(g) };
}
$('#baseBtn').onclick = () => { base = snapGray(); append('base', `설치 기준 화면 등록 · dHash ${NL.hex(base.hash).slice(0, 16)}…`); $('#baseBtn').textContent = '📌 기준 화면 다시 등록'; };

// 판정 영역 [x, y, w, h] (0~1): 두 줄을 감싸고 위(가게 쪽)로 0.4, 아래로 0.05
function roi() {
  const p = [...lines.zone, ...lines.walk], xs = p.map(q => q[0]), ys = p.map(q => q[1]), cl = v => Math.max(0, Math.min(1, v));
  const x0 = cl(Math.min(...xs) - 0.05), x1 = cl(Math.max(...xs) + 0.05), y0 = cl(Math.min(...ys) - 0.4), y1 = cl(Math.max(...ys) + 0.05);
  return [x0, y0, Math.max(0.05, x1 - x0), Math.max(0.05, y1 - y0)];
}
async function detectLoop() {
  if (!stream) return;
  if (vid.readyState >= 2 && !document.hidden) {
    // 두 줄 둘레(가게 쪽으로 넉넉히)만 잘라 모델에 넣는다: 넓은 화면에선 의자가 너무 작아 COCO-SSD(내부 300px)가 놓친다
    // shortcut: 잘라낸 한 장만 본다, 구역이 넓어 놓치면 타일 여러 장 + NMS로
    const R = roi(), vw = vid.videoWidth, vh = vid.videoHeight;
    { const cw = R[2] * vw, ch = R[3] * vh, k = Math.min(1, DET_W / Math.max(cw, ch)); det.width = Math.max(1, Math.round(cw * k)); det.height = Math.max(1, Math.round(ch * k)); }
    dctx.drawImage(vid, R[0] * vw, R[1] * vh, R[2] * vw, R[3] * vh, 0, 0, det.width, det.height);
    if (cover) dctx.fillRect(0, 0, det.width, det.height);
    const preds = await model.detect(det);
    // 시연의 '철수 흉내' = 인식 결과를 비움(영상 속 의자는 그대로라서)
    items = cleared ? [] : preds.filter(p => KIND[p.class]).map(p => { const [x, y, w, h] = p.bbox, X = v => R[0] + v / det.width * R[2], Y = v => R[1] + v / det.height * R[3];
      return { c: KIND[p.class], s: p.score, b: [X(x), Y(y), X(x + w), Y(y + h)] }; });
    const cur = snapGray(), live = stream.getVideoTracks()[0]?.readyState === 'live';
    blind = !live && base ? '카메라 꺼짐' : NL.blindReason(cur, base);
    $('#kDiff').textContent = base ? Math.round(NL.hamming(cur.hash, base.hash) * 100) + '%' : '—';
    res = NL.judgeItems(items, lines.zone, lines.walk);
    const bad = res.filter(o => o.v !== 'ok'), kind = bad.some(o => o.v === 'block') ? 'block' : bad.length ? 'out' : null;
    for (const e of step(Date.now(), { bad: kind, nBad: bad.length, nItems: items.length, blind, music: false })) onEvent(e);
    showVerdict(bad);
    const extra = performance.getEntriesByType('resource').length - netBase;
    $('#net').textContent = `${window.NL_BACKEND || ''}${window.NL_MS ? ` · 1장 ${Math.round(window.NL_MS)}ms` : ''} · 모델을 받은 뒤 네트워크 요청 ${extra}건 · 영상·소리 업로드 0바이트`;
  }
  setTimeout(detectLoop, 250); // 추론은 워커에서 → 화면은 안 멈춘다. 판정 단위는 초라서 2~4fps면 충분
}

// ---------- 마이크: dB + 스펙트럼 평탄도 (시연용 휴리스틱, 녹음 없음) ----------
let an = null, fbuf, tbuf; const recent = [];
$('#micBtn').onclick = async () => {
  try {
    const ms = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    const ac = new AudioContext(); await ac.resume(); an = ac.createAnalyser(); an.fftSize = 2048; ac.createMediaStreamSource(ms).connect(an);
    fbuf = new Float32Array(an.frequencyBinCount); tbuf = new Float32Array(an.fftSize);
    $('#micBtn').disabled = true; setInterval(listen, 100);
  } catch (e) { $('#music').firstChild.textContent = '마이크를 켤 수 없어요: ' + e.message + ' '; }
};
function listen() {
  an.getFloatTimeDomainData(tbuf); an.getFloatFrequencyData(fbuf);
  lastDb = 10 * Math.log10(tbuf.reduce((a, v) => a + v * v, 0) / tbuf.length + 1e-12);
  const hz = an.context.sampleRate / an.fftSize, lo = Math.round(150 / hz), hi = Math.round(5000 / hz);
  lastFlat = NL.flatness(fbuf.subarray(lo, hi));
  // 최근 3초: 음이 뚜렷+큼 70% 이상, 끊김 15% 이하, 0.1초 출렁임 3dB 이하 → 음악 (말소리는 끊기거나 출렁여서, 박수·잡음은 평탄해서 빠진다)
  recent.push({ db: lastDb, flat: lastFlat }); if (recent.length > 30) recent.shift();
  const j = NL.musicJudge(recent), now = Date.now(); music = j.music;
  musicSince = music ? musicSince ?? now : null;
  for (const e of stepMic(now, { bad: null, nBad: 0, nItems: 0, blind: null, music })) onEvent(e);
  $('#kDb').textContent = lastDb.toFixed(0);
  $('#music').className = 'music' + (music ? ' on' : '');
  $('#music').firstChild.textContent = (music ? `🎵 음악 의심 ${Math.round((now - musicSince) / 1000)}초 (알림 ${N() / 1000}초)` : '음악 감지: 없음')
    + ` · 음 뚜렷 ${Math.round(j.tonalPct * 100)}% · 끊김 ${Math.round(j.dipPct * 100)}% · 출렁임 ${j.jitter.toFixed(1)}dB `;
}
let musicSince = null;

// ---------- 사건 → 알림·체인 ----------
const sec = s => s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
function onEvent(e) {
  const nTxt = sec(N() / 1000);
  if (e.kind === 'open') append('open', `야장 시작 · 보이는 기물 ${e.n}개`);
  if (e.kind === 'out') { append('out', `기물 ${e.n}개가 허가선 밖 · ${nTxt}째`); phone(`${e.n}개 기물이 허가선 밖에 있어요(${nTxt}째). 지금 들이면 '자진 시정'으로 남아요. (구청보다 먼저 사장님께)`); }
  if (e.kind === 'block') { append('block', `보행 확보선 침범 · ${nTxt}째`); phone(`기물이 보행로를 막고 있어요(${nTxt}째). 지금 들이면 '자진 시정'으로 남아요.`); }
  if (e.kind === 'fix') { append('fix', `자진 시정 — ${sec(e.sec)} 만에 안으로`); phone('✅ 모두 구역 안이에요. 자진 시정으로 기록했어요.'); }
  if (e.kind === 'gap') append('gap', `기록 공백 시작 — ${e.why}`);
  if (e.kind === 'gapEnd') append('fix', `기록 재개 · 공백 ${sec(e.sec)} (리포트에 그대로 표시)`);
  if (e.kind === 'closed') { append('closed', `철수 완료 ${clock(new Date(e.at))} · 기물 0`); phone(`철수 ${clock(new Date(e.at))}로 기록하고 서명했어요.`); }
  if (e.kind === 'music') { append('music', `음악 성분 ${nTxt} 지속`); phone(`음악 소리가 ${nTxt}째 이어져요. 볼륨을 줄여 주세요.`); }
  if (e.kind === 'musicEnd') append('fix', `음악 멈춤 · ${sec(e.sec)} 지속`);
}
function phone(msg) { $('#phoneMsg').innerHTML = `🔔 <b>나이트로그</b> <small>${clock()}</small><br>${msg}`; navigator.vibrate?.(200); }
function toast(kind, msg) { const d = document.createElement('div'); d.className = 'toast ' + kind; d.textContent = `🔔 ${clock()} ${msg}`; d.onclick = () => d.remove(); $('#toasts').prepend(d); setTimeout(() => d.remove(), 6000); }
function showVerdict(bad) {
  const V = $('#verdict'); $('#kItems').textContent = items.length;
  if (!base) return;
  if (blind) { V.className = 'verdict warn'; V.textContent = `기록 공백 · ${blind}`; }
  else if (!items.length) { V.className = 'verdict'; V.textContent = '기물 없음 (철수 상태)'; }
  else if (!bad.length) { V.className = 'verdict'; V.textContent = `모두 허가 구역 안 · 기물 ${items.length}개`; }
  else if (bad.some(o => o.v === 'block')) { V.className = 'verdict warn'; V.textContent = `보행 확보 구역 침범 ${bad.filter(o => o.v === 'block').length}개`; }
  else { V.className = 'verdict bad'; V.textContent = `허가선 밖 ${bad.length}개`; }
}

// ---------- 해시 체인: 숫자 기록만, 사장님 폰이 줄마다 사본을 받아 둔다 ----------
const KL = { base: '설치', open: '시작', out: '구역 이탈', block: '보행로 막힘', fix: '정상', gap: '기록 공백', closed: '철수', music: '음악' };
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const chain = [], phoneCopy = []; let tail = Promise.resolve();
function append(kind, note) {
  toast({ music: 'block', base: 'fix', open: 'fix' }[kind] || kind, note);
  // 순서대로 서명되도록 직렬화(해시가 비동기라 동시에 두 건이 들어오면 섞일 수 있다)
  tail = tail.then(async () => { const r = { t: clock(), kind, note }, prev = chain.at(-1)?.h || '0'.repeat(64);
    const h = await sha(prev + JSON.stringify(r)); chain.push({ r, h }); phoneCopy.push(h); drawChain(); });
}
function drawChain(bad = -1) {
  $('#chain').innerHTML = chain.slice().reverse().map((c, ri) => { const i = chain.length - 1 - ri;
    return `<li class="${bad >= 0 && i >= bad ? 'bad' : ''}">${c.r.t} ${KL[c.r.kind]} · ${c.r.note} · ${c.h.slice(0, 10)}…${bad === i ? ' ← 여기서 어긋남' : ''}</li>`; }).join('')
    + (phoneCopy.length ? `<li>사장님 폰에 줄마다 받아 둔 사본: 마지막 ${phoneCopy.at(-1).slice(0, 10)}…</li>` : '');
}
function tamperRec() {
  const j = chain.findIndex(c => ['out', 'block', 'gap', 'music'].includes(c.r.kind)), i = j >= 0 ? j : chain.length - 1; // 불리한 기록을 우선 고친다
  if (i < 0) { toast('gap', '아직 기록이 없어요. 카메라를 켜고 의자를 선 밖으로 옮겨 보세요.'); return null; }
  chain[i].r = { ...chain[i].r, kind: 'fix', note: '(서버에서 몰래 수정) 이상 없음' }; return i;
}
$('#tamper').onclick = () => { const i = tamperRec(); if (i == null) return; drawChain(); toast('block', `${chain[i].r.t} 줄을 '정상'으로 몰래 바꿨습니다. [검증]을 눌러 보세요.`); };
$('#tamperAll').onclick = async () => { const i = tamperRec(); if (i == null) return;
  let prev = '0'.repeat(64); for (const c of chain) { c.h = await sha(prev + JSON.stringify(c.r)); prev = c.h; }
  drawChain(); toast('block', `${chain[i].r.t} 줄을 고치고 해시까지 전부 다시 계산했습니다. 서버 체인만 보면 멀쩡해요. [검증]을 눌러 보세요.`); };
$('#verify').onclick = async () => {
  let prev = '0'.repeat(64), bad = -1;
  for (let i = 0; i < chain.length; i++) { const h = await sha(prev + JSON.stringify(chain[i].r)); if (bad < 0 && h !== chain[i].h) bad = i; prev = h; }
  if (bad >= 0) { drawChain(bad); return toast('out', `변조 적발 — ${chain[bad].r.t} 줄부터 해시가 어긋나요`); }
  const pb = chain.findIndex((c, i) => c.h !== phoneCopy[i]); drawChain(pb);
  toast(pb < 0 ? 'fix' : 'out', pb < 0 ? '검증 통과 — 서버 기록과 사장님 폰 사본이 같아요' : `변조 적발 — 서버 체인은 맞지만 사장님 폰 사본과 ${chain[pb].r.t} 줄부터 달라요`);
};

// ---------- 그리기 ----------
function draw() {
  const r = ov.getBoundingClientRect(), d = devicePixelRatio || 1;
  if (ov.width !== Math.round(r.width * d) || ov.height !== Math.round(r.height * d)) { ov.width = Math.round(r.width * d); ov.height = Math.round(r.height * d); }
  const W = ov.width, H = ov.height; octx.clearRect(0, 0, W, H);
  const line = (ln, col, label, dash) => { const [[x1, y1], [x2, y2]] = ln;
    octx.save(); octx.lineCap = 'round'; octx.lineWidth = 9 * d; octx.strokeStyle = '#000a'; octx.beginPath(); octx.moveTo(x1 * W, y1 * H); octx.lineTo(x2 * W, y2 * H); octx.stroke();
    octx.lineWidth = 5 * d; octx.strokeStyle = col; octx.setLineDash(dash.map(v => v * d)); octx.beginPath(); octx.moveTo(x1 * W, y1 * H); octx.lineTo(x2 * W, y2 * H); octx.stroke(); octx.restore();
    ln.forEach(([x, y]) => { octx.beginPath(); octx.arc(x * W, y * H, 9 * d, 0, 7); octx.fillStyle = col; octx.fill(); octx.lineWidth = 2 * d; octx.strokeStyle = '#000'; octx.stroke(); });
    octx.font = `bold ${13 * d}px sans-serif`; octx.fillStyle = col; octx.fillText(label, Math.min(x1, x2) * W + 14 * d, Math.min(y1, y2) * H - 10 * d); };
  if (model) { const R = roi(); octx.save(); octx.setLineDash([4 * d, 6 * d]); octx.lineWidth = 1.5 * d; octx.strokeStyle = '#ffffff88'; octx.strokeRect(R[0] * W, R[1] * H, R[2] * W, R[3] * H);
    octx.font = `${11 * d}px sans-serif`; octx.fillStyle = '#ffffffaa'; octx.fillText('판정 영역 — 이 안만 모델에 들어감', R[0] * W + 6 * d, R[1] * H + 14 * d); octx.restore(); }
  line(lines.walk, '#ff4d4f', '보행 확보선 (넘으면 통행 방해)', [14, 8]); line(lines.zone, '#3ddc84', '허가선', []);
  const col = { ok: '#3ddc84', out: '#ff4d4f', block: '#ff9f1c' };
  res.forEach((o, i) => { octx.lineWidth = 3 * d; octx.strokeStyle = col[o.v]; octx.strokeRect(o.b[0] * W, o.b[1] * H, (o.b[2] - o.b[0]) * W, (o.b[3] - o.b[1]) * H);
    octx.fillStyle = col[o.v]; octx.beginPath(); octx.arc(o.p[0] * W, o.p[1] * H, 6 * d, 0, 7); octx.fill();
    octx.font = `${13 * d}px sans-serif`; octx.fillText(`${i + 1}번 ${NAME[o.c]}`, o.b[0] * W + 3 * d, o.b[1] * H + 15 * d); });
  if (blind) { octx.fillStyle = '#000a'; octx.fillRect(0, 0, W, H); octx.fillStyle = '#ffb648'; octx.font = `bold ${22 * d}px sans-serif`; octx.fillText('기록 공백 · ' + blind, 20 * d, 40 * d); }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
