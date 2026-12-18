// 나이트로그 1차 투표용 체험 페이지 — 사당1동 밤 지도 + 이벤트 + 카메라 판정 + 해시 체인
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const hhmm = t => { const m = (18 * 60 + Math.floor(t)) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };

// ---------- 가상 가게 (위치는 실제 사당로30길 위) ----------
const ROAD30 = [[37.477257,126.980648],[37.478353,126.980695],[37.479025,126.980725],[37.47982,126.980761],[37.48059,126.980795],[37.481191,126.980822]];
function lonAt(lat){ for(let i=0;i<ROAD30.length-1;i++){const [a,b]=[ROAD30[i],ROAD30[i+1]]; if(lat>=a[0]&&lat<=b[0]) return a[1]+(b[1]-a[1])*(lat-a[0])/(b[0]-a[0]);} return ROAD30.at(-1)[1]; }
const STORES = 'A호프 B포차 C치킨 D호프 E포차 F이자카야 G포차 H전집'.split(' ').map((name, i) => {
  const lat = 37.4777 + i * 0.00045, side = i % 2 ? 1 : -1;
  return { id: name[0], name, lat, lon: lonAt(lat) + side * 0.00012, side };
});
const S = Object.fromEntries(STORES.map(s => [s.id, s]));

// ---------- 카메라 장면: 골목 점포별 허가 구역은 geo.json에서 읽는다 ----------
// mode: ok(모두 안쪽) / tight(협약 면적대로 그어 일부가 넘음) / walk(보행 확보선이 의자 위) / zero(마감 후)
const ALLEY_CREDIT = '전봇대 고정 CCTV 시뮬레이션 · 사당 먹자골목 (합성 이미지 · YOLOv8l-worldv2 실인식)';
const simCredit = store => `가상 3D 골목 · ${store} (Blender 4.3 · YOLOv8 실시간 추적)`;
const CREDIT = { pocha1: 'Pexels 40806778 (Pexels License)', pocha2: 'Pexels 40806777 (Pexels License)', izakaya: 'Pexels 30422969 · 일본 (Pexels License)', haeundae: 'YouTube 준준이 「해운대 노포횟집 타임랩스」 youtu.be/qsF85SNN0aM · 부산 (출처 표기 인용)',
  sim_pocha_out: simCredit('사당 실내포차'), sim_pocha_fix: simCredit('사당 실내포차'),
  sim_hof_block: simCredit('을지로 노가리 황금생맥'), sim_hof_fix: simCredit('을지로 노가리 황금생맥'),
  sim_iza_out: simCredit('을지로3가 저녁꼬치'), sim_iza_fix: simCredit('을지로3가 저녁꼬치'),
  sim_tent_out: simCredit('전통 천막 한밤포차'), sim_tent_fix: simCredit('전통 천막 한밤포차'),
  sim_late: '가상 3D 골목 · 을지 포장마차 마감 후 (Blender 4.3 · YOLOv8 실인식)',
  alley_pocha_out: ALLEY_CREDIT, alley_pocha_fix: ALLEY_CREDIT, alley_hof_block: ALLEY_CREDIT,
  alley_hof_fix: ALLEY_CREDIT, alley_iza_out: ALLEY_CREDIT, alley_iza_fix: ALLEY_CREDIT,
  alley_tent_out: ALLEY_CREDIT, alley_tent_fix: ALLEY_CREDIT, alley_late: ALLEY_CREDIT };
