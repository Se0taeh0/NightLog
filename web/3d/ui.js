import { EVENTS, hhmm, eventChip, status, storeFor } from './scenario.js';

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
  camera: 'M3 7l15-4 2 8-15 4zM18 12l4 2-1-5M12 14l1 5H5m0-2v4',
  down: 'm6 9 6 6 6-6', right: 'm9 6 6 6-6 6',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
};
export function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
}
export function timeline(monitor = false) {
  $('header').innerHTML = `
    <a class="brand" title="관리자 페이지" href="admin.html">${icon('moon')}나이트로그<span class="demoTag">3D 시연</span></a>
    <details id="modes">
      <summary><span></span>${icon('down')}</summary>
      <nav class="popover">
        <a href="gu.html">관제</a><a href="3d.html">거리 3D</a><a href="gu.html?mode=grid">7분할</a><a href="gu.html?view=video">실영상 판정</a>
      </nav>
    </details>
    <div class="actions">
      <details id="clock">
        <summary class="lens">시각 <time id="t"></time>${icon('down')}</summary>
        <div class="popover">
          <button id="play"></button><button id="speed" aria-label="재생 속도">×3</button>
          <div class="track">
            <div id="ticks"></div>
            <input id="slider" type="range" min="0" max="480" step="1" aria-label="밤 시간">
            <div id="hours"></div>
          </div>
        </div>
      </details>
      ${monitor ? `<button class="lens" id="export" aria-label="기록 내보내기">${icon('download')}<span>기록 내보내기</span></button>` : ''}
    </div>`;
  $('#privacy').innerHTML = `<span class="badge">시뮬레이션</span>
    판정은 테이블·의자만 · 사람·얼굴 미처리 · 영상은 관제망 밖으로 나가지 않음(시연은 3D 시뮬레이션)`;
  // 관제에서는 배지가 출처를 겸해 상단 버튼을 두 개로 유지한다.
  const info = document.createElement('details');
  info.id = 'credit';
  info.innerHTML = `<summary class="lens" aria-label="출처">${monitor ? '시뮬레이션' : icon('info')}</summary>
    <div class="popover">${credit}</div>`;
  if (monitor) $('.badge').replaceWith(info);
  else $('.actions').append(info);
  const links = [...$('#modes nav').children];
  modeLabel(monitor ? '관제' : '거리 3D');
  $('#ticks').innerHTML = EVENTS.map(e => `<i class="${eventChip(e)[0]}" style="left:${100 * e.t / 480}%"></i>`).join('');
  $('#hours').innerHTML = Array.from({length:9},(_,i) => `<span>${hhmm(i*60)}</span>`).join('');
  document.addEventListener('pointerdown', e => {
    for (const menu of document.querySelectorAll('details[open]')) {
      if (!menu.contains(e.target)) menu.open = false;
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') for (const menu of document.querySelectorAll('details[open]')) menu.open = false;
  });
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
    links.forEach((link,i) => {
      link.href = (i === 1 ? '3d' : 'gu') + '.html?t=' + minute +
        (i === 2 ? '&mode=grid' : '') + (playing ? '' : '&pause=1');
    });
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

export function modeLabel(label) {
  $('#modes summary span').textContent = label;
  for (const link of $('#modes nav').children) {
    if (link.textContent === label) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}

export function tools(options, cameras, stores, select) {
  const tools = $('#tools');
  tools.innerHTML = `
    <div id="lookup">
      <input id="search" type="search" placeholder="가게·CCTV 검색" aria-label="가게·CCTV 검색" autocomplete="off" aria-controls="results">
      <div id="results" class="popover" hidden></div>
    </div>
    <div class="controls">
      <div id="layers">${Object.entries(options).map(([key,name]) => `<button data-key="${key}">${name}</button>`).join('')}
        <button id="list" aria-controls="cameras" aria-expanded="false">CCTV 목록</button>
      </div>
      <div id="cameras" hidden></div>
    </div>`;
  const list = $('#cameras'), search = $('#search'), results = $('#results');
  function toggle(on) {
    list.hidden = !on;
    $('#list').setAttribute('aria-expanded',on);
  }
  function close() {
    toggle(false);
    results.hidden = true;
    tools.classList.remove('open');
    search.value = '';
    search.blur();
  }
  function choose(s) {
    close();
    select(s);
  }
  $('#list').onclick = () => toggle(list.hidden);
  const rows = cameras.map(cam => {
    const row = document.createElement('div');
    row.innerHTML = `<i></i>CCTV-${String(cam.id).padStart(2,'0')}`;
    for (const s of stores.filter(s => s.cam === cam)) {
      const button = document.createElement('button');
      button.textContent = s.name;
      button.onclick = () => choose(s);
      row.append(button);
    }
    row.onclick = e => { if (e.target === row) choose(cam.primary); };
    list.append(row);
    return row;
  });
  function findStores() {
    tools.classList.add('open');
    const query = search.value.toLowerCase().replace(/[\s-]/g,'');
    results.hidden = !query;
    if (!query) return;
    toggle(false);
    results.replaceChildren();
    for (const s of stores) {
      const name = 'CCTV-' + String(s.cam.id).padStart(2,'0') + ' · ' + s.name;
      if (!('사당로30길전봇대#'+s.cam.id+name).toLowerCase().replace(/[\s-]/g,'').includes(query)) continue;
      const item = document.createElement('button');
      item.textContent = name;
      item.onclick = () => choose(s);
      results.append(item);
    }
    if (!results.childElementCount) results.textContent = '검색 결과가 없습니다';
  }
  search.oninput = search.onfocus = search.onclick = findStores;
  search.onkeydown = e => {
    if (e.key === 'Enter') results.firstElementChild?.click();
    if (e.key === 'ArrowDown') results.firstElementChild?.focus();
  };
  document.addEventListener('pointerdown', e => { if (!tools.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  return t => rows.forEach((row,i) => {
    const [tone,label] = status(cameras[i].primary.id,t);
    row.className = tone;
    row.title = label;
  });
}
