import * as THREE from 'three';
import { renderer, scene, sky, cameras, R30, RL, MOBILE, highQuality, aimCamera, updateLight, layoutStore } from './3d/scene.js';
import { STORES, EVENTS, GRACE, eventChip, stateOf, status, storeFor, violation, deadline, pad, hhmm } from './3d/scenario.js';
import { $, timeline, card, icon, params, ready } from './3d/ui.js';

const tick = timeline(true);
const board = $('#board'), map = $('#map'), feed = $('#feed');
const metrics = [
  ['shop','운영 중',''], ['check','허가선 안','ok'], ['bell','사장님 알림 중','alert'],
  ['alert','확인 필요','review'], ['gap','기록 공백','gap']
];
$('#metrics').innerHTML = metrics.map(([symbol,label,tone]) =>
  `<div class="${tone}">${icon(symbol)}<span>${label}</span><b></b></div>`).join('');
$('#privacy').insertAdjacentHTML('afterbegin', icon('shield'));
$('.policy').insertAdjacentHTML('afterbegin', icon('bell'));

function summary(t) {
  const open = STORES.filter(s => !['pre','closed'].includes(stateOf(s.id,t)));
  const count = tone => open.filter(s => status(s.id,t)[0] === tone).length;
  const known = open.length - count('gap');
  const percent = known ? (100 * count('ok') / known).toFixed(1).replace(/\.0$/, '') + '%' : '—';
  const values = [open.length,percent,count('alert'),count('review'),count('gap')];
  document.querySelectorAll('#metrics b').forEach((b,i) => b.textContent = values[i]);
  $('#metrics .ok').title = '운영 중 기록 공백 제외 · ' + known + '곳 중 ' + count('ok') + '곳';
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
  button.onclick = () => { filter = key; lastQueue = ''; };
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
        if (step[0] === 'alert') {
          row.insertAdjacentHTML('beforeend', `<div class="timer" data-end="${deadline(e)}"><span></span><progress max="${GRACE}"></progress></div>`);
        } else row.insertAdjacentHTML('beforeend', '<small>'+path.join(' → ')+'</small>');
      }
      const button = document.createElement('button');
      button.innerHTML = icon(store ? 'camera' : 'grid') + (store ? '이 CCTV 보기' : '전체 CCTV 보기') + icon('right');
      button.onclick = () => { select(store); board.scrollIntoView({block:'nearest'}); };
      row.append(button);
      return row;
    }));
    feed.scrollTop = 0;
  }
  for (const timer of feed.querySelectorAll('.timer')) {
    const left = Math.ceil(timer.dataset.end - t);
    timer.firstChild.textContent = '시정 유예 ' + left + '분 남음';
    timer.lastChild.value = left;
  }
}

