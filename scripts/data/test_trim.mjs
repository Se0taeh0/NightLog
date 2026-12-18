import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { trim, hourly, onRequest } from '../../web/functions/api/sdot.js';
import { trim as sales } from './night_sales.mjs';
import { sheet } from './sheet.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const snapshot = read('../../web/data/sdot_snapshot.json');
const revenue = read('../../web/data/night_sales_snapshot.json');
// OA-22833 env1.txt 및 sadang.txt(12/17 23시), OA-15572 sales_local.txt의 원문 열 발췌
const { env1, previous, sales: food } = read('excerpts.json');
const now = trim(env1, snapshot.fetched);
const last = trim(previous, snapshot.fetched);
assert.deepEqual(now, snapshot);
assert.equal(last.time, '2026-12-17 23:07');
assert.deepEqual(last.sensors.map(s => s.noise_avg), [55, 42]);
for (const out of [now,last]) {
  assert.equal(out.sensors.length, 2);
  for (const s of out.sensors) {
    assert.equal(s.dong, '사당1동');
    assert.equal(s.time, out.time);
    assert.ok(37.42 < s.lat && s.lat < 37.71 && 126.76 < s.lon && s.lon < 127.19);
    assert.ok(20 <= s.noise_min && s.noise_min <= s.noise_avg && s.noise_avg <= s.noise_max && s.noise_max <= 110);
  }
}
const corrected = { ...env1[0], DATA_NO: '2', AVG_NOISE: '54' };
assert.equal(trim([corrected, ...previous, ...env1]).sensors[0].noise_avg, 54);
assert.throws(() => trim([{ ...env1[0], MIN_NOISE: '' }, { ...env1[1], SERIAL: '?' }]));
assert.deepEqual(sales(food, revenue.fetched), revenue);
assert.equal(revenue.industries.length, 7);
assert.equal(revenue.industries.find(i => i.code === 'CS100009').sales_21_24, 914173875);
assert.equal(revenue.industries.find(i => i.code === 'CS100003').sales_00_06, null);

// 작업 폴더에서는 발췌와 별도로 전체 원문 및 기준선도 재검산한다.
if (existsSync(new URL('../../../orchestration/reports/다/sadang.txt', import.meta.url))) {
  const { rows } = sheet('sadang');
  assert.deepEqual(trim(rows, now.fetched), now);
  assert.deepEqual(sales(sheet('sales_local').rows, revenue.fetched), revenue);
  const week = hourly(rows).filter(s => s.time >= '2026-12-11' && s.time < '2026-12-18');
  for (const [index, h] of [22,23,0,1,2,3].entries()) {
    const values = week.filter(s => Number(s.time.slice(11,13)) === h);
    assert.equal(values.length, [15,14,14,15,15,15][index]);
    const mean = values.reduce((sum,s) => sum + s.noise_avg, 0) / values.length;
    assert.equal(+mean.toFixed(1), now.baseline.by_hour[h]);
  }
  console.log('PASS full sheets and 6 baseline hours');
}

const realFetch = globalThis.fetch;
const realNow = Date.now;
try {
  let calls = 0;
  Date.now = () => Date.parse(snapshot.fetched);
  globalThis.fetch = async () => Response.json({ sDoTEnv: {
    RESULT: { CODE: 'INFO-000' }, row: [env1[calls++]] } });
  const env = { SEOUL_KEY: 'sample' };
  assert.equal((await onRequest({ env: {} })).status, 503);
  const live = await (await onRequest({ env })).json();
  assert.equal(calls, 2);
  assert.equal(live.live, true);
  assert.deepEqual(live.sensors, now.sensors);
  globalThis.fetch = async () => { throw new Error('upstream unavailable'); };
  const failure = await onRequest({ env });
  assert.equal(failure.status, 502);
  assert.deepEqual(await failure.json(), { live: false });
} finally {
  globalThis.fetch = realFetch;
  Date.now = realNow;
}
console.log('PASS noise, sales, mock proxy and fallback');

import { directory, originals } from './last_train.mjs';
import { trim as timetable, onRequest as lastTrain } from '../../web/functions/api/lasttrain.js';
const schedule = read('../../web/data/last_train_snapshot.json');
assert.equal(schedule.station, '사당');
assert.equal(schedule.live, false);
assert.equal(schedule.trains.length, 12);
for (const line of ['2호선','4호선']) {
  const rows = schedule.trains.filter(t => t.line === line);
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map(t => t.dir + t.dow)).size, 6);
  for (const t of rows) {
    assert.ok((line === '2호선' ? ['내선','외선'] : ['상행','하행']).includes(t.dir));
    assert.ok(['평일','토요일','휴일'].includes(t.dow));
    assert.match(t.last, /^(?:[01]\d|2[0-4]):[0-5]\d$/);
    assert.equal(t.last_next_day, Number(t.last.slice(0,2)) >= 24);
    assert.ok(t.dest);
  }
}
assert.equal(schedule.trains[0].last, '24:56');
assert.equal(schedule.trains.at(-1).last, '24:00');
assert.equal((await lastTrain({ env: {} })).status, 503);
if (existsSync(new URL('train21.json', directory))) {
  const { responses } = originals();
  assert.deepEqual(timetable(responses.reverse(), schedule.fetched), schedule);
  assert.throws(() => timetable([...responses.slice(1), responses[1]], schedule.fetched));
}
console.log('PASS 12 last trains and service-day times');

const pub = revenue.industries.find(i => i.code === 'CS100009');
assert.equal(pub.sales_total, 1796925435);
assert.equal(revenue.night_share_pub, 0.613);
assert.equal(revenue.night_share_pub, +((pub.sales_21_24 + pub.sales_00_06) / pub.sales_total).toFixed(3));
const hidden = revenue.industries.filter(i => i.sales_total === null);
assert.deepEqual(hidden.map(i => i.code), ['CS100004','CS100007','CS100010']);
for (const i of hidden) assert.equal(i.total_note, '공개 원문 총액이 시간대 합계와 달라 표시하지 않음');
const shown = revenue.industries.filter(i => Number.isSafeInteger(i.sales_total));
assert.equal(shown.length, 4);
for (const i of shown) {
  assert.ok(!('total_note' in i));
  assert.equal(i.sales_total, Number(food.find(r => r.SVC_INDUTY_CD === i.code).THSMON_SELNG_AMT));
}
const trial = total => sales(food.map(r => r.SVC_INDUTY_CD === 'CS100001'
  ? { ...r, THSMON_SELNG_AMT: total } : r), revenue.fetched).industries[0].sales_total;
assert.equal(trial(8093215394), 8093215394);
assert.equal(trial(100), null);
assert.equal(trial(8093215395), null);
assert.throws(() => sales(food.map(r => ({ ...r, THSMON_SELNG_AMT: '0' })), revenue.fetched));
console.log('PASS 3 hidden, 4 retained, pub night share 61.3%');
