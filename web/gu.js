import * as THREE from 'three';
import { renderer, aerialLight, scene, sky, cameras, street, R30, RL, MOBILE, highQuality, aimCamera, updateLight, layoutStore } from './3d/scene.js';
import { STORES, EVENTS, GRACE, eventChip, stateOf, status, storeFor, violation, deadline, pad, hhmm } from './3d/scenario.js';
import { $, timeline, card, icon, params, ready, tools, modeLabel } from './3d/ui.js';
import { aerial, frameStore, drawOverlay, drawTile, incidentLabel, flight } from './3d/monitor.js';
import { axis } from './3d/street.js';
import { showVideoJudge, hideVideoJudge, prefetchVideoJudge, VIDEO_CAMS } from './3d/videojudge.js?v=0440';

const tick = timeline(true);
const board = $('#board'), map = $('#map'), feed = $('#feed'), queuePanel = $('#queue');
const updateList = tools({permit:'허가선', walk:'보행 구역', boxes:'판정 박스'}, cameras, STORES, select);
for (const button of document.querySelectorAll('#layers [data-key]')) {
  button.setAttribute('aria-pressed', true);
  button.onclick = () => {
    const hide = board.classList.toggle('hide-' + button.dataset.key);
    button.setAttribute('aria-pressed', !hide);
  };
}

let currentTime, selected, view, dirty = true, lastMinute = -1, lastEvent = -1;
let active, transition;
function summary(t) {
  const open = STORES.filter(s => !['pre','closed'].includes(stateOf(s.id,t)));
  const count = tone => open.filter(s => status(s.id,t)[0] === tone).length;
  const known = open.length - count('gap');
  const percent = known ? (100 * count('ok') / known).toFixed(1).replace(/\.0$/, '') + '%' : '—';
  $('#open').textContent = open.length;
  $('#rate').textContent = percent;
  $('#rate').title = '운영 중 기록 공백 제외 · ' + known + '곳 중 ' + count('ok') + '곳';
  $('#bars').innerHTML = STORES.map(s => {
    const [tone,label] = status(s.id,t);
    return `<i class="${open.includes(s) ? tone : ''}" title="${s.name} · ${label}"></i>`;
  }).join('');
  const s = selected.store;
  const [tone,label] = status(s.id,t);
  const history = EVENTS.filter(e => e.t <= t);
  if (history.length !== lastEvent) dirty = true;
  lastEvent = history.length;
  const event = history.findLast(e => e.s === s.id || (e.s === '*' && e.k === 'fix'));
  const incident = event && violation(event);
  const headline = incident && s.id === 'B' ? '허가선 밖 '+s.tables.at(-1).chairs.length+'개' :
    incident && tone === 'alert' ? incidentLabel(s) : label;
  $('#name').textContent = s.name+' · '+headline;
  $('#stage').className = 'panel ' + tone;
  $('.steps span').textContent = event && event.k === 'fix' && eventChip(event)[0] === 'fixed' ? '시정 완료' : label;
  $('#since').textContent = event ? hhmm(event.t) : '—';
  $('#due').textContent = incident ? hhmm(deadline(event)) : '—';
  const pending = count('alert') + count('review');
  const alert = history.findLast(e => violation(e) && status(e.s,t)[0] === 'alert');
  $('#metric').innerHTML = alert ? `알림 <b>${Math.ceil(deadline(alert)-t)}<small>분 남음</small></b>` :
    `확인 필요 <b>${count('review')}<small>건</small></b>`;
  $('#metric').onclick = () => showQueue(alert ? 'alert' : count('review') ? 'review' : 'all');
  $('.radar span').textContent = '대기 '+pending+'건';
  $('#recent').replaceChildren(...history.slice(-3).reverse().map(e => {
    const row = document.createElement('button');
    const [tone,label] = stage(e,history,t);
    row.innerHTML = `<time>${hhmm(e.t)}</time>${storeFor(e)?.name ?? '전체'}<span class="${tone}">${label}</span>`;
    row.onclick = () => showQueue('all');
    return row;
  }));
}
// 과거 사건은 그 뒤에 실제로 발생한 시정·철수까지만 연결한다.
function stage(e, history, t) {
  if (e.s === '*') return ['ok', e.k === 'warn' ? '마감 알림' : '운영 시작'];
  if (e.k === 'closed') return ['ok','철수 완료'];
  if (e.k === 'gap') return ['gap','기록 공백'];
  if (e.k === 'fix') return eventChip(e)[0] === 'fixed' ? ['fixed','시정'] : ['ok','기록 재개'];
  const end = history.find(x => x.s === e.s && x.t > e.t);
  if (!end) return status(e.s,t);
  return ['fixed', end.k === 'closed' ? '철수 완료' : end.t < deadline(e) ? '자진 시정' : '시정'];
}
let filter = 'all';
for (const [key,label] of [['all','전체'],['alert','알림 중'],['review','확인 필요'],['fixed','시정'],['gap','공백']]) {
  const button = document.createElement('button');
  button.textContent = label;
  button.dataset.key = key;
  button.onclick = () => showQueue(key);
  $('#filters').append(button);
}
let lastQueue = '';
function queue(t) {
  const history = EVENTS.filter(e => e.t <= t);
  const rows = history.map(e => ({ e, step:stage(e,history,t) })).reverse();
  // 시정 유예와 확인 요청은 뒤에 들어온 다른 업소의 철수 기록보다 먼저 보인다.
  const pending = row => ['review','alert'].includes(row.step[0]);
  rows.sort((a,b) => Number(pending(b)) - Number(pending(a)));
  const key = filter + rows.map(({step}) => step[1]).join();
  if (lastQueue !== key) {
    lastQueue = key;
    for (const b of $('#filters').children) b.setAttribute('aria-pressed', b.dataset.key === filter);
    const visible = rows.filter(({step}) => filter === 'all' || step[0] === filter);
    $('.count').textContent = visible.length;
    feed.replaceChildren(...visible.map(({e,step}) => {
      const row = card(e,step), store = storeFor(e);
      if (violation(e)) {
        const end = history.find(x => x.s === e.s && x.t > e.t);
        const path = ['사장님 알림'];
        if ((end?.t ?? t) >= deadline(e)) path.push('확인 필요');
        if (end) path.push(step[1]);
        if (!end) {
          row.insertAdjacentHTML('beforeend', `<div class="timer" data-end="${deadline(e)}"><span></span><progress max="${GRACE}"></progress></div>`);
        } else row.insertAdjacentHTML('beforeend', '<small>'+path.join(' → ')+'</small>');
      }
      const button = document.createElement('button');
      button.innerHTML = icon(store ? 'camera' : 'grid') + (store ? '이 CCTV 보기' : '전체 CCTV 보기') + icon('right');
      button.onclick = () => { select(store); };
      row.append(button);
      return row;
    }));
    feed.scrollTop = 0;
  }
  for (const timer of feed.querySelectorAll('.timer')) {
    const left = Math.ceil(timer.dataset.end - t);
    timer.firstChild.textContent = left > 0 ? '시정 유예 ' + left + '분 남음' : '시정 기한 경과 · ' + hhmm(+timer.dataset.end);
    timer.lastChild.value = left;
  }
}

