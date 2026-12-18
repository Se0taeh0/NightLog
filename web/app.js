// 사당1동 공간 관제. desk.js와 공유하는 전역은 일반 스크립트에 유지한다.
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const hhmm = t => { const m = (18 * 60 + Math.floor(t)) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };

// ---------- 가상 가게 (위치는 실제 사당로30길 위) ----------
const ROAD30 = [[37.477257,126.980648],[37.478353,126.980695],[37.479025,126.980725],[37.47982,126.980761],[37.48059,126.980795],[37.481191,126.980822]];
function lonAt(lat){ for(let i=0;i<ROAD30.length-1;i++){const [a,b]=[ROAD30[i],ROAD30[i+1]]; if(lat>=a[0]&&lat<=b[0]) return a[1]+(b[1]-a[1])*(lat-a[0])/(b[0]-a[0]);} return ROAD30.at(-1)[1]; }

// 가상 점포를 전봇대 시야의 좌우 두 쌍과 시야 밖 네 곳으로 배치한다.
const NAMES = { B:'사당포차', D:'황금생맥', F:'저녁꼬치', G:'한밤포차' };
const IDS = Object.keys(NAMES);
const STORES = 'A호프 B포차 C치킨 D호프 E포차 F이자카야 G포차 H전집'.split(' ').map((name,i) => {
  const lat = [37.4777,37.47891,37.48085,37.4788,37.48046,37.47973,37.47986,37.47784][i];
  const side = 'ABCG'.includes(name[0]) ? -1 : 1;
  return { id:name[0], name, lat, lon:lonAt(lat)+side*(NAMES[name[0]] ? .00022 : .00052), side };
});
const S = Object.fromEntries(STORES.map(s => [s.id,s]));
const q = new URLSearchParams(location.search);
let role = q.has('desk') || q.get('role') === 'gu' ? 'gu' : 'council';
const clamp = (v,min,max) => Math.max(min,Math.min(max,v));
let T = q.has('t') ? clamp(Math.floor(Number(q.get('t'))||0),0,600) : 223;
let playing = false, LIVE = q.has('live') && !q.has('t');
let CITY, SDOT, SALES, TRAINS, RESTN;
const kst = () => new Date(Date.now()+9*3600000).toISOString();
const timeLabel = () => LIVE ? kst().slice(11,16) : hhmm(T);
const forecast = t => CITY?.fcst?.find(x => x.t.slice(11,13)===hhmm(t).slice(0,2));
const cityNow = () => LIVE ? CITY : forecast(T) || CITY;
const delayFor = level => ['붐빔','약간 붐빔'].includes(level) ? 1 : 3;
const alertMin = () => delayFor(cityNow()?.level);

// ---------- 금요일 밤 시나리오 (분: 18:00 기준) ----------
const EVENTS = [
  { t: 30,  s: '*', k: 'fix',    m: '8곳 야장 시작 · 방범 CCTV 허가선 기준 확인' },
  { t: 223, s: 'B', k: 'out',    m: '의자가 허가선 밖 · 기록 시작', cam: { v: 'alley_live_v5', mode: 'ok' } },
  { t: 227, s: 'B', k: 'fix',    m: '자진 시정 — 4분 만에 안으로', pm: '안으로 들인 것 확인했어요. 자진 시정으로 기록됐어요.', push: true, cam: { v: 'alley_pocha_fix', mode: 'ok' } },
  { t: 270, s: 'D', k: 'block',  m: '보도 2m 보행 확보 구역에 의자 · 통행 방해', cam: { v: 'alley_hof_block', mode: 'ok' } },
  { t: 283, s: 'D', k: 'fix',    m: '13분 만에 보행로 다시 확보', cam: { v: 'alley_live_v5', mode: 'ok' } },
  { t: 310, s: 'F', k: 'gap',    m: 'CCTV 화각 가림(화물차 정차) → 기록 공백 시작' },
  { t: 314, s: 'F', k: 'fix',    m: '기록 재개 · 공백 4분은 리포트에 그대로 표시' },
  { t: 322, s: 'F', k: 'out',    m: '테이블·의자 일부가 허가선 밖 (손님 몰림)', cam: { v: 'alley_iza_out', mode: 'ok' } },
  { t: 329, s: 'F', k: 'fix',    m: '자진 시정 — 7분 만에 안으로', cam: { v: 'alley_iza_fix', mode: 'ok' } },
  { t: 350, s: '*', k: 'warn',   m: '마감 10분 전 알림 → 8곳 사장님 폰', pm: '자정 마감 10분 전이에요. 밖 기물 정리를 시작해 주세요.' },
  { t: 368, s: 'B', k: 'closed', m: '철수 완료 00:08 · 구역 안 기물 0', pm: '00:08 철수 완료로 기록됐어요. 오늘 밤 소명 리포트가 준비됐어요.' },
  { t: 372, s: 'A', k: 'closed', m: '철수 완료 00:12' },
  { t: 376, s: 'C', k: 'closed', m: '철수 완료 00:16' },
  { t: 370, s: 'E', k: 'out',    push: true, m: '마감 10분 지나도 테이블이 밖에 → 사장님 폰 알림' },
  { t: 380, s: 'E', k: 'out',    cont: true, m: '마감 후 20분 · 테이블이 아직 밖에 (철수 지연)', cam: { v: 'alley_late', mode: 'zero', closed: true } },
  { t: 384, s: 'D', k: 'closed', m: '철수 완료 00:24' },
  { t: 390, s: 'H', k: 'closed', m: '철수 완료 00:30' },
  { t: 396, s: 'E', k: 'closed', m: '철수 완료 00:36 (지연 36분 기록)' },
  { t: 412, s: 'G', k: 'out',    m: '의자가 허가선 밖 · 기록 시작', cam: { v: 'alley_tent_out', mode: 'ok' } },
  { t: 422, s: 'G', k: 'out',    cont: true, m: '10분간 미시정 → 상인회 자체 조치 1단계(협의체가 사장님께 연락)' },
  { t: 431, s: 'G', k: 'closed', m: '철수 완료 01:11', cam: { v:'alley_tent_fix', mode:'ok' } },
  { t: 445, s: 'F', k: 'closed', m: '철수 완료 01:25' },
];

const baseEvents = [...EVENTS];
function scheduleAlerts() {
  EVENTS.splice(0,EVENTS.length,...baseEvents);
  for (const e of baseEvents.filter(e=>e.cam && !e.cont && ['out','block'].includes(e.k))) {
    const delay = delayFor((forecast(e.t)||CITY)?.level);
    const issue = e.k==='block' ? '보행로 침범' : '허가선 이탈';
    EVENTS.push({s:e.s,t:e.t+delay,k:e.k,cont:true,push:true,
      m:`${issue} ${delay}분 지속 → 사장님 폰 알림`, pm:`${issue} ${delay}분째입니다. 안으로 옮겨 주세요.`});
  }
  EVENTS.sort((a,b)=>a.t-b.t);
}
scheduleAlerts();
const KLABEL = { out: '구역 이탈', block: '보행로 막힘', gap: '기록 공백', closed: '철수', fix: '정상', warn: '알림' };


function statusAt(t) {
  const st = Object.fromEntries(STORES.map(s => [s.id, t >= 30 ? 'ok' : 'prep']));
  for (const e of EVENTS) { if (e.t > t) break; const ids = e.s === '*' ? [] : [e.s];
    for (const id of ids) st[id] = e.k === 'fix' ? 'ok' : e.k; }
  return st;
}