const XR = { pocha1: [0.45, 0.9], pocha2: [0.4, 0.95] };
const stableItems = (m, v) => { const xr = XR[v] || [0, 1]; return m.registered.filter(r => r.c !== 'person' && r.hits.length >= Math.max(3, m.frames.length * 0.25) && (r.b[0] + r.b[2]) / 2 >= xr[0] && (r.b[0] + r.b[2]) / 2 <= xr[1]); };
function sceneLines(m, mode, v) {
  const it = stableItems(m, v), feet = it.map(r => r.b[3]).sort((x, y) => x - y), tops = it.map(r => r.b[1]);
  const x0 = Math.max(0, Math.min(...it.map(r => r.b[0])) - 0.08), x1 = Math.min(1, Math.max(...it.map(r => r.b[2])) + 0.08);
  const H = y => [[x0, y], [x1, y]], ymax = feet.at(-1), k = Math.max(1, Math.ceil(feet.length * 2 / 3));
  let gi = -1; for (let i = 1; i < feet.length; i++) if (feet[i] - feet[i - 1] > 0.004 && (gi < 0 || Math.abs(i - k) < Math.abs(gi - k))) gi = i;
  const mid = gi > 0 ? (feet[gi - 1] + feet[gi]) / 2 : feet[0] - 0.008;
  if (mode === 'tight') return { zone: H(mid), walk: H(Math.min(.99, ymax + 0.09)) };
  if (mode === 'walk') return { zone: H(Math.min(.99, ymax + 0.03)), walk: H(mid) };
  if (mode === 'zero') return { zone: H(Math.max(0.01, Math.min(...tops) - 0.04)), walk: H(Math.min(.99, ymax + 0.09)) };
  return { zone: H(Math.min(.98, ymax + 0.03)), walk: H(Math.min(.99, ymax + 0.09)) };
}
// ---------- 금요일 밤 시나리오 (분: 18:00 기준) ----------
const EVENTS = [
  { t: 30,  s: '*', k: 'fix',    m: '8곳 야장 시작 · 방범 CCTV 4대 허가선 기준 확인' },
  { t: 223, s: 'B', k: 'out',    m: '의자가 허가선 밖 · 기록 시작', cam: { v: 'alley_pocha_out', mode: 'ok' } },
  { t: 233, s: 'B', k: 'out',    cont: true, push: true, m: '허가선 밖 10분째 → 사장님 폰 알림', pm: '의자가 허가선 밖에 10분째 있어요. 지금 들이면 \'자진 시정\'으로 남아요.' },
  { t: 236, s: 'B', k: 'fix',    m: '자진 시정 — 알림 3분 만에 안으로 (총 13분)', pm: '안으로 들인 것 확인했어요. 자진 시정으로 기록됐어요.', push: true, cam: { v: 'alley_pocha_fix', mode: 'ok' } },
  { t: 270, s: 'D', k: 'block',  m: '보도 2m 보행 확보 구역에 의자 · 통행 방해', cam: { v: 'alley_hof_block', mode: 'ok' } },
  { t: 280, s: 'D', k: 'block',  cont: true, push: true, m: '보행로 막힘 10분째 → 사장님 폰 알림' },
  { t: 283, s: 'D', k: 'fix',    m: '보행로 다시 확보 — 알림 3분 만에 (총 13분)', cam: { v: 'alley_hof_fix', mode: 'ok' } },
  { t: 310, s: 'F', k: 'gap',    m: 'CCTV 화각 가림(화물차 정차) → 기록 공백 시작' },
  { t: 314, s: 'F', k: 'fix',    m: '기록 재개 · 공백 4분은 리포트에 그대로 표시' },
  { t: 322, s: 'F', k: 'out',    m: '테이블·의자 일부가 허가선 밖 (손님 몰림)', cam: { v: 'alley_iza_out', mode: 'ok' } },
  { t: 329, s: 'F', k: 'fix',    m: '자진 시정 — 7분 만에 안으로 (10분 전이라 알림 없이)', cam: { v: 'alley_iza_fix', mode: 'ok' } },
  { t: 350, s: '*', k: 'warn',   m: '마감 10분 전 알림 → 8곳 사장님 폰', pm: '자정 마감 10분 전이에요. 밖 기물 정리를 시작해 주세요.' },
  { t: 368, s: 'B', k: 'closed', m: '철수 완료 00:08 · 구역 안 기물 0', pm: '00:08 철수 완료로 기록됐어요. 오늘 밤 소명 리포트가 준비됐어요.' },
  { t: 372, s: 'A', k: 'closed', m: '철수 완료 00:12' },
  { t: 376, s: 'C', k: 'closed', m: '철수 완료 00:16' },
  { t: 370, s: 'E', k: 'out',    push: true, m: '마감 10분 지나도 테이블이 밖에 → 사장님 폰 알림' },
  { t: 380, s: 'E', k: 'out',    cont: true, m: '마감 후 20분 · 테이블이 아직 밖에 (철수 지연)', cam: { v: 'alley_late', mode: 'zero', closed: true } },
  { t: 384, s: 'D', k: 'closed', m: '철수 완료 00:24' },
  { t: 390, s: 'H', k: 'closed', m: '철수 완료 00:30' },
  { t: 396, s: 'E', k: 'closed', m: '철수 완료 00:36 (지연 36분 기록)' },
  { t: 397, s: 'G', k: 'out',    m: '의자가 허가선 밖 · 기록 시작', cam: { v: 'alley_tent_out', mode: 'ok' } },
  { t: 407, s: 'G', k: 'out',    cont: true, push: true, m: '허가선 밖 10분째 → 사장님 폰 알림' },
  { t: 417, s: 'G', k: 'out',    cont: true, m: '알림 뒤 10분 더 미시정(총 20분) → 상인회 자체 조치 1단계(협의체가 사장님께 연락)', cam: { v: 'alley_tent_out', mode: 'ok' } },
  { t: 431, s: 'G', k: 'closed', m: '철수 완료 01:11' },
  { t: 445, s: 'F', k: 'closed', m: '철수 완료 01:25' },
];
EVENTS.sort((a, b) => a.t - b.t); // 시각 순 보장(statusAt·frame이 순서에 의존)
const KLABEL = { out: '구역 이탈', block: '보행로 막힘', gap: '기록 공백', closed: '철수', fix: '정상', warn: '알림' };

