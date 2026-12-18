import * as THREE from 'three';
import { STORES, EVENTS, status, deadline, hhmm, pad } from './scenario.js';
import { aimCamera, street } from './scene.js';
import { $, icon } from './ui.js';

const { clamp, lerp } = THREE.MathUtils;
const overlay = $('#overlay'), markers = $('#markers'), bubble = $('#callout');
const compact = matchMedia('(max-width: 800px)');
const ground = (s,d,z,y=.025) => s.grp.localToWorld(new THREE.Vector3(-s.side*d,y,z));
function zone(s,from,to) {
  return [[from,-1],[to,-1],[to,1],[from,1]].map(([d,end]) => ground(s,d,end*s.LEN/2));
}
function project(camera,v,w,h) {
  const p = v.project(camera);
  return new THREE.Vector2((p.x+1)*w/2,(1-p.y)*h/2);
}

export function aerial(w,h) {
  const mobile = compact.matches;
  const angle = mobile ? Math.atan2(h*.56,w*.49) : Math.atan2(h*.28,w*.79);
  const coverage = h < 435 ? .50 : .57;
  const span = mobile ? Math.max(430*w/h, 347*Math.cos(angle)/.54, 347*Math.sin(angle)*w/h/coverage) : 442;
  const height = span*h/w;
  const cx = mobile ? .50 : .548;
  const cy = mobile ? .57 : Math.min(.421,($('#cards').offsetTop-120)/h-.14);
  const camera = new THREE.OrthographicCamera(-span*cx,span*(1-cx),height*cy,-height*(1-cy),.24,1600);
  const target = new THREE.Vector3(-1.58,street.level(0),0);
  camera.position.set(-39*Math.cos(angle),83,39*Math.sin(angle)).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  return camera;
}

// 두 투영을 같은 거리에서 정규화한 후 보간해 항공 시점에서 렌즈 시점으로 전환한다.
export function flight(from,to,f) {
  const t = THREE.MathUtils.smootherstep(f,0,1);
  const camera = new THREE.PerspectiveCamera();
  camera.position.lerpVectors(from.position,to.position,t);
  camera.position.y += Math.sin(t*Math.PI)*Math.min(27,from.position.distanceTo(to.position)*.24);
  camera.quaternion.slerpQuaternions(from.quaternion,to.quaternion,t);
  const a = from.projectionMatrix.elements, b = to.projectionMatrix.elements;
  const scale = camera => camera.isOrthographicCamera ? 1 : 1/Math.max(6,camera.position.y-street.level(0));
  const start = scale(from), end = scale(to);
  camera.projectionMatrix.elements = a.map((v,i) => lerp(v*start,b[i]*end,t));
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
  return camera;
}

export function frameStore(s,w,h,camera) {
  camera.clearViewOffset();
  camera.zoom = 1;
  camera.aspect = w/h;
  aimCamera(camera,s);
  const area = new THREE.Box2().setFromPoints(zone(s,0,s.DEP+s.CL).map(v => project(camera,v,w,h)));
  const center = area.getCenter(new THREE.Vector2()), size = area.getSize(new THREE.Vector2());
  const mobile = compact.matches;
  const left = mobile ? 18 : $('#tools').getBoundingClientRect().right + 28;
  const right = mobile ? w-18 : w*.92;
  const top = mobile ? 152 : h*.16;
  const bottom = mobile ? h-42 : $('#cards').offsetTop-48;
  camera.zoom = Math.min((right-left)/size.x,(bottom-top)/size.y);
  const dx = w/2 + (center.x-w/2)*camera.zoom - (left+right)/2;
  const dy = h/2 + (center.y-h/2)*camera.zoom - (top+bottom)/2;
  camera.setViewOffset(w,h,dx,dy,w,h);
  return camera;
}

export function incidentLabel(s) {
  return s.id === 'B' ? `의자 ${s.tables.at(-1).chairs.length}개 밖` :
    ({D:'의자 보행 구역 침범', E:'테이블 철수 지연', F:'기물 허가선 밖', G:'구역 이탈 미시정'})[s.id];
}

// 박스와 빛점은 판정 대상 기물의 실제 메시 경계에서 구한다.
function bounds(item,shop,outside,screen) {
  const chair = outside && ['B','D'].includes(shop.id);
  const mesh = chair ? item.chairs.reduce((a,b) =>
    -shop.side*a.position.x > -shop.side*b.position.x ? a : b) : item.table;
  const bounds = new THREE.Box3().setFromObject(mesh);
  const pixels = new THREE.Box2();
  for (const x of [bounds.min.x,bounds.max.x])
    for (const y of [bounds.min.y,bounds.max.y])
      for (const z of [bounds.min.z,bounds.max.z])
        pixels.expandByPoint(screen(new THREE.Vector3(x,y,z)));
  return pixels.expandByScalar(3);
}

// 격자와 단일 화면은 같은 바닥 좌표와 판정 대상을 각 렌즈에 투영한다.
function detection(s,screen,t) {
  const [tone] = status(s.id,t);
  const outside = tone === 'alert' || tone === 'review';
  const tables = s.tables.filter(item => item.g.visible);
  const targets = outside ? tables.slice(-1) : tables;
  const points = (a,b) => zone(s,a,b).map(v => screen(v).toArray().join(',')).join(' ');
  const polygons = `<polygon class="walk" points="${points(s.DEP,s.DEP+s.CL)}"/>
    <polygon class="permit" points="${points(0,s.DEP)}"/>`;
  const boxes = targets.map(item => bounds(item,s,outside,screen));
  return {tone,outside,polygons,boxes};
}

