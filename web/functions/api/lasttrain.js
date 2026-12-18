const service = 'SearchFirstAndLastTrainbyLineServiceNew';
const lines = [
  { line: '2호선', station: '0226', directions: ['내선', '외선'] },
  { line: '4호선', station: '0433', directions: ['상행', '하행'] },
];
const days = ['평일', '토요일', '휴일'];
const routes = lines.flatMap(({ line, station, directions }) =>
  directions.flatMap((dir, i) => days.map((dow, j) =>
    ({ line, station, dir, dow, direction: String(i + 1), day: String(j + 1) }))));

export function trim(responses, fetched, live = false) {
  const rows = responses.map(response => {
    const data = response[service];
    if (data?.RESULT?.CODE !== 'INFO-000' || data.row?.length !== 1) throw new Error('Invalid timetable');
    return data.row[0];
  });
  if (rows.length !== routes.length) throw new Error('Incomplete timetable');
  const trains = routes.map(({ line, station, dir, dow, direction, day }) => {
    const row = rows.find(r => r.STTN === '사당' && r.SUBW_CD === station &&
      r.SBWY_ROUT_LN.replace(/^0/, '') === line && r.UPLN_DNLN === direction && r.DOW === day);
    const time = row?.LSTTM_HRM;
    if (!/^(?:[01]\d|2[0-9])[0-5]\d[0-5]\d$/.test(time) || !row.LSTTM_ARVL_STTN?.trim())
      throw new Error('Missing departure');
    return { line, dir, dow, last: time.slice(0,2) + ':' + time.slice(2,4),
      last_next_day: Number(time.slice(0,2)) >= 24, dest: row.LSTTM_ARVL_STTN };
  });
  return { live, source: '서울교통공사 지하철 호선별 첫차와 막차 정보(OA-15492)',
    time: '시간표 기준', fetched, station: '사당', trains };
}

export async function onRequest({ env }) {
  if (!env.SEOUL_KEY) return Response.json({ live: false }, { status: 503 });
  try {
    const responses = await Promise.all(routes.map(async ({ line, direction, day, station }) => {
      const path = [service, 1, 5, encodeURIComponent(line), direction, day, station].join('/');
      const result = await fetch(`http://openapi.seoul.go.kr:8088/${env.SEOUL_KEY}/json/${path}`, {
        redirect: 'error', signal: AbortSignal.timeout(10000), cf: { cacheTtl: 86400, cacheEverything: true }
      });
      if (!result.ok) throw new Error();
      return result.json();
    }));
    return Response.json(trim(responses, new Date().toISOString(), true),
      { headers: { 'cache-control': 'public, max-age=86400' } });
  } catch {
    return Response.json({ live: false }, { status: 502 });
  }
}
