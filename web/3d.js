import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { axis } from './3d/street.js';
import { renderer, sky, cameras, street, MAXW, highQuality, aimCamera, walkPose,
  updateLight, layoutStore, popAt, stepWalkers } from './3d/scene.js';
import { EVENTS, STORES, pad, stateOf, status, eventChip, storeFor, hhmm } from './3d/scenario.js';
import { $, icon, tools, params, ready, timeline } from './3d/ui.js';

const tick = timeline();
const camera = new THREE.PerspectiveCamera(50, 1, .24, 1600);
const controls = new OrbitControls(camera, $('#c'));
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * .495;
controls.minDistance = 3;
controls.maxDistance = 420;
const composer = highQuality(camera);
const views = {overview:'전경',eye:'눈높이',walk:'걷기'};
const updateList = tools(views,cameras,STORES,s => selectView('cctv'+s.cam.id,s));
const buttons = [...document.querySelectorAll('#layers [data-key]')];
for (const button of buttons) button.onclick = () => selectView(button.dataset.key);
let current, selected, walkF, transition, elapsed = 0, lastEvent = -1, lastMinute = -1;

function pose(pos, target, fov) {
  camera.position.copy(pos);
  controls.target.copy(target);
  camera.fov = fov;
  camera.lookAt(target);
}
function selectView(key, store) {
  selected = store ?? cameras.find(cam => 'cctv'+cam.id === key)?.primary;
  transition = null;
  if (selected && current && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    transition = { start:performance.now(), from:camera.clone() };
  }
  current = (selected || Object.hasOwn(views,key)) ? key : 'overview';
  lastMinute = -1;
  for (const button of buttons) button.setAttribute('aria-pressed', button.dataset.key === current);
  controls.enabled = !selected && current !== 'walk';
  $('#offline').hidden = true;
  if (!selected) $('#heading').innerHTML = '사당로<span>30길</span><small>'+views[current]+'</small>';
  for (const s of STORES) s.canopy.visible = s !== selected;
  if (selected) {
    controls.target.copy(aimCamera(camera, selected));
    if (transition) transition.to = camera.clone();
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
function renderFeed(t) {
  const events = EVENTS.filter(e => e.t <= t);
  if (lastEvent === events.length) return;
  lastEvent = events.length;
  const deck = $('#cards');
  deck.replaceChildren(...events.reverse().map(e => {
    const [tone,label] = eventChip(e), store = storeFor(e);
    const row = document.createElement('button');
    row.className = 'panel '+tone;
    row.innerHTML = `<h2>${store?.name ?? '전체'}<span>${label}</span>${icon('expand')}</h2>
      <time>${hhmm(e.t)}</time><p>${e.m}</p>`;
    row.onclick = () => store ? selectView('cctv'+store.cam.id,store) : selectView('overview');
    return row;
  }));
  deck.scrollLeft = 0;
}
function resize() {
  const { clientWidth: w, clientHeight: h } = $('#c');
  renderer.setSize(w,h,false);
  composer.setSize(w,h);
  camera.aspect = w/h;
  if (selected) { transition = null; aimCamera(camera,selected); }
  camera.updateProjectionMatrix();
}
resize();
selectView(params.get('view') ?? 'cctv'+params.get('cam'));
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
  if (lastMinute !== Math.floor(t)) {
    lastMinute = Math.floor(t);
    updateList(t);
    if (selected) {
      const [tone,label] = status(selected.id,t);
      $('#heading').innerHTML = `CCTV-<span>${pad(selected.cam.id)}</span><small>${selected.name} · ${label}</small>`;
      $('#offline').hidden = tone !== 'gap';
    }
  }
  if (controls.enabled) controls.update();
  else if (transition) {
    const {from,to,start} = transition;
    const f = THREE.MathUtils.smootherstep(now-start,0,1100);
    camera.position.lerpVectors(from.position,to.position,f);
    camera.position.y += Math.sin(f*Math.PI)*Math.min(25,from.position.distanceTo(to.position)*.18);
    camera.quaternion.slerpQuaternions(from.quaternion,to.quaternion,f);
    camera.fov = THREE.MathUtils.lerp(from.fov,to.fov,f);
    camera.updateProjectionMatrix();
    if (f === 1) transition = null;
  } else camera.lookAt(controls.target);
  const closest = selected || STORES.reduce((a,b) => Math.abs(a.n+camera.position.z) < Math.abs(b.n+camera.position.z) ? a : b);
  updateLight(closest,occ,t);
  for (const cam of cameras) cam.dot.visible = stateOf(cam.primary.id,t) !== 'gap';
  sky.position.copy(camera.position);
  composer.render();
  if (!window.__ready) ready();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