function showQueue(key) {
  filter = key;
  lastQueue = '';
  queue(currentTime);
  if (!queuePanel.open) queuePanel.showModal();
}
$('#export').onclick = () => {
  const history = EVENTS.filter(e => e.t <= currentTime);
  const rows = history.map(e => [hhmm(e.t),storeFor(e)?.name ?? '전체',stage(e,history,currentTime)[1],
    e.m,violation(e) ? hhmm(deadline(e)) : '']);
  rows.unshift(['시각','가게','상태','기록 (시뮬레이션)','시정 기한']);
  const csv = rows.map(row => row.map(v => '"' + v.replaceAll('"','""') + '"').join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  link.download = '나이트로그_시뮬레이션_' + hhmm(currentTime).replace(':','') + '.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
};

const tiles = cameras.map(cam => {
  const el = document.createElement('button');
  el.className = 'tile';
  el.innerHTML = `<canvas></canvas><svg class="geometry" aria-hidden="true"></svg><span class="top">CCTV-${pad(cam.id)}<i></i></span>
    <span class="bottom"><b></b><span class="label"></span><time></time></span>`;
  $('#grid').append(el);
  const pin = document.createElement('button');
  pin.dataset.number = pad(cam.id);
  $('#pins').append(pin);
  const tile = { cam, el, pin, store:cam.primary, camera:new THREE.PerspectiveCamera(50,1,.24,1600) };
  el.onclick = pin.onclick = () => select(tile.store);
  return tile;
});
// VIDEO_CAMS(videojudge.js): 실영상이 있는 CCTV — 누르면 3D 렌즈 시점 대신 바로 영상 판정
function select(store, mode = store ? 'camera' : 'grid') {
  if (mode === 'camera' && VIDEO_CAMS.has(store.cam.id)) mode = 'video';
  queuePanel.close();
  $('#modes').open = false;
  if (view === mode && (!store || selected.store === store)) return;
  if (store) {
    selected = tiles.find(tile => tile.cam === store.cam);
    selected.store = store;
  }
  if (view === 'video' && mode !== 'video') hideVideoJudge();
  if (mode === 'video' && !VIDEO_CAMS.has(selected.cam.id)) selected = tiles[1];
  if (view === 'video' && mode === 'video') hideVideoJudge();
  document.body.classList.toggle('vj', mode === 'video');
  if (active && view && view !== 'grid' && mode !== 'grid' && view !== 'video' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    // 영상이 있는 CCTV는 전봇대 시점까지 렌더로 날아간 뒤 실영상으로 크로스페이드
    transition = { from:active.clone(), start:performance.now(), dur: mode === 'video' ? 3000 : 1150 };
  } else transition = null;
  view = mode;
  if (mode === 'video' && !transition) setTimeout(() => view === 'video' && showVideoJudge(() => select(null,'aerial'), selected.cam.id), 50);
  document.body.dataset.view = view;
  $('#grid').hidden = view !== 'grid';
  modeLabel(view === 'grid' ? '7분할' : view === 'video' ? '실영상 판정' : '관제');
  $('#number').textContent = pad(selected.cam.id);
  $('#pole').textContent = '#' + selected.cam.id;
  for (const tile of tiles) tile.pin.setAttribute('aria-pressed', tile === selected);
  lastMinute = -1;
  dirty = true;
}
const modes = $('#modes nav').children;
modes[0].onclick = e => { e.preventDefault(); select(null,'aerial'); };
modes[2].onclick = e => { e.preventDefault(); select(null,'grid'); };
modes[3].onclick = e => { e.preventDefault(); select(null,'video'); };

function updateTiles(t) {
  for (const { el, pin, cam, store } of tiles) {
    const [tone,label] = status(store.id,t);
    el.querySelector('time').textContent = hhmm(t);
    if (el.dataset.state === store.id + label) continue;
    el.dataset.state = store.id + label;
    dirty = true;
    pin.className = tone;
    el.className = 'tile ' + tone;
    el.querySelector('b').textContent = store.name;
    el.querySelector('.label').textContent = label;
    el.title = pin.title = 'CCTV-' + pad(cam.id) + ' · 사당로30길 전봇대 #' + cam.id + ' · ' + store.name + ' · ' + label;
    pin.setAttribute('aria-label',pin.title);
    el.setAttribute('aria-label',el.title);
  }
}

const dialog = $('#details'), content = $('#content');
for (const panel of [dialog,queuePanel]) {
  const close = panel.querySelector('.close');
  close.innerHTML = icon('close');
  close.onclick = () => panel.close();
  panel.onclick = e => { if (e.target === panel) panel.close(); };
}
function expand(title, html) {
  $('#dialog-title').textContent = title;
  content.innerHTML = html;
  dialog.showModal();
}
function details(id, title, show) {
  const button = document.createElement('button');
  button.innerHTML = icon('expand');
  button.setAttribute('aria-label',title + ' 상세 보기');
  button.onclick = show;
  $(id+' h2').append(button);
}
details('#location','위치',() => {
  expand('사당로30길 · CCTV 위치','<div id="expanded-map"></div>');
  for (const tile of tiles) {
    const b = document.createElement('button');
    b.textContent = tile.el.title;
    b.onclick = () => { dialog.close(); select(tile.store); };
    content.append(b);
  }
  drawMap($('#expanded-map'));
});
details('#stage','판정 상태',() => {
  const s = selected.store;
  const history = EVENTS.filter(e => e.t <= currentTime);
  expand(s.name + ' · ' + status(s.id,currentTime)[1],'<p>사장님에게 먼저 알리고 10분 안에 시정하지 않으면 구청 확인 단계로 전환합니다.</p>');
  for (const e of history.filter(e => e.s === '*' || e.s === s.id).reverse()) content.append(card(e,stage(e,history,currentTime)));
});
details('#today','오늘 운영 현황',() => {
  expand(hhmm(currentTime)+' · 오늘 운영 현황','<p>허가선 안 비율은 운영 중인 가게 중 기록 공백을 제외한 비율입니다.</p>');
  for (const s of STORES) {
    const b = document.createElement('button');
    b.textContent = s.name + ' · ' + status(s.id,currentTime)[1];
    b.onclick = () => { dialog.close(); select(s); };
    content.append(b);
  }
});
details('#record','판정 대기열',() => showQueue('all'));
async function loadRenders() {
  try {
    const base = '3d/isaac/';
    const list = await fetch(base+'list.json').then(r => r.json());
    const files = list.filter(name => /^[^/:?#\\]+\.(png|jpe?g|webp)$/i.test(name));
    if (!files.length) return;
    const folder = $('.folder');
    folder.innerHTML = '<span>'+files.length+'</span>파일';
    for (const name of files.slice(0,3)) {
      const image = new Image();
      image.alt = name;
      image.src = base+name;
      $('#files').insertBefore(image,folder);
    }
    $('#files').onclick = () => {
      expand('고품질 렌더 · Isaac Sim','<img id="large" alt=""><div id="pages"></div>');
      function show(i) {
        $('#large').src = base+files[i];
        $('#large').alt = files[i];
        [...$('#pages').children].forEach((button,j) => button.setAttribute('aria-pressed',i === j));
      }
      files.forEach((name,i) => {
        const page = document.createElement('button');
        page.textContent = name;
        page.onclick = () => show(i);
        $('#pages').append(page);
      });
      show(Math.max(0,files.findIndex(f => f.startsWith('cctv'+pad(selected.cam.id)))));
    };
    $('#isaac').hidden = false;
  } catch {
    // 렌더 목록이 없는 배포에서는 카드 숨김.
  }
}

// 3D와 같은 지역 평면(m)을 사용한다. 북쪽이 왼쪽 위로 향한다.
function drawMap(container = map) {
  if (container !== map) {
    container.innerHTML = '<svg></svg><div></div>';
    for (const {pin,store} of tiles) {
      const copy = pin.cloneNode();
      copy.onclick = () => { dialog.close(); select(store); };
      container.lastChild.append(copy);
    }
  }
  const svg = container.querySelector('svg'), w = svg.clientWidth, h = svg.clientHeight;
  if (svg.dataset.size === w+'x'+h) return;
  svg.dataset.size = w+'x'+h;
  const scale = w / (R30.at(-1).n - R30[0].n);
  const tilt = Math.min(.16,h*.4/w);
  const project = p => [w-(p.n - R30[0].n - p.x*tilt)*scale, h*.56 - (p.x + p.n*tilt)*scale];
  const line = road => 'M' + road.map(p => project(p).join(',')).join('L');
  const blocks = street.buildings.map(b => {
    const ring = b.rings[0], points = [];
    for (let i=0; i<ring.length; i+=2) points.push({x:ring[i],n:ring[i+1]});
    return line(points)+'Z';
  });
  svg.innerHTML = `<path class="blocks" d="${blocks.join('')}"/><path d="${RL.map(line).join('')}"/><path d="${line(R30)}"/>`;
  container.querySelectorAll('button').forEach((pin,i) => {
    const [x,y] = project(tiles[i].cam.pole);
    pin.style.left = x+'px';
    pin.style.top = y+'px';
  });
}

function renderGrid(w,h,t) {
  aerialLight(false);
  // 같은 WebGL 장면에서 각 카메라의 현재 배치를 그려 두면 스크롤할 때 다시 그릴 필요가 없다.
  renderer.shadowMap.enabled = false;
  renderer.setScissorTest(true);
  for (const {el,store,camera} of tiles) {
    const preview = el.querySelector('canvas');
    const pw = el.clientWidth, ph = el.clientHeight;
    const ratio = renderer.getPixelRatio();
    preview.width = Math.floor(pw*ratio);
    preview.height = Math.floor(ph*ratio);
    if (stateOf(store.id,t) === 'gap') continue;
    camera.aspect = pw/ph;
    aimCamera(camera,store);
    store.canopy.visible = false;
    sky.position.copy(camera.position);
    updateLight(store,0,t);
    renderer.setViewport(0,0,pw,ph);
    renderer.setScissor(0,0,pw,ph);
    renderer.render(scene,camera);
    const {width,height} = preview;
    preview.getContext('2d').drawImage(renderer.domElement,0,renderer.domElement.height-height,width,height,0,0,width,height);
    drawTile(el.querySelector('svg'),camera,store,t,pw,ph);
    store.canopy.visible = true;
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0,0,w,h);
}

const camera = new THREE.PerspectiveCamera(50,1,.24,1600);
// 실영상 전환용: CCTV-02 전봇대 위에서 골목을 따라 내려다보는 시점(영상 화각과 비슷하게)
const topCamera = new THREE.PerspectiveCamera(58,1,4.2,1600); // near 4.2m: 렌즈 앞 전깃줄을 잘라낸다
function cctvTop(w,h) {
  // B포차(CCTV-02 담당) 앞 골목을 전봇대 높이 위에서 길 방향으로 내려다본다
  const shop = (VIDEO_CAMS.has(selected.cam.id) ? selected.cam : cameras[1]).primary, dir = Number(params.get('dir') ?? -1);
  const back = Number(params.get('back') ?? 10), ahead = Number(params.get('ahead') ?? 7), lift = Number(params.get('lift') ?? 7.5);
  const n = shop.n - dir*back, m = shop.n + dir*ahead;
  topCamera.aspect = w/h;
  topCamera.position.set(axis(n), street.level(n) + lift, -n);
  topCamera.lookAt(axis(m), street.level(m), -m);
  topCamera.updateProjectionMatrix();
  topCamera.updateMatrixWorld();
  return topCamera;
}
let composer, destination;
function render(t,now) {
  const w = board.clientWidth, h = board.clientHeight, s = selected.store;
  if (dirty) {
    renderer.setSize(w,h,false);
    for (const shop of STORES) {
      layoutStore(shop,stateOf(shop.id,t),0,0,true);
      shop.canopy.visible = true;
      shop.zone.visible = shop.cf.visible = shop.zf.visible = false;
    }
    drawMap();
    $('#overlay').replaceChildren();
    $('#markers').replaceChildren();
    $('#callout').hidden = true;
    $('#offline').hidden = view !== 'camera' || stateOf(s.id,t) !== 'gap';
    dirty = false;
    if (view === 'grid') return renderGrid(w,h,t);
    destination = view === 'aerial' ? aerial(w,h) : view === 'video' ? cctvTop(w,h) : frameStore(s,w,h,camera);
  }
  if (transition && now-transition.start >= transition.dur) {
    transition = null;
    if (view === 'video' && !params.has('hold')) showVideoJudge(() => select(null,'aerial'), selected.cam.id);
  }
  active = transition ? flight(transition.from,destination,(now-transition.start)/transition.dur) : destination;
  const wide = view === 'aerial' || view === 'video' || transition;
  aerialLight(wide);
  sky.position.copy(active.position);
  s.canopy.visible = view !== 'camera';
  renderer.shadowMap.enabled = !wide && !MOBILE;
  updateLight(s,0,t);
  if (wide) renderer.render(scene,active);
  else {
    composer ??= highQuality(camera);
    composer.setSize(w,h);
    composer.render();
  }
  if (!transition && view !== 'video' && $('#offline').hidden) drawOverlay(active,s,t,select);
}
const observer = new ResizeObserver(() => { dirty = true; });
for (const el of [board,map,$('#grid'),tiles[0].el,$('#cards')]) observer.observe(el);
const initial = cameras.find(c => c.id === Number(params.get('cam')) || params.get('view') === 'cctv'+c.id);
const multi = params.get('mode') === 'grid' || params.get('view') === 'grid' || params.get('grid') === '1';
select(initial?.primary ?? cameras[1].primary, multi ? 'grid' : initial ? 'camera' : 'aerial');
prefetchVideoJudge();
window.NL_goVideo = () => select(cameras[1].primary, 'video'); // 시연 바 ①→②
if (params.get('view') === 'video') { setTimeout(() => select(null,'video'), Number(params.get('delay') ?? 1600)); }
function frame(now) {
  const {t} = tick(now);
  currentTime = t;
  if (lastMinute !== Math.floor(t)) {
    lastMinute = Math.floor(t);
    summary(t);
    if (queuePanel.open) queue(t);
    updateList(t);
    updateTiles(t);
  }
  if (dirty || transition) render(t,now);
  if (!window.__ready) ready();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
