export const pad = n => String(n).padStart(2, '0');
export const hhmm = t => { const m = (18 * 60 + Math.floor(t)) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
// ---------- 좌표: 지역 평면(x=동, n=북, m) → three (x, y, -n) ----------
export const LAT0 = 37.4792, LON0 = 126.98075;
export const loc = (lat, lon) => ({ x: (lon - LON0) * 88237.4, n: (lat - LAT0) * 110574 });

// ---------- 2D 시뮬과 같은 가게·시나리오 ----------
export const ROAD30 = [[37.477257,126.980648],[37.478353,126.980695],[37.479025,126.980725],[37.47982,126.980761],[37.48059,126.980795],[37.481191,126.980822]];
export const lonAt = lat => { for (let i = 0; i < ROAD30.length - 1; i++) { const [a, b] = [ROAD30[i], ROAD30[i + 1]]; if (lat >= a[0] && lat <= b[0]) return a[1] + (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]); } return ROAD30.at(-1)[1]; };
export const STORES = 'A호프 B포차 C치킨 D호프 E포차 F이자카야 G포차 H전집'.split(' ').map((name, i) => {
  const lat = 37.4777 + i * 0.00045, side = i % 2 ? 1 : -1;
  return { id: name[0], name, lat, side, i, kind: name.slice(1) };
});
export const EVENTS = [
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
export const stateOf = (id, T) => { if (T < 30) return 'pre'; let st = 'ok'; for (const e of EVENTS) { if (e.t > T) break; if (e.s === id) st = e.k === 'fix' ? 'ok' : e.k; } return st; };

export const GRACE = 10;
export const storeFor = e => STORES.find(s => s.id === e.s);
export const violation = e => e.k === 'out' || e.k === 'block';
export function eventChip(e) {
  if (violation(e)) return ['review', '위반'];
  if (e.k === 'gap') return ['gap', '공백'];
  if (e.k === 'fix' && e.s !== '*') {
    const before = EVENTS.findLast(x => x.s === e.s && x.t < e.t);
    if (before && violation(before)) return ['fixed', '시정'];
  }
  return ['ok', '정상'];
}

// G의 이탈은 처음 기록되는 시점에 이미 15분째다. 이전 시각에는 사건을 노출하지 않는다.
export function deadline(e) {
  return e.t + GRACE - (e.s === 'G' ? 15 : 0);
}
export function status(id, t) {
  const state = stateOf(id, t);
  if (state === 'gap') return ['gap', '기록 공백'];
  if (state === 'out' || state === 'block') {
    const e = EVENTS.findLast(e => e.s === id && e.t <= t);
    return t < deadline(e) ? ['alert', '사장님 알림 중'] : ['review', '확인 필요'];
  }
  return ['ok', { ok: '정상', closed: '철수 완료', pre: '영업 전' }[state]];
}