function compliance(t) {
  let total=0, bad=0;
  for (let x=30;x<Math.min(t,360);x++) {
    for (const v of Object.values(statusAt(x))) {
      if (['closed','prep','gap'].includes(v)) continue;
      total++;
      if (v==='out'||v==='block') bad++;
    }
  }
  const events=EVENTS.filter(e=>e.t<=t && e.s!=='*');
  return {rate:total ? Math.round(1000*(1-bad/total))/10 : null,
    self:events.filter(e=>e.k==='fix' && e.cam).length,
    viol:events.filter(e=>['out','block'].includes(e.k) && !e.cont).length};
}
const gapMinutesAt = t => clamp(Math.floor(t)-310,0,4);
const closedCountAt = t => Object.values(statusAt(t)).filter(v=>v==='closed').length;
const visible = id => role==='council' || (role==='owner' && id==='B');
function note(message) {
  const box=$('#toasts');
  box.textContent=message;
  clearTimeout(note.timer);
  note.timer=setTimeout(()=>box.textContent='',3600);
}
function anonNote() { note('구청에는 골목 집계만 공개합니다. 동의한 업소의 기록은 민원 처리에서 확인할 수 있습니다.'); }

// Leaflet의 지도 좌표와 보행 점을 같은 축척으로 그린다.
const map=L.map('map',{zoomControl:false,zoomSnap:.1,zoomDelta:.5,maxZoom:19});
const coords=s=>[s.lat,s.lon];
function fit() {
  const pad=map.getSize().y<450?30:68;
  map.fitBounds(STORES.map(coords),{padding:[32,pad],maxZoom:18,animate:false});
}
fit();
const osmCredit='© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const streetsOnly=L.layerGroup();
streetsOnly.getAttribution=()=>osmCredit;
map.createPane('buildings').style.zIndex=230;
map.createPane('roads').style.zIndex=250;
map.createPane('glow').style.zIndex=270;
const tileUrl='https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png';
const tiles=L.tileLayer(tileUrl,{
  maxZoom:19,subdomains:'abcd',attribution:osmCredit+' © <a href="https://carto.com/attributions">CARTO</a>'
});
// 타일 한 장만 유실되어도 동일한 무상호 도로 배경으로 전환한다.
tiles.once('tileerror',()=>{
  tiles.remove();
  streetsOnly.addTo(map);
});
// CARTO가 오류 대신 모든 좌표에 같은 키 안내 PNG를 보낼 수 있다.
// 사당역 인근의 서로 다른 두 타일을 확인할 때까지 로컬 도로를 유지한다.
async function loadBasemap() {
  const z=Math.round(map.getZoom());
  const center=map.project(map.getCenter(),z).divideBy(256).floor();
  const probe=async x=>{
    const url=L.Util.template(tileUrl,{s:'a',z,x,y:center.y,r:L.Browser.retina?'@2x':''});
    const response=await fetch(url,{signal:AbortSignal.timeout(4000)});
    if(!response.ok||!response.headers.get('content-type')?.startsWith('image/')) return null;
    return new Uint8Array(await response.arrayBuffer());
  };
  try {
    const [a,b]=await Promise.all([probe(center.x),probe(center.x+1)]);
    if(!a?.length||!b?.length||(a.length===b.length && a.every((byte,i)=>byte===b[i]))) return;
    streetsOnly.remove();
    tiles.addTo(map);
  } catch { /* 연결 실패 시 로컬 배경 유지 */ }
}
streetsOnly.addTo(map);
loadBasemap();
map.attributionControl.setPrefix(false);
function drawBuildings(list) {
  const style={pane:'buildings',interactive:false,color:'#233245',weight:.8,opacity:.7,fillColor:'#16212f',fillOpacity:.92};
  for(const poly of list||[]) L.polygon(poly,style).addTo(streetsOnly);
}
function drawRoads() {
  const casing={pane:'roads',interactive:false,opacity:.95,lineCap:'round',lineJoin:'round'};
  const fill={pane:'roads',interactive:false,opacity:1,lineCap:'round',lineJoin:'round'};
  // 1) 어두운 도로 외곽선으로 블록 깊이감을 만든다.
  for(const r of ROADS) {
    const main=r.n==='사당로30길';
    const w=main?22:({primary:30,tertiary:15,residential:10,service:6.5})[r.h]||3.5;
    L.polyline(r.g,{...casing,weight:w+3.5,color:'#090e14'}).addTo(streetsOnly);
  }
  // 2) 위계별 아스팔트 채움과 중앙선, 사당로30길 야장 연석 강조
  for(const r of ROADS) {
    const main=r.n==='사당로30길';
    const major=['primary','tertiary'].includes(r.h);
    const w=main?22:({primary:30,tertiary:15,residential:10,service:6.5})[r.h]||3.5;
    const col=main?'#283a50':major?'#223041':'#1b2634';
    L.polyline(r.g,{...fill,weight:w,color:col}).addTo(streetsOnly);
    if(main) {
      L.polyline(r.g,{...fill,weight:17,color:'#d8b35e',opacity:.18}).addTo(streetsOnly);
      L.polyline(r.g,{...fill,weight:14.5,color:'#27384d',opacity:1}).addTo(streetsOnly);
      L.polyline(r.g,{...fill,weight:1,color:'#7b95b3',dashArray:'5 7',opacity:.55}).addTo(streetsOnly);
    } else if(major) {
      L.polyline(r.g,{...fill,weight:1,color:'#4d627a',dashArray:'7 8',opacity:.45}).addTo(streetsOnly);
    }
  }
}
// 무상호 지도에서도 위치 맥락이 잡히도록 핵심 도로·역 출구 지명 3곳만 조용히 표시한다.
for(const [pos,cls,html] of [
  [[37.48108,126.98082],'landmark road','사당로30길'],
  [[37.47965,126.98182],'landmark road','동작대로'],
  [[37.47792,126.98152],'landmark station','<i>2</i><i class="l4">4</i>사당역 10번출구']
]) {
  L.marker(pos,{interactive:false,keyboard:false,pane:'overlayPane',icon:L.divIcon({className:'',iconSize:null,html:`<span class="${cls}">${html}</span>`})}).addTo(map);
}
$('#home').onclick=fit;
$('#plus').onclick=()=>map.zoomIn(.5);
$('#minus').onclick=()=>map.zoomOut(.5);
const layers={};
for (const id of ['restaurants','noise','fov','traffic']) {
  const check=$('#'+id), layer=layers[id]=L.layerGroup();
  check.onchange=()=>check.checked ? layer.addTo(map) : layer.remove();
  check.onchange();
}
const pole=[37.47824,lonAt(37.47824)];
const arc=Array.from({length:41},(_,i)=>{
  const a=(i-20)*.024;
  return [pole[0]+.00194*Math.cos(a),pole[1]+.00244*Math.sin(a)];
});
const innerArc=Array.from({length:41},(_,i)=>{
  const a=(i-20)*.024;
  return [pole[0]+.00118*Math.cos(a),pole[1]+.00148*Math.sin(a)];
});
L.polygon([pole,...arc],{className:'fov-beam',color:'#7fd4aa',opacity:.48,weight:1.2,dashArray:'5 5',fillColor:'#71c99c',fillOpacity:.09,interactive:false}).addTo(layers.fov);
L.polygon([pole,...innerArc],{stroke:false,fillColor:'#71c99c',fillOpacity:.08,interactive:false}).addTo(layers.fov);
L.polyline([pole,arc[0]],{color:'#7fd4aa',opacity:.42,weight:1.1,interactive:false}).addTo(layers.fov);
L.polyline([pole,arc.at(-1)],{color:'#7fd4aa',opacity:.42,weight:1.1,interactive:false}).addTo(layers.fov);
L.marker(pole,{interactive:false,keyboard:false,icon:L.divIcon({className:'pole',iconSize:[32,32],
  html:'<svg class="icon"><use href="#camera"/></svg><b>전봇대 01</b>'})}).addTo(layers.fov);