const tiles = cameras.map(cam => {
  const el = document.createElement('button');
  el.className = 'tile';
  el.innerHTML = `<span class="top"><b>CCTV-${pad(cam.id)}</b>
    <span class="place">· 사당로30길 전봇대 #${cam.id}</span>
    <span class="rec"><i></i><span>REC</span></span></span>
    <span class="bottom"><b></b><span class="label"></span><time></time></span>`;
  board.append(el);
  const pin = document.createElement('button');
  pin.dataset.number = pad(cam.id);
  $('#pins').append(pin);
  const tile = { cam, el, pin, store:cam.primary, camera:new THREE.PerspectiveCamera(50,1,.24,1600) };
  el.onclick = () => select(selected === tile ? null : tile.store);
  pin.onclick = () => select(tile.store);
  return tile;
});
const overlay = document.createElementNS('http://www.w3.org/2000/svg','svg');
overlay.id = 'overlay';
const back = document.createElement('button'), pan = document.createElement('button');
back.innerHTML = icon('grid') + '전체 보기';
back.onclick = () => select(null);
pan.onclick = () => select(selected.store.id === 'G' ? STORES[7] : STORES[6]);
$('#legend').prepend(back,pan);
// 로컬 서버의 폴더 목록에서 사진을 찾는다. 없는 파일을 요청하지 않는다.
let thumbnails;
async function loadRenders() {
  async function listing(path) {
    const response = await fetch(path,{mode:'same-origin'});
    if (!response.ok) return [];
    const html = new DOMParser().parseFromString(await response.text(),'text/html');
    return [...html.links].map(a => a.getAttribute('href'));
  }
  try {
    // 정적 호스팅(Cloudflare Pages)은 폴더 목록이 없으므로 list.json을 먼저 본다.
    const fixed = await fetch('3d/isaac/list.json').then(r => r.ok ? r.json() : null).catch(() => null);
    const files = fixed || ((await listing('3d/')).includes('isaac/') ? await listing('3d/isaac/') : []);
    if (!files.length) return;
    const strip = $('#isaac');
    for (const file of files) {
      if (!/^[^/:?#\\]+\.(png|jpe?g|webp)$/i.test(file)) continue;
      const link = document.createElement('a'), image = new Image();
      link.href = '3d/isaac/' + file;
      link.target = '_blank';
      link.rel = 'noopener';
      image.alt = file;
      image.onload = () => {
        link.append(image);
        strip.append(link);
        strip.hidden = false;
      };
      image.src = link.href;
    }
  } catch {
    // 디렉터리 목록을 제공하지 않는 배포 환경에서는 숨긴다.
  }
}

let selected, dirty = true, lastMinute = -1;
function select(store) {
  selected = tiles.find(tile => tile.cam === store?.cam);
  for (const tile of tiles) {
    tile.store = tile === selected ? store : tile.cam.primary;
    tile.el.classList.toggle('large', tile === selected);
  }
  board.classList.toggle('focus',!!selected);
  $('#legend').hidden = !selected;
  pan.hidden = store?.cam.id !== 7;
  pan.textContent = store?.id === 'G' ? 'H전집 방향' : 'G포차 방향';
  if (selected) {
    thumbnails ??= loadRenders();
    selected.el.append(overlay);
    $('#queue').append(map);
  } else {
    overlay.remove();
    board.append(map);
  }
  if (selected && board.getBoundingClientRect().top < $('main').getBoundingClientRect().top) {
    board.scrollIntoView({block:'start'});
  }
  lastMinute = -1;
  dirty = true;
}
function updateTiles(t) {
  for (const { el, pin, cam, store } of tiles) {
    const [tone,label] = status(store.id,t);
    el.querySelector('time').textContent = hhmm(t);
    if (el.dataset.state === store.id + label) continue;
    el.dataset.state = store.id + label;
    dirty = true;
    pin.className = tone + (cam.id % 2 ? '' : ' above');
    el.className = 'tile ' + tone + (el === selected?.el ? ' large' : '');
    el.querySelector('.bottom b').textContent = store.name;
    el.querySelector('.label').textContent = label;
    el.querySelector('.rec span').textContent = tone === 'gap' ? 'OFF' : 'REC';
    el.title = pin.title = 'CCTV-' + pad(cam.id) + ' · 사당로30길 전봇대 #' + cam.id + ' · ' + store.name + ' · ' + label;
    pin.setAttribute('aria-label',pin.title);
  }
}

// 남쪽에서 북쪽으로 읽는 도로도. 좌표는 3D 렌더와 같은 지역 평면(m)이다.
function drawMap() {
  const svg = $('#map svg'), w = svg.clientWidth, h = svg.clientHeight;
  const scale = w / (R30.at(-1).n - R30[0].n);
  const project = p => [(p.n - R30[0].n)*scale, h*.54 + p.x*scale];
  const line = road => 'M' + road.map(p => project(p).join(',')).join('L');
  svg.innerHTML = `<path d="${RL.map(line).join('')}"/><path d="${line(R30)}"/>`;
  tiles.forEach(({pin,cam}) => {
    const [x,y] = project(cam.pole);
    pin.style.left = x+'px';
    pin.style.top = y+'px';
  });
}

// 판정 표시는 가게의 바닥 좌표와 기물 메시만 투영한다.
function drawOverlay(s, camera, w, h, t) {
  const project = v => {
    const p = v.project(camera);
    return [(p.x+1)*w/2,(1-p.y)*h/2];
  };
  const zone = (from,to) => [[from,-1],[to,-1],[to,1],[from,1]].map(([d,end]) =>
    project(s.grp.localToWorld(new THREE.Vector3(-s.side*d,.025,end*s.LEN/2))).join(',')).join(' ');
  overlay.innerHTML = `<polygon class="walk" points="${zone(s.DEP,s.DEP+s.CL)}"/>
    <polygon class="permit" points="${zone(0,s.DEP)}"/>`;
  const state = stateOf(s.id,t);
  const outside = state === 'out' || state === 'block';
  const tables = s.tables.filter(item => item.g.visible);
  const targets = outside ? tables.slice(-1) : tables;
  for (const item of targets) {
    const chair = outside && ['B','D'].includes(s.id);
    const mesh = chair ? item.chairs.reduce((a,b) =>
      -s.side*a.position.x > -s.side*b.position.x ? a : b) : item.table;
    const bounds = new THREE.Box3().setFromObject(mesh);
    const pixels = new THREE.Box2();
    for (const x of [bounds.min.x,bounds.max.x])
      for (const y of [bounds.min.y,bounds.max.y])
        for (const z of [bounds.min.z,bounds.max.z])
          pixels.expandByPoint(new THREE.Vector2(...project(new THREE.Vector3(x,y,z))));
    const {min,max} = pixels.expandByScalar(3);
    overlay.insertAdjacentHTML('beforeend', `<rect x="${min.x}" y="${min.y}" width="${max.x-min.x}" height="${max.y-min.y}" rx="4"/>
      <text x="${min.x}" y="${min.y-6}">${chair ? '의자' : '테이블'}${outside ? ' · ' + (state === 'block' ? '보행 구역 침범' : '허가선 밖') : ''}</text>`);
  }
}

const mainCamera = new THREE.PerspectiveCamera(50,1,.24,1600);
let composer;
// 관제 화면은 보행자·손님을 그리지 않는다. 시점, 배치, 크기가 같으면 직전 프레임을 유지한다.
function render(t) {
  const bounds = board.getBoundingClientRect();
  const scale = selected ? Math.min(devicePixelRatio,MOBILE ? 1.25 : 1.75) : .85;
  renderer.setPixelRatio(scale);
  renderer.setSize(bounds.width,bounds.height,false);
  renderer.setScissorTest(false);
  renderer.setClearColor(0x0b1018);
  renderer.clear();
  for (const s of STORES) {
    layoutStore(s,stateOf(s.id,t),0,0,true);
    s.canopy.visible = true;
    s.zone.visible = s.cf.visible = s.zf.visible = false;
  }
  renderer.setScissorTest(true);
  // 6개 썸네일을 먼저 그리고 확대 영역만 그림자와 후처리를 적용한다.
  const order = selected ? [...tiles.filter(x => x !== selected), selected] : tiles;
  for (const tile of order) {
    const { el,store } = tile;
    if (stateOf(store.id,t) === 'gap') {
      if (selected === tile) overlay.replaceChildren();
      continue;
    }
    const rect = el.getBoundingClientRect();
    const x = rect.left-bounds.left, y = bounds.bottom-rect.bottom, w = rect.width, h = rect.height;
    const large = tile === selected;
    const camera = large ? mainCamera : tile.camera;
    camera.aspect = w/h;
    const target = aimCamera(camera,store);
    if (large) {
      // 허가 구역과 보행 띠의 가까운 모서리도 프레임 안에 둔다.
      target.y -= .55;
      camera.lookAt(target);
      camera.updateMatrixWorld();
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      let extent = 1;
      for (const d of [0,store.DEP+store.CL]) {
        for (const z of [-store.LEN/2,store.LEN/2]) {
          const p = store.grp.localToWorld(new THREE.Vector3(-store.side*d,0,z)).project(camera);
          extent = Math.max(extent,Math.abs(p.x)/.94,Math.abs(p.y)/.86);
        }
      }
      camera.zoom = 1/extent;
      camera.updateProjectionMatrix();
    }
    store.canopy.visible = false;
    sky.position.copy(camera.position);
    renderer.shadowMap.enabled = large && !MOBILE;
    updateLight(store,0,t);
    renderer.setViewport(x,y,w,h);
    renderer.setScissor(x,y,w,h);
    if (large) {
      composer ??= highQuality(camera);
      composer.setSize(w,h);
      composer.render();
      drawOverlay(store,camera,w,h,t);
    } else renderer.render(scene,camera);
    store.canopy.visible = true;
  }
  renderer.setScissorTest(false);
  drawMap();
  dirty = false;
}

const observer = new ResizeObserver(() => { dirty = true; });
for (const el of [board,map,...tiles.map(tile => tile.el)]) observer.observe(el);
select(cameras.find(c => c.id === Number(params.get('cam')))?.primary);
function frame(now) {
  const {t} = tick(now);
  if (lastMinute !== Math.floor(t) || !lastQueue) {
    lastMinute = Math.floor(t);
    summary(t);
    queue(t);
    updateTiles(t);
  }
  if (dirty) render(t);
  if (!window.__ready) ready();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
