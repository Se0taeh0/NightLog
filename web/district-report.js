// 구청 화면에는 집계 숫자와 형식이 확인된 날짜·시각·해시만 전달한다.
const DistrictReport = (() => {
  'use strict';
  const levels = ['여유', '보통', '약간 붐빔', '붐빔'];
  const roads = [['OC3CL200118', '남부순환로257가길'], ['V02Q1940194', '동작대로13길']];
  const empty = '—';
  const list = value => Array.isArray(value) ? value : [];
  const valid = value => Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
  const number = value => valid(value) ? value : empty;
  const pad = hour => String(hour % 24).padStart(2, '0');
  const escapeHtml = text => text.replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
  const label = (value, pattern) => typeof value === 'string' && pattern.test(value) ? escapeHtml(value) : empty;
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

  function hourOf(value) {
    if (typeof value !== 'string') return null;
    const match = /^(?:\d{4}-\d\d-\d\d[ T])?([01]\d|2[0-4]):([0-5]\d)(?::\d\d)?$/.exec(value);
    return match ? Number(match[1]) + Number(match[2]) / 60 : null;
  }

  function computePopSeries(pop) {
    return Array.from({length: 11}, (_, i) => {
      const hour = 18 + i;
      const row = pop?.[hour % 24];
      return { hour, fri_sat: valid(row?.fri_sat) ? row.fri_sat : null,
        mon_thu: valid(row?.mon_thu) ? row.mon_thu : null };
    });
  }

  // 예측은 시각 순으로 오며 자정 이후에도 같은 축을 이어 쓴다.
  function computeCrowdSeries(city) {
    const series = [];
    let day = 0;
    for (const row of list(city?.fcst)) {
      const hour = hourOf(row?.t);
      const level = levels.indexOf(row?.level);
      if (hour === null || level < 0) continue;
      if (hour + day < series.at(-1)?.hour) day += 24;
      series.push({ hour: hour + day, level, min: row.min, max: row.max });
    }
    return series;
  }

  const round = n => Math.round(n * 100) / 100;
  const bottom = 151;
  const text = (x, y, value, cls = '', anchor = 'middle') =>
    `<text x="${x}" y="${y}" text-anchor="${anchor}" class="${cls}">${value}</text>`;
  const grid = (x, y, value) =>
    `<path d="M${x} ${y}H346" class="dr-grid"/>${text(x - 6, y + 4, value, '', 'end')}`;
  const cursor = x => `<path class="dr-cursor" d="M${x} 27V${bottom}"/>`;
  const line = (points, cls) => `<polyline class="${cls}" points="${points.join(' ')}"/>`;
  const plot = (title, body) =>
    `<svg class="dr-plot" viewBox="0 0 360 181" role="img" aria-label="${title}">${body}</svg>`;
  const blank = '<div class="dr-blank">—</div>';

  function population({ pop, trains, timeLabel }) {
    const rows = computePopSeries(pop);
    const values = rows.flatMap(r => [r.fri_sat, r.mon_thu]).filter(valid);
    const departures = list(trains?.trains).filter(t => t?.dow === '평일' &&
      ['2호선', '4호선'].includes(t.line) && typeof t.last === 'string' && /^(?:2[0-4]):[0-5]\d$/.test(t.last));
    const schedule = ['2호선', '4호선'].map(route => {
      const times = departures.filter(t => t.line === route).map(t => escapeHtml(t.last));
      return times.length ? `${route} ${times.join(' / ')}` : '';
    }).filter(Boolean).join('　') || empty;
    const x = h => round(44 + (h - 18) * 30.2);
    const low = values.length ? Math.floor(Math.min(...values) / 1000) * 1000 : 0;
    const step = Math.max(500, Math.ceil((Math.max(...values) - low) / 2000) * 500);
    const y = v => round(bottom - (v - low) * 28 / step);
    let svg = `<rect x="${x(24)}" width="${round(x(27)-x(24))}" height="${bottom}" fill="#f4e9e3"/>`;
    svg += text(x(25.5), 17, '단속 공백 위험', 'dr-risk');
    for (let i = 0; i <= 4; i++) {
      const tick = low + i * step;
      svg += grid(44, y(tick), `${tick / 10000}만`);
    }
    for (const row of rows) svg += text(x(row.hour), 172, pad(row.hour));
    const now = hourOf(timeLabel);
    if (now !== null && (now >= 18 || now <= 4)) {
      svg += cursor(x(now < 18 ? now + 24 : now));
      svg += text(44, 17, `현재 ${label(timeLabel, clock)}`, 'dr-active', 'start');
    }
    for (const train of departures) {
      const pos = x(hourOf(train.last));
      svg += `<path class="dr-train" d="M${pos} 65V151"/><circle cx="${pos}" cy="151" r="2" class="dr-risk"/>`;
    }
    if (departures.length && rows.slice(6,10).every(r => y(Math.max(r.fri_sat, r.mon_thu)) > 64)) {
      svg += text(x(25.5), 55, `막차 ${departures.length}편`, 'dr-risk');
    }
    for (const key of ['mon_thu', 'fri_sat']) {
      // 결측 구간은 선으로 연결하지 않는다.
      let points = [];
      for (const row of rows) {
        const value = row[key];
        if (value === null) {
          if (points.length) svg += line(points, key === 'mon_thu' ? 'dr-week' : 'dr-weekend');
          points = [];
          continue;
        }
        const px = x(row.hour), py = y(value);
        points.push(`${px},${py}`);
        svg += `<circle cx="${px}" cy="${py}" r="${key === 'fri_sat' ? 3 : 1.5}" class="dr-${key}"><title>${pad(row.hour)}시 ${key === 'fri_sat' ? '금·토' : '평일'} ${value.toLocaleString('ko-KR')}명</title></circle>`;
      }
      if (points.length) svg += line(points, key === 'mon_thu' ? 'dr-week' : 'dr-weekend');
    }
    const persistent = rows.slice(6, 10).every(r => r.mon_thu !== null && r.fri_sat > r.mon_thu);
    return `<article><h3>생활인구와 야간 관제 공백</h3>
      <div class="dr-legend"><b>금·토</b><span>평일 (월~목)</span></div>
      ${values.length ? plot('18시~04시 생활인구, 00~03시 단속 공백 위험', svg) : blank}
      <p><b>${persistent ? '금·토 자정 이후 체류 지속 → ' : ''}00~03시 공백 관제 강화</b></p>
      <p>평일 막차　${schedule}</p></article>`;
  }

  function crowd({ city, live, timeLabel, alertBaseMin, alertMin }) {
    const data = computeCrowdSeries(city);
    let now = hourOf(timeLabel);
    if (now !== null && data.length) {
      if (now < data[0].hour && now + 24 < data.at(-1).hour + 1) now += 24;
      // 23시 관측 뒤 예측이 00시부터 시작하는 경우.
      if (now > data[0].hour + 12 && now >= data.at(-1).hour + 1) {
        for (const row of data) row.hour += 24;
      }
    }
    const forecast = !live && now !== null && data.find(r => now >= r.hour && now < r.hour + 1);
    const current = forecast || { level: levels.indexOf(city?.level), min: city?.min, max: city?.max };
    const busy = current.level >= 2;
    const base = valid(alertBaseMin) ? alertBaseMin : 3;
    // 비혼잡 시 alertMin은 기본값이므로 혼잡 예측 구간에는 단축 기준을 따로 쓴다.
    const fast = valid(alertMin) && alertMin < base ? alertMin : 1;
    const range = valid(current.min) && valid(current.max)
      ? `${(current.min / 1e4).toFixed(1)}~${(current.max / 1e4).toFixed(1)}만 명` : empty;
    const start = Math.floor(Math.min(data[0]?.hour ?? 24, now ?? 24));
    const end = Math.max((data.at(-1)?.hour ?? start) + 1, Math.ceil(now ?? start));
    const x = h => round(56 + (h - start) * 290 / (end - start));
    const y = level => bottom - level * 37;
    let svg = '';
    const bands = [];
    let points = [], previousEnd;
    for (const r of data) {
      if (points.length && previousEnd !== r.hour) {
        svg += line(points, 'dr-forecast');
        points = [];
      }
      if (r.level >= 2) {
        if (bands.at(-1)?.end === r.hour) bands.at(-1).end++;
        else bands.push({ start: r.hour, end: r.hour + 1 });
      }
      previousEnd = r.hour + 1;
      points.push(`${x(r.hour)},${y(r.level)}`, `${x(previousEnd)},${y(r.level)}`);
    }
    for (const band of bands) {
      svg += `<rect class="dr-busy" x="${x(band.start)}" width="${round(x(band.end)-x(band.start))}" height="${bottom}"/>`;
    }
    if (bands.length === 1) {
      svg += text(346, 17, `${pad(bands[0].start)}~${pad(bands[0].end)}시 단축`, 'dr-active', 'end');
    }
    levels.forEach((level, i) => { svg += grid(56, y(i), level); });
    const stride = Math.ceil((end - start) / 10);
    for (let h = start; h <= end; h += stride) svg += text(x(h), 172, pad(h));
    if (points.length) svg += line(points, 'dr-forecast');
    if (now !== null && current.level >= 0) {
      svg += cursor(x(now));
      svg += `<circle class="dr-current" cx="${x(now)}" cy="${y(current.level)}" r="5"/>`;
      svg += text(56, 17, `${label(timeLabel, clock)}　${range}`, 'dr-active', 'start');
    }
    const action = busy ? `이탈 알림 기준 ${base}분 → ${fast}분 자동 단축` : `이탈 알림 기준 기본 ${base}분 유지`;
    return `<article><h3>사당역 혼잡도와 알림 전환</h3>
      <div class="dr-legend"><span class="dr-pred">시간대별 예측</span><em>이탈 알림 기준 ${fast}분</em></div>
      ${data.length || current.level >= 0 ? plot('사당역 혼잡도 예측과 현재 시각의 인구 범위', svg) : blank}
      <p><b>${current.level < 0 ? empty : `${levels[current.level]} → ${action}`}</b></p>
      <p>${city ? city.live ? '실시간' : '저장본' : empty} · ${forecast ? '시간대 예측' : '관측값'} 기준　혼잡 해제 시 기본 ${base}분</p></article>`;
  }

  function bar(percent) {
    return `<i class="dr-bar"><i style="width:${valid(percent) ? Math.min(100, percent) : 0}%"></i></i>`;
  }

  function details({ sdot, sales, chainOk, chainCount, chainHash }) {
    const baseline = Object.values(sdot?.baseline?.by_hour ?? {}).filter(valid);
    const band = baseline.length ? `${Math.min(...baseline)}~${Math.max(...baseline)}dB` : empty;
    const meters = roads.map(([serial, road]) => {
      const db = list(sdot?.sensors).find(s => s?.serial === serial)?.noise_avg;
      return `<div class="dr-meter">${road}${bar(db)}<b>${valid(db) ? db + 'dB' : empty}</b></div>`;
    }).join('');
    const share = sales?.night_share_pub;
    const percent = valid(share) && share <= 1 ? Math.round(share * 1000) / 10 : null;
    const quarter = label(sales?.time, /^\d{4}년\s?[1-4]분기$/);
    const hash = label(chainHash, /^[a-f\d]{4,16}(?:(?:…|\.\.\.)[a-f\d]{4,16})?$/i);
    const result = chainOk === true ? '<strong class="dr-green">해시 체인 일치</strong>'
      : chainOk === false ? '<strong class="dr-red">변조 감지</strong>' : empty;
    return `<div class="dr-details">
      <article><h3>도로 배경 소음 <small>S-DoT</small></h3>
        <p>${sdot ? sdot.live ? '실시간' : '저장본' : empty} · 기준선 ${band}</p>
        ${meters}<p>개별 업소 측정 아님</p></article>
      <article><h3>호프·간이주점 추정매출</h3>
        <div class="dr-share"><strong>${percent === null ? empty : percent.toFixed(1) + '%'}</strong> 21~06시 매출 비중</div>
        ${bar(percent)}<p>${quarter} 사당1동 먹자골목 상권 추정치 · 개별 점포 실적 아님</p></article>
      <article><h3>익명 기록 무결성</h3><div class="dr-result">${result}</div>
        <p>기록 ${number(chainCount)}건 · 마지막 <code>${hash}</code></p>
        <p>집계만 공개하며 개별 업소 기록은 열람할 수 없습니다.</p></article>
    </div>`;
  }

  const lock = '<svg width="15" height="17" viewBox="0 0 16 18" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="2" y="7.5" width="12" height="9" rx="1.2"/><path d="M4.5 7.5v-3a3.5 3.5 0 0 1 7 0v3M8 11v2.5"/></svg>';
  function buildMarkup(state = {}) {
    const count = number(state.storeCount);
    const date = label(state.dateLabel, /^\d{4}년\s?\d{1,2}월\s?\d{1,2}일(?:\s?[월화수목금토일]요일)?$/);
    const kpi = (name, value, unit, note, color) => `<div><b>${name}</b>
      <strong class="${color}">${value}<span>${unit}</span></strong><small>${note}</small></div>`;
    return `<div class="dr-root">
      <div class="dr-lockbar">${lock}<b>익명 보호 잠금 활성</b><span>업소명 · 개별 영상 · 소명 자료 원천 차단</span><span>골목 단위 집계만 열람 가능</span></div>
      <div class="dr-body">
        <div class="dr-head"><div><h1>사당1동 달빛야장 운영 보고</h1>
          <p>일반음식점 인허가 위치 기준 · ${count}곳 통합 집계</p></div>
          <div><b>${state.live ? '실시간' : '시뮬레이션'}</b><p>${date} · ${label(state.timeLabel, clock)}</p></div>
        </div>
        <div class="dr-kpis">
          ${kpi('허가 구역 준수율', number(state.complianceRate), '%', '관측 시간 기준', 'dr-navy')}
          ${kpi('자진 시정', number(state.selfFixed) + ' / ' + number(state.violations), '건', '사전 알림 자정', 'dr-green')}
          ${kpi('기록 공백', number(state.gapMinutes), '분', '누락 구간 투명 표기', 'dr-red')}
          ${kpi('마감 철수', number(state.closedCount) + ' / ' + count, '곳', '협약 마감 기준', '')}
        </div>
        <div class="dr-charts">${population(state)}${crowd(state)}</div>
        ${details(state)}
        <div class="dr-foot"><span>${lock}원본 영상 저장 0건 · 인물(person) 자동 제외</span>
          <span>1px ≈ 1cm · 축척 ±10% · 경계 근처(5cm/2px) 판정 불가</span></div>
      </div></div>`;
  }
  function render(container, state) {
    container.innerHTML = buildMarkup(state);
  }
  return { render, buildMarkup, computePopSeries, computeCrowdSeries };
})();

if (typeof window !== 'undefined') window.DistrictReport = DistrictReport;
if (typeof module !== 'undefined') module.exports = DistrictReport;