// ---------- 지도 ----------
const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([37.4792, 126.98075], 18);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'darktiles', attribution: '© OpenStreetMap contributors' }).addTo(map);
L.control.zoom({ position: 'topright' }).addTo(map);
Geo.noise(map); Geo.sales(); Geo.trains();
const markers = {}, zones = {};
STORES.forEach(s => {
  const dl = 0.00004, l0 = s.lon - s.side * 0.00004, l1 = s.lon + s.side * 0.00003;
  zones[s.id] = L.rectangle([[s.lat - dl, Math.min(l0, l1)], [s.lat + dl, Math.max(l0, l1)]], { color: '#3ddc84', weight: 1, dashArray: '3 3', fillOpacity: 0.08 }).addTo(map);
  const icon = L.divIcon({ className: '', html: `<div class="pin" id="pin-${s.id}"></div><div class="pinlabel">${s.name}</div>`, iconSize: [18, 18], iconAnchor: [9, 9] });
  markers[s.id] = L.marker([s.lat, s.lon], { icon, keyboard: true, title: s.name }).addTo(map).on('click', () => role === 'gu' ? anonNote() : role === 'owner' ? null : openStore(s.id));
});
// 실제 인허가 음식점 위치
fetch('data/sadang_restaurants.json').then(r => r.json()).then(d => {
  d.pts.forEach(([la, lo, k]) => L.circleMarker([la, lo], { radius: 2.5, color: '#b48cff', weight: 0, fillOpacity: .7, interactive: false }).addTo(map));
  RESTN = d;
});
let RESTN = null, CITY = null;
const LVC = { '여유': '#3ddc84', '보통': '#ffd166', '약간 붐빔': '#ff9f1c', '붐빔': '#ff4d4f' };
async function loadCity() {
  try { const r = await fetch('/api/citydata'); if (!r.ok) throw 0; CITY = await r.json(); if (!CITY.live) throw 0; }
  catch { CITY = await (await fetch('data/citydata_snapshot.json')).json(); }
  drawTraffic(); drawCity(); liveEvents();
}
// 도로 소통(실시간 도시데이터 도로 링크)
const trafficLayer = L.layerGroup(), exitLayer = L.layerGroup(); // 첫 화면에서는 숨김(야장과 무관)
const TRC = { '원활': '#3ddc84', '서행': '#ffd166', '정체': '#ff4d4f' };
function drawTraffic() {
  trafficLayer.clearLayers(); exitLayer.clearLayers();
  CITY.traffic?.links?.forEach(l => l.g.length > 1 && L.polyline(l.g, { color: TRC[l.idx] || '#888', weight: 4, opacity: .55, interactive: true })
    .bindTooltip(`${l.road} ${l.idx} ${l.spd}km/h (실시간)`).addTo(trafficLayer));
  CITY.exits?.forEach(e => L.circleMarker([e.lat, e.lon], { radius: 5, color: '#4c8dff', weight: 2, fillOpacity: .2 }).bindTooltip(e.name + ' — 여기서 사람이 나와요').addTo(exitLayer));
}
// 실시간 값으로 만드는 이벤트(실제 데이터 기반)
let liveShown = new Set();
function liveEvents() {
  const add = (key, k, m) => { if (liveShown.has(key)) return; liveShown.add(key); const now = new Date();
    const e = { t: T, s: '*', k, m, live: true, at: `${pad(now.getHours())}:${pad(now.getMinutes())}` }; LIVE_EV.unshift(e); $('#feed').prepend(feedItem(e)); toast(e); };
  if (['붐빔', '약간 붐빔'].includes(CITY.level)) add('cg' + CITY.time, 'warn', `사당역 ${CITY.level} (${CITY.min}~${CITY.max}명) → 손님 몰림 대비 사장님들께 미리 안내`);
  if (CITY.weather?.pcpType && CITY.weather.pcpType !== '없음') add('rain' + CITY.weather.time, 'warn', `${CITY.weather.pcpType} — 야장 사장님들께 기물 정리 안내`);
}
let LIVE_EV = [];
// 이탈 알림 기준(분) — 허가선 밖·보행로 막힘이 10분 이어지면 사장님 폰으로 알림
const levelAt = t => CITY?.fcst?.find(x => x.t.slice(11, 13) === hhmm(t).slice(0, 2))?.level || CITY?.level;
const levelNow = () => LIVE && CITY ? CITY.level : levelAt(T);
const ALERT_MIN = 10, minFor = () => ALERT_MIN;
const alertMin = () => minFor(levelNow());
// 시나리오 이벤트 문구: 그 시각의 사당역 혼잡도로 알림 기준을 계산해 붙인다(시계를 옮겨도 패널과 같은 값)
const evMsg = e => e.m;
function drawCity() {
  if (!CITY) return; const h = hhmm(T).slice(0, 2), f = CITY.fcst.find(x => x.t.slice(11, 13) === h);
  const mx = Math.max(...CITY.fcst.map(x => x.max));
  const asOf = CITY.time.slice(11, 16);
  $('#city').innerHTML = `<div class="city-heading"><b>사당역 혼잡도</b><span class="data-badge ${LIVE && CITY.live ? 'realtime-badge' : ''}">${LIVE && CITY.live ? '실시간 · ' : ''}${asOf} 기준</span>${CITY.live ? '' : ' <small>(저장본)</small>'}</div>
    ${LIVE || !f ? '지금' : hhmm(T) + ' 시뮬레이션 시각'} <span class="lv" style="color:${LVC[(LIVE || !f ? CITY : f).level]}">${(LIVE || !f ? CITY : f).level}</span> ${((LIVE || !f ? CITY : f).min / 1e4).toFixed(1)}~${((LIVE || !f ? CITY : f).max / 1e4).toFixed(1)}만 명${LIVE || !f ? '' : ` <small>(실제 지금 ${CITY.level})</small>`}<br>
    <small>${f ? `오늘 ${h}시 예측: <b style="color:${LVC[f.level]}">${f.level}</b> ${(f.min / 1e4).toFixed(1)}~${(f.max / 1e4).toFixed(1)}만` : '예측 범위 밖'}</small>
    <div class="bars">${CITY.fcst.map(x => `<i class="${x.t.slice(11, 13) === h ? 'now' : ''}" style="height:${Math.round(100 * x.max / mx)}%;background:${LVC[x.level]}"></i>`).join('')}</div>
    <div class="hrs">${CITY.fcst.map(x => `<span>${x.t.slice(11, 13)}</span>`).join('')}</div>
    <div class="alertmin">이탈 알림 기준 <b>${alertMin()}분</b> <small>(허가선 밖·보행로 막힘이 10분 넘으면 사장님 폰으로)</small></div>
    <details class="src"><summary>데이터 출처 · 그 밖의 실시간 값</summary>
      <ul>
        <li>사당역 혼잡도·예측: 서울시 실시간 도시데이터 (${CITY.time.slice(11)})</li>
        <li>가게 위치 후보(보라 점 ${RESTN ? RESTN.pts.length : ''}곳): 일반음식점 인허가 정보</li>
        <li>보행 점 개수: 사당제1동 생활인구(금·토 시간대 평균) — 움직임은 연출</li>
        <li>지하철 하차 ${CITY.sub?.off10 ?? '—'}명·버스 하차 ${CITY.bus?.off10 ?? '—'}명(10분), 음식·음료 결제 ${CITY.cmrcl?.food?.reduce((a, x) => a + (x.cnt || 0), 0) ?? '—'}건, ${CITY.weather?.temp ?? '—'}℃ ${CITY.weather?.pcpType ?? ''}, 재난문자 ${CITY.dst?.length || 0}건</li>
      </ul></details>`;
  Geo.sources();
}
setInterval(loadCity, 300000);
const blockLine = L.polyline([], { color: '#ff9f1c', weight: 7, opacity: 0.85 }).addTo(map);

// ---------- 생활인구 → 보행자 수 ----------
let POP = null, ROADS = [];
const popAt = t => { if (!POP) return null; const h = (18 + Math.floor(t / 60)) % 24, h2 = (h + 1) % 24, f = (t % 60) / 60;
  const a = POP[h] || POP[4], b = POP[h2] || POP[4]; return { fs: a.fri_sat + (b.fri_sat - a.fri_sat) * f, base: POP[4].fri_sat }; };
