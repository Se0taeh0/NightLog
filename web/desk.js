// 구청 민원 처리 데스크 — 민원 접수 시각·주소를 업소 기록(동의 업소)과 공공 AI CCTV 상황 태그에 시간으로 조인해
// '이미 시정됨 / 지금 출동 / 현장 확인' 처리안을 바로 보여 준다. 민원·CCTV 태그는 시뮬레이션 데이터.
// app.js의 전역(EVENTS, STORES, S, T, hhmm, statusAt, map, openCam, KLABEL)을 읽기만 한다(판정 로직은 건드리지 않음).
(() => {
  const $d = s => document.querySelector(s);
  // 가상 민원 (t = 18:00부터 분). store: 주소로 특정된 업소, null = 나이트로그 미참여 업소
  const COMPLAINTS = [
    { id: 'C-01', t: 230, ch: '120다산콜', addr: '사당로30길 B포차 앞', type: 'zone', store: 'B', text: '포차 의자가 인도까지 나와 있어요' },
    { id: 'C-02', t: 250, ch: '전화', addr: '사당로30길 끝 ○○주점', type: 'zone', store: null, text: '테이블이 골목 반을 막고 있어요' },
    { id: 'C-03', t: 275, ch: '국민신문고', addr: '사당로30길 D호프 앞', type: 'walk', store: 'D', text: '보도에 테이블 때문에 유모차가 못 지나가요' },
    { id: 'C-04', t: 312, ch: '전화', addr: '사당로30길 F이자카야 앞', type: 'zone', store: 'F', text: '이자카야 테이블이 도로까지 나와 있어요' },
    { id: 'C-05', t: 335, ch: '120다산콜', addr: '사당로30길 H전집 근처', type: 'noise', store: 'H', text: '노래 소리가 너무 커요' },
    { id: 'C-06', t: 402, ch: '120다산콜', addr: '사당로30길 E포차 앞', type: 'late', store: 'E', text: '자정 넘었는데 아직 밖에서 영업해요' },
    { id: 'C-07', t: 415, ch: '국민신문고', addr: '사당로30길 G포차 앞', type: 'zone', store: 'G', text: '의자가 계속 밖에 나와 있어요' },
  ];
  // 공공 지능형 CCTV(생성형 AI 관제) 상황 태그 — 연동 구조 예시(가상)
  const CCTV = [
    { t: 224, cam: '사당로 방범 #12', tag: '보도 위 의자 2개 감지' },
    { t: 248, cam: '사당로 방범 #14', tag: '골목 끝 차량 통행 정체 · 테이블 군집' },
    { t: 271, cam: '사당로 방범 #12', tag: '보행자 차도 우회 3회 감지' },
    { t: 333, cam: '사당로 방범 #13', tag: '음향 이벤트 없음(영상 전용 카메라)' },
    { t: 383, cam: '사당로 방범 #13', tag: '마감 후 보도 위 테이블 잔류' },
    { t: 409, cam: '사당로 방범 #14', tag: '보도 점유 10분 이상 지속' },
  ];
  const TYPE = { zone: '구역(면적 외)', walk: '보행 방해', late: '심야 영업', noise: '소음' };
  const MANHOUR = 2; // [팀 가정] 현장 확인 1건 = 2인 1시간
  const done = {}; // id -> 처리 결과
  let sel = null, lastT = -1;

  // ---------- 조인 ----------
  function join(c) {
    const W0 = c.t - 30, now = Math.min(T, 600);
    const ev = c.store ? EVENTS.filter(e => e.s === c.store && e.t >= W0 && e.t <= Math.min(now, c.t + 30)) : [];
    const cc = CCTV.filter(x => x.t >= c.t - 15 && x.t <= Math.min(now, c.t + 5));
    const stAt = x => c.store ? statusAt(x)[c.store] : null;
    const atC = stAt(c.t), cur = stAt(now);
    // 접수 시점에 이어지던 위반의 시작 시각
    let since = null; if (atC === 'out' || atC === 'block') { for (let x = c.t; x >= 0; x--) { if (stAt(x) !== atC) { since = x + 1; break; } } }
    const fixAfter = c.store ? EVENTS.find(e => e.s === c.store && e.t > c.t && e.t <= now && (e.k === 'fix' || e.k === 'closed')) : null;
    const lastViol = [...ev].reverse().find(e => e.t <= c.t && (e.k === 'out' || e.k === 'block'));
    const startViol = [...ev].reverse().find(e => e.t <= c.t && (e.k === 'out' || e.k === 'block') && !e.cont) || lastViol; // 표시용: 이탈 시작 시각
    const lastFix = [...ev].reverse().find(e => e.t <= c.t && (e.k === 'fix' || e.k === 'closed'));
    let v;
    if (!c.store) v = { cls: 'go', head: '기록 없음 · 현장 확인', why: '나이트로그 미참여 업소입니다. 기존 절차대로 현장 확인이 필요합니다.' };
    else if (c.type === 'noise') v = { cls: 'check', head: '소음은 현장 측정', why: `나이트로그는 소음을 판정하지 않습니다(공인 측정은 구청). 같은 시각 이 업소 기록: ${KLABEL[atC === 'prep' ? 'fix' : atC] || '정상'} · 구역 이탈 0건.` };
    else if (atC === 'gap') v = { cls: 'check', head: '기록 공백 · 현장 확인', why: '접수 시각에 카메라 기록이 비어 있습니다. 공백은 리포트에 그대로 표시되므로 업소에 유리하게 쓰이지 않습니다.' };
    else if (atC === 'out' || atC === 'block' || (c.type === 'late' && atC !== 'closed')) {
      if (fixAfter) v = { cls: 'ok', head: `${hhmm(fixAfter.t)} ${fixAfter.k === 'closed' ? '철수' : '시정'} 완료 · 계도 처리`, why: `접수 때 ${since != null ? hhmm(since) + '부터 ' : ''}${KLABEL[atC] || '위반'} 중이었고, ${fixAfter.t - c.t}분 뒤 ${fixAfter.k === 'closed' ? '철수' : '시정'}됐습니다. 위반 사실은 기록으로 확인됩니다.` };
      else if (now - (since ?? c.t) < 10) v = { cls: 'check', head: `지금 ${KLABEL[atC] || '위반'} ${now - (since ?? c.t)}분째 · 사장님 알림 대기`, why: `10분이 되면 사장님 폰으로 먼저 알림이 갑니다. 그 뒤에도 그대로면 출동 우선으로 바뀝니다.` };
      else v = { cls: 'go', head: `지금 ${KLABEL[atC] || '위반'} ${now - (since ?? c.t)}분째 · 출동 우선`, why: `${now - (since ?? c.t) >= 10 ? '10분이 지나 사장님 폰 알림은 이미 갔지만 시정되지 않았습니다.' : '아직 10분 전이라 사장님 알림 전입니다(10분 넘으면 폰 알림).'}${EVENTS.some(e => e.s === c.store && e.t <= now && /상인회/.test(e.m)) ? ' 상인회 자체 조치가 진행 중입니다.' : ''}` };
    }
    else if (c.type === 'late' && atC === 'closed') {
      const late = EVENTS.find(e => e.s === c.store && e.k === 'closed' && e.t <= c.t);
      v = { cls: 'ok', head: `${hhmm(late.t)} 철수 완료 · 출동 불필요`, why: `접수 시각엔 이미 철수했습니다.${lastViol && lastViol.m.includes('마감') ? ` 다만 마감 후 ${late.t - 360}분 늦게 철수한 기록이 있어 행정지도 근거가 됩니다.` : ''}` };
    }
    else if (lastViol && lastFix && lastFix.t > lastViol.t) v = { cls: 'ok', head: `${hhmm(lastFix.t)} 이미 자진 시정 · 출동 불필요`, why: `${hhmm(startViol.t)} 이탈 → ${lastFix.t - startViol.t}분 만에 시정. 민원 접수(${hhmm(c.t)}) 전에 끝났습니다. 왼쪽 영상은 ${hhmm(startViol.t + 1)} 이탈 당시 CCTV 판정 기록입니다. 계도 문자로 종결 가능.` };
    else v = { cls: 'ok', head: '기록상 준수 · 소명 요청', why: '접수 전후 30분 이 업소 기록에 위반이 없습니다. 인근 미참여 업소일 가능성 → 주소 재확인.' };
    return { ev, cc, atC, cur, v, now };
  }

  // ---------- 증거 장면 ----------
  // 접수 전후 30분 안의 카메라 장면 중 '위반' 장면을 우선(접수 직전 것), 없으면 가까운 장면
  function scenes(c) {
    if (!c.store) return [];
    return EVENTS.filter(e => e.s === c.store && e.cam && e.t >= c.t - 30 && e.t <= Math.min(T, 600, c.t + 30));
  }
  function bestScene(c) {
    const sc = scenes(c), bad = sc.filter(e => e.k === 'out' || e.k === 'block');
    // 민원 전에 이미 자진 시정됐으면 '정리된 장면'을 보여 준다(④ 관제의 이탈 영상과 겹치지 않게).
    const lastBad = [...bad].reverse().find(e => e.t <= c.t);
    const fixed = sc.filter(e => e.k === 'fix' && e.t <= c.t && (!lastBad || e.t > lastBad.t)).at(-1);
    if (fixed) return fixed;
    return [...bad].reverse().find(e => e.t <= c.t) || bad[0] || sc.at(-1) || null;
  }
  const dlgEl = document.querySelector('#cam');
  const split = () => document.body.classList.contains('deskopen') && innerWidth > 800;
  const origModal = dlgEl.showModal.bind(dlgEl);
  dlgEl.showModal = () => split() ? dlgEl.show() : origModal(); // 분리 화면에서는 모달 대신 왼쪽에 고정
  let shown = null;
  function showScene(e) {
    document.body.classList.remove('anon'); // 동의 업소 기록만 예외 열람
    if (dlgEl.open) dlgEl.close();
    shown = e; openCam(e); renderStage();
  }
  function renderStage() {
    const st = $d('#deskStage'); if (!st) return;
    const c = COMPLAINTS.find(x => x.id === sel);
    st.innerHTML = !c ? '<div><b>⬅ 위반 장면</b><p>오른쪽에서 민원을 누르면, 그 시각 그 업소에서 실제로 무슨 일이 있었는지 카메라 판정 장면이 여기 바로 열려요.</p></div>'
      : !c.store ? `<div><b>${c.addr}</b><p>나이트로그 미참여 업소라 기록·장면이 없어요. 기존 절차대로 현장 확인이 필요합니다.</p></div>`
      : !bestScene(c) ? `<div><b>${S[c.store].name} · 접수 ${hhmm(c.t)}</b><p>접수 전후 30분 동안 카메라 판정 장면이 없어요(${c.type === 'noise' ? '소음 민원 — 나이트로그는 소음 판정 안 함' : '기록 공백 또는 이상 없음'}).</p></div>` : '';
  }
  dlgEl.addEventListener('close', () => { shown = null; if (!split()) document.body.classList.toggle('anon', $d('[data-role="gu"]').classList.contains('on')); renderStage(); });

  // ---------- 그리기 ----------
  const COL = { prep: '#3a3d3b', ok: '#3ddc84', out: '#ff5746', block: '#ff9b3f', gap: '#6f7371', closed: '#c9e3c2' };
  function strip(c) {
    const a = c.t - 40, b = c.t + 20, now = Math.min(T, 600); let h = '';
    for (let x = a; x < b; x += 2) { const st = c.store && x <= now ? statusAt(x)[c.store] : null;
      h += `<i style="background:${st ? COL[st] : '#ffffff10'}" title="${hhmm(x)} ${st ? (KLABEL[st] || st) : '—'}"></i>`; }
    const pos = 100 * (c.t - a) / (b - a);
    const cct = CCTV.filter(x => x.t >= a && x.t < b && x.t <= now).map(x => `<b class="cc" style="left:${100 * (x.t - a) / (b - a)}%" title="${hhmm(x.t)} ${x.tag}">◆</b>`).join('');
    return `<div class="dsec"><span>업소 상태 60분</span><span class="dlegend"><i class="ok"></i>정상 <i class="out"></i>이탈 <i class="block"></i>보행로 <i class="cc">◆</i>공공 CCTV</span></div>
      <div class="dstrip">${h}<b class="mk" style="left:${pos}%"><em>민원</em></b>${cct}</div><div class="dscale"><span>${hhmm(a)}</span><span>접수 ${hhmm(c.t)}</span><span>${hhmm(b)}</span></div>`;
  }
  // 큰 사건 타임라인: 업소 기록(EVENTS) + 민원 접수 + 처리안. 선의 색 = 그 구간 업소 상태
  function timeline(c, j) {
    const pts = c.store ? j.ev.filter(e => e.t <= j.now).map(e => {
      const k = e.k === 'fix' ? 'fix' : e.k === 'closed' ? 'closed' : e.cont ? (e.push ? 'push' : 'cont') : 'det';
      const lab = k === 'det' ? `${KLABEL[e.k]} 감지` : k === 'push' ? '사장님 알림' : k === 'cont' ? `${KLABEL[e.k]} 지속` : k === 'fix' ? '자진 시정' : '철수';
      return { t: e.t, k, lab, sub: (m => m.includes(' — ') ? m.split(' — ')[1] : m)(e.m.split(' → ')[0]) };
    }) : [];
    pts.push({ t: c.t, k: 'cpl', lab: '민원 접수', sub: c.ch });
    pts.sort((x, y) => x.t - y.t || (x.k === 'cpl') - (y.k === 'cpl'));
    const endLab = { ok: '종결', go: '출동', check: '현장 확인' }[j.v.cls];
    let h = '<ol class="dtl">';
    pts.forEach((p, i) => {
      const nx = pts[i + 1];
      const st = c.store && nx ? statusAt(p.t)[c.store] : null;
      const seg = nx ? `<span class="seg" style="--sc:${st && st !== 'prep' ? COL[st] : '#ffffff2e'}"><small>+${nx.t - p.t}분</small></span>` : `<span class="seg end"></span>`;
      h += `<li class="${p.k}"><span class="lab">${p.lab}</span><span class="dot"></span>${seg}<time>${hhmm(p.t)}</time><small class="sub">${p.sub}</small></li>`;
    });
    h += `<li class="fin ${j.v.cls}"><span class="lab">처리안</span><span class="dot">${j.v.cls === 'ok' ? '✓' : '!'}</span><time>${endLab}</time><small class="sub">${j.v.cls === 'ok' ? '출동 불필요' : '담당자 판단'}</small></li></ol>`;
    return h;
  }
  // 히어로 수치: 감지→시정 분, 시정이 민원보다 몇 분 먼저였는지 (모두 EVENTS에서 계산)
  function heroNums(c, j) {
    if (!c.store) return '';
    const det = [...j.ev].reverse().find(e => e.t <= c.t && (e.k === 'out' || e.k === 'block') && !e.cont) || j.ev.find(e => (e.k === 'out' || e.k === 'block') && !e.cont && e.t <= j.now);
    if (!det) return '';
    const fx = j.ev.find(e => e.t > det.t && e.t <= j.now && (e.k === 'fix' || e.k === 'closed'));
    const n = [];
    if (fx) n.push([`${fx.t - det.t}<i>분</i>`, `감지 → ${fx.k === 'closed' ? '철수' : '자진 시정'}`]);
    else n.push([`${j.now - det.t}<i>분</i>`, `${KLABEL[det.k]} 지속 중`]);
    if (fx && fx.t <= c.t) n.push([`${c.t - fx.t}<i>분</i>`, '민원보다 먼저 해결']);
    else if (fx) n.push([`${fx.t - c.t}<i>분</i>`, '민원 접수 뒤 해결']);
    return `<div class="dhnum">${n.map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('')}</div>`;
  }
  const ring = (pct, col, big, lab) => { const r = 30, L = 2 * Math.PI * r, f = pct == null ? 0 : Math.max(0, Math.min(1, pct / 100));
    return `<div class="dring"><svg viewBox="0 0 76 76" aria-hidden="true"><circle cx="38" cy="38" r="${r}" class="bg"/><circle cx="38" cy="38" r="${r}" class="fg" style="stroke:${col}" stroke-dasharray="${(f * L).toFixed(1)} ${L.toFixed(1)}"/></svg><div><b>${big}</b><span>${lab}</span></div></div>`; };
  function kpi(list) {
    const res = list.map(c => join(c).v.cls), fast = res.filter(x => x === 'ok').length;
    const nGo = res.filter(x => x === 'go').length, nCk = res.filter(x => x === 'check').length;
    const comp = compliance(Math.min(T, 600)), selfPct = comp.viol ? Math.round(100 * comp.self / comp.viol) : null;
    const bar = list.length ? `<div class="dbar">${[['ok', fast, '기록으로 종결'], ['check', nCk, '현장 확인'], ['go', nGo, '출동']].filter(x => x[1]).map(([k, n, l]) => `<span class="${k}" style="flex:${n}" title="${l} ${n}건">${l} ${n}</span>`).join('')}</div>` : '';
    return `<div class="dkpi"><div><b>${list.length}</b><span>접수</span></div><div class="ok"><b>${fast}</b><span>기록으로 바로 종결</span></div><div><b>${res.filter(x => x !== 'ok').length}</b><span>현장 확인·출동</span></div><div><b>${fast * MANHOUR}</b><span>아낀 인시<small>(팀 가정 2인·1시간)</small></span></div></div>
      <div class="dviz">${ring(comp.rate, '#3ddc84', comp.rate == null ? '—' : comp.rate + '<i>%</i>', '오늘 밤 허가선 안 준수율')}${ring(selfPct, '#c9e3c2', comp.viol ? `${comp.self}<i>/${comp.viol}</i>` : '—', '이탈 중 자진 시정')}<div class="dbarw"><span class="dsl">민원 처리안 분포</span>${bar || '<span class="dsl">접수 없음</span>'}</div></div>`;
  }
  function render() {
    const box = $d('#desk'); if (!box || box.hidden) return;
    const now = Math.min(T, 600), list = COMPLAINTS.filter(c => c.t <= now);
    if (sel && !list.find(c => c.id === sel)) sel = null;
    const c = list.find(x => x.id === sel);
    let detail = '<p class="dhint">민원을 누르면 접수 시각 전후 업소 기록과 공공 CCTV 상황을 시간으로 맞춰 보여 줘요.</p>';
    if (c) {
      const j = join(c);
      detail = `<div class="dcase ${j.v.cls}">
        <div class="dhero"><div><div class="dverdict ${j.v.cls}"><span class="vd"></span>${j.v.head}</div><p class="dwhy">${j.v.why}</p></div>${heroNums(c, j)}</div>
        <div class="dsec"><span>사건 타임라인 · ${c.store ? S[c.store].name : c.addr}</span></div>
        ${timeline(c, j)}
        ${strip(c)}
        <div class="dcols">
          <div><h4>민원</h4><p><b>${hhmm(c.t)}</b> ${c.ch}<br>${c.addr}<br>“${c.text}”<br><small>${TYPE[c.type]}</small></p></div>
          <div><h4>업소 기록 <small>${c.store ? '사전 동의 · 자동 첨부' : ''}</small></h4>${c.store ? `<ul>${j.ev.length ? j.ev.map(e => `<li><b>${hhmm(e.t)}</b> ${KLABEL[e.k]} — ${e.m.split(' → ')[0]}</li>`).join('') : '<li>접수 전후 30분 이벤트 없음 · 정상</li>'}</ul>` : '<p>미참여 업소 — 기록 없음</p>'}</div>
          <div><h4>공공 AI CCTV <small>연동 예시</small></h4><ul>${j.cc.length ? j.cc.map(x => `<li><b>${hhmm(x.t)}</b> ${x.cam}: ${x.tag}</li>`).join('') : '<li>같은 시간 감지 없음</li>'}</ul></div>
        </div>
        <div class="dact">
          ${scenes(c).map(e => `<button data-cam="${e.t}" class="${shown && shown.t === e.t ? 'cur' : ''} ${e.k === 'out' || e.k === 'block' ? 'bad' : ''}">▶ ${hhmm(e.t)} ${KLABEL[e.k]}${e.t < c.t ? ` (접수 ${c.t - e.t}분 전)` : e.t > c.t ? ` (접수 ${e.t - c.t}분 뒤)` : ''}</button>`).join('')}
          <span class="dsp"></span><button data-done="종결(계도 문자)" class="${j.v.cls === 'ok' ? 'pri' : ''}">계도 문자로 종결</button><button data-done="현장 출동" class="${j.v.cls === 'go' ? 'pri go' : ''}">현장 출동</button><button data-done="업소에 소명 요청">소명 요청</button>
        </div>
        ${done[c.id] ? `<p class="ddone">✔ 처리: ${done[c.id]}</p>` : ''}
      </div>`;
    }
    box.querySelector('.dbody').innerHTML = `${kpi(list)}
      <div class="dsec"><span>접수 민원 ${list.length}건</span></div>
      <ol class="dlist">${list.slice().reverse().map(x => { const v = join(x).v; return `<li data-id="${x.id}" class="${x.id === sel ? 'on' : ''}"><span class="dtag ${v.cls}"></span><b>${hhmm(x.t)}</b> ${TYPE[x.type]} · ${x.addr.replace('사당로30길 ', '')}<br><small>${v.head}${done[x.id] ? ' · ✔' + done[x.id] : ''}</small></li>`; }).join('') || '<li class="empty">아직 접수된 민원이 없어요. 시계를 21:50 뒤로 옮겨 보세요.</li>'}</ol>
      ${detail}
      <details class="dai"><summary>서울시 AI CCTV 전환에 붙이는 방법</summary>
        <p>서울시는 2026년 지능형 CCTV 고도화에 271억 원을 쓰고 생성형 AI '맥락 인지형' 관제를 시범 도입합니다(서울시 보도). 공공 CCTV는 <b>골목 전체의 상황</b>(보행 방해, 적치)을 보지만 <b>어느 업소가, 이미 고쳤는지</b>는 모릅니다.</p>
        <ol><li>민원(120·국민신문고) → 접수 시각·주소</li><li>공공 AI CCTV 상황 태그(골목 단위)</li><li>나이트로그 업소 기록(허가선·자진 시정·철수 시각, 동의 업소만)</li><li>→ 시간·주소로 조인 → 처리안(종결 / 출동 / 현장 확인)</li></ol>
        <p class="tiny">공공 CCTV 원본 영상은 넘겨받지 않고 상황 태그(시각·종류)만 씁니다. 이 화면의 민원·CCTV 태그는 시뮬레이션입니다.</p>
      </details>`;
  }

  // ---------- 붙이기 ----------
  const btn = document.createElement('button'); btn.id = 'deskBtn'; btn.className = 'deskbtn'; btn.textContent = '민원 처리';
  $d('header .roles').after(btn);
  const box = document.createElement('aside'); box.id = 'desk'; box.hidden = true; box.setAttribute('aria-label', '구청 민원 처리 데스크');
  box.innerHTML = `<div class="dhead"><b>민원 처리 데스크</b> <span class="data-badge simulation-badge">구청 담당자 · 시뮬레이션</span><button class="dclose" aria-label="닫기">✕</button></div><div class="dbody"></div>`;
  document.body.append(box);
  const stage = document.createElement('div'); stage.id = 'deskStage'; document.body.append(stage);
  const toggle = on => { const top = innerWidth > 800 ? $d('header').offsetHeight + 'px' : ''; box.style.top = top; stage.style.top = top; document.documentElement.style.setProperty('--dtop', top || '56px'); box.hidden = !on;
    if (!on) { if (dlgEl.open) dlgEl.close(); document.body.classList.toggle('anon', $d('[data-role="gu"]').classList.contains('on')); } btn.classList.toggle('on', on); document.body.classList.toggle('deskopen', on); lastT = -1; render(); renderStage(); };
  btn.onclick = () => toggle(box.hidden);
  box.querySelector('.dclose').onclick = () => toggle(false);
  box.addEventListener('click', ev => {
    const li = ev.target.closest('li[data-id]'); if (li) { sel = li.dataset.id; const c = COMPLAINTS.find(x => x.id === sel); if (c.store) map.panTo([S[c.store].lat, S[c.store].lon], { animate: true });
      const b = bestScene(c); if (b) showScene(b); else { if (dlgEl.open) dlgEl.close(); } render(); renderStage(); return; }
    const cb = ev.target.closest('[data-cam]'); if (cb) { const e = EVENTS.find(x => x.t === +cb.dataset.cam && x.cam); if (e) showScene(e); render(); return; }
    const db = ev.target.closest('[data-done]'); if (db && sel) { done[sel] = db.dataset.done; render(); }
  });
  // 구청 화면에서만 버튼 노출, 시계가 움직이면 다시 그림
  setInterval(() => { btn.hidden = !document.querySelector('[data-role="gu"]').classList.contains('on'); if (btn.hidden && !box.hidden) toggle(false);
    const t = Math.floor(T); if (t !== lastT) { lastT = t; render(); } }, 400);
  if (new URLSearchParams(location.search).has('desk')) toggle(true);
})();
