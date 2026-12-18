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
