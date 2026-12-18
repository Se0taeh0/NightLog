import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { axis } from './3d/street.js';
import { renderer, sky, cameras, street, MAXW, highQuality, aimCamera, walkPose,
  updateLight, layoutStore, popAt, stepWalkers } from './3d/scene.js';
import { EVENTS, STORES, pad, stateOf, status, eventChip, storeFor, hhmm } from './3d/scenario.js';
import { $, icon, card, params, ready, timeline } from './3d/ui.js';

const tick = timeline();
const camera = new THREE.PerspectiveCamera(50, 1, .24, 1600);
const controls = new OrbitControls(camera, $('#c'));
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * .495;
controls.minDistance = 3;
controls.maxDistance = 420;
const composer = highQuality(camera);
const views = $('#views'), buttons = new Map();
let current, selected, walkF, elapsed = 0, lastEvent = -1, lastMinute = -1;

function pose(pos, target, fov) {
  camera.position.copy(pos);
  controls.target.copy(target);
  camera.fov = fov;
  camera.lookAt(target);
}
function selectView(key, store) {
  current = buttons.has(key) ? key : 'overview';
  lastMinute = -1;
  selected = store ?? cameras.find(cam => 'cctv'+cam.id === current)?.primary;
  for (const [id, button] of buttons) button.setAttribute('aria-pressed', id === current);
  buttons.get(current).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  controls.enabled = !selected && current !== 'walk';
  $('#cctv').hidden = !selected;
  $('#help').hidden = !controls.enabled;
  for (const s of STORES) s.canopy.visible = s !== selected;
  if (selected) {
    controls.target.copy(aimCamera(camera, selected));
  } else if (current === 'eye') {
    const n = STORES[1].n - 10.6;
    pose(new THREE.Vector3(axis(n)-.62, street.level(n)+1.65, -n),
      new THREE.Vector3(axis(n+20)+.6, street.level(n+20)+2.85, -n-20), 63);
  } else if (current === 'walk') {
    walkF = .024;
    camera.fov = 65;
  } else {
    pose(new THREE.Vector3(-5.9,16.8,138), new THREE.Vector3(-4.5,3.5,111), 52);
  }
  camera.updateProjectionMatrix();
}
function addView(key, label, cam) {
  const button = document.createElement('button');
  button.title = label;
  button.innerHTML = icon(cam ? 'camera' : key) + '<span>' + label + '</span>' +
    (cam ? '<small>' + pad(cam.id) + '</small>' : '');
  button.onclick = () => selectView(key);
  views.append(button);
  buttons.set(key, button);
}
addView('overview','골목 전경');
addView('eye','눈높이');
addView('walk','골목 걷기');
for (const cam of cameras) addView('cctv'+cam.id, 'CCTV '+pad(cam.id), cam);
$('#collapse').innerHTML += icon('panel');
$('#collapse').onclick = () => {
  const collapsed = views.classList.toggle('collapsed');
  $('#collapse').setAttribute('aria-expanded', !collapsed);
};
$('#collapse').setAttribute('aria-label', '시점 목록 접기 또는 펼치기');
$('#sheet').innerHTML += icon('down');
$('#sheet').onclick = () => {
  const closed = $('#events').classList.toggle('closed');
  $('#sheet').setAttribute('aria-expanded', !closed);
};
function renderFeed(t) {
  const events = EVENTS.filter(e => e.t <= t);
  if (lastEvent === events.length) return;
  lastEvent = events.length;
  $('.count').textContent = lastEvent;
  $('#feed').replaceChildren(...events.reverse().map(e => {
    const row = card(e, eventChip(e)), store = storeFor(e);
    if (store) {
      const button = document.createElement('button');
      button.setAttribute('aria-label', store.name + ' CCTV 보기');
      button.onclick = () => selectView('cctv'+store.cam.id,store);
      row.append(button);
    }
    return row;
  }));
  $('#feed').scrollTop = 0;
}
function resize() {
  const { clientWidth: w, clientHeight: h } = $('#c');
  renderer.setSize(w,h,false);
  composer.setSize(w,h);
  camera.aspect = w/h;
  if (selected) aimCamera(camera,selected);
  camera.updateProjectionMatrix();
}
resize();
selectView(params.get('view'));
new ResizeObserver(resize).observe($('#c'));

function frame(now) {
  const { t, dt } = tick(now);
  elapsed += dt;
  renderFeed(t);
  const occ = t < 30 ? 0 : t < 90 ? .35 : t < 330 ? .85 : t < 360 ? .55 : .3;
  for (const s of STORES) layoutStore(s,stateOf(s.id,t),occ,elapsed);
  stepWalkers(dt, Math.max(20,Math.min(MAXW,Math.round((popAt(t)-22000)/32))), elapsed,t);
  if (current === 'walk') {
    walkF += dt * .006;
    const w = walkPose(walkF);
    camera.position.copy(w.p);
    controls.target.copy(w.p.addScaledVector(w.dir,8));
    controls.target.y -= .3;
  }
  if (selected && lastMinute !== Math.floor(t)) {
    lastMinute = Math.floor(t);
    const [tone,label] = status(selected.id,t);
    $('#recTxt').textContent = (tone === 'gap' ? 'OFF' : 'REC') + ' · CCTV-' +
      pad(selected.cam.id) + ' · ' + selected.name + ' · ' + hhmm(t);
    $('#judge').textContent = ({out:'허가선 밖 기물 · ',block:'보행 구역 침범 · ',ok:'허가선 안 · '}[stateOf(selected.id,t)] ?? '') + label;
    $('#cctv').className = tone;
  }
  if (controls.enabled) controls.update();
  else camera.lookAt(controls.target);
  const closest = selected || STORES.reduce((a,b) => Math.abs(a.n+camera.position.z) < Math.abs(b.n+camera.position.z) ? a : b);
  updateLight(closest,occ,t);
  for (const cam of cameras) cam.dot.visible = stateOf(cam.primary.id,t) !== 'gap';
  sky.position.copy(camera.position);
  composer.render();
  if (!window.__ready) ready();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