const markers=new Map();
const colors={ok:'#66c397',out:'#ed7166',late:'#ed7166',block:'#efb755',gap:'#b59adc',closed:'#7cabe7',unknown:'#ccd4de',prep:'#9facbd',empty:'#9facbd'};
function makePins() {
  for(const marker of markers.values()) marker.remove();
  markers.clear();
  for(const s of STORES) {
    const named=visible(s.id), inView=!!NAMES[s.id], label=NAMES[s.id]||s.name;
    const icon=L.divIcon({className:'shop',iconSize:[28,28],html:
      `<div class="pin${named&&inView?'':' outside'}">${named&&inView?s.id:''}</div>`+
      (named&&inView?`<span class="pinlabel ${s.side<0?'left':''}">${label}</span>`:'')});
    const marker=L.marker(coords(s),{icon,title:named&&inView?label:''}).addTo(map);
    marker.getElement().setAttribute('aria-label',named?label:'익명 점포');
    marker.on('click',()=>{
      if(role==='gu') return anonNote();
      if(!visible(s.id)) return note('다른 점포의 정보는 비공개입니다.');
      if(!inView) return note(label+' · 전봇대 01 시야 밖');
      showTab($('#storesTab'));
      selectStore(focusId===s.id?null:s.id);
    });
    markers.set(s.id,marker);
  }
}
const problem=v=>['out','block','late'].includes(v);
function paintPins() {
  const st=statusAt(T);
  for(const [id,m] of markers) {
    if(!visible(id)) continue;
    const v=['closed','gap','prep'].includes(st[id]) ? st[id] : (NAMES[id] && scene?.zones.find(z=>z.id===id)?.status) || st[id];
    const el=m.getElement();
    el.style.setProperty('--status',colors[v]);
    el.classList.toggle('selected',focusId===id);
    el.classList.toggle('alert',problem(v));
  }
}
// ---------- 생활인구 → 보행자 수 ----------
let POP = null, ROADS = [];
const popAt = t => { if (!POP) return null; const h = (18 + Math.floor(t / 60)) % 24, h2 = (h + 1) % 24, f = (t % 60) / 60;
  if (!POP[h]) return null; const a = POP[h], b = POP[h2] || POP[4]; return { fs: a.fri_sat + (b.fri_sat - a.fri_sat) * f, base: POP[4].fri_sat }; };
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


new ResizeObserver(()=>{map.invalidateSize();resize();}).observe($('#mapwrap'));
let spawnAcc=0;
function walk(dt) {
  if(!ROADS.length || cv.hidden) return;
  const p=popAt(T);
  const target=LIVE && CITY ? Math.min(650,Math.round((CITY.min+CITY.max)/80)) :
    p ? Math.round(650*p.fs/Math.max(...Object.values(POP).map(v=>v.fri_sat))) : 0;
  while(walkers.length<target) walkers.push(newWalker(LIVE&&Math.random()<.5));
  walkers.length=target;
  if(LIVE && CITY) {
    spawnAcc+=dt*((CITY.sub?.off10||0)+(CITY.bus?.off10||0))*.015/1000;
    while(spawnAcc>=1 && walkers.length) {spawnAcc--;walkers[Math.floor(Math.random()*target)]=newWalker(true);}
  }
  ctx.clearRect(0,0,cv.width,cv.height);
  for(const w of walkers) {
    const pt=map.latLngToContainerPoint(stepWalker(w,dt));
    ctx.beginPath();ctx.fillStyle=w.born?'#9ac6ff44':'#dbe7f826';ctx.arc(pt.x,pt.y,3.4,0,7);ctx.fill();
    ctx.beginPath();ctx.fillStyle=w.born?'#c9e0ff':'#e6eefacc';ctx.arc(pt.x,pt.y,1.4,0,7);ctx.fill();
  }
}

// 열린데이터. 원문 객체를 보관해 구청 리포트에도 그대로 넘긴다.
let localStatic=false;
async function readJSON(path) {
  try {
    const res=await fetch(path,{signal:AbortSignal.timeout(5000)});
    // 로컬 Python 정적 서버에는 /api 프록시가 없다. 같은 주소라도 개발 프록시가 있으면 갱신한다.
    if(['localhost','127.0.0.1','[::1]'].includes(location.hostname) && res.headers.get('server')?.startsWith('SimpleHTTP/')) localStatic=true;
    if(res.ok) return await res.json();
  } catch { /* 저장본 또는 빈 상태로 표시 */ }
  return null;
}
const streets={OC3CL200118:'남부순환로257가길',V02Q1940194:'동작대로13길'};
const street=s=>streets[s.serial]||s.dong||'인근 센서';
const range=nums=>[...new Set([Math.min(...nums),Math.max(...nums)])].join('~');
const sensors=()=>SDOT?.sensors?.filter(s=>Number.isFinite(s.noise_avg))||[];
const source=d=>d?.live?'실시간':'저장본';
const node=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;return el;};
function noiseMap() {
  layers.noise.clearLayers();
  for(const s of sensors()) {
    if(!Number.isFinite(s.lat)||!Number.isFinite(s.lon)) continue;
    const pos=[s.lat,s.lon];
    L.marker(pos,{icon:L.divIcon({className:'meter',iconSize:[72,28],html:'▥　'+s.noise_avg+' dB'})})
      .bindTooltip(node('span',street(s))).addTo(layers.noise);
  }
}
function trafficMap() {
  layers.traffic.clearLayers();
  for(const link of CITY?.traffic?.links||[]) {
    if(link.g?.length>1) L.polyline(link.g,{weight:4,opacity:.8,color:({'원활':colors.ok,'서행':colors.block,'정체':colors.out})[link.idx]||colors.empty})
      .bindTooltip(node('span',`${link.road} ${link.idx} ${link.spd}km/h · ${source(CITY)}`)).addTo(layers.traffic);
  }
  EXIT_SPOTS=(CITY?.exits||[]).map(e=>nearestOnRoads(e.lat,e.lon)).filter(Boolean);
}
async function fetchSources() {
  const [city,sdot]=await Promise.all(['citydata','sdot'].map(k=>readJSON('/api/'+k)));
  if(city?.live && city.level) {CITY=city;trafficMap();scheduleAlerts();}
  if(sdot?.live && sdot.sensors?.length) {SDOT={...sdot,baseline:sdot.baseline||SDOT?.baseline};noiseMap();}
  refresh();
}
async function startData() {
  const files=['citydata_snapshot','sdot_snapshot','last_train_snapshot','night_sales_snapshot','sadang_pop','sadang_restaurants','roads_lite','sadang_buildings'];
  let BLDGS;
  [CITY,SDOT,TRAINS,SALES,POP,RESTN,ROADS,BLDGS]=await Promise.all(files.map(f=>readJSON('data/'+f+'.json')));
  ROADS ||= [];
  drawBuildings(BLDGS);
  drawRoads();
  for(const [lat,lon] of RESTN?.pts||[]) {
    L.circleMarker([lat,lon],{pane:'glow',radius:8.5,fillColor:'#f4b95a',stroke:false,fillOpacity:.075,interactive:false}).addTo(layers.restaurants);
    L.circleMarker([lat,lon],{pane:'glow',radius:2,fillColor:'#ffd787',stroke:false,fillOpacity:.62,interactive:false}).addTo(layers.restaurants);
  }
  scheduleAlerts();
  noiseMap();trafficMap();refresh();
  if(localStatic) return;
  await fetchSources();
  setInterval(fetchSources,300000);
}
function stamp(d) {
  if(!d) return '자료 없음';
  const fetched=d.fetched?.endsWith('Z')?new Date(Date.parse(d.fetched)+9*3600000).toISOString().slice(0,16).replace('T',' '):d.fetched;
  return [source(d),d.time,fetched&&fetched+' 수집'].filter(Boolean).join(' · ');
}
function renderData() {
  const c=cityNow(), p=popAt(T), count=p?Math.round(p.fs).toLocaleString('ko-KR')+'명':'—';
  $('#cityLv').textContent=c?.level||'—';
  $('#cityLv').style.color=alertMin()===1?colors.block:colors.ok;
  const cityRange=c?`${(c.min/10000).toFixed(1)}~${(c.max/10000).toFixed(1)}만 명`:'';
  $('.station').title=[cityRange,c?source(CITY):'',c!==CITY?'시간대 예측':''].filter(Boolean).join(' · ');
  const train=(line,dir)=>TRAINS?.trains?.find(t=>t.line===line+'호선'&&t.dir===dir&&t.dow==='평일')?.last||'—';
  const rows=sensors(), values=rows.map(s=>s.noise_avg);
  const data=[
    ['혼잡도',c?.level,`이탈 알림 ${alertMin()===1?'3분 → 1분':'기본 3분'}`,'서울시 실시간 도시데이터 · OA-21285',stamp(CITY)],
    ['생활인구',count,'사당1동 · 금·토 평균','서울 생활인구 행정동 · OA-23016','저장본 · 2026년 11월 기준'],
    ['평일 막차',`2호선 ${train(2,'내선')} · ${train(2,'외선')}`,`4호선 ${train(4,'상행')} · ${train(4,'하행')}`,'서울교통공사 첫차·막차 · OA-15492',stamp(TRAINS)],
    ['S-DoT',values.length?range(values)+' dB':'—',rows.map(s=>street(s)+' '+s.noise_avg).join(' · '),'S-DoT 환경정보 · OA-22833',stamp(SDOT)],
    ['야간매출',SALES?`${(SALES.night_share_pub*100).toFixed(1)}%`:'—','호프·간이주점 · 21~06시','추정매출 상권 · OA-15572',stamp(SALES)],
    ['인허가',RESTN?.pts?RESTN.pts.length+'곳':'—','사당1동 주변 일반음식점','동작구 일반음식점 인허가 · OA-18671',stamp(RESTN)]
  ];
  const grid=$('.sources'), sheet=$('#citations');
  grid.replaceChildren();sheet.replaceChildren();
  for(const [label,value,explain,origin,date] of data) {
    const cell=node('div',''),row=node('p','');
    cell.append(node('b',label),node('strong',value||'—'),node('small',explain));
    row.append(node('b',label),node('span',origin||'—'),node('small',date));
    if(role!=='gu') grid.append(cell);
    sheet.append(row);
  }
}
function renderDistrict() {
  if(role!=='gu') return;
  const comp=compliance(T);
  const state={
    timeLabel:timeLabel(),dateLabel:'2026년 12월 18일 금요일',live:LIVE,storeCount:STORES.length,
    complianceRate:comp.rate,selfFixed:comp.self,violations:comp.viol,gapMinutes:gapMinutesAt(T),
    closedCount:closedCountAt(T),pop:POP,city:CITY,sdot:SDOT,sales:SALES,trains:TRAINS,
    alertMin:alertMin(),alertBaseMin:3,chainOk:!tampered&&lastVerifyOk,chainCount:chain.length,
    chainHash:anchor?anchor.slice(0,4)+'…'+anchor.slice(-4):'—'
  };
  const root=$('#districtReport');
  if(window.DistrictReport?.render) window.DistrictReport.render(root,state);
  else root.textContent=`사당1동 익명 집계 · 준수율 ${comp.rate??'—'}% · 자진 시정 ${comp.self}건 · 철수 ${state.closedCount}곳`;
}