const cv = $('#walkers'), ctx = cv.getContext('2d');
let walkers = [];
function resize() { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
addEventListener('resize', resize);
function pickRoad() { let tot = ROADS.reduce((a, r) => a + r.w, 0), x = Math.random() * tot; for (const r of ROADS) { if ((x -= r.w) < 0) return r; } return ROADS[0]; }
function nearestOnRoads(lat, lon) { let best = null, bd = 1e9;
  for (const r of ROADS) for (let i = 0; i < r.g.length - 1; i++) { const d = (r.g[i][0] - lat) ** 2 + (r.g[i][1] - lon) ** 2; if (d < bd) { bd = d; best = { r, seg: i, f: 0 }; } }
  return best; }
let EXIT_SPOTS = [];
function newWalker(fromExit) {
  if (fromExit && EXIT_SPOTS.length) { const e = EXIT_SPOTS[Math.floor(Math.random() * EXIT_SPOTS.length)];
    return { r: e.r, seg: e.seg, f: 0, dir: 1, sp: 0.00000008 + Math.random() * 0.00000008, a: 0, born: 1 }; }
  const r = pickRoad(); return { r, seg: Math.floor(Math.random() * (r.g.length - 1)), f: Math.random(), dir: Math.random() < .5 ? 1 : -1, sp: 0.00000008 + Math.random() * 0.00000008, a: 0 }; }
function stepWalker(w, dt) {
  const g = w.r.g; let a = g[w.seg], b = g[w.seg + 1]; const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
  w.f += w.dir * w.sp * dt / len;
  if (w.f > 1) { if (w.seg < g.length - 2) { w.seg++; w.f = 0; } else { w.dir = -1; w.f = 1; } }
  if (w.f < 0) { if (w.seg > 0) { w.seg--; w.f = 1; } else { w.dir = 1; w.f = 0; } }
  a = g[w.seg]; b = g[w.seg + 1]; return [a[0] + (b[0] - a[0]) * w.f, a[1] + (b[1] - a[1]) * w.f];
}

// ---------- 시계 ----------
let T = 200, playing = true, last = performance.now(), fired = 0, LIVE = false, spawnAcc = 0;
const nowT = () => { const d = new Date(Date.now() + (9 * 60 + new Date().getTimezoneOffset()) * 60000); let m = d.getHours() * 60 + d.getMinutes() - 18 * 60; if (m < -360) m += 1440; return m; };
function setLive(on) { LIVE = on; $('#liveBtn').classList.toggle('on', on); document.body.classList.toggle('livemode', on);
  if (on) { playing = false; $('#play').textContent = '▶'; T = Math.max(0, Math.min(600, nowT())); slider.value = T; rebuild(); loadCity(); } drawCity(); }
const slider = $('#slider'), speedSel = $('#speed');
$('#liveBtn').onclick = () => setLive(!LIVE);
$('#play').onclick = () => { if (LIVE) setLive(false); playing = !playing; $('#play').textContent = playing ? '❚❚' : '▶'; };
slider.oninput = () => { if (LIVE) setLive(false); T = +slider.value; rebuild(); };

const intro = $('#intro'), introKey = 'nightlog-intro-dismissed';
try { intro.hidden = localStorage.getItem(introKey) === '1'; } catch { intro.hidden = false; }
function dismissIntro() {
  intro.hidden = true;
  try { localStorage.setItem(introKey, '1'); } catch { /* 저장이 막혀도 이번 화면에서는 닫는다. */ }
}
$('#introClose').onclick = dismissIntro;
$('#introScene').onclick = async () => {
  const event = EVENTS.find(e => hhmm(e.t) === '21:43' && e.cam);
  if (!event) return;
  setLive(false); playing = false; $('#play').textContent = '▶';
  T = event.t; slider.value = T; $('#clock').textContent = hhmm(T);
  document.querySelector('[data-role="council"]').click();
  await openCam(event);
  dismissIntro();
};

let role = 'gu';
document.body.dataset.role = role;
document.querySelectorAll('.roles button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.roles button').forEach(x => x.classList.toggle('on', x === b)); role = b.dataset.role;
  document.body.dataset.role = role; document.body.classList.toggle('anon', role === 'gu'); document.body.classList.toggle('ownerphone', role === 'owner'); if (role === 'owner' && $('#cam').open) $('#cam').close(); rebuild();
});
const visible = e => role === 'owner' ? (e.s === 'B' && (e.push || e.k === 'closed')) || (e.s === '*' && e.k === 'warn') : true; // 사장님은 화면 대신 폰 알림만

