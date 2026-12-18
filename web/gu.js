import * as THREE from 'three';
import { renderer, scene, sky, cameras, R30, RL, MOBILE, highQuality, aimCamera, updateLight, layoutStore } from './3d/scene.js';
import { STORES, EVENTS, GRACE, eventChip, stateOf, status, storeFor, violation, deadline, pad, hhmm } from './3d/scenario.js';
import { $, timeline, card, icon, params, ready } from './3d/ui.js';

const tick = timeline(true);
const board = $('#board'), map = $('#map'), feed = $('#feed');
const rail = $('#rail'), overlay = $('#overlay'), queuePanel = $('#queue');
const layers = [...document.querySelectorAll('[data-layer]')];
const compact = matchMedia('(max-width:900px), (max-height:580px)');
const metrics = [
  ['alert','알림 중'], ['review','확인 필요'], ['gap','기록 공백']
];
const incidentLabels = {
  D:'의자 보행 구역 침범', E:'테이블 철수 지연', F:'기물 허가선 밖', G:'구역 이탈 미시정'
};
$('#metrics').innerHTML = metrics.map(([tone,label]) =>
  `<button class="panel ${tone}"><i></i>${label}<b></b></button>`).join('');
$('#privacy').insertAdjacentHTML('afterbegin', icon('shield'));
$('#fold').insertAdjacentHTML('beforeend',icon('down'));
$('#lookup').insertAdjacentHTML('afterbegin',icon('search'));

let currentTime, selected, grid, dirty = true, lastMinute = -1;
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
  document.querySelectorAll('#metrics b').forEach((b,i) => b.textContent = count(metrics[i][0]));

  const s = selected.store;
  const [tone,label] = status(s.id,t);
  const event = EVENTS.findLast(e => e.t <= t && (e.s === s.id || (e.s === '*' && e.k === 'fix')));
  const due = event && violation(event) ? hhmm(deadline(event)) : '—';
  $('#status').className = tone;
  $('#stage').className = $('#record').className = 'panel ' + tone;
  $('#status').textContent = label;
  $('.steps span').textContent = label;
  $('.radar span').textContent = s.name;
  $('#serial').textContent = event ? '#' + String(EVENTS.indexOf(event)+1).padStart(3,'0') : '—';
  $('#pending').textContent = Number(tone === 'review' || tone === 'alert');
  $('#since').textContent = event ? hhmm(event.t) : '—';
  $('#due').textContent = due;
  $('#offline').hidden = tone !== 'gap';
  const callout = $('#callout');
  callout.hidden = !event || !violation(event);
  if (!callout.hidden) {
    const label = s.id === 'B' ? `의자 ${s.tables.at(-1).chairs.length}개 허가선 밖` : incidentLabels[s.id];
    callout.firstChild.textContent = hhmm(event.t) + '  ·  ' + label;
    callout.lastChild.textContent = '시정 기한  ' + due;
    callout.onclick = () => showQueue(tone);
  }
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

function fold(closed) {
  if (queuePanel.classList.contains('closed') === closed) return;
  queuePanel.classList.toggle('closed',closed);
  $('#fold').setAttribute('aria-expanded',!closed);
  dirty = true;
}
$('#fold').onclick = () => fold(!queuePanel.classList.contains('closed'));
function showQueue(key) {
  fold(false);
  filter = key;
  lastQueue = '';
  queue(currentTime);
  if (compact.matches) queuePanel.scrollIntoView({block:'center'});
}
[...$('#metrics').children].forEach((button,i) => {
  button.onclick = () => showQueue(metrics[i][0]);
});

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
  el.innerHTML = `<canvas></canvas><span class="top">CCTV-${pad(cam.id)}<i></i></span>
    <span class="bottom"><b></b><span class="label"></span><time></time></span>`;
  rail.append(el);
  const pin = document.createElement('button');
  pin.dataset.number = pad(cam.id);
  $('#pins').append(pin);
  const tile = { cam, el, pin, store:cam.primary, camera:new THREE.PerspectiveCamera(50,1,.24,1600) };
  el.onclick = pin.onclick = () => select(tile.store);
  return tile;
});
function select(store, multi = !store) {
  if (store) {
    selected = tiles.find(tile => tile.cam === store.cam);
    selected.store = store;
  }
  grid = multi;
  document.body.classList.toggle('multi',grid);
  $('#grid').setAttribute('aria-pressed',grid);
  $('#grid span').textContent = grid ? '단일 보기' : '7분할 보기';
  $('#pan').hidden = selected.cam.id !== 7;
  $('#pan').textContent = selected.store.id === 'G' ? 'H전집 방향' : 'G포차 방향';
  $('#number').textContent = pad(selected.cam.id);
  $('#name').textContent = ' · ' + selected.store.name;
  $('#pole').textContent = '#' + selected.cam.id;
  $('#marker').textContent = selected.store.name;
  for (const tile of tiles) {
    tile.el.setAttribute('aria-pressed', !grid && tile === selected);
    tile.pin.setAttribute('aria-pressed', tile === selected);
  }
  if (compact.matches) {
    if (!grid) rail.scrollLeft = selected.el.offsetLeft - (rail.clientWidth - selected.el.clientWidth)/2;
    window.scrollTo(0,0);
  }
  lastMinute = -1;
  dirty = true;
}
$('#grid').onclick = () => select(selected.store,!grid);
$('#pan').onclick = () => select(selected.store.id === 'G' ? STORES[7] : STORES[6]);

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