// 메인 CCTV는 Geo의 수학 함수만 사용한다. 민원 다이얼로그의 Geo.mount 상태와 분리한다.
const video=$('#stageVid'), canvas=$('#stageOv'), context=canvas.getContext('2d');
const sceneSelect=$('#sceneSelect'), seek=$('#stageSeek');
const labels={ok:'정상',out:'이탈',block:'침범',unknown:'경계',late:'마감 잔류',empty:'대상 없음'};
let scene=null, focusId=null, sceneKey='', sceneGen=0, held=null;
const clips=()=>EVENTS.filter(e=>e.cam && visible(e.s));
const normal={t:0,s:'B',k:'fix',cam:{v:'alley_pocha_fix',mode:'ok'}};
const clipKey=e=>e.t+':'+e.cam.v;
function buildCards() {
  sceneSelect.replaceChildren();
  for(const e of clips()) {
    const title=e.cam.closed?'마감 후 잔류':NAMES[e.s]+' '+({fix:'자진 시정',closed:'철수',block:'보행로 침범',out:'이탈'})[e.k];
    sceneSelect.add(new Option(hhmm(e.t)+' '+title,clipKey(e)));
  }
  $('.tags').replaceChildren();
  if(role==='gu') return;
  for(const id of IDS) {
    const b=document.createElement('button');
    if(!visible(id)) {b.disabled=true;b.textContent='타 점포 비공개';}
    else {
      b.dataset.store=id;
      b.innerHTML=`<b><i>${id}</i>${NAMES[id]}</b><span>분석 중</span><strong></strong>`;
      b.onclick=()=>selectStore(focusId===id?null:id);
    }
    $('.tags').append(b);
  }
}
// 점포별 감지와 후속 알림을 한 건으로 묶는다. 미래 사건은 상태나 내보내기에 쓰지 않는다.
const graceMin=3;
const storeName=id=>NAMES[id]||S[id].name;
const queueButton=$('#queueBtn'), queuePanel=$('#queuePanel');
let queueFilter='전체';
function overview() {
  const states=statusAt(T);
  const active=Object.values(states).filter(v=>v!=='prep'&&v!=='closed');
  const normal=active.filter(v=>v==='ok').length;
  return {states,operating:active.length,normal,rate:active.length?100*normal/active.length:null};
}
function summary() {
  const root=$('.summary');
  root.replaceChildren();
  if(role!=='council') return;
  const {states,operating,normal,rate}=overview();
  const units=node('span','');
  units.id='units';
  for(const {id} of STORES) {
    const mark=node('i',''), state=states[id];
    mark.title=storeName(id)+' · '+(KLABEL[state]||({prep:'준비 중',ok:'정상'})[state]);
    mark.style.background=colors[state];
    units.append(mark);
  }
  const sep=()=>{const el=node('span','·');el.className='sep';return el;};
  root.append(`오늘 운영 ${operating}곳`,sep(),`${normal}곳 정상`,sep(),node('b',rate===null?'—':rate.toFixed(1)+'%'),units);
}
function incidents() {
  const rows=[], pending=new Map();
  for(const e of EVENTS) {
    if(e.t>T) break;
    if(e.s==='*'||!visible(e.s)) continue;
    const row=pending.get(e.s);
    if(!e.cont && ['out','block','gap'].includes(e.k)) {
      const item={start:e,target:e,sent:e.push?e:null};
      rows.push(item);
      pending.set(e.s,item);
    } else if(row && e.cont) {
      if(e.push) row.sent=e;
      if(e.cam) row.target=e;
    } else if(row && ['fix','closed'].includes(e.k)) {
      row.end=e;
      if(e.cam) row.target=e;
      pending.delete(e.s);
    }
  }
  for(const row of rows) {
    const {start,end,sent}=row;
    if(start.k==='gap') {
      row.status='공백';
      row.note=end?`화각 가림 · ${end.t-start.t}분 뒤 기록 재개`:'화각 가림 · 기록 중단';
    } else if(end) {
      row.status='정리됨';
      row.note=end.m;
    } else {
      row.notify=sent?.t??start.t+alertMin();
      row.left=clamp(row.notify+graceMin-T,0,graceMin);
      row.status=row.left?'알림 중':'확인 필요';
      row.note=!sent?`${hhmm(row.notify)} 알림 예정 · 유예 ${graceMin}분`:
        row.left?`사장님 알림 · ${row.left}분 남음`:'알림 후 유예 종료';
    }
  }
  return rows.reverse();
}
function progress(row) {
  const bar=node('span',''),fill=node('i','');
  bar.className='hair';
  fill.style.width=100*row.left/(row.notify-row.start.t+graceMin)+'%';
  bar.append(fill);
  return bar;
}
function showSteps(rows) {
  const root=$('#steps');
  root.replaceChildren();
  if(!focusId||role==='gu') return;
  const row=rows.find(r=>r.start.s===focusId);
  if(row?.left==null) {
    const status=statusAt(T)[focusId];
    const msg={prep:'운영 준비 중',closed:'철수 완료',gap:'화각 가림 · 기록 공백'}[status] ||
      (row?.end?hhmm(row.end.t)+(row.status==='공백'?' 기록 재개':' 정리 완료'):'정상 운영 중');
    const line=node('div','');
    line.className='row';
    line.append(node('b',storeName(focusId)),node('small',msg));
    root.append(line);
    return;
  }
  const steps=node('div','');
  steps.className='steps';
  steps.innerHTML=`<b>1. 감지 <time>${hhmm(row.start.t)}</time></b><hr class="complete">
    <b class="${row.left?'current':''}">2. 사장님 알림 ${row.sent?'발송':'예정'} <time>${hhmm(row.notify)}</time>
    <span>· ${row.left?row.left+'분 남음':'유예 종료'}</span></b><hr>
    <b class="${row.left?'waiting':'current'}">3. ${row.left?'정리 / 확인':'확인 필요'}</b>`;
  root.append(steps,progress(row));
}
function updateQueue(rows) {
  const results=$('#results');
  queueButton.hidden=role!=='council';
  const count=rows.filter(r=>r.left!=null).length;
  queueButton.textContent='대기 '+count;
  queueButton.classList.toggle('empty',!count);
  if(queueButton.hidden||queuePanel.hidden) {results.replaceChildren();return;}
  for(const btn of $('#filters').children) btn.setAttribute('aria-pressed',String(queueFilter===btn.textContent));
  const tones={'알림 중':colors.out,'확인 필요':colors.block,'정리됨':colors.ok,'공백':colors.unknown};
  const list=[];
  for(const row of rows) {
    if(queueFilter!=='전체'&&queueFilter!==row.status) continue;
    // 배속 재생 중에도 동일한 사건의 버튼을 유지해 클릭과 키보드 포커스를 보존한다.
    const item=results.querySelector('[data-incident="'+row.start.t+'"]')||node('button','');
    const info=node('div',''),state=node('span',row.status);
    item.dataset.incident=row.start.t;
    item.className='record';
    state.className='state';
    state.style.setProperty('--tone',tones[row.status]);
    info.append(node('b',storeName(row.start.s)),node('small',row.note));
    if(row.left) info.append(progress(row));
    item.replaceChildren(node('time',hhmm(row.target.t)),info,state);
    item.onclick=()=>jump(row.target);
    list.push(item);
  }
  if(!list.length) {
    const empty=node('div','해당 기록이 없습니다.');
    empty.className='noResults';
    list.push(empty);
  }
  if(results.children.length!==list.length||list.some((el,i)=>el!==results.children[i])) results.replaceChildren(...list);
}
function toggleQueue(open) {
  queuePanel.hidden=!open||role!=='council';
  queueButton.setAttribute('aria-expanded',String(!queuePanel.hidden));
  if(queuePanel.hidden) {$('#results').replaceChildren();return;}
  $('#sourceMenu').open=$('#layerMenu').open=false;
  queueFilter='전체';
  updateQueue(incidents());
  $('#results').scrollTop=0;
}
queueButton.onclick=()=>toggleQueue(queuePanel.hidden);
$('#dismiss').onclick=()=>{toggleQueue(false);queueButton.focus();};
for(const button of $('#filters').children) button.onclick=()=>{
  queueFilter=button.textContent;
  updateQueue(incidents());
  $('#results').scrollTop=0;
};