function statusAt(t) {
  const st = Object.fromEntries(STORES.map(s => [s.id, t >= 30 ? 'ok' : 'prep']));
  for (const e of EVENTS) { if (e.t > t) break; const ids = e.s === '*' ? [] : [e.s];
    for (const id of ids) st[id] = e.k === 'fix' ? 'ok' : e.k; }
  return st;
}
const COLORS = { prep: '#3a4256', ok: '#3ddc84', out: '#ff4d4f', block: '#ff9f1c', gap: '#8a94a6', closed: '#4c8dff' };
function paintPins() {
  const st = statusAt(T);
  STORES.forEach(s => { const el = document.getElementById('pin-' + s.id); if (!el) return;
    const c = st[s.id]; el.style.background = COLORS[c]; el.classList.toggle('pulse', c === 'out' || c === 'block');
    zones[s.id].setStyle({ color: c === 'out' ? '#ff4d4f' : '#3ddc84' }); });
  const d = S.D; blockLine.setLatLngs(st.D === 'block' ? [[d.lat - 0.00006, lonAt(d.lat)], [d.lat + 0.00006, lonAt(d.lat)]] : []);
  // KPI
  const vals = Object.values(st), n = k => vals.filter(v => v === k).length;
  let html;
  if (role === 'gu') { const c = compliance(T); html = [[c.rate == null ? '—' : c.rate + '%', '골목 준수율'], [c.self + '/' + c.viol, '자진 시정 / 이탈'], [n('closed') + '/8', '철수 완료']]; }
  else if (role === 'council') html = [[n('prep') ? '영업 전' : n('ok') + n('out') + n('block') + n('gap'), n('prep') ? '18:30 야장 시작' : '운영 중'], [n('out') + n('block'), '지금 확인 필요'], [n('closed') + '/8', '철수 완료']];
  else if (role === 'owner') html = [[{ prep: '영업 전', ok: '정상', out: '이탈', closed: '철수', block: '막힘', gap: '공백' }[st.B], 'B포차 지금'], [T >= 236 ? '13분' : T >= 223 ? '진행 중' : '0분', '오늘 이탈 시간'], [T >= 368 ? '00:08' : '—', '철수 시각']];
  $('#kpis').innerHTML = html.map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${s}</span></div>`).join('');
  $('#feedTitle').textContent = { gu: '골목 현황 (구청 — 업소 익명)', council: '실시간 이벤트 (상인회 협의체)', owner: 'B포차 사장님 휴대폰 알림' }[role];
}

// ---------- 이벤트 피드·토스트 ----------
// 구청 화면은 업소를 특정하지 않는다 — 숫자만
const ANON = { A: '업소 1', B: '업소 2', C: '업소 3', D: '업소 4', E: '업소 5', F: '업소 6', G: '업소 7', H: '업소 8' };
const sname = id => role === 'gu' ? '사당로30길 업소 1곳' : S[id].name;
function evLabel(e) { return `${e.s === '*' ? '전체' : sname(e.s)} · ${KLABEL[e.k]}`; }
function compliance(t) { // 운영 시간(분) 중 정상 비율, 이탈 건수와 자진 시정 건수
  let tot = 0, bad = 0; for (let x = 30; x <= Math.min(t, 360); x += 2) { const st = statusAt(x); for (const v of Object.values(st)) { if (v === 'closed' || v === 'prep') continue; tot++; if (v === 'out' || v === 'block') bad++; } }
  const ev = EVENTS.filter(e => e.t <= t && e.s !== '*'); const viol = ev.filter(e => (e.k === 'out' || e.k === 'block') && !e.cont).length; // 같은 이탈의 후속 단계는 한 번만 센다
  const self = ev.filter((e, i) => e.k === 'fix' && /시정|확보/.test(e.m)).length;
  return { rate: tot ? Math.round(1000 * (1 - bad / tot)) / 10 : null, viol, self }; }
function pushItem(e) {
  const li = document.createElement('li'); li.className = 'push ' + e.k;
  li.innerHTML = `<div class="ph"><span>🌙 나이트로그</span><span>${e.live ? e.at : hhmm(e.t)}</span></div>${e.pm || evMsg(e).replace(' → 사장님 폰 알림', '. 지금 들이면 \'자진 시정\'으로 남아요.')}${e.k === 'closed' ? '<button class="small" onclick="document.querySelector(\'#report\').click()">리포트 보기</button>' : ''}`;
  return li;
}
function feedItem(e) {
  if (role === 'owner') return pushItem(e);
  const li = document.createElement('li'); li.className = e.k; li.tabIndex = 0;
  li.innerHTML = `<b>${e.live ? e.at : hhmm(e.t)}</b> ${e.live ? '<span class="live">실시간</span> 사당역' : evLabel(e)}<small>${evMsg(e)}${e.cam ? ' · 눌러서 CCTV 판정 보기' : ''}</small>`;
  li.onclick = li.onkeydown = ev => { if (ev.type === 'keydown' && ev.key !== 'Enter') return; if (role === 'gu') return anonNote(); e.cam ? openCam(e) : e.s !== '*' && openStore(e.s); };
  return li;
}
function toast(e) {
  if (role === 'owner' && !visible(e)) return;
  const d = document.createElement('div'); d.className = 'toast ' + e.k; d.innerHTML = `🔔 <b>${e.live ? e.at : hhmm(e.t)}</b> ${e.live ? '<span class="live">실시간</span>' : evLabel(e)} — ${evMsg(e)}`;
  d.onclick = () => { if (role === 'owner') { d.remove(); return; } if (role === 'gu') { anonNote(); d.remove(); return; } e.cam ? openCam(e) : e.s !== '*' && openStore(e.s); d.remove(); };
  $('#toasts').prepend(d); setTimeout(() => d.remove(), 6000);
  if (e.s !== '*' && role !== 'gu') map.panTo([S[e.s].lat, S[e.s].lon], { animate: true });
}
function rebuild() {
  $('#feed').innerHTML = ''; fired = 0; $('#toasts').innerHTML = ''; frame.h = null;
  for (const e of EVENTS) { if (e.t > T) break; fired++; if (visible(e)) $('#feed').prepend(feedItem(e)); }
  LIVE_EV.slice().reverse().forEach(e => $('#feed').prepend(feedItem(e)));
  paintPins(); rebuildChain();
}

// ---------- 해시 체인 ----------
let chain = [], anchor = null, tampered = false, phone = [];
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
let chainGen = 0;
async function rebuildChain() {
  const gen = ++chainGen;
  const recs = EVENTS.filter(e => e.t <= T && e.s !== '*').map(e => ({ t: hhmm(e.t), store: e.s, kind: e.k, note: evMsg(e) }));
  let prev = '0'.repeat(64); const next = [];
  for (const r of recs) { const h = await sha(prev + JSON.stringify(r)); next.push({ r, h, prev }); prev = h; }
  if (gen !== chainGen) return; // 시계를 빠르게 끌면 이전 계산이 늦게 끝나 체인을 섞던 문제 방지
  chain = next;
  anchor = chain.length ? chain.at(-1).h : null; phone = chain.map(c => c.h); tampered = false; drawChain();
}
function drawChain(bad = -1) {
  $('#chain').innerHTML = chain.slice().reverse().map((c, ri) => { const i = chain.length - 1 - ri;
    return `<li class="${bad >= 0 && i >= bad ? 'bad' : ''}">${c.r.t} ${role === 'gu' ? '업소' : c.r.store} ${KLABEL[c.r.kind]} · ${c.h.slice(0, 10)}…${bad === i ? ' ← 여기서 어긋남' : ''}</li>`; }).join('')
    + (anchor ? `<li>사장님 폰에 줄마다 받아 둔 사본: 마지막 ${anchor.slice(0, 10)}…</li>` : '');
}
function tamperRec(full) {
  const i = chain.findIndex(c => c.r.kind === 'out'); if (i < 0) { toast({ t: T, s: '*', k: 'warn', m: '아직 고칠 이탈 기록이 없어요. 시계를 21:43 뒤로 옮겨 보세요.' }); return null; }
  chain[i].r = { ...chain[i].r, kind: 'fix', note: '(서버에서 몰래 수정) 이상 없음' }; tampered = true; return i; }
$('#tamper').onclick = () => { const i = tamperRec(false); if (i == null) return; drawChain();
  toast({ t: T, s: '*', k: 'warn', m: `${chain[i].r.t} 이탈 기록을 '정상'으로 바꿨어요(해시는 그대로). [검증]을 눌러 보세요.` }); };
$('#tamperAll').onclick = async () => { const i = tamperRec(true); if (i == null) return;
  let prev = '0'.repeat(64); for (const c of chain) { c.prev = prev; c.h = await sha(prev + JSON.stringify(c.r)); prev = c.h; } anchor = prev; drawChain();
  toast({ t: T, s: '*', k: 'warn', m: `${chain[i].r.t} 기록을 고치고 서버 해시도 전부 다시 계산했어요. 서버 안에서는 앞뒤가 맞아요. [검증]을 눌러 보세요.` }); };
$('#verify').onclick = async () => {
  let prev = '0'.repeat(64), bad = -1;
  for (let i = 0; i < chain.length; i++) { const h = await sha(prev + JSON.stringify(chain[i].r)); if (bad < 0 && h !== chain[i].h) bad = i; prev = h; }
  if (bad >= 0) { drawChain(bad); toast({ t: T, s: '*', k: 'out', m: `변조 적발 — ${chain[bad].r.t} 줄에서 해시가 끊겼어요` }); return; }
  // 서버 체인은 앞뒤가 맞아도, 사장님 폰이 그때그때 받아 둔 사본과 대조
  const pb = chain.findIndex((c, i) => c.h !== phone[i]);
  drawChain(pb);
  toast(pb < 0 ? { t: T, s: '*', k: 'fix', m: '검증 통과 — 서버 기록과 사장님 폰 사본이 같아요' }
    : { t: T, s: '*', k: 'out', m: `변조 적발 — 서버 체인은 맞지만 사장님 폰 사본과 ${chain[pb].r.t} 줄부터 달라요` });
};
$('#report').onclick = () => { const id = role === 'owner' ? 'B' : 'B';
  const ev = EVENTS.filter(e => e.s === id && e.t <= Math.max(T, 368)), P = popAt(220);
  const d = { store: S[id].name, date: '금요일 밤(시뮬레이션)', ev: ev.map(e => ({ t: hhmm(e.t), k: KLABEL[e.k], m: e.m })),
    closed: (ev.find(e => e.k === 'closed') || {}).m || '—', outMin: 4, gapMin: 0, rate: compliance(600).rate,
    hash: (anchor || '').slice(0, 16), pop: P ? Math.round(P.fs) : null, city: CITY ? `${CITY.level} ${CITY.min}~${CITY.max}명 (${CITY.time})` : '' };
  open('report.html#' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(d))))), '_blank'); };

// ---------- 카메라 판정 ----------
const META = {};
const dlg = $('#cam'), vid = $('#vid'), ov = $('#ov'), octx = ov.getContext('2d');
let cam = null, drag = -1;
async function loadMeta(v) { if (!META[v]) META[v] = await (await fetch('media/' + v + '.json')).json(); return META[v]; }
const inPoly = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j];
  if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) c = !c; } return c; };
// 공공 방범 CCTV 1대가 업소 2곳을 비춘다(시연 배치)
const CCTV_ID = { A: 11, B: 12, C: 12, D: 13, E: 14, F: 14, G: 15, H: 15 };
const cctvName = id => `사당로30길 방범 CCTV #${CCTV_ID[id] || 10}`;
let osdBase = 0;
function drawOsd() {
  const o = $('#osd'); if (!o || !dlg.open) return;
  const sec = Math.floor(osdBase + (vid.currentTime || 0)), h = Math.floor(sec / 3600) % 24, mi = Math.floor(sec / 60) % 60, se = sec % 60;
  o.querySelector('.osd-t').textContent = `2026-12-18 ${pad(h)}:${pad(mi)}:${pad(se)}`;
  requestAnimationFrame(drawOsd);
}
async function openCam(e) {
  if (role === 'owner' && e.s !== 'B') return openStore('B');
  const next = await Geo.load(e, loadMeta), { m } = next;
  if (dlg.open || !Geo.canOpen() || (role === 'owner' && e.s !== 'B')) return;
  cam = next.g ? next : { e, m, ...sceneLines(m, e.cam.mode || 'ok', e.cam.v), items: stableItems(m, e.cam.v) };
  Geo.mount(cam);
  $('#camTitle').textContent = `📹 ${cctvName(e.s)} · ${role === 'gu' && !document.body.classList.contains('deskopen') ? '업소 1곳' : S[e.s].name + ' 앞'} · ${hhmm(e.t)} · ${KLABEL[e.k]}`;
  let osd = $('#osd'); if (!osd) { osd = document.createElement('div'); osd.id = 'osd'; osd.innerHTML = '<span class="osd-c"></span><span class="osd-t"></span><span class="osd-b">● AI 분석 중 · 얼굴 자동 가림 · 영상 저장 안 함</span>'; $('.vbox').append(osd); }
  osd.querySelector('.osd-c').textContent = `CAM-${CCTV_ID[e.s] || 10} 사당로30길`;
  const hm = hhmm(e.t).split(':').map(Number); osdBase = ((hm[0] + 24) % 24) * 3600 + hm[1] * 60; requestAnimationFrame(drawOsd);
  const cr = CREDIT[e.cam.v]; let ce = $('#camCredit'); if (!ce) { ce = document.createElement('div'); ce.id = 'camCredit'; ce.className = 'camcredit'; $('#camTitle').after(ce); } ce.textContent = cr ? '영상 출처: ' + cr : '';
  vid.src = 'media/' + e.cam.v + '.mp4?v=fb1'; wasPlaying = playing; playing = false; dlg.showModal(); vid.play().catch(() => {});
  requestAnimationFrame(drawCam);
}
function anonNote() { const d = document.createElement('div'); d.className = 'toast warn';
  d.innerHTML = '🔒 구청 화면은 어느 가게인지 보여 주지 않아요. 골목 준수율·이탈 건수만 받습니다. 판정은 관제센터 안 공공 CCTV에서 하고, 업소별 기록은 민원 처리 때만 엽니다. 사장님께는 <b>10분 알림</b>과 <b>소명 리포트</b>가 갑니다.'; $('#toasts').prepend(d); setTimeout(() => d.remove(), 6000); }
const STORE_VIDEO = {
  A: 'alley_pocha_fix', B: 'alley_pocha_fix', C: 'alley_hof_fix', D: 'alley_hof_fix',
  E: 'alley_tent_fix', F: 'alley_iza_fix', G: 'alley_tent_fix', H: 'alley_iza_fix'
};
function openStore(id) {
  if (role === 'owner') id = 'B';
  const e = [...EVENTS].reverse().find(x => x.s === id && x.cam && x.t <= T);
  openCam(e || { t: T, s: id, k: 'fix', m: '', cam: { v: STORE_VIDEO[id], mode: 'ok' } });
}
let wasPlaying = true;
$('#camClose').onclick = () => dlg.close();
dlg.addEventListener('close', () => { vid.pause(); playing = wasPlaying; last = performance.now(); });
// 줄의 어느 쪽인가: 가게 쪽(화면 맨 위 기준점과 같은 쪽)이면 true
const side = (p, [a, b]) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
const storeSide = (p, ln) => side(p, ln) === side([(ln[0][0] + ln[1][0]) / 2, 0], ln);
function judge() {
  return cam.items.map(it => { const p = [(it.b[0] + it.b[2]) / 2, it.b[3]];
    const v = !storeSide(p, cam.walk) ? 'block' : storeSide(p, cam.zone) ? 'ok' : 'out'; return { ...it, p, v }; });
}
function drawCam() {
  if (!dlg.open || !cam) return;
  if (cam.g) { Geo.draw(cam, vid, ov); requestAnimationFrame(drawCam); return; }
  const r = ov.getBoundingClientRect(), d = devicePixelRatio || 1; if (ov.width !== Math.round(r.width * d)) { ov.width = r.width * d; ov.height = r.height * d; }
  const W = ov.width, H = ov.height; octx.clearRect(0, 0, W, H);
  const poly = (pts, stroke, fill) => { octx.beginPath(); pts.forEach(([x, y], i) => i ? octx.lineTo(x * W, y * H) : octx.moveTo(x * W, y * H)); octx.closePath(); octx.fillStyle = fill; octx.fill(); octx.lineWidth = 3 * d; octx.strokeStyle = stroke; octx.stroke(); };
  const line = (ln, col, label, dash) => { const [[x1, y1], [x2, y2]] = ln;
    octx.save(); octx.lineCap = 'round'; octx.lineWidth = 9 * d; octx.strokeStyle = '#000a'; octx.beginPath(); octx.moveTo(x1 * W, y1 * H); octx.lineTo(x2 * W, y2 * H); octx.stroke();
    octx.lineWidth = 5 * d; octx.strokeStyle = col; octx.setLineDash(dash.map(v => v * d)); octx.beginPath(); octx.moveTo(x1 * W, y1 * H); octx.lineTo(x2 * W, y2 * H); octx.stroke(); octx.restore();
    ln.forEach(([x, y]) => { octx.beginPath(); octx.arc(x * W, y * H, 9 * d, 0, 7); octx.fillStyle = col; octx.fill(); octx.lineWidth = 2 * d; octx.strokeStyle = '#000'; octx.stroke(); });
    octx.font = `bold ${13 * d}px sans-serif`; octx.fillStyle = col; octx.fillText(label, Math.min(x1, x2) * W + 14 * d, Math.min(y1, y2) * H - 10 * d); };
  line(cam.walk, '#ff4d4f', '보행 확보선 (넘으면 통행 방해)', [14, 8]); line(cam.zone, '#3ddc84', '허가선', []);
  // 이번 프레임 원시 인식 결과(얇게)
  const fi = Math.min(cam.m.frames.length - 1, Math.floor(vid.currentTime * cam.m.fps));
  octx.lineWidth = 1 * d; octx.strokeStyle = '#ffffff55';
  (cam.m.frames[fi] || []).forEach(o => { if (o.c === 'person') return; octx.strokeRect(o.b[0] * W, o.b[1] * H, (o.b[2] - o.b[0]) * W, (o.b[3] - o.b[1]) * H); });
  const res = cam.e.cam.closed ? cam.items.map(it => ({ ...it, p: [(it.b[0] + it.b[2]) / 2, it.b[3]], v: 'late' })) : judge();
  const col = { ok: '#3ddc84', out: '#ff4d4f', block: '#ff9f1c', late: '#ff4d4f' };
  res.forEach((o, i) => { octx.lineWidth = 3 * d; octx.strokeStyle = col[o.v]; octx.strokeRect(o.b[0] * W, o.b[1] * H, (o.b[2] - o.b[0]) * W, (o.b[3] - o.b[1]) * H);
    octx.fillStyle = col[o.v]; octx.beginPath(); octx.arc(o.p[0] * W, o.p[1] * H, 5 * d, 0, 7); octx.fill();
    octx.font = `${13 * d}px sans-serif`; octx.fillText(res.length > 5 ? `${i + 1}` : `${i + 1}번 ${o.c === 'table' ? '테이블' : '의자'}`, o.b[0] * W, o.b[1] * H - 5 * d); });
  const bad = res.filter(o => o.v !== 'ok'), V = $('#verdict');
  if (cam.e.cam.closed) { V.className = 'verdict bad'; V.textContent = `마감 후 기물 ${res.length}개 남음 · 철수 지연`; }
  else if (!bad.length) { V.className = 'verdict'; V.textContent = '모두 허가 구역 안 · 정상'; }
  else if (bad.some(o => o.v === 'block')) { V.className = 'verdict warn'; V.textContent = `보행 확보 구역 침범 ${bad.filter(o => o.v === 'block').length}개 · 통행 방해`; }
  else { V.className = 'verdict bad'; V.textContent = `허가선 밖 ${bad.length}개 · 구역 이탈`; }
  $('#items').innerHTML = res.map((o, i) => `<li>${o.v === 'ok' ? '🟢' : o.v === 'block' ? '🟠' : '🔴'} ${i + 1}번 ${o.c === 'table' ? '테이블' : '의자'} — ${{ ok: '구역 안', out: '허가선 밖', block: '보도 2m 구역 위', late: '마감 후 남음' }[o.v]}</li>`).join('');
  $('#phoneMsg').innerHTML = bad.length || cam.e.cam.closed
    ? `🔔 <b>나이트로그</b><br>${bad.length ? bad.map(o => res.indexOf(o) + 1).join(', ') + '번 기물' : '기물'}가 ${cam.e.cam.closed ? '마감 뒤에도 밖에 있어요' : bad[0].v === 'block' ? '보행로를 막고 있어요' : '허가선 밖에 있어요'}. 지금 들이면 '자진 시정'으로 남아요. (구청보다 먼저 사장님 폰으로 · ${alertMin()}분 이어지면 알림)`
    : `✅ <b>나이트로그</b><br>모두 구역 안이에요.`;
  requestAnimationFrame(drawCam);
}
const evPt = ev => { const r = ov.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]; };
// 끝점을 끌면 기울기, 줄 가운데를 끌면 줄 전체가 평행 이동
let dragLn = null, dragLast = null;
const distSeg = (p, [a, b], r) => { const ax = a[0] * r.width, ay = a[1] * r.height, bx = b[0] * r.width, by = b[1] * r.height, px = p[0] * r.width, py = p[1] * r.height;
  const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1))); return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)); };