function rect({min,max},radius) {
  return `<rect x="${min.x}" y="${min.y}" width="${max.x-min.x}" height="${max.y-min.y}" rx="${radius}"/>`;
}

export function drawTile(svg,camera,s,t,w,h) {
  const {tone,polygons,boxes} = detection(s,v => project(camera,v,w,h),t);
  svg.innerHTML = `<g class="${tone}">${polygons}${boxes.map(box => rect(box,3)).join('')}</g>`;
}

export function drawOverlay(camera,selected,t,select) {
  const w = overlay.clientWidth, h = overlay.clientHeight;
  const mobile = compact.matches, wide = camera.isOrthographicCamera;
  const screen = v => project(camera,v,w,h);
  const shapes = [];
  let incident;
  function label(s,pos,cam = false) {
    const button = document.createElement('button');
    button.className = 'lens ' + (cam ? 'camera' : 'shop');
    button.innerHTML = cam ? icon('camera')+'CCTV-'+pad(s.cam.id) : s.name;
    button.onclick = () => select(s);
    markers.append(button);
    if (cam && !mobile) pos.x = Math.max(pos.x,$('#heading').getBoundingClientRect().right+button.offsetWidth/2+10);
    button.style.left = clamp(pos.x,button.offsetWidth/2+4,w-button.offsetWidth/2-4)+'px';
    button.style.top = pos.y+'px';
  }
  for (const s of wide ? STORES : [selected]) {
    const {tone,outside,polygons,boxes} = detection(s,screen,t);
    const center = screen(ground(s,s.DEP/2,0));
    shapes.push(`<g class="${tone}">${polygons}`);
    if (wide) {
      const r = mobile ? 11 : s === selected ? 33 : 20;
      shapes.push(`<circle class="area" cx="${center.x}" cy="${center.y}" r="${r}"/>`);
      const shop = center.clone().add(mobile ? new THREE.Vector2(-47,15) : new THREE.Vector2(-12,r+21));
      // 두 가게가 한 교차로를 공유하는 7번 전봇대 주변은 라벨 간격을 넓힌다.
      if (s.id === 'H') shop.y -= 11;
      if (s.id === 'G') shop.y += 4;
      label(s,shop);
      if (s === s.cam.primary) {
        const lens = screen(s.cam.head.getWorldPosition(new THREE.Vector3()));
        const pos = lens.clone().add(mobile ? new THREE.Vector2(51,-6) : new THREE.Vector2(12,-55));
        label(s,pos,true);
        shapes.push(`<path d="M${lens.x},${lens.y} L${pos.x},${pos.y}"/><circle class="pole" cx="${lens.x}" cy="${lens.y}" r="3"/>`);
      }
    } else {
      const pos = screen(ground(s,0,0,1.55));
      pos.y = Math.max(mobile ? 140 : 104,pos.y);
      label(s,pos);
    }
    for (const box of boxes) {
      const {max} = box;
      const {x,y} = box.getCenter(new THREE.Vector2());
      const r = Math.max(max.x-x,max.y-y)*1.18;
      shapes.push(rect(box,wide ? 2 : 11));
      if (!wide) shapes.push(`<circle class="area" cx="${x}" cy="${y}" r="${r}"/>`);
      if (!outside) continue;
      incident = {s,x,y,r};
      shapes.push(`<circle class="light" cx="${x}" cy="${y}" r="6"/><circle class="dot" cx="${x}" cy="${y}" r="3"/>`);
    }
    shapes.push('</g>');
  }
  if (incident) {
    const {s,x,y,r} = incident;
    const e = EVENTS.findLast(e => e.s === s.id && e.t <= t);
    bubble.hidden = false;
    bubble.firstChild.textContent = hhmm(e.t)+' · '+incidentLabel(s);
    bubble.lastChild.textContent = s.cam?.id === 2 ? '▶ CCTV 영상 판정 보기' : '시정 기한  '+hhmm(deadline(e));
    bubble.onclick = () => select(s);
    const bw = bubble.offsetWidth, bh = bubble.offsetHeight;
    const left = mobile ? 8 : $('#tools').getBoundingClientRect().right+18;
    const bottom = (mobile ? h-6 : $('#cards').offsetTop-45)-bh;
    let bx = clamp(x-bw*(wide && !mobile ? .78 : .5),left,w-bw-10);
    let by = wide ? bottom : Math.min(y+r+12,bottom);
    if (wide) {
      // 도로 아래에서 가장 가까운 빈자리를 찾아 가게나 카메라를 가리지 않는다.
      const labels = [...markers.children].map(el => el.getBoundingClientRect());
      const top = overlay.getBoundingClientRect().top;
      let best = Infinity;
      for (let v=bottom; v>=y+25; v-=5) {
        for (let u=left; u<=w-bw-6; u+=5) {
          const cost = Math.hypot(x-u-bw*.64,v-y-88);
          if (cost>=best || labels.some(b => u+bw+6>b.left && u<b.right+6 &&
            v+top+bh+7>b.top && v+top<b.bottom+7)) continue;
          best = cost;
          bx = u;
          by = v;
        }
      }
    }
    bubble.style.left = bx+'px';
    bubble.style.top = by+'px';
    shapes.unshift(`<path d="M${x},${y} L${bx+bw/2},${by+12}"/>`);
  }
  overlay.innerHTML = shapes.join('');
}