function syncFocus() {
  const id=role==='council'?focusId:null;
  const header=$('#ownerLink'), local=$('#ownerLocal');
  header.href=id?'owner.html?store='+id:'owner.html';
  if(id) {
    local.href=header.href;
    local.textContent=storeName(id)+' 앱 ↗';
    header.title=local.textContent;
  } else {
    header.removeAttribute('title');
    local.removeAttribute('href');
    local.replaceChildren();
  }
  $('#opsView').classList.toggle('focus',!!id);
  canvas.classList.toggle('editing',!!id&&overlay.permit);
  for(const card of $('.tags').children) card.setAttribute('aria-pressed',String(card.dataset.store===id));
}

function selectStore(id) {
  if(role==='gu') return;
  focusId=role==='owner'?'B':id;
  held=null;
  syncFocus();
  showSteps(incidents());
  syncInputs();
  drawStage(true);
  paintPins();
}
sceneSelect.onchange=()=>{
  const e=clips().find(e=>clipKey(e)===sceneSelect.value);
  if(e) jump(e);
};
function stopStage() {
  sceneGen++;scene=null;sceneKey='';held=null;
  video.onloadedmetadata=null;video.onerror=null;
  video.pause();video.removeAttribute('src');video.load();
  canvas.width=0;
  $('#storeDetailBar').hidden=true;
  for(const id of ['precision','stageTime','stageNote']) $('#'+id).textContent='';
}
async function loadScene(rows) {
  if(role==='gu') return;
  const pending=rows.find(r=>!r.end&&!r.target.cam);
  if(pending) {
    const gap=pending.status==='공백', key='missing:'+pending.start.t;
    if(sceneKey===key) return;
    stopStage();
    sceneKey=key;
    syncInputs();
    const label=gap?'화각 가림 · 기록 공백':'시야 밖 · 해당 시각 영상 없음';
    sceneSelect.querySelector('option[value="before"],option[value="missing"]')?.remove();
    sceneSelect.add(new Option(hhmm(pending.start.t)+' '+label,'missing',false,true),0);
    $('#stageNote').hidden=false;
    $('#stageNote').textContent=label;
    seek.disabled=$('#stagePlay').disabled=true;
    for(const card of document.querySelectorAll('.tags [data-store]')) {
      card.querySelector('span').textContent=gap?'기록 공백':'영상 없음';
      card.querySelector('strong').textContent='—';
      card.style.setProperty('--status',colors.empty);
      card.classList.remove('alert');
    }
    return;
  }
  sceneSelect.querySelector('option[value="missing"]')?.remove();
  seek.disabled=$('#stagePlay').disabled=false;
  const current=clips().findLast(e=>e.t<=T);
  const e=current||normal, key=current?clipKey(current):'before';
  if(sceneKey===key) return;
  stopStage();
  const gen=sceneGen;
  sceneKey=key;
  sceneSelect.querySelector('option[value="before"]')?.remove();
  if(!current) sceneSelect.add(new Option('첫 사건 전 · 정상 예시','before',false,true),0);
  sceneSelect.value=key;
  $('#stageNote').hidden=false;
  $('#stageNote').textContent='영상 불러오는 중';
  for(const b of document.querySelectorAll('.tags [data-store]')) {
    b.classList.remove('alert');
    b.querySelector('span').textContent='분석 중';
    b.querySelector('strong').textContent='';
  }
  try {
    const next=await Geo.load(e,async()=>null);
    if(gen!==sceneGen||role==='gu') return;
    if(!next.zones) throw Error('판정 데이터 없음');
    scene=next;
    seek.max=scene.m.frames.length-1;
    video.onloadedmetadata=()=>{
      if(gen!==sceneGen) return;
      // 첫 컷은 변화 전, 중간 컷부터 선택한 사건의 실제 장면이다.
      video.currentTime=Math.floor(scene.m.frames.length/2)/scene.m.fps;
      $('#stageNote').hidden=!!current;
      $('#stageNote').textContent=current?'':'첫 사건 전 · 정상 예시';
      if(current) video.play().catch(()=>{});
      else video.pause();
      drawStage(true);
    };
    video.onerror=()=>{if(gen===sceneGen){$('#stageNote').hidden=false;$('#stageNote').textContent='영상 재생 불가';}};
    video.src='media/'+e.cam.v+'.mp4';
    selectStore(focusId);
  } catch {
    if(gen===sceneGen) {$('#stageNote').textContent='판정 자료를 불러올 수 없습니다.';sceneKey='';}
  }
}
const fmt=s=>pad(Math.floor(s/60))+':'+(s%60).toFixed(1).padStart(4,'0');
video.onplay=video.onpause=()=>$('#stagePlay').textContent=video.paused?'▶':'Ⅱ';
$('#stagePlay').onclick=()=>{if(scene) video.paused?video.play().catch(()=>{}):video.pause();};
seek.oninput=()=>{if(scene){video.pause();video.currentTime=+seek.value/scene.m.fps;drawStage(true);}};
function judgeFrame(index) {
  const {g,m,e,zones}=scene;
  for(const z of zones) z.items=[];
  for(const item of m.frames[index]) {
    if(item.c==='person') continue;
    const p=item.foot||[(item.b[0]+item.b[2])/2,item.b[3]];
    const q=Geo.project(g.H_img2ground,p);
    if(!q || !Geo.measure(p,g.ground_poly).inside) continue;
    const z=zones.find(({assign_bounds_m:[l,b,r,t]})=>q[0]>=l&&q[0]<=r&&q[1]>=b&&q[1]<=t);
    if(z&&visible(z.id)) z.items.push(item);
  }
  const pixels=[];
  for(const z of zones) {
    if(!visible(z.id)) continue;
    z.items.sort((a,b)=>a.id-b.id);
    z.results=Geo.judge({...z,g,e}).map((o,i)=>{
      const {inside,cm}=Geo.measure(o.q,z.zone);
      pixels.push(Geo.pixelCm(g,o.p,o.q,1));
      return {...o,item:z.items[i],cm:inside?-cm:cm};
    });
    z.status=['late','block','out','unknown','ok'].find(v=>z.results.some(o=>o.v===v))||'empty';
    const peak=z.results.length?Math.max(...z.results.map(o=>o.cm)):null;
    const b=$('.tags [data-store="'+z.id+'"]');
    b.style.setProperty('--status',colors[z.status]);
    b.classList.toggle('alert',problem(z.status));
    b.querySelector('span').textContent=labels[z.status];
    b.querySelector('strong').textContent=peak===null?'—':signed(peak)+' cm';
  }
  pixels.sort((a,b)=>a-b);
  const i=Math.floor(pixels.length/2), median=pixels.length%2?pixels[i]:(pixels[i-1]+pixels[i])/2;
  $('#precision').textContent=(Number.isFinite(median)?'1px ≈ '+median.toFixed(1)+'cm':'거리 미산정')+' · 축척 ±'+g.scale.uncertainty_pct+'% · ';
  paintPins();
}
const signed=n=>(n>0?'+':'')+n;
const overlay={permit:true,walk:true,detect:true};
for(const button of document.querySelectorAll('.caption .layer')) {
  button.onclick=()=>{
    const key=button.dataset.layer;
    overlay[key]=!overlay[key];
    button.setAttribute('aria-pressed',String(overlay[key]));
    held=null;
    canvas.classList.toggle('editing',!!focusId&&overlay.permit);
    drawStage(true);
  };
}
function drawStage(force=false) {
  if(!scene||role==='gu'||video.readyState<1) return;
  const {m,g,zones}=scene, index=Math.min(m.frames.length-1,Math.floor(video.currentTime*m.fps));
  const w=canvas.clientWidth,h=canvas.clientHeight,d=devicePixelRatio||1;
  if(!w||!h) return;
  const tc=fmt(video.currentTime)+' / '+fmt(video.duration);
  if($('#stageTime').textContent!==tc) $('#stageTime').textContent=tc;
  if(!force&&scene.frame===index&&canvas.width===Math.round(w*d)&&canvas.height===Math.round(h*d)) return;
  scene.frame=index;seek.value=index;
  judgeFrame(index);
  canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  const c=context;
  c.scale(d,d);c.lineJoin='round';
  const xy=([x,y])=>[x*w,y*h];
  const project=p=>xy(Geo.project(g.H_ground2img,p));
  const dot=([x,y],color,r)=>{
    c.beginPath();c.arc(x,y,r,0,7);c.fillStyle=color;c.fill();c.strokeStyle='#101720';c.lineWidth=1.2;c.stroke();
  };
  const path=(points,stroke,fill)=>{
    c.beginPath();
    points.map(project).forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));
    if(fill) {c.closePath();c.fillStyle=fill;c.fill();}
    c.strokeStyle=stroke;c.lineWidth=1.6;c.stroke();
  };
  const badges=[];
  for(const z of zones) {
    if(!visible(z.id)) continue;
    const active=focusId===z.id;
    c.globalAlpha=focusId && !active ? .22 : 1;
    if(overlay.permit) path(z.zone,'#58dc92','#58dc921c');
    if(overlay.walk) {c.setLineDash([7,5]);path(z.walk,'#ff796b');c.setLineDash([]);}
    if(!overlay.detect || (focusId&&!active)) continue;
    for(const o of z.results) {
      const color=colors[o.v];
      const [x,y,r,b]=o.item.b;
      if(o.v==='unknown') {
        c.save();
        c.setLineDash([3,4]);c.strokeStyle='#d1dbe49c';c.lineWidth=1;
        c.strokeRect(x*w,y*h,(r-x)*w,(b-y)*h);
        c.restore();
        continue;
      }
      if(o.v==='ok') { dot(xy(o.p),color,2.2);continue; }
      c.strokeStyle=color;c.lineWidth=1.6;
      c.strokeRect(x*w,y*h,(r-x)*w,(b-y)*h);
      badges.push({x:(z.store_side==='left'?r:x)*w,y:(y+b)*h/2,
        dir:z.store_side==='left'?1:-1,color,text:`${z.id} ${signed(o.cm)}cm`});
    }
  }
  c.globalAlpha=1;
  const taken=[], size=w<480?10:12, height=size+8;
  c.font=`bold ${size}px Consolas,monospace`;c.textBaseline='middle';c.textAlign='center';
  for(const tag of badges) {
    const {x,y,dir,color,text}=tag,bw=c.measureText(text).width+12;
    let left,top,found=false;
    for(const direction of [dir,-dir]) {
      left=clamp(direction===1?x+12:x-12-bw,2,w-bw-2);
      for(let step=0;step<32;step++) {
        top=y-height/2+Math.ceil(step/2)*(step%2?1:-1)*(height+3);
        if(top<1||top+height>h-1||taken.some(t=>Math.abs(t.y-top)<height+2&&left<t.x+t.w+2&&left+bw+2>t.x)) continue;
        found=true;break;
      }
      if(found) break;
    }
    if(!found) continue;
    taken.push({x:left,y:top,w:bw});
    c.strokeStyle=color;c.beginPath();c.moveTo(x,y);c.lineTo(left+bw/2,top+height/2);c.stroke();
    c.fillStyle=color;c.fillRect(left,top,bw,height);c.fillStyle='#101720';c.fillText(text,left+bw/2,top+height/2);
  }
  if(focusId && overlay.permit) focused()?.zone.forEach(p=>dot(project(p),'#58dc92',4));
}
const focused=()=>scene?.zones.find(z=>z.id===focusId);
function syncInputs() {
  const z=focused();
  $('#storeDetailBar').hidden=!focusId;
  for(const field of document.querySelectorAll('.controls input,#resetZone')) field.disabled=!z;
  if(!z) {$('#depth').value=$('#clearance').value='';return;}
  const meters=n=>n.toFixed(2).replace(/0$/,'');
  $('#depth').value=z.edited?'':meters(z.depth);
  $('#depth').placeholder='직접';
  $('#clearance').value=meters(z.clear);
}
for(const input of [$('#depth'),$('#clearance')]) {
  input.oninput=()=>{
    const z=focused();
    if(!z||!input.validity.valid||!Number.isFinite(input.valueAsNumber)) return;
    const depth=input.id==='depth';
    const next=Geo.scenario({zone:z},scene.e.cam.mode,depth?input.valueAsNumber:z.depth,depth?z.clear:input.valueAsNumber);
    Object.assign(z,depth?{...next,edited:false}:{walk:next.walk,clear:next.clear});
    drawStage(true);
  };
  input.onchange=syncInputs;
}
$('#resetZone').onclick=()=>{
  const z=focused();
  if(z) {Object.assign(z,Geo.scenario({zone:z},scene.e.cam.mode),{edited:false});syncInputs();drawStage(true);}
};
function pointer(ev) {
  const r=canvas.getBoundingClientRect();
  return [(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height];
}
canvas.onpointerdown=ev=>{
  const z=focused();
  if(!z||!overlay.permit) return;
  const [x,y]=pointer(ev);
  const ds=z.zone.map(p=>{
    const [a,b]=Geo.project(scene.g.H_ground2img,p);
    return Math.hypot((a-x)*canvas.clientWidth,(b-y)*canvas.clientHeight);
  });
  if(Math.min(...ds)>18) return;
  held={id:ev.pointerId,index:ds.indexOf(Math.min(...ds))};
  canvas.setPointerCapture(ev.pointerId);ev.preventDefault();
};
canvas.onpointermove=ev=>{
  if(held?.id!==ev.pointerId) return;
  const z=focused(),p=Geo.project(scene.g.H_img2ground,pointer(ev));
  const [l,b,r,t]=scene.g.bev_extent_m;
  if(!p||p[0]<l||p[1]<b||p[0]>r||p[1]>t) return;
  const poly=z.zone.slice();poly[held.index]=p;
  const turns=poly.map(([x,y],i)=>{
    const [a,b]=poly[(i+1)%4],[u,v]=poly[(i+2)%4];
    return (a-x)*(v-y)-(b-y)*(u-x);
  });
  if(turns.some(n=>n*turns[0]<=0)) return;
  z.zone=poly;z.edited=true;syncInputs();drawStage(true);
};
canvas.onlostpointercapture=()=>held=null;

// 시연용 서버 기록과 폰 사본을 분리한다. 역할 전환은 검증 상태를 초기화하지 않는다.
let chain=[],phone=[],anchor=null,tampered=false,lastVerifyOk=true,badIndex=-1,chainGen=0,recordKey='';
let chainReady=Promise.resolve();
const sha = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const zero='0'.repeat(64);
async function hashes(records) {
  let prev=zero;
  const next=[];
  for(const r of records) {
    const h=await sha(prev+JSON.stringify(r));
    next.push({r,prev,h});prev=h;
  }
  return next;
}
async function syncChain() {
  const records=EVENTS.filter(e=>e.t<=T&&e.s!=='*').map(e=>({t:hhmm(e.t),store:e.s,kind:e.k,note:e.m}));
  const key=JSON.stringify(records);
  if(key===recordKey) return;
  recordKey=key;
  const gen=++chainGen;
  if(!crypto.subtle) {lastVerifyOk=false;drawChain();return;}
  chainReady=hashes(records);
  const next=await chainReady;
  if(gen!==chainGen) return;
  chain=next;phone=next.map(c=>c.h);anchor=phone.at(-1)||null;
  badIndex=-1;tampered=false;lastVerifyOk=true;
  drawChain();renderDistrict();
}
function drawChain() {
  const list=$('#chain');
  list.replaceChildren();
  if(role==='gu') return;
  const state=$('#chainState');
  state.textContent=!crypto.subtle?'검증 불가':!lastVerifyOk?'변조 적발':tampered?'수정됨 · 검증 필요':chain.length?'사장님 폰 사본 대조 일치':'기록 대기';
  state.style.color=lastVerifyOk&&!tampered?colors.ok:colors.out;
  chain.forEach(({r,h},i)=>{
    if(!visible(r.store)) return;
    const li=node('li',`${r.t}　${r.store} · ${KLABEL[r.kind]}　${h.slice(0,12)}… ${badIndex===i?'사본 불일치':''}`);
    if(i===badIndex) li.style.color=colors.out;
    list.prepend(li);
  });
}
async function tamper(rehash) {
  if(role!=='council') return;
  const i=chain.findIndex(c=>c.r.store==='B'&&c.r.t==='21:43');
  if(i<0) return note('21:43 이후 이탈 기록이 필요합니다.');
  const gen=++chainGen;
  chain[i].r={...chain[i].r,kind:'fix',note:'정상으로 수정'};
  tampered=true;badIndex=-1;
  if(rehash) {
    chainReady=hashes(chain.map(c=>c.r));
    const next=await chainReady;
    if(gen!==chainGen) return;
    chain=next;anchor=chain.at(-1).h;
  }
  drawChain();renderDistrict();
  if(role==='council') note(rehash?'수정한 서버 기록의 해시를 재계산했습니다. 사본과 대조해 보세요.':'첫 이탈 기록을 정상으로 바꿨습니다. 검증을 눌러 보세요.');
}
$('#tamper').onclick=()=>tamper(false);
$('#tamperAll').onclick=()=>tamper(true);
$('#verify').onclick=async()=>{
  if(role==='gu'||!crypto.subtle) return;
  const gen=chainGen, next=await hashes(chain.map(c=>c.r));
  if(gen!==chainGen) return;
  const broken=chain.findIndex((c,i)=>c.h!==next[i].h||c.prev!==next[i].prev);
  badIndex=broken>=0?broken:chain.findIndex((c,i)=>c.h!==phone[i]);
  lastVerifyOk=badIndex<0 && phone.length===chain.length && (next.at(-1)?.h||null)===anchor;
  drawChain();renderDistrict();
  if(role!=='gu') note(!chain.length?'검증할 기록이 없습니다.':lastVerifyOk?'검증 통과 · 사장님 폰 사본과 일치':broken>=0?'변조 적발 · 해시 연결이 끊겼습니다.':'변조 적발 · 사장님 폰 사본과 다릅니다.');
};
async function exportRecords() {
  if(role!=='council') return;
  if(!crypto.subtle) return note('SHA-256을 사용할 수 없어 기록을 내보낼 수 없습니다.');
  // 새 시각의 체인이 계산되는 동안 이전 시각의 해시가 섞이지 않게 한다.
  const gen=chainGen;
  await chainReady;
  if(role!=='council') return;
  if(gen!==chainGen) return note('기록이 변경되었습니다. 다시 내보내 주세요.');
  const events=EVENTS.filter(e=>e.t<=T).map(e=>({...e,time:hhmm(e.t)}));
  const data={area:'사당1동',simulation:true,t:T,time:hhmm(T),summary:overview(),events,
    chain,anchor,algorithm:'SHA-256',tampered,lastVerifyOk};
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.download='나이트로그_사당1동_'+data.time.replace(':','')+'.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
  note(`기록 ${events.length}건 · JSON 다운로드 시작`);
}
for(const button of document.querySelectorAll('.export')) button.onclick=exportRecords;
$('#report').onclick=()=>{
  if(role==='gu') return;
  if(tampered || !lastVerifyOk) return note('무결성을 확인할 수 없어 소명 리포트를 열 수 없습니다.');
  const events=EVENTS.filter(e=>e.s==='B'&&e.t<=T),p=popAt(220),c=cityNow();
  const data={store:NAMES.B,date:'금요일 밤(시뮬레이션)',ev:events.map(e=>({t:hhmm(e.t),k:KLABEL[e.k],m:e.m})),
    closed:events.find(e=>e.k==='closed')?.m||'—',outMin:clamp(T-223,0,4),gapMin:0,rate:compliance(T).rate,
    hash:(anchor||'').slice(0,16),pop:p?Math.round(p.fs):null,city:c?`${c.level} ${c.min}~${c.max}명 (${c.t||c.time})`:''};
  const payload=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data))));
  open('report.html#'+encodeURIComponent(payload),'_blank','noopener');
};

