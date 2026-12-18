// 서울시 실시간 도시데이터(사당역) 프록시 — 인증키는 서버 환경변수(SEOUL_KEY)에만 둔다
export async function onRequest({ env }) {
  const url = `http://openapi.seoul.go.kr:8088/${env.SEOUL_KEY}/json/citydata_ppltn/1/5/${encodeURIComponent('사당역')}`;
  try {
    const r = await fetch(url, { cf: { cacheTtl: 300, cacheEverything: true } });
    const d = await r.json();
    const c = d['SeoulRtd.citydata_ppltn'][0];
    const out = { area: c.AREA_NM, level: c.AREA_CONGEST_LVL, msg: c.AREA_CONGEST_MSG, min: +c.AREA_PPLTN_MIN, max: +c.AREA_PPLTN_MAX,
      time: c.PPLTN_TIME, fcst: (c.FCST_PPLTN || []).map(f => ({ t: f.FCST_TIME, level: f.FCST_CONGEST_LVL, min: +f.FCST_PPLTN_MIN, max: +f.FCST_PPLTN_MAX })), live: true };
    return Response.json(out, { headers: { 'cache-control': 'public, max-age=120' } });
  } catch (e) {
    return Response.json({ live: false, error: String(e) }, { status: 502 });
  }
}
