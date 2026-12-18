// 나이트로그 실시간 판정의 순수 로직 — 브라우저(live.js)와 Node 자체 점검(scripts/test_live_core.js)이 같이 쓴다
(function (root) {
  // 줄의 어느 쪽인가: 화면 맨 위 기준점과 같은 쪽 = 가게 쪽
  const side = (p, [a, b]) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const storeSide = (p, ln) => side(p, ln) === side([(ln[0][0] + ln[1][0]) / 2, 0], ln);
  // 접지점 = 박스 아래 가운데. 보행 확보선을 넘으면 block, 허가선을 넘으면 out
  const judgeItems = (items, zone, walk) => items.map(it => {
    const p = [(it.b[0] + it.b[2]) / 2, it.b[3]];
    return { ...it, p, v: !storeSide(p, walk) ? 'block' : storeSide(p, zone) ? 'ok' : 'out' };
  });

  // 16x16 dHash: gray = 17x16 밝기 배열(행 우선). 각 칸이 오른쪽 칸보다 밝으면 1
  function dhash(gray) {
    const bits = new Uint8Array(256);
    for (let r = 0; r < 16; r++) for (let c = 0; c < 16; c++) bits[r * 16 + c] = gray[r * 17 + c] > gray[r * 17 + c + 1] ? 1 : 0;
    return bits;
  }
  const hamming = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] !== b[i]; return d / a.length; };
  const hex = bits => { let s = ''; for (let i = 0; i < bits.length; i += 4) s += (bits[i] << 3 | bits[i + 1] << 2 | bits[i + 2] << 1 | bits[i + 3]).toString(16); return s; };
  const stats = gray => { const n = gray.length, m = gray.reduce((a, v) => a + v, 0) / n; return { mean: m, std: Math.sqrt(gray.reduce((a, v) => a + (v - m) ** 2, 0) / n) }; };
  // 가림·화각 변경 판단. base 없으면(설치 전) 판단하지 않는다
  function blindReason(cur, base, thr = 0.3) {
    if (!base) return null;
    if (cur.mean < base.mean * 0.35 || cur.mean < 12) return '카메라 가림(어두워짐)';
    if (cur.std < base.std * 0.3) return '카메라 가림(화면이 한 색)';
    if (hamming(cur.hash, base.hash) > thr) return '화각 변경';
    return null;
  }

  // 스펙트럼 평탄도: 기하평균/산술평균. 1에 가까우면 잡음, 0에 가까우면 음(악기·노래)이 뚜렷함
  function flatness(dbBins) {
    let lg = 0, ar = 0;
    for (const db of dbBins) { const p = Math.max(1e-12, 10 ** (db / 10)); lg += Math.log(p); ar += p; }
    return Math.exp(lg / dbBins.length) / (ar / dbBins.length);
  }

  // 음악 판정(시연용 휴리스틱): win = 최근 프레임들 [{ db, flat }] (10Hz)
  // 음악 = 음이 뚜렷(평탄도 낮음)하고 크며, 소리가 거의 끊기지 않음. 말소리는 음절 사이가 끊기고(dip), 박수·잡음은 평탄도가 높다
  function musicJudge(win, { n = 30, loud = -50, tonal = 0.3, minTonal = 0.7, maxDip = 0.15, maxJitter = 3 } = {}) {
    if (win.length < n) return { music: false, tonalPct: 0, dipPct: 0, jitter: 0 };
    const w = win.slice(-n), top = [...w.map(f => f.db)].sort((a, b) => b - a)[Math.floor(n * 0.2)]; // 상위 20% 크기를 기준 음량으로
    const tonalPct = w.filter(f => f.db > loud && f.flat < tonal).length / n;
    const dipPct = w.filter(f => f.db < top - 12).length / n;                                        // 기준보다 12dB 넘게 꺼진 순간 = 끊김
    let jitter = 0; for (let i = 1; i < n; i++) jitter += Math.abs(w[i].db - w[i - 1].db); jitter /= n - 1;   // 0.1초마다 음량이 평균 몇 dB 출렁이나: 말은 음절마다 크게 출렁인다
    return { music: tonalPct >= minTonal && dipPct <= maxDip && jitter <= maxJitter, tonalPct, dipPct, jitter };
  }

  // 시간 상태 기계: 프레임마다 step(now, f) → 체인에 남길 사건 목록
  // f = { bad: 'out'|'block'|null, nBad, nItems, blind: 사유|null, music: bool }
  // getN() = 알림까지 걸리는 시간(ms, 시연 배속), grace = 깜빡임 무시 시간
  function tracker(getN, grace = 2000) {
    const s = { badSince: null, lastBad: 0, badKind: null, alerted: false, open: false, lastItem: 0,
      blindSince: null, inGap: false, musicSince: null, lastMusic: 0, musicAlerted: false };
    const sec = ms => Math.round(ms / 1000);
    return function step(now, f) {
      const ev = [], N = getN();
      // 소리는 카메라와 따로 본다
      if (f.music) { s.lastMusic = now; if (s.musicSince == null) s.musicSince = now; }
      else if (s.musicSince != null && now - s.lastMusic > grace) { if (s.musicAlerted) ev.push({ kind: 'musicEnd', sec: sec(s.lastMusic - s.musicSince) }); s.musicSince = null; s.musicAlerted = false; }
      if (s.musicSince != null && !s.musicAlerted && now - s.musicSince >= N) { s.musicAlerted = true; ev.push({ kind: 'music' }); }

      if (f.blind) {
        if (s.blindSince == null) s.blindSince = now;
        if (!s.inGap && now - s.blindSince >= grace) { s.inGap = true; ev.push({ kind: 'gap', why: f.blind }); }
        if (s.inGap) { s.badSince = null; s.alerted = false; return ev; } // 공백 중엔 판정하지 않는다
      } else {
        if (s.inGap) ev.push({ kind: 'gapEnd', sec: sec(now - s.blindSince) });
        s.blindSince = null; s.inGap = false;
      }

      if (f.bad) { s.lastBad = now; s.badKind = f.bad; if (s.badSince == null) s.badSince = now; }
      else if (s.badSince != null && now - s.lastBad > grace) {
        if (s.alerted) ev.push({ kind: 'fix', sec: sec(s.lastBad - s.badSince) });
        s.badSince = null; s.alerted = false;
      }
      if (s.badSince != null && !s.alerted && now - s.badSince >= N) { s.alerted = true; ev.push({ kind: s.badKind, n: f.nBad }); }

      if (f.nItems > 0) { s.lastItem = now; if (!s.open) { s.open = true; ev.push({ kind: 'open', n: f.nItems }); } }
      else if (s.open && now - s.lastItem >= N) { s.open = false; ev.push({ kind: 'closed', at: s.lastItem }); } // 철수 시각 = 마지막으로 기물이 보인 때
      return ev;
    };
  }

  const api = { side, storeSide, judgeItems, dhash, hamming, hex, stats, blindReason, flatness, musicJudge, tracker };
  if (typeof module !== 'undefined') module.exports = api; else root.NL = api;
})(this);