// desk.js는 민원을 선택할 때만 anon을 해제한다. 비동기 로딩 전후에 모두 검사한다.
const dlg=$('#cam'),vid=$('#vid'),ov=$('#ov');
let cam=null,camGen=0,wasPlaying=false;
const deskOpen=()=>document.body.classList.contains('deskopen');
function mayOpen(e) {
  if(!Geo.canOpen()||!e?.cam) return false;
  if(role!=='gu') return visible(e.s);
  return deskOpen() && !$('#desk')?.hidden && EVENTS.includes(e);
}
async function openCam(e) {
  if(!mayOpen(e)) return;
  const gen=++camGen;
  const next=await Geo.load(e,async()=>null);
  if(gen!==camGen||!mayOpen(e)||dlg.open) return;
  if(role==='gu' && !$('#desk [data-cam="'+e.t+'"]')) return;
  if(!next.g) return note('판정 자료를 읽을 수 없습니다.');
  cam=next;
  Geo.mount(cam);
  $('#camTitle').textContent=`전봇대 01 · ${S[e.s].name} · ${hhmm(e.t)} · ${KLABEL[e.k]}　 /　 합성 CCTV · YOLOv8l-worldv2`;
  $('#toasts').textContent='';
  vid.onloadedmetadata=()=>{
    if(cam===next) vid.currentTime=Math.floor(next.m.frames.length/2)/next.m.fps;
  };
  vid.src='media/'+e.cam.v+'.mp4';
  wasPlaying=playing;playing=false;
  dlg.showModal();vid.play().catch(()=>{});
}
function clearCam() {
  camGen++;cam=null;
  vid.onloadedmetadata=null;
  if(dlg.open) dlg.close();
  vid.pause();vid.removeAttribute('src');vid.load();ov.width=0;
  for(const id of ['camTitle','verdict','items','phoneMsg','geoTabs','geoNote']) $('#'+id)?.replaceChildren();
}
$('#camClose').onclick=()=>dlg.close();
dlg.addEventListener('close',()=>{
  if(!dlg.open && cam) {clearCam();playing=wasPlaying;}
});
function watchDesk() {
  const desk=$('#desk');
  if(!desk) return;
  new MutationObserver(()=>{
    if(!desk.hidden) return;
    clearCam();
    desk.querySelector('.dbody').replaceChildren();
    $('#deskStage').replaceChildren();
    map.stop();fit();
  }).observe(desk,{attributes:true,attributeFilter:['hidden']});
}
addEventListener('DOMContentLoaded',watchDesk);