ov.addEventListener('pointerdown', ev => { if (!cam) return; const p = evPt(ev), r = ov.getBoundingClientRect(); drag = -1; dragLn = null;
  for (const ln of [cam.zone, cam.walk]) { const i = ln.findIndex(([x, y]) => Math.hypot((x - p[0]) * r.width, (y - p[1]) * r.height) < 24); if (i >= 0) { dragLn = ln; drag = i; break; } }
  if (!dragLn) for (const ln of [cam.zone, cam.walk]) if (distSeg(p, ln, r) < 18) { dragLn = ln; drag = 2; break; }
  if (dragLn) { dragLast = p; ov.setPointerCapture(ev.pointerId); ev.preventDefault(); } });
ov.addEventListener('pointermove', ev => { if (!dragLn) return; const p = evPt(ev), cl = v => Math.max(0, Math.min(1, v));
  if (drag === 2) { const dx = p[0] - dragLast[0], dy = p[1] - dragLast[1]; dragLn.forEach(q => { q[0] = cl(q[0] + dx); q[1] = cl(q[1] + dy); }); dragLast = p; }
  else dragLn[drag] = [cl(p[0]), cl(p[1])]; });
ov.addEventListener('pointerup', () => { dragLn = null; drag = -1; });

// ---------- 루프 ----------
function frame(now) {
  const dt = Math.min(100, now - last); last = now;
  if (playing) { T = Math.min(600, T + dt / 1000 * +speedSel.value); slider.value = T;
    while (fired < EVENTS.length && EVENTS[fired].t <= T) { const e = EVENTS[fired++]; if (visible(e)) { $('#feed').prepend(feedItem(e)); toast(e); } paintPins(); rebuildChain(); }
    if (T >= 600) { playing = false; $('#play').textContent = '▶'; } }
  if (LIVE) { const d = new Date(Date.now() + (9 * 60 + new Date().getTimezoneOffset()) * 60000); $('#clock').textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  else $('#clock').textContent = hhmm(T);
  if (CITY && (frame.h !== hhmm(T).slice(0, 2))) { frame.h = hhmm(T).slice(0, 2); drawCity(); }
  let target = null;
  if (LIVE && CITY) {
    const avg = (CITY.min + CITY.max) / 2, off = (CITY.sub?.off10 || 0) + (CITY.bus?.off10 || 0);
    $('#pop').textContent = `실시간: 사당역 일대 ${CITY.min.toLocaleString()}~${CITY.max.toLocaleString()}명 · 10분 하차 ${off}명 → 점 개수·출구 유입에 반영`;
    target = Math.min(650, Math.round(avg / 40));
    // 하차 인원 비례로 출구에서 새로 나오는 사람 (10분 하차 off명 → 초당 off/600명을 화면 배속 60으로)
    spawnAcc += dt / 1000 * off / 600 * 60 * 0.15;
    while (spawnAcc >= 1 && walkers.length) { spawnAcc--; walkers[Math.floor(Math.random() * walkers.length)] = newWalker(true); }
  } else { const P = popAt(T);
    if (P) { $('#pop').textContent = `사당제1동 생활인구 ${Math.round(P.fs).toLocaleString()}명 (금·토 ${hhmm(T).slice(0, 2)}시 평균) → 점 개수에 반영`;
      const hi = Math.max(...Object.values(POP).map(v => v.fri_sat));
      target = Math.round(500 * P.fs / hi); } }
  if (target != null) { while (walkers.length < target) walkers.push(newWalker(LIVE && Math.random() < .5)); if (walkers.length > target) walkers.length = target; }
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (ROADS.length) { ctx.fillStyle = '#ffe9a8'; ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 6;
    for (const w of walkers) { const ll = stepWalker(w, dt), pt = map.latLngToContainerPoint(ll); ctx.beginPath(); ctx.fillStyle = w.born ? '#9cc3ff' : '#ffe9a8'; ctx.arc(pt.x, pt.y, 3, 0, 7); ctx.fill(); } ctx.shadowBlur = 0; }
  requestAnimationFrame(frame);
}
(async () => {
  resize();
  [ROADS, POP] = await Promise.all([fetch('data/roads_lite.json').then(r => r.json()), fetch('data/sadang_pop.json').then(r => r.json())]);
  map.fitBounds(STORES.map(s => [s.lat, s.lon]), { padding: [70, 70], maxZoom: 18 });
  const ex0 = await fetch('data/citydata_snapshot.json').then(r => r.json()); EXIT_SPOTS = ex0.exits.map(e => nearestOnRoads(e.lat, e.lon)).filter(Boolean);
  rebuild(); await loadCity(); requestAnimationFrame(frame);
  if (new URLSearchParams(location.search).has('live')) setLive(true);
  // 발표용 바로가기: ?role=council&t=223&cam=1 (t = 18:00부터 분)
  const q = new URLSearchParams(location.search);
  if (q.get('role')) document.querySelector(`[data-role="${q.get('role')}"]`)?.click();
  if (q.has('t')) {
    intro.hidden = true; setLive(false); playing = false; $('#play').textContent = '▶';
    slider.value = +q.get('t'); slider.dispatchEvent(new Event('input'));
    if (q.has('cam')) { const e = [...EVENTS].reverse().find(x => x.cam && x.t <= +q.get('t')); if (e) setTimeout(() => openCam(e), 400); }
  }
})();
