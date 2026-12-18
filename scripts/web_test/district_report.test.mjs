import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import DistrictReport from '../../web/district-report.js';

const { render, buildMarkup, computePopSeries, computeCrowdSeries } = DistrictReport;
const read = name => JSON.parse(readFileSync(new URL(`../../web/data/${name}.json`, import.meta.url), 'utf8'));
const state = {
  pop: read('sadang_pop'), city: read('citydata_snapshot'), sdot: read('sdot_snapshot'),
  sales: read('night_sales_snapshot'), trains: read('last_train_snapshot'),
  timeLabel: '21:43', dateLabel: '2026년 12월 18일 금요일', live: false,
  storeCount: 8, complianceRate: 96.4, selfFixed: 2, violations: 3, gapMinutes: 4, closedCount: 0,
  alertMin: 1, alertBaseMin: 3, chainOk: true, chainCount: 6, chainHash: '7a21…f04d'
};
const names = ['A호프', 'B포차', 'C치킨', 'D호프', 'E포차', 'F이자카야', 'G포차', 'H전집',
  '사당포차', '황금생맥', '저녁꼬치', '한밤포차'];
function check(html) {
  for (const name of names) assert.ok(!html.includes(name), name);
  assert.doesNotMatch(html, /CCTV|소명\s*리포트|report\.html|\.mp4|\/media\/|<\s*(?:a|video|audio|button|iframe|img|source|object|embed|script|form|canvas)\b|\s(?:href|src|on\w+)=/i);
  assert.doesNotMatch(html, /NaN|Infinity|undefined|null/);
  assert.doesNotMatch(html, /dr-foot|원본 영상 저장|인물\(person\)|1px|축척|경계 근처/);
  return html.replace(/<[^>]*>/g, '');
}
const html = buildMarkup(state);
const points = (markup, cls) => markup.match(new RegExp(`<polyline class="${cls}" points="([^"]+)"`))[1]
  .split(' ').map(pair => pair.split(',').map(Number));

test('집계 KPI와 익명 해시 검증 결과, 컨테이너 교체', () => {
  const container = { innerHTML: 'A호프' };
  render(container, state);
  assert.equal(container.innerHTML, html);
  const content = check(html);
  assert.match(content, /익명 보호 잠금 · 업소명·개별 영상·소명 자료 원천 차단/);
  assert.equal(html.match(/class="dr-lockbar"/g).length, 1);
  assert.deepEqual([...html.matchAll(/<div><b>([^<]+)<\/b>\s*<strong/g)].map(m => m[1]),
    ['준수율', '자진 시정', '기록 공백', '마감 철수']);
  for (const value of ['8곳 통합 집계', '96.4%', '2 / 3건', '4분', '0 / 8곳', '해시 체인 일치',
    '기록 6건 · 마지막 7a21…f04d', '2026년 12월 18일 금요일 · 21:43']) assert.ok(content.includes(value), value);
  assert.equal(html.match(/class="dr-plot"/g).length, 2);
  render(container, { ...state, chainOk: false, complianceRate: 0 });
  assert.match(check(container.innerHTML), /변조 감지/);
  assert.doesNotMatch(container.innerHTML, /해시 체인 일치/);
});

test('생활인구 11시간 두 선의 실제 비례와 평일 막차 4편', () => {
  const rows = computePopSeries(state.pop);
  assert.deepEqual(rows.map(r => r.hour), [18,19,20,21,22,23,24,25,26,27,28]);
  const [first, peak] = points(html, 'dr-weekend');
  const scale = (first[1] - peak[1]) / (33111 - 31213);
  assert.ok(scale > 0);
  for (const [cls, key] of [['dr-weekend', 'fri_sat'], ['dr-week', 'mon_thu']]) {
    const line = points(html, cls);
    assert.equal(line.length, 11);
    line.forEach(([x,y], i) => {
      const value = state.pop[(i+18)%24][key];
      assert.ok(Math.abs(x - first[0] - i * (peak[0] - first[0])) < .01);
      assert.ok(Math.abs(y - first[1] + scale * (value - 31213)) < .05);
    });
  }
  assert.match(html, /class="dr-gap"/);
  assert.match(html, /00~03시 공백/);
  assert.equal(html.match(/class="dr-train"/g).length, 4);
  for (const time of ['24:06','24:30','24:45','24:56']) assert.ok(html.includes(time));
  assert.doesNotMatch(html, /23:55|23:46|23:28|24:00/);
  const changed = structuredClone(state);
  changed.pop[20].mon_thu += 200;
  changed.trains.trains[0].last = '24:59';
  const updated = buildMarkup(changed);
  assert.match(updated, /24:59/);
  assert.notEqual(points(html, 'dr-week')[2][1], points(updated, 'dr-week')[2][1]);
});

