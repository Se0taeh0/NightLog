// 서울시 실시간 도시데이터(사당역) 프록시 — 인증키는 서버 환경변수(SEOUL_KEY)에만 둔다
// 인구·예측, 지하철/버스 승하차, 실시간 상권 결제, 날씨, 도로 소통, 재난문자를 한 번에 정리해 돌려준다.
const n = v => (v === '' || v == null ? null : +v);
const xy = s => s.split('_').map(Number).reverse(); // "lon_lat" → [lat, lon]

export function trim(c) {
  const p = c.LIVE_PPLTN_STTS[0], w = (c.WEATHER_STTS || [])[0] || {}, cm = c.LIVE_CMRCL_STTS || {}, sub = c.LIVE_SUB_PPLTN || {}, bus = c.LIVE_BUS_PPLTN || {};
  const tr = c.ROAD_TRAFFIC_STTS || {};
  return {
    area: p.AREA_NM, level: p.AREA_CONGEST_LVL, msg: p.AREA_CONGEST_MSG, min: n(p.AREA_PPLTN_MIN), max: n(p.AREA_PPLTN_MAX), time: p.PPLTN_TIME,
    fcst: (p.FCST_PPLTN || []).map(f => ({ t: f.FCST_TIME, level: f.FCST_CONGEST_LVL, min: n(f.FCST_PPLTN_MIN), max: n(f.FCST_PPLTN_MAX) })),
    sub: { off10: n(sub.SUB_10WTHN_GTOFF_PPLTN_MAX), on10: n(sub.SUB_10WTHN_GTON_PPLTN_MAX), off30: n(sub.SUB_30WTHN_GTOFF_PPLTN_MAX) },
    bus: { off10: n(bus.BUS_10WTHN_GTOFF_PPLTN_MAX), on10: n(bus.BUS_10WTHN_GTON_PPLTN_MAX) },
    exits: (c.BUS_STN_STTS || []).map(b => ({ name: b.BUS_STN_NM, lat: +b.BUS_STN_Y, lon: +b.BUS_STN_X })),
    cmrcl: { level: cm.AREA_CMRCL_LVL, cnt: n(cm.AREA_SH_PAYMENT_CNT), min: n(cm.AREA_SH_PAYMENT_AMT_MIN), max: n(cm.AREA_SH_PAYMENT_AMT_MAX), time: cm.CMRCL_TIME,
      food: (cm.CMRCL_RSB || []).filter(x => x.RSB_LRG_CTGR === '음식·음료').map(x => ({ cat: x.RSB_MID_CTGR, level: x.RSB_PAYMENT_LVL, cnt: x.RSB_SH_PAYMENT_CNT, shops: x.RSB_MCT_CNT })) },
    weather: { time: w.WEATHER_TIME, temp: n(w.TEMP), pcpType: w.PRECPT_TYPE, pcpMsg: w.PCP_MSG, pm10: w.PM10_INDEX, sunset: w.SUNSET },
    traffic: { idx: tr.AVG_ROAD_DATA?.ROAD_TRAFFIC_IDX, spd: tr.AVG_ROAD_DATA?.ROAD_TRAFFIC_SPD, time: tr.AVG_ROAD_DATA?.ROAD_TRAFFIC_TIME,
      links: (tr.ROAD_TRAFFIC_STTS || []).map(l => ({ road: l.ROAD_NM, idx: l.IDX, spd: l.SPD, g: (l.XYLIST || '').split('|').filter(Boolean).map(xy) })) },
    dst: (c.LIVE_DST_MESSAGE || []).map(d => ({ t: d.DST_SE_NM, msg: d.MSG_CN, time: d.CRT_DT })),
  };
}

export async function onRequest({ env }) {
  const url = `http://openapi.seoul.go.kr:8088/${env.SEOUL_KEY}/json/citydata/1/5/${encodeURIComponent('사당역')}`;
  try {
    const r = await fetch(url, { cf: { cacheTtl: 300, cacheEverything: true } });
    const out = { live: true, ...trim((await r.json()).CITYDATA) };
    return Response.json(out, { headers: { 'cache-control': 'public, max-age=120' } });
  } catch (e) {
    return Response.json({ live: false, error: String(e) }, { status: 502 });
  }
}