const search = $('#search'), results = $('#results');
function findStores() {
  const query = search.value.replace(/\s/g,'').toLowerCase();
  results.replaceChildren();
  for (const s of STORES) {
    const name = 'CCTV-' + pad(s.cam.id) + ' · ' + s.name;
    if (!('사당로30길전봇대#' + s.cam.id + name).toLowerCase().includes(query)) continue;
    const item = document.createElement('button');
    item.textContent = name;
    item.onclick = () => {
      results.hidden = true;
      search.value = '';
      search.blur();
      select(s);
    };
    results.append(item);
  }
  if (!results.childElementCount) results.textContent = '검색 결과가 없습니다';
  results.hidden = false;
}
search.oninput = search.onfocus = search.onclick = findStores;
search.onkeydown = e => {
  if (e.key === 'Enter') results.firstElementChild?.click();
  if (e.key === 'ArrowDown') results.firstElementChild?.focus();
};
document.addEventListener('pointerdown', e => {
  if (!$('#lookup').contains(e.target)) results.hidden = true;
});
$('#lookup').onfocusout = e => {
  if (e.relatedTarget && !$('#lookup').contains(e.relatedTarget)) results.hidden = true;
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') results.hidden = true; });
function setLayers(key) {
  for (const button of layers) {
    const name = button.dataset.layer;
    if (key === name || !key) {
      const hide = (key ? button : $('#all')).getAttribute('aria-pressed') === 'true';
      board.classList.toggle('hide-' + name,hide);
      button.setAttribute('aria-pressed',!hide);
    }
  }
  $('#all').setAttribute('aria-pressed',layers.every(b => b.getAttribute('aria-pressed') === 'true'));
}
for (const button of layers) button.onclick = () => setLayers(button.dataset.layer);
$('#all').onclick = () => setLayers();
setLayers();

const dialog = $('dialog'), content = $('#content');
$('#close').innerHTML = icon('close');
$('#close').onclick = () => dialog.close();
dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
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
details('#record','기록',() => {
  expand(selected.store.name+' · 기록 상세',
    '<p>기록 번호는 마지막 가게 기록 또는 전체 운영 시작 기록의 순번입니다. 설치일과 교체일은 시뮬레이션에서 제공하지 않습니다.</p>');
  const fields = $('#record .fields').cloneNode(true);
  for (const field of fields.querySelectorAll('[id]')) field.removeAttribute('id');
  content.prepend(fields);
});
details('#isaac','고품질 렌더',() => $('#files').click());
async function loadRenders() {
  try {
    const base = '3d/isaac/';
    const list = await fetch(base+'list.json').then(r => r.json());
    const files = list.filter(name => /^[^/:?#\\]+\.(png|jpe?g|webp)$/i.test(name));
    if (!files.length) return;
    const folder = $('.folder');
    folder.textContent = '고품질 렌더 · ' + files.length;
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

// 3D와 같은 지역 평면(m)을 사용한다. 북쪽이 오른쪽 위로 향한다.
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
  const scale = w / (R30.at(-1).n - R30[0].n);
  const tilt = Math.min(.16,h*.4/w);
  const project = p => [(p.n - R30[0].n + p.x*tilt)*scale, h*.6 + (p.x - p.n*tilt)*scale];
  const line = road => 'M' + road.map(p => project(p).join(',')).join('L');
  svg.innerHTML = `<path d="${RL.map(line).join('')}"/><path d="${line(R30)}"/>`;
  container.querySelectorAll('button').forEach((pin,i) => {
    const [x,y] = project(tiles[i].cam.pole);
    pin.style.left = x+'px';
    pin.style.top = y+'px';
  });
}

const mainCamera = new THREE.PerspectiveCamera(50,1,.24,1600);
let composer;
const ground = (s,d,z,y=.025) => s.grp.localToWorld(new THREE.Vector3(-s.side*d,y,z));
function zone(s,from,to) {
  return [[from,-1],[to,-1],[to,1],[from,1]].map(([d,end]) => ground(s,d,end*s.LEN/2));
}
function project(v,w,h) {
  const p = v.project(mainCamera);
  return new THREE.Vector2((p.x+1)*w/2,(1-p.y)*h/2);
}

// 렌즈 위치와 광축은 그대로 두고 판정 구역이 패널 사이에 들어오게 화면의 중심을 이동한다.
function frameStore(s,w,h) {
  const camera = mainCamera;
  camera.clearViewOffset();
  camera.zoom = 1;
  camera.aspect = w/h;
  aimCamera(camera,s);
  const area = new THREE.Box2().setFromPoints(zone(s,0,s.DEP+s.CL).map(v => project(v,w,h)));
  const center = area.getCenter(new THREE.Vector2()), size = area.getSize(new THREE.Vector2());
  const mobile = compact.matches;
  // 7번 G 방향은 가장 가까운 기물이 허가 구역의 왼쪽 위로 튀어나온다.
  const margin = s.id === 'G' ? $('#heading').getBoundingClientRect().right + 62 : 0;
  const left = mobile ? (s.id === 'G' ? 46 : 15) : Math.max(margin,$('#tools').getBoundingClientRect().right + 12);
  const obstacle = queuePanel.classList.contains('closed') ? rail : queuePanel;
  const right = mobile ? w-15 : obstacle.getBoundingClientRect().left-14;
  const top = mobile ? (s.cam.id === 7 ? 198 : 166) : Math.min(180,h*.19);
  const bottom = mobile ? h-46 : $('#cards').offsetTop-22;
  camera.zoom = Math.min((right-left)/size.x,(bottom-top)/size.y);
  const dx = w/2 + (center.x-w/2)*camera.zoom - (left+right)/2;
  const dy = h/2 + (center.y-h/2)*camera.zoom - (top+bottom)/2;
  camera.setViewOffset(w,h,dx,dy,w,h);
  return {left,right,top,bottom};
}

// 판정은 바닥 좌표와 기물 메시의 경계만 사용한다.
function drawOverlay(s,w,h,t,frame) {
  const points = (a,b) => zone(s,a,b).map(v => project(v,w,h).toArray().join(',')).join(' ');
  const [tone] = status(s.id,t);
  board.classList.remove('ok','alert','review');
  board.classList.add(tone);
  overlay.innerHTML = `<polygon class="walk" points="${points(s.DEP,s.DEP+s.CL)}"/>
    <polygon class="permit" points="${points(0,s.DEP)}"/>`;
  const marker = project(ground(s,0,0,1.45),w,h);
  $('#marker').style.left = marker.x+'px';
  $('#marker').style.top = Math.max(frame.top-18,marker.y)+'px';
  const outside = tone === 'alert' || tone === 'review';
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
          pixels.expandByPoint(project(new THREE.Vector3(x,y,z),w,h));
    const {min,max} = pixels.expandByScalar(3);
    const {x,y} = pixels.getCenter(new THREE.Vector2());
    const r = Math.max(max.x-x,max.y-y)*1.18;
    overlay.insertAdjacentHTML('beforeend',`<rect x="${min.x}" y="${min.y}" width="${max.x-min.x}" height="${max.y-min.y}" rx="10"/>
      <circle cx="${x}" cy="${y}" r="${r}"/>`);
    if (!outside) continue;
    const bubble = $('#callout');
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    const bx = THREE.MathUtils.clamp(x-bw-r-12,frame.left,frame.right-bw);
    const by = Math.min(frame.bottom-bh,y+r+10);
    bubble.style.left = bx+'px';
    bubble.style.top = by+'px';
    overlay.insertAdjacentHTML('beforeend',`<path d="M${x},${y} L${bx+bw/2},${by+12}"/>
      <circle class="light" cx="${x}" cy="${y}" r="8"/><circle class="dot" cx="${x}" cy="${y}" r="4"/>`);
  }
}

function render(t) {
  const w = board.clientWidth, h = board.clientHeight;
  if (renderer.domElement.width !== Math.floor(w*renderer.getPixelRatio()) ||
      renderer.domElement.height !== Math.floor(h*renderer.getPixelRatio())) renderer.setSize(w,h,false);
  for (const s of STORES) {
    layoutStore(s,stateOf(s.id,t),0,0,true);
    s.canopy.visible = true;
    s.zone.visible = s.cf.visible = s.zf.visible = false;
  }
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
    store.canopy.visible = true;
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0,0,w,h);
  renderer.clear();
  const s = selected.store;
  if (grid || stateOf(s.id,t) === 'gap') {
    overlay.replaceChildren();
  } else {
    const frame = frameStore(s,w,h);
    s.canopy.visible = false;
    sky.position.copy(mainCamera.position);
    renderer.shadowMap.enabled = !MOBILE;
    updateLight(s,0,t);
    composer ??= highQuality(mainCamera);
    composer.setSize(w,h);
    composer.render();
    drawOverlay(s,w,h,t,frame);
    s.canopy.visible = true;
  }
  drawMap();
  dirty = false;
}
const observer = new ResizeObserver(() => { dirty = true; });
for (const el of [board,map,rail,tiles[0].el,$('#cards')]) observer.observe(el);
loadRenders();
select(cameras.find(c => c.id === Number(params.get('cam')))?.primary ?? cameras[1].primary,
  params.get('view') === 'grid' || params.get('grid') === '1');
function frame(now) {
  const {t} = tick(now);
  currentTime = t;
  if (lastMinute !== Math.floor(t)) {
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
