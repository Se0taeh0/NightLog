// 실시간 판정 로직 자체 점검: node scripts/web_test/test_live_core.js
const assert = require('assert');
const NL = require('../../web/live-core.js');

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

// ---------- 음악 판정: 합성 신호를 AnalyserNode처럼 분석(fft 2048, Blackman 창, 평활 0.8, 10Hz) ----------
{
  const SR = 48000, FFT = 2048, lo = Math.round(150 / (SR / FFT)), hi = Math.round(5000 / (SR / FFT));
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const win = Array.from({ length: FFT }, (_, i) => 0.42 - 0.5 * Math.cos(2 * Math.PI * i / FFT) + 0.08 * Math.cos(4 * Math.PI * i / FFT));
  function analyse(sig) {                                   // → [{ db, flat }] 10Hz
    const out = [], sm = new Float64Array(hi - lo);
    for (let end = FFT; end <= sig.length; end += SR / 10) {
      const x = sig.subarray(end - FFT, end), db = 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / FFT + 1e-12), bins = [];
      for (let k = lo; k < hi; k++) { let re = 0, im = 0; for (let i = 0; i < FFT; i++) { const a = 2 * Math.PI * k * i / FFT, v = x[i] * win[i]; re += v * Math.cos(a); im -= v * Math.sin(a); }
        sm[k - lo] = 0.8 * sm[k - lo] + 0.2 * Math.hypot(re, im) / FFT; bins.push(20 * Math.log10(sm[k - lo] + 1e-12)); }
      out.push({ db, flat: NL.flatness(bins) });
    }
    return out;
  }
  const gen = f => Float64Array.from({ length: SR * 3.3 }, (_, i) => f(i / SR));
  const tone = (t, fs) => fs.reduce((a, f) => a + Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t), 0);
  const chord = [261.6, 329.6, 392.0];
  const syll = t => { const p = t % 1.1; return p < 0.22 || (p > 0.32 && p < 0.52) || (p > 0.62 && p < 0.8) ? Math.sin(Math.PI * ((p % 0.32) / 0.22)) ** 2 : 0; }; // 음절 3개 + 쉼
  const voice = t => { const ph = (t * 125) % 1; return Math.exp(-ph * 12) * (Math.sin(2 * Math.PI * 700 * t) + 0.6 * Math.sin(2 * Math.PI * 1200 * t)); };      // 성대 펄스 + 포먼트
  let clapAt = [];
  const sigs = {
    '화음(노래방·스피커)': [gen(t => 0.05 * tone(t, chord) + 0.001 * rnd()), true],
    '화음 + 박자(2Hz 세기 변화)': [gen(t => 0.05 * tone(t, chord) * (0.6 + 0.4 * Math.abs(Math.sin(Math.PI * 2 * t))) + 0.001 * rnd()), true],
    '백색 잡음': [gen(() => 0.1 * rnd()), false],
    '박수(무리)': [gen(t => { if (rnd() > 0.9993) clapAt.push(t); clapAt = clapAt.filter(c => t - c < 0.03); return clapAt.reduce((a, c) => a + Math.exp(-(t - c) * 150), 0) * 0.3 * rnd(); }), false],
    '말소리 흉내(음절·쉼)': [gen(t => 0.2 * syll(t) * voice(t) + 0.001 * rnd()), false],
    '조용한 방': [gen(() => 0.001 * rnd()), false],
    '작은 음악(약 -43dBFS)': [gen(t => 0.0055 * tone(t, chord) + 0.0005 * rnd()), true],
  };
  for (const [name, [sig, want]] of Object.entries(sigs)) {
    const j = NL.musicJudge(analyse(sig));
    console.log(`  ${name}: 음 뚜렷 ${Math.round(j.tonalPct * 100)}% · 끊김 ${Math.round(j.dipPct * 100)}% · 출렁임 ${j.jitter.toFixed(1)}dB → ${j.music ? '음악' : '아님'}`);
    assert.strictEqual(j.music, want, name);
  }
  // 쉼 없이 빠르게 이어지는 말: 끊김은 없지만 음절마다 출렁여서 걸러져야 한다
  const fast = NL.musicJudge(analyse(gen(t => 0.2 * (0.3 + 0.7 * Math.sin(Math.PI * ((t % 0.18) / 0.18)) ** 2) * voice(t))));
  console.log(`  쉼 없는 빠른 말: 음 뚜렷 ${Math.round(fast.tonalPct * 100)}% · 끊김 ${Math.round(fast.dipPct * 100)}% · 출렁임 ${fast.jitter.toFixed(1)}dB → ${fast.music ? '음악으로 오판' : '아님'}`);
  assert.strictEqual(fast.music, false, '빠른 말');
  assert.strictEqual(NL.musicJudge([{ db: -20, flat: 0.1 }]).music, false);   // 3초 모이기 전엔 판단 안 함
  console.log('music ok');
}