const tabs=[...document.querySelectorAll('#tabs button')];
function showTab(active) {
  for(const tab of tabs) {
    const selected=tab===active;
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex=selected?0:-1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden=!selected;
  }
}
tabs.forEach((tab,i)=>{
  tab.onclick=()=>showTab(tab);
  tab.onkeydown=ev=>{
    const next={ArrowLeft:(i+tabs.length-1)%tabs.length,ArrowRight:(i+1)%tabs.length,Home:0,End:tabs.length-1}[ev.key];
    if(next==null) return;
    ev.preventDefault();tabs[next].focus();showTab(tabs[next]);
  };
});
$('#sourceMenu button').onclick=()=>$('#sourceMenu').open=false;
const menus=[$('#layerMenu'),$('#sourceMenu')];
document.addEventListener('pointerdown',ev=>{
  for(const root of menus) if(!root.contains(ev.target)) root.open=false;
  if(!queuePanel.hidden&&!queuePanel.contains(ev.target)&&!queueButton.contains(ev.target)) toggleQueue(false);
},true);
for(const menu of menus) menu.addEventListener('toggle',()=>{
  if(!menu.open) return;
  toggleQueue(false);
  for(const other of menus) if(other!==menu) other.open=false;
});
document.addEventListener('keydown',ev=>{
  if(ev.key!=='Escape') return;
  if(!queuePanel.hidden) {toggleQueue(false);queueButton.focus();}
  for(const menu of menus) if(menu.open) {menu.open=false;menu.querySelector('summary').focus();}
});
function jump(e) {
  if(role==='gu'||(e.s!=='*'&&!visible(e.s))) return;
  toggleQueue(false);
  showTab($('#storesTab'));playing=LIVE=false;
  T=e.t;elapsed=0;
  focusId=NAMES[e.s]?e.s:null;
  syncFocus();
  sceneKey='';refresh();
  $('#opsView .heading').scrollIntoView({block:'nearest'});
}
function feed() {
  const list=$('#feed');
  list.replaceChildren();
  if(role==='gu') return;
  for(const e of EVENTS) {
    if(e.t>T || (e.s!=='*'&&!visible(e.s))) continue;
    const li=node('li',''),b=node('button','');
    b.append(node('time',hhmm(e.t)),node('b',NAMES[e.s]||S[e.s]?.name||'골목'),node('span',e.m));
    b.onclick=()=>jump(e);li.append(b);list.prepend(li);
  }
  if(!list.children.length) list.append(node('li','아직 이벤트가 없습니다.'));
}
function setRole(next) {
  if(deskOpen()) $('#deskBtn').click();
  clearCam();stopStage();showTab($('#storesTab'));
  $('#toasts').textContent='';
  $('#sourceMenu').open=$('#layerMenu').open=false;
  role=next;focusId=role==='owner'?'B':null;
  toggleQueue(false);
  syncFocus();
  const anon=role==='gu';
  // desk.js는 첫 [data-role=gu]의 .on을 읽고 Geo는 body의 owner 값을 읽는다.
  if(role==='owner') document.body.dataset.role='owner';
  else delete document.body.dataset.role;
  document.body.classList.toggle('district',anon);
  if($('#deskBtn')) $('#deskBtn').hidden=!anon;
  document.body.classList.toggle('anon',anon);
  for(const b of document.querySelectorAll('.roles button')) {
    b.classList.toggle('on',b.dataset.role===role);
    b.setAttribute('aria-selected',String(b.dataset.role===role));
  }
  $('#opsView').hidden=anon;$('#guView').hidden=!anon;
  $('#report').disabled=anon;
  for(const link of document.querySelectorAll('header .camlink')) link.hidden=anon;
  $('#rightCol').scrollTop=0;
  buildCards();makePins();drawChain();refresh();
}
for(const b of document.querySelectorAll('.roles button')) b.onclick=()=>{if(role!==b.dataset.role) setRole(b.dataset.role);};

