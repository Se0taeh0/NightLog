// 실시간 판정 로직 자체 점검: node scripts/test_live_core.js
const assert = require('assert');
const NL = require('../web/live-core.js');

// 판정: 위쪽이 가게 쪽. 허가선 y=.5, 보행 확보선 y=.8
const zone = [[0, .5], [1, .5]], walk = [[0, .8], [1, .8]];
const v = NL.judgeItems([{ b: [.1, .2, .2, .4] }, { b: [.3, .4, .4, .6] }, { b: [.5, .6, .6, .9] }], zone, walk).map(o => o.v);
assert.deepStrictEqual(v, ['ok', 'out', 'block']);
// 기울어진 줄에서도 화면 위쪽이 가게 쪽
assert.strictEqual(NL.storeSide([.5, .1], [[0, .3], [1, .7]]), true);
assert.strictEqual(NL.storeSide([.5, .9], [[0, .3], [1, .7]]), false);

// dHash·가림
const grad = Array.from({ length: 272 }, (_, i) => (i % 17) * 10);           // 왼쪽→오른쪽 밝아짐
const flip = Array.from({ length: 272 }, (_, i) => (16 - i % 17) * 10);      // 반대
const base = { ...NL.stats(grad), hash: NL.dhash(grad) };
assert.strictEqual(NL.hamming(base.hash, NL.dhash(grad)), 0);
assert.strictEqual(NL.hamming(base.hash, NL.dhash(flip)), 1);
assert.strictEqual(NL.hex(base.hash).length, 64);
assert.strictEqual(NL.blindReason({ ...NL.stats(grad), hash: NL.dhash(grad) }, base), null);
assert.strictEqual(NL.blindReason({ ...NL.stats(flip), hash: NL.dhash(flip) }, base), '화각 변경');
const dark = grad.map(x => x * 0.1);
assert.match(NL.blindReason({ ...NL.stats(dark), hash: NL.dhash(dark) }, base), /가림/);
assert.strictEqual(NL.blindReason({ mean: 0, std: 0, hash: base.hash }, null), null);       // 설치 전엔 판단 안 함

// 평탄도: 고른 잡음 ≈ 1, 한 음만 튀면 0에 가까움
assert(NL.flatness(Array(100).fill(-40)) > 0.99);
assert(NL.flatness(Array.from({ length: 100 }, (_, i) => i === 10 ? -10 : -90)) < 0.05);

// 상태 기계 (N = 10초, grace 2초)
const step = NL.tracker(() => 10000), run = (t, f) => step(t, { bad: null, nBad: 0, nItems: 0, blind: null, music: false, ...f }).map(e => e.kind);
assert.deepStrictEqual(run(0, { nItems: 2 }), ['open']);
assert.deepStrictEqual(run(1000, { nItems: 2, bad: 'out', nBad: 1 }), []);
assert.deepStrictEqual(run(2500, { nItems: 2 }), []);                       // 2초 안 놓침은 무시
assert.deepStrictEqual(run(3000, { nItems: 2, bad: 'out', nBad: 1 }), []);
assert.deepStrictEqual(run(11000, { nItems: 2, bad: 'out', nBad: 1 }), ['out']);   // 10초 이어짐 → 알림
assert.deepStrictEqual(run(12000, { nItems: 2, bad: 'out', nBad: 1 }), []);        // 알림은 한 번
assert.deepStrictEqual(run(15000, { nItems: 2 }), ['fix']);                  // 들임 → 자진 시정
assert.deepStrictEqual(run(16000, { nItems: 2, blind: '화각 변경' }), []);
assert.deepStrictEqual(run(18500, { nItems: 0, blind: '화각 변경' }), ['gap']);
assert.deepStrictEqual(run(40000, { nItems: 0, blind: '화각 변경' }), []);  // 공백 중엔 철수 판정 안 함
assert.deepStrictEqual(run(41000, { nItems: 2 }), ['gapEnd']);
assert.deepStrictEqual(run(42000, { nItems: 0 }), []);
assert.deepStrictEqual(run(52000, { nItems: 0 }), ['closed']);               // 0개 10초 → 철수
const m = NL.tracker(() => 10000);
assert.deepStrictEqual(m(0, { music: true }).map(e => e.kind), []);
assert.deepStrictEqual(m(10000, { music: true }).map(e => e.kind), ['music']);
assert.deepStrictEqual(m(13000, { music: false }).map(e => e.kind), ['musicEnd']);
console.log('live-core ok');
