import { EVENTS, hhmm, eventChip, storeFor } from './scenario.js';

const credit = `
  3D 지형·건물 원자료: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>, Overture Maps (ODbL 1.0) ·
  가공 데이터: <a href="https://huggingface.co/datasets/ddangkong/dusk-sky-seoul-map" target="_blank" rel="noopener">Seoul Metro 3D Map</a> (ODbL) ·
  지형: Mapzen/AWS Terrain Tiles · 텍스처·HDRI·의자·테이블·실외기·상자 스캔 모델: <a href="https://polyhaven.com" target="_blank" rel="noopener">Poly Haven</a> (CC0) ·
  골목 외관·CCTV·가게 8곳·손님·이벤트는 가상, 보행자 수는 사당제1동 생활인구(서울 열린데이터) 비례
`;

export const $ = selector => document.querySelector(selector);
export const params = new URLSearchParams(location.search);
const paths = {
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.3',
  expand: 'M5 19 19 5M8 5h11v11',
  close: 'M5 5l14 14M19 5 5 19',
  moon: 'M20 15A9 9 0 0 1 9 3a9.3 9.3 0 1 0 11 12Z M17 2v8M13 6h8',
  play: 'M7 4 20 12 7 20Z', pause: 'M8 5v14m8-14v14',
  panel: 'M3 5h18v14H3zM10 5v14m6-10-3 3 3 3',
  overview: 'm2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  walk: 'M14 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M6 13l1-4 5-2 3 5 4 1M12 7l-2 7 5 3v5m-5-8-1 4-4 3',
  camera: 'M3 7l15-4 2 8-15 4zM18 12l4 2-1-5M12 14l1 5H5m0-2v4',
  down: 'm6 9 6 6 6-6', right: 'm9 6 6 6-6 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  bell: 'M5 16v-6a7 7 0 0 1 14 0v6l2 2H3zM10 21h4',
  shop: 'M4 11v10h16V11M2 9l3-6h14l3 6q-2 5-7 1-3 4-6 0-5 4-7-1ZM10 21v-6h4v6',
  check: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12l3 3 5-6',
  alert: 'M12 3 1.5 21h21ZM12 10v4m0 3v.2',
  gap: 'M3 3l18 18M3 8v10h12M8 6h8v7m0-2 5-3v9',
  shield: 'm12 2 8 3v6q0 7-8 11-8-4-8-11V5zM9 12l2 2 4-5',
};
export function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
}
export function timeline(monitor = false) {
  $('header').innerHTML = `
    <a class="brand" title="2D 지도" href="index.html">${icon('moon')}나이트로그</a>
    <span class="badge">시뮬레이션</span>
    <nav><a href="3d.html">거리 3D</a><a href="gu.html" title="구청 관제실">관제</a></nav>
    <div class="actions">${monitor ? `
      <button id="grid">${icon('grid')}<span>7분할 보기</span></button>
      <button id="export" aria-label="기록 내보내기">${icon('download')}<span>기록 내보내기</span></button>`
      : '<a class="back" href="index.html">← 2D 지도</a>'}
      <details><summary aria-label="출처">${icon('info')}<span>출처</span></summary><div class="panel">${credit}</div></details>
    </div>`;
  const links = $('header nav').children;
  links[+monitor].setAttribute('aria-current','page');
  const other = links[+!monitor];
  $('footer').innerHTML = `
    <button id="play"></button><time id="t"></time>
    <button id="speed" aria-label="재생 속도">×3</button>
    <div class="track">
      <div id="ticks"></div>
      <input id="slider" type="range" min="0" max="480" step="1" aria-label="밤 시간">
      <div id="hours"></div>
    </div>`;
  $('#ticks').innerHTML = EVENTS.map(e => `<i class="${eventChip(e)[0]}" style="left:${100 * e.t / 480}%"></i>`).join('');
  $('#hours').innerHTML = Array.from({length:9},(_,i) => `<span>${hhmm(i*60)}</span>`).join('');
  const details = $('details');
  document.addEventListener('pointerdown', e => { if (!details.contains(e.target)) details.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') details.open = false; });

  const initial = monitor ? 224 : 200;
  const start = Number(params.get('t') ?? initial);
  let t = Number.isFinite(start) ? Math.min(480,Math.max(0,start)) : initial;
  // 관제실을 바로 열면 첫 알림을 살펴볼 수 있도록 해당 시각에서 대기한다.
  const paused = params.has('pause') ? params.get('pause') === '1' : monitor && !params.has('t');
  let playing = !paused, speed = 3, last = -1;
  const speeds = [1,3,8], slider = $('#slider');
  function update() {
    const minute = Math.floor(t);
    if (last === minute) return;
    last = minute;
    slider.value = minute;
    slider.style.setProperty('--played', (minute / 4.8) + '%');
    $('#t').textContent = hhmm(t);
    other.href = (monitor ? '3d' : 'gu') + '.html?t=' + minute + (playing ? '' : '&pause=1');
  }
  function syncPlay() {
    $('#play').innerHTML = icon(playing ? 'pause' : 'play');
    $('#play').setAttribute('aria-label', playing ? '일시정지' : '재생');
    last = -1;
    update();
  }
  $('#play').onclick = () => { playing = !playing; syncPlay(); };
  $('#speed').onclick = () => {
    speed = speeds[(speeds.indexOf(speed)+1) % speeds.length];
    $('#speed').textContent = '×' + speed;
  };
  slider.oninput = () => { t = Number(slider.value); update(); };
  syncPlay();
  let previous;
  return now => {
    const dt = playing && previous !== undefined ? Math.min(.1, (now-previous)/1000) : 0;
    previous = now;
    t += dt * speed;
    if (t > 480) t = 0;
    update();
    return { t, dt };
  };
}

export function card(e, [tone, label]) {
  const row = document.createElement('article');
  row.className = 'event ' + tone;
  row.innerHTML = `<div><time>${hhmm(e.t)}</time><b>${storeFor(e)?.name ?? '전체'}</b>
    <span class="chip">${label}</span></div><p>${e.m}</p>`;
  return row;
}
export function ready() {
  $('#loading')?.remove();
  window.__ready = true;
}