test('시각별 예측 계단, 혼잡 시 단축, 자정 이후 복귀, 실시간 관측 우선', () => {
  const rows = computeCrowdSeries(state.city);
  assert.deepEqual(rows.map(r => r.level), [0,1,2,3,3,3,2,0,0,0,0,0]);
  assert.deepEqual(rows.filter(r => r.level >= 2).map(r => r.hour), [19,20,21,22,23]);
  assert.equal(rows.at(-1).hour, 28);
  const step = points(html, 'dr-forecast');
  assert.equal(step.length, 2 * rows.length);
  step.slice(1).forEach(([x,y],i) => assert.ok(x === step[i][0] || y === step[i][1]));
  assert.match(html, /2.6~2.8만 명/);
  assert.match(html, /19~00시 단축/);
  assert.equal(html.match(/class="dr-busy"/g).length, 1);
  assert.match(html, /붐빔 → 이탈 알림 기준 3분 → 1분 자동 단축/);
  assert.match(check(buildMarkup({...state, timeLabel:'23:59'})), /약간 붐빔 → 이탈 알림 기준 3분 → 1분/);
  const midnight = buildMarkup({...state, timeLabel:'00:00', alertMin:3});
  assert.match(check(midnight), /여유 → 이탈 알림 기준 기본 3분 유지/);
  assert.match(midnight, /1.4~1.6만 명/);
  const live = buildMarkup({...state, live:true, alertMin:3});
  assert.match(check(live), /1.0~1.2만 명/);
  assert.doesNotMatch(live, /자동 단축/);
  const beforeMidnight = buildMarkup({...state, live:true, timeLabel:'23:45',
    city:{...state.city, fcst:state.city.fcst.slice(-5)}});
  const firstX = points(beforeMidnight, 'dr-forecast')[0][0];
  assert.ok(Number(beforeMidnight.match(/class="dr-current" cx="([\d.]+)"/)[1]) < firstX);
});

test('도로 소음, 기준선, 상권 추정치와 수치 변경 반영', () => {
  const content = check(html);
  for (const value of ['남부순환로257가길55dB', '동작대로13길45dB', '기준선 46.2~49.4dB',
    '개별 업소 측정 아님', '61.3%', '2026년 2분기', '개별 점포 실적 아님']) assert.ok(content.includes(value), value);
  assert.match(html, /width:61.3%/);
  const changed = structuredClone(state);
  changed.sdot.sensors.reverse()[0].noise_avg = 38;
  changed.sales.night_share_pub = .42;
  const updated = buildMarkup(changed);
  assert.match(check(updated), /동작대로13길38dB/);
  assert.match(updated, /width:42%/);
});

test('부분 로딩과 빈 데이터에서 0과 미확인 상태 구별', () => {
  for (const field of ['pop','city','sdot','sales','trains']) {
    for (const value of [null, undefined, {}]) check(buildMarkup({...state, [field]:value}));
  }
  const content = check(buildMarkup({complianceRate:null, chainOk:null}));
  assert.match(content, /—%/);
  assert.doesNotMatch(content, /해시 체인 일치|변조 감지|61.3%|55dB|자동 단축/);
});

test('업소명 12개와 개별 자료, 외부 입력은 속성·SVG·본문 어디에도 노출되지 않음', () => {
  for (const name of names) {
    const injected = structuredClone(state);
    const secret = `${name}<img src="CCTV.mp4" onerror="alert(1)">소명 리포트`;
    Object.assign(injected, { stores:[{name}], cam:secret, report:secret, events:[secret],
      timeLabel:secret, dateLabel:name, chainHash:secret, complianceRate:name, selfFixed:secret,
      violations:name, storeCount:name, gapMinutes:name, closedCount:name, chainCount:name,
      alertMin:name, alertBaseMin:name });
    injected.pop[18].fri_sat = secret;
    injected.city.level = name;
    injected.city.fcst[0] = { t:secret, level:name };
    injected.sdot.sensors[0].dong = name;
    injected.sdot.sensors[0].noise_avg = secret;
    injected.sales.time = name;
    injected.sales.area = secret;
    injected.sales.night_share_pub = secret;
    injected.trains.trains[0].last = name;
    check(buildMarkup(injected));
  }
});
