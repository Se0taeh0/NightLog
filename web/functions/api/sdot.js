// 서울시 S-DoT 위치 마스터(2026-03-11, W84). 행정동은 관측 행에서도 확인.
const locations = new Map([
  ['OC3CL200118', [37.478852337, 126.9755904]],
  ['V02Q1940194', [37.482781864, 126.979541094]],
  ['OC3CL200302', [37.48459807, 126.97097553]],
]);

export function hourly(rows) {
  const chosen = new Map();
  for (const r of rows) {
    if (!locations.has(r.SERIAL) || r.ADMINISTRATIVE_DISTRICT !== 'Sadang1(il)-dong' ||
        r.AUTONOMOUS_DISTRICT !== 'Dongjak-gu') continue;
    const t = r.SENSING_TIME?.replace('_', ' ').replace(/(\d\d)-(\d\d)-(\d\d)$/, '$1:$2:$3');
    if (!t || !Number.isFinite(Date.parse(t.replace(' ', 'T') + '+09:00'))) continue;
    const [min, avg, max] = [r.MIN_NOISE, r.AVG_NOISE, r.MAX_NOISE].map(Number);
    if (!(20 <= min && min <= avg && avg <= max && max <= 110)) continue;
    const key = r.SERIAL + t.slice(0, 13);
    const rank = (r.DATA_NO == 2 ? '2' : '1') + r.DATE;
    if (chosen.has(key) && chosen.get(key).rank >= rank) continue;
    const [lat, lon] = locations.get(r.SERIAL);
    chosen.set(key, { rank, sensor: { serial: r.SERIAL, lat, lon, dong: '사당1동',
      noise_avg: avg, noise_min: min, noise_max: max, time: t.slice(0, 16) } });
  }
  return [...chosen.values()].map(v => v.sensor);
}

export function trim(rows, fetched, live = false) {
  const valid = hourly(rows);
  const time = valid.map(s => s.time).sort().at(-1);
  if (!time) throw new Error('No observations');
  const sensors = valid.filter(s => s.time.slice(0, 13) === time.slice(0, 13))
    .sort((a,b) => a.serial.localeCompare(b.serial));
  return { live, source: 'S-DoT 환경정보(OA-22833)', time, fetched, sensors,
    baseline: { desc: '2026-12-11~17 사당1동 골목 배경 소음 · 센서별 시간 평균의 산술평균(dB), 결측 제외',
      by_hour: { 22: 49.4, 23: 48.7, 0: 48.1, 1: 47.1, 2: 46.4, 3: 46.2 } } };
}

export async function onRequest({ env }) {
  if (!env.SEOUL_KEY) return Response.json({ live: false }, { status: 503 });
  try {
    // 날짜 제한 없이 최신 2천 행 조회(자정 포함). 같은 시각의 행 순서는 가변적이다.
    const pages = await Promise.all([1, 1001].map(async start => {
      const url = `http://openapi.seoul.go.kr:8088/${env.SEOUL_KEY}/json/sDoTEnv/${start}/${start+999}/`;
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(7000),
        cf: { cacheTtl: 300, cacheEverything: true } });
      const data = (await response.json()).sDoTEnv;
      if (!response.ok || data?.RESULT?.CODE !== 'INFO-000') throw new Error();
      return data.row;
    }));
    const out = trim(pages.flat(), new Date().toISOString(), true);
    const age = Date.now() - Date.parse(out.time.replace(' ', 'T') + ':00+09:00');
    if (age < 0 || age > 3 * 3600000) throw new Error();
    return Response.json(out, { headers: { 'cache-control': 'public, max-age=120' } });
  } catch {
    return Response.json({ live: false }, { status: 502 });
  }
}
