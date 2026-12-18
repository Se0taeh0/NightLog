// 시연 진행 바: ?demo=1 일 때만 보인다. ① 현장 → ② CCTV 판정 → ③ 사장님 → ④ 기록 → ⑤ 민원. → / PageDown = 다음, ← / PageUp = 이전.
(() => {
  const q = new URLSearchParams(location.search);
  if (q.get('demo') !== '1') return;
  const STEPS = [
    { k: '현장', d: '21:43 사당로30길 3D', u: 'gu.html?t=223&pause=1&demo=1' },
    { k: 'CCTV 판정', d: '허가선 밖 → 사장님 알림', u: 'gu.html?t=223&pause=1&view=video&delay=300&demo=1' },
    { k: '사장님', d: '알림 → 21:47 자진 시정', u: 'gu.html?t=223&pause=1&view=video&delay=300&phone=1&demo=1' },
    { k: '기록', d: '실시간 판정 → 고칠 수 없는 기록', u: 'admin.html?t=223&demo=1' },
    { k: '민원', d: '기록이 사장님 방패로', u: 'admin.html?desk=1&t=232&demo=1' },
  ];
  const page = location.pathname.split('/').pop().replace('.html', '') || 'index';
  const step = () => page === 'gu' ? (document.body.classList.contains('phoneBig') ? 2 : document.body.dataset.view === 'video' || q.get('view') === 'video' ? 1 : 0)
    : page === 'owner' ? 2 : q.has('desk') ? 4 : 3;
  const bar = document.createElement('nav');
  bar.id = 'demoBar'; bar.setAttribute('aria-label', '시연 진행');
  const css = document.createElement('style');
  css.textContent = `#demoBar{position:fixed;right:14px;bottom:14px;z-index:2147483000;display:flex;align-items:center;gap:4px;padding:5px;border-radius:999px;background:#0b0f17e6;border:1px solid #ffffff2e;box-shadow:0 10px 30px #0008;backdrop-filter:blur(12px);font:600 12px/1 system-ui,-apple-system,'Apple SD Gothic Neo',sans-serif;color:#c9d3e0}
#demoBar a{display:flex;align-items:center;gap:6px;padding:7px 7px;border-radius:999px;color:inherit;text-decoration:none;white-space:nowrap}
#demoBar a i{font-style:normal;display:inline-grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#ffffff1f;font-size:11px}
#demoBar a.done{color:#7d8a9c} #demoBar a.done i{background:#3ddc8455;color:#fff}
#demoBar a.on{background:#ffd54a;color:#0b0f17;padding:7px 12px 7px 7px} #demoBar a.on i{background:#0b0f17;color:#ffd54a}
#demoBar a.on small{font-weight:500;opacity:.75;margin-left:2px}
body.phoneWait #demoBar .nx{background:#ffffff26;color:#fff;pointer-events:none} body.phoneWait #demoBar .nx::after{content:' 알림 대기'}
#demoBar .nx{background:#3ddc84;color:#0b0f17;margin-left:4px;padding:7px 13px} #demoBar .nx[aria-disabled=true]{opacity:.35;pointer-events:none}
@media(max-width:760px){#demoBar{right:8px;bottom:8px} #demoBar small{display:none}}`;
  const render = () => {
    const s = step();
    bar.innerHTML = STEPS.map((x, i) => `<a href="${x.u}" title="${i + 1}. ${x.k} — ${x.d}" class="${i < s ? 'done' : i === s ? 'on' : ''}"><i>${i + 1}</i>${i === s ? `<b>${x.k}</b><small>${x.d}</small>` : ''}</a>`).join('')
      + `<a class="nx" href="${STEPS[s + 1]?.u || '#'}" aria-disabled="${s >= STEPS.length - 1}">다음 →</a>`;
    bar.dataset.step = s;
  };
  // 같은 페이지 안에서 이어지는 전환: ①→② 렌더 비행, ②→③ 폰 확대
  const inPage = s => {
    if (page !== 'gu') return false;
    if (s === 1 && window.NL_goVideo && document.body.dataset.view !== 'video') { window.NL_expandPhone?.(false); window.NL_goVideo(); return true; }
    if (s === 2 && window.NL_expandPhone && document.body.dataset.view === 'video') { window.NL_expandPhone(true); return true; }
    if (s === 1 && document.body.classList.contains('phoneBig')) { window.NL_expandPhone(false); return true; }
    return false;
  };
  const go = d => { const s = Number(bar.dataset.step) + d; if (STEPS[s] && !inPage(s)) location.href = STEPS[s].u; };
  bar.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; const i = a.classList.contains('nx') ? Number(bar.dataset.step) + 1 : [...bar.children].indexOf(a); if (inPage(i)) e.preventDefault(); });
  addEventListener('keydown', e => {
    if (e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(-1); }
  });
  const auto = () => {
    const s = step(), pick = (sel, re) => [...document.querySelectorAll(sel)].find(e => re.test(e.textContent));
    if (s === 3) pick('button,[role=tab]', /^\s*기록 검증\s*$/)?.click();
    if (s === 4) pick('#desk li, #desk button, #desk [role=button], #desk .item', /21:50/)?.click();
  };
  const mount = () => { document.head.append(css); document.body.append(bar); render(); setTimeout(auto, 1500); setInterval(() => { if (Number(bar.dataset.step) !== step()) render(); }, 400); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', mount) : mount();
})();