const slider=$('#slider');
let speed=1;
$('#speedBtn').onclick=()=>{
  speed=({1:3,3:8,8:1})[speed];
  $('#speedBtn').textContent='×'+speed;
  $('#speedBtn').setAttribute('aria-label','타임라인 재생 배속 '+speed+'배');
};
$('#ticks').innerHTML=Array.from({length:61},(_,i)=>`<path d="M${10*i} 0v${i%6?5:11}"/>`).join('');
$('#liveBtn').onclick=()=>{elapsed=0;LIVE=!LIVE;playing=false;refresh();};
$('#play').onclick=()=>{LIVE=false;if(T>=600) T=0;playing=!playing;refresh();};
slider.oninput=()=>{elapsed=0;playing=LIVE=false;T=+slider.value;refresh();};
function clock() {
  const time=timeLabel();
  $('#clock').textContent=time;
  $('#liveBtn').classList.toggle('on',LIVE);
  $('#play').textContent=playing?'Ⅱ':'▶';
  slider.value=T;slider.setAttribute('aria-valuetext',time);
  $('#liveBtn').setAttribute('aria-pressed',String(LIVE));
}
function refresh() {
  if(LIVE) {
    const [h,m]=timeLabel().split(':').map(Number);
    T=h<5?Math.min(600,(h+6)*60+m):Math.max(0,(h-18)*60+m);
  }
  const rows=incidents();
  summary();showSteps(rows);updateQueue(rows);
  clock();paintPins();renderData();feed();loadScene(rows);syncChain();renderDistrict();
}
let last=performance.now(),elapsed=0;
function frame(now) {
  const dt=Math.min(100,now-last);last=now;
  if(playing) {
    elapsed+=dt*speed; // ×1에서 초당 시연 시간 1분
    if(elapsed>=1000) {
      T=Math.min(600,T+Math.floor(elapsed/1000));elapsed%=1000;
      if(T===600) playing=false;
      refresh();
    }
  } else if(LIVE && timeLabel()!==$('#clock').textContent) refresh();
  walk(dt);
  if(cam&&dlg.open) Geo.draw(cam,vid,ov);
  else drawStage();
  requestAnimationFrame(frame);
}
setRole(role);
startData();
requestAnimationFrame(frame);
if(q.has('cam') && role!=='gu') {
  const e=clips().findLast(e=>e.t<=T);
  if(e) openCam(e);
}
