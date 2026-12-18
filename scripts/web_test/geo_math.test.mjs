import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import G from '../../web/geo.js';
const file = path => new URL('../../web/'+path,import.meta.url);
const json = path => JSON.parse(readFileSync(file(path),'utf8'));
const g = json('media/_mock.geo.json'), det = json('media/_mock.det.json');
assert.deepEqual(G.project([[1,0,0],[0,1,0],[0,0,1]],[4,5]),[4,5]);
assert.deepEqual(G.project(g.H_ground2img,[1,4]),[.625,.5]);
assert.deepEqual(G.project(g.H_img2ground,[.625,.5]),[1,4]);
assert.equal(G.project(g.H_img2ground,[.5,0]),null);
const poly = [[0,0],[2,0],[2,1],[0,1]];
assert.deepEqual(G.measure([1,.25],poly),{inside:true,cm:25});
assert.deepEqual(G.measure([2,1],poly),{inside:true,cm:0});
assert.deepEqual(G.measure([2.3,1.4],poly),{inside:false,cm:50});
assert.equal(G.distance([3,4],[0,0],[0,0]),5);
const mock = (mode,items=det.registered) => ({g,m:det,e:{cam:{mode}},items,...G.scenario(g,mode)});
assert.deepEqual(G.judge(mock('ok')).map(o=>o.v),['ok','out','block']);
assert.match(G.judge(mock('ok'))[1].label,/밖 약 32cm \(±3cm\)/);
assert.match(G.judge(mock('ok'))[0].label,/안 약 50cm/);
const at = y => mock('ok',[{...det.registered[0],foot:G.project(g.H_ground2img,[0,y])}]);
assert.equal(G.judge(at(2.45))[0].v,'unknown');
assert.equal(G.judge(at(2.449))[0].v,'out'); // 5.1cm, 반올림 전 비교
assert.equal(G.judge(at(1.95))[0].v,'unknown');
const coarse = at(2.38);
coarse.g = {...g,frame:{w:40,h:720}};
assert(Math.abs(G.pixelCm(coarse.g,coarse.items[0].foot,[0,2.38])-31.9)<1e-6);
assert.match(G.judge(coarse)[0].label,/판정 불가/);
assert.equal(G.judge(mock('walk'))[1].v,'block');
assert.equal(G.judge(mock('zero'))[0].v,'late');
assert.equal(G.judge(mock('ok',[{b:[.4,.2,.6,.56]}]))[0].v,'ok');
assert.equal(G.judge(mock('ok',[{b:[.4,.1,.6,.2]}]))[0].v,'excluded');
assert.deepEqual(mock('tight',[]).zone,mock('tight').zone);
assert.notDeepEqual(mock('tight').zone,mock('ok').zone);
assert.equal(mock('tight').depth,.75);
assert.equal(mock('walk').depth,.75);
assert.deepEqual(mock('walk').zone,mock('tight').zone);
assert.deepEqual(mock('walk').walk,[[2,3.25],[-2,3.25]]);
assert.equal(G.judge(mock('walk',[at(3.23).items[0]]))[0].v,'unknown');
assert.equal(mock('zero').depth,1.5);
let routes = {};
global.fetch = async path => ({ok:!!routes[path],json:async()=>routes[path]});
const load = () => G.load({cam:{v:'test'}},()=>null);
assert.equal((await load()).g,undefined);
routes['media/test.geo.json']=g;
assert.equal((await load()).g,undefined);
routes['media/test.det.json']=det;
assert.equal((await load()).g,g);
routes['media/test.geo.json']={...g,quality:'poor'};
assert.equal((await load()).g,undefined);
assert.equal((await load()).m,det);

// 실제 브라우저와 동일한 draw 경로에서 NaN 좌표와 누락된 레이어를 검사한다.
let calls=0, panel;
const ctx = new Proxy({}, {get:()=> (...args)=>{
  for (const v of args) if(typeof v==='number') assert(Number.isFinite(v));
  calls++;
}});
const element = id => ({id,style:{},classList:{toggle(){}},getContext:()=>ctx,
  getBoundingClientRect:()=>({width:500,height:270,left:0,top:0}),replaceChildren(...args){this.args=args},args:[],append(...args){this.args.push(...args)},after(e){panel=e},before(e){panel=e},
  setAttribute(k,v){this[k]=v},
  insertAdjacentHTML(){ nodes['#geoPanel']=element('geoPanel'); },setPointerCapture(){},addEventListener(k,fn){this[k]=fn}});
const nodes = {};
global.document = {querySelector:key=>key==='#geoPanel'?nodes[key]:nodes[key]??=element(key.slice(1)),createElement:element};
global.devicePixelRatio=2;
const draw = c => {
  calls=0;
  G.mount(c);
  G.draw(c,{currentTime:0},document.querySelector('#ov'));
  assert(calls>30);
};
draw(mock('ok'));
assert.match(nodes['#phoneMsg'].textContent,/밖 약 32cm/);
draw(mock('ok',[{b:[.4,.1,.6,.2]},det.registered[1],at(2.45).items[0]]));
assert.equal(nodes['#verdict'].textContent,'허가선 밖 1개 · 경계 근처 1개(판정 불가)');
assert.match(nodes['#phoneMsg'].textContent,/1번 의자/);
assert.doesNotMatch(nodes['#phoneMsg'].textContent,/바닥 범위/);
draw(mock('ok',[det.registered[0],at(2.45).items[0]]));
assert.equal(nodes['#verdict'].textContent,'구역 안 1개 · 경계 근처 1개');
const moved = mock('ok');
draw(moved);
for (const [id,x,y] of [['#ov',125,135],['#bev',154.8,63.6]]) {
  const ev={pointerId:1,clientX:x,clientY:y,preventDefault(){},stopImmediatePropagation(){}};
  nodes[id].pointerdown(ev);
  nodes[id].pointermove({...ev,clientX:x+10});
  nodes[id].lostpointercapture();
  assert.notDeepEqual(moved.zone,g.zone.polygon_m);
  nodes['#geoReset'].onclick();
  assert.deepEqual(moved.zone,g.zone.polygon_m);
}
Object.assign(nodes['#geoDepth'],{valueAsNumber:1.2,validity:{valid:true}});
nodes['#geoDepth'].onchange();
assert.equal(moved.depth,1.2);
await G.noise();
assert.equal(panel,undefined);
const snapshot = json('data/sdot_snapshot.json');
routes['data/sdot_snapshot.json']=snapshot;
let markers=0;
global.L={circleMarker:()=>({addTo(){markers++;return this},bindTooltip(){return this}})};
panel=await G.noise({});
assert.equal(markers,2);
assert(panel.args.some(n=>n.textContent.includes('동작대로13길')));
assert(panel.args.some(n=>n.textContent.includes('남부순환로257가길')));
assert.match(panel.args.at(-1).textContent,/저장본/);
routes['/api/sdot']={...snapshot,live:true};
panel=await G.noise();
assert.match(panel.args.at(-1).textContent,/실시간/);
const sales=json('data/night_sales_snapshot.json');
assert.deepEqual(G.salesRows(sales.industries),[[914173875,186443736],[3539901232,627034896]]);
routes['data/night_sales_snapshot.json']=sales;
panel=await G.sales();
assert.match(panel.args[0].textContent,/61\.3%가 21~06시/);
assert.equal(panel.args[2].args[2].args[2].textContent,'627,034,896');
routes['data/last_train_snapshot.json']=json('data/last_train_snapshot.json');
assert.equal((await G.trains()).textContent,'사당역 2호선 막차 24:56(내선)·24:45(외선), 4호선 24:30·24:06 — 평일 시간표 기준');
for(const role of ['gu','owner','gu']){
  document.body={classList:{contains:k=>k==='anon' && role==='gu'}};
  assert.equal(G.canOpen(),role!=='gu');
}
routes['media/terrace.geo.json']={quality:'poor'};
routes['media/terrace.det.json']={...json('media/terrace.json'),version:2};
assert.equal((await G.load({cam:{v:'terrace'}},()=>null)).g,undefined);
for (const v of ['pocha1','pocha2','pocha3','pocha4','izakaya','streetside','terrace']) {
  routes={};
  for (const ext of ['geo','det']) {
    const path='media/'+v+'.'+ext+'.json';
    if(existsSync(file(path))) routes[path]=json(path);
  }
  const m=json('media/'+v+'.json');
  const c=await G.load({cam:{v,mode:'ok'}},()=>m);
  if (!c.g) {
    assert(c.m.frames.length);
    console.log(v,'legacy',c.m.frames.length,'frames');
    continue;
  }
  assert(!['pocha3','pocha4','terrace'].includes(v));
  for (const mode of ['ok','tight','walk','zero']) {
    Object.assign(c,G.scenario(c.g,mode));
    c.e.cam.mode=mode;
    draw(c);
    if (mode==='walk') {
      assert.deepEqual(c.zone,G.scenario(c.g,'tight').zone);
      assert.deepEqual(c.walk,c.zone.slice(2,4));
      assert.match(nodes['#geoNote'].textContent,/그 밖은 바로 보행로/);
      assert(nodes['#geoClearLabel'].hidden);
    }
    if (v==='pocha2' && ['walk','ok'].includes(mode)) {
      console.log(c.results.map(o=>o.label));
      assert.deepEqual(c.results.filter(o=>o.q).map(o=>o.v),
        mode==='walk'?['block','unknown','block']:['ok','ok','ok']);
    }
    if (v==='pocha1' && mode==='tight') console.log(c.results.map(o=>o.label),nodes['#geoPrecision'].textContent);
    console.log(v,mode,c.results.map(o=>o.v).join(','));
  }
}
const virtualMock=mock('ok');
virtualMock.g={...g,scale:{method:'virtual-3d',uncertainty_pct:0}};
draw(virtualMock);
assert.match(nodes['#geoBasis'].textContent,/YOLOv8l-worldv2/);
assert.match(nodes['#geoNote'].textContent,/가상 3D 실측 축척/);
assert.doesNotMatch(nodes['#geoNote'].textContent,/±0%/);
const moving={...mock('ok'),g:virtualMock.g,m:{fps:4,frames:Array.from({length:16},(_,fi)=>{
  const fixed=det.registered[0];
  const chair={...det.registered[1],foot:G.project(g.H_ground2img,[0,fi<4?3:fi<8?2.2:1.6])};
  if (fi===9) return [chair];
  return [...(fi<4?[fixed,chair]:[chair,fixed]),{c:'person',id:'P1'}];
})}};
draw(moving);
assert.equal(nodes['#geoPlayback'].hidden,false);
const initialExtent=[...moving.extent];
const checkFrame=(frame,expected,pattern)=>{
  G.draw(moving,{currentTime:frame/4},nodes['#ov']);
  assert.deepEqual(moving.results.map(o=>o.v),['ok',expected]);
  assert.match(nodes['#verdict'].textContent,pattern);
  assert.match(nodes['#phoneMsg'].textContent,pattern);
  assert.deepEqual(moving.extent,initialExtent);
  assert.equal(nodes['#geoTime'].textContent,(frame/4).toFixed(2)+'초');
};
checkFrame(0,'ok',/정상/);
document.activeElement=nodes['#geoDepth'];
document.activeElement.value='1.';
checkFrame(4,'out',/허가선 밖/);
assert.equal(document.activeElement.value,'1.');
document.activeElement=nodes['#geoClear'];
document.activeElement.value='2.';
checkFrame(8,'block',/보행로 침범/);
assert.equal(document.activeElement.value,'2.');
document.activeElement=null;
G.draw(moving,{currentTime:2.25},nodes['#ov']);
assert.match(nodes['#phoneMsg'].textContent,/2번 의자/);
nodes['#vid'].pause=function(){this.paused=true};
nodes['#geoSeek'].value=0;
nodes['#geoSeek'].oninput();
assert.equal(nodes['#vid'].currentTime,0);
assert.equal(nodes['#vid'].paused,true);
assert.match(nodes['#phoneMsg'].textContent,/정상/);
draw(mock('ok'));
assert.equal(nodes['#geoPlayback'].hidden,true);
assert.doesNotMatch(nodes['#geoBasis'].textContent,/가상 3D/);

const transitions = {
  pocha: [{ok:7},{ok:5,out:1,unknown:1}],
  hof: [{ok:9},{ok:6,block:3}],
  iza: [{ok:6},{ok:5,out:1}],
  tent: [{ok:8},{ok:5,out:2,block:1}],
  late: [{late:3},{late:3}]
};
for (const v of ['sim_pocha_out','sim_pocha_fix','sim_hof_block','sim_hof_fix',
                 'sim_iza_out','sim_iza_fix','sim_tent_out','sim_tent_fix','sim_late']) {
  const geo='media/'+v+'.geo.json', detection='media/'+v+'.det.json';
  assert(existsSync(file('media/'+v+'.mp4')));
  assert(existsSync(file('media/'+v+'.json')));
  const scene=json(geo);
  assert.equal(scene.scale.method,'virtual-3d');
  const base=G.scenario(scene,'ok');
  assert.equal(base.depth,1.5);
  for (const p of base.walk) assert(Math.abs(Math.abs(p[1])-2.32)<1e-6);
  for (const p of [...base.zone,...base.walk]) {
    const q=G.project(scene.H_img2ground,G.project(scene.H_ground2img,p));
    assert(Math.hypot(q[0]-p[0],q[1]-p[1])<1e-4);
  }
  routes={[geo]:scene,[detection]:json(detection)};
  const closed=v==='sim_late';
  const cam=closed?{v,mode:'zero',closed:true}:{v,mode:'ok'};
  const c=await G.load({cam},()=>assert.fail(v+' legacy fallback'));
  assert.equal(c.g,scene);
  assert.equal(c.m.frames.length,closed?8:16);
  assert.equal(c.m.fps,4);
  draw(c);
  const ends=transitions[v.split('_')[1]];
  for (const frame of [0,c.m.frames.length-1]) {
    G.draw(c,{currentTime:frame/c.m.fps},nodes['#ov']);
    const expected=ends[(frame===0)===v.endsWith('_fix')?1:0];
    const counts={};
    for (const {v:state} of c.results) counts[state]=(counts[state]||0)+1;
    assert.deepEqual(counts,expected,v+' frame '+frame);
    const verdict=nodes['#verdict'].textContent, phone=nodes['#phoneMsg'].textContent;
    if (closed) {
      assert.equal(verdict,'마감 후 3개 남음');
      assert.equal(phone.match(/마감 후 남음/g)?.length,3);
      assert.match(phone,/기물을 안으로 옮겨 주세요/);
    } else {
      for (const text of [verdict,phone]) {
        if (expected.out) assert.match(text,/허가선 밖/);
        if (expected.block) assert.match(text,/보행로 침범/);
        if (!expected.out && !expected.block) assert.match(text,/정상/);
      }
      if (expected.unknown) assert.match(verdict,/경계 근처 1개/);
    }
    console.log(v,frame,verdict);
  }
}
// 전봇대 고정 카메라. 구역 경계 편집과 기물 귀속 범위는 서로 독립이다.
const zones=['B','D','F','G'].map((id,i)=>{
  const sign=i===0 || i===3?-1:1, y=i<2?0:5;
  return {id,name:id,short:['사당포차','황금생맥','저녁꼬치','한밤포차'][i],
    store_side:sign<0?'left':'right',assign_bounds_m:sign<0?[-3,y,0,y+4]:[0,y,3,y+4],
    polygon_m:[[2.7*sign,y],[1.2*sign,y],[1.2*sign,y+4],[2.7*sign,y+4]],
    walk_line_m:[[.8*sign,y],[.8*sign,y+4]],assumed_depth_m:1.5,assumed_walk_clear_m:2};
});
const alley={...g,zones,zone:zones[0],default_store:'B',scale:{method:'alley-pole-cctv',uncertainty_pct:10},
  H_ground2img:[[.125,0,.5],[0,-.1,1],[0,0,1]],H_img2ground:[[8,0,-4],[0,-10,10],[0,0,1]],
  ground_poly:[[0,0],[1,0],[1,1],[0,1]],bev_extent_m:[-4,0,4,10],
  corridor_m:{left_wall_x:-2.7,right_wall_x:2.7,left_line_x:-1.2,right_line_x:1.2,y_min:0,y_max:10}};
const objectAt=(id,x,y)=>({...det.registered[0],id,foot:G.project(alley.H_ground2img,[x,y])});
const footage={fps:2,frames:Array.from({length:12},(_,i)=>[
  objectAt('1',i<5?-2:-1,2),objectAt('2',i<5?2:.5,2),objectAt('3',2,7),objectAt('4',-2,7),
  objectAt('5',3.4,2),objectAt('6',0,4.5),{c:'person'}])};
routes={'media/alley.geo.json':alley,'media/alley.det.json':footage};
document.body.dataset={role:'council'};
const multi=await G.load({cam:{v:'alley',mode:'ok'},s:'B'},()=>assert.fail('legacy'));
draw(multi);
assert.equal(multi.focusStore,'B');
assert.deepEqual(multi.zones.map(z=>z.results.length),[1,1,1,1]);
assert.equal(multi.excluded.length,2);
assert(multi.excluded.every(o=>o.v==='excluded'));
assert.equal(nodes['#geoTabs'].args.length,5);
assert.equal(nodes['#geoPlayback'].hidden,false);
const tab=id=>multi.tabs.find(t=>t.z.id===id);
const select=id=>tab(id).button.onclick();
select('ALL');
assert.equal(nodes['#verdict'].textContent,'4곳 모두 정상');
assert.equal(nodes['#items'].args.length,4);
assert(nodes['#geoEdit'].hidden);
const corner={pointerId:1,clientX:250-2.7*23.8,clientY:254,preventDefault(){},stopImmediatePropagation(){}};
nodes['#bev'].pointerdown(corner);
nodes['#bev'].pointermove({...corner,clientX:corner.clientX+10});
nodes['#bev'].pointerup({...corner,clientX:corner.clientX+10});
assert.equal(multi.focusStore,'ALL');
assert.deepEqual(multi.zones[0].zone,zones[0].polygon_m);
const green=tab('B').dot.style.backgroundColor;
G.draw(multi,{currentTime:2.5},nodes['#ov']);
assert.notEqual(tab('B').dot.style.backgroundColor,green);
assert.notEqual(tab('B').dot.style.backgroundColor,tab('D').dot.style.backgroundColor);
assert.match(nodes['#verdict'].textContent,/사당포차 허가선 밖 1개.*황금생맥 보행로 침범 1개/);
assert.equal(nodes['#items'].args.length,2);
assert.match(nodes['#phoneMsg'].textContent,/\[사당포차\] 1번 의자/);
assert.match(nodes['#phoneMsg'].textContent,/\[황금생맥\]/);
select('B');
assert.match(nodes['#verdict'].textContent,/\[사당포차\] 허가선 밖/);
assert.equal(nodes['#items'].args.length,1);
assert.doesNotMatch(nodes['#phoneMsg'].textContent,/황금생맥/);
assert.match(nodes['#geoNote'].textContent,/±10%/);
const [shopB,shopD]=multi.zones;
const pointer={...corner,pointerId:2};
nodes['#bev'].pointerdown(pointer);
nodes['#bev'].pointermove({...pointer,clientX:pointer.clientX+5});
nodes['#bev'].lostpointercapture();
assert.notDeepEqual(shopB.zone,zones[0].polygon_m);
nodes['#geoReset'].onclick();
assert.deepEqual(shopB.zone,zones[0].polygon_m);
nodes['#geoDepth'].valueAsNumber=1.9;
nodes['#geoDepth'].onchange();
assert.match(nodes['#verdict'].textContent,/정상/);
select('D');
assert.equal(shopD.depth,1.5);
assert.match(nodes['#verdict'].textContent,/황금생맥.*보행로 침범/);
assert.match(nodes['#phoneMsg'].textContent,/황금생맥/);
Object.assign(nodes['#geoClear'],{valueAsNumber:2.1,validity:{valid:true}});
nodes['#geoClear'].onchange();
assert.equal(shopD.clear,2.1);
assert.equal(shopB.clear,2);
select('B');
assert.equal(shopB.depth,1.9);
nodes['#geoReset'].onclick();
assert.equal(shopB.depth,1.5);
assert.equal(shopD.clear,2.1);
document.body.dataset.role='owner';
multi.e.s='D';
draw(multi);
assert.equal(multi.focusStore,'B');
assert.deepEqual(multi.tabs.map(t=>t.z.id),['B']);
assert.equal(nodes['#geoTabs'].args.length,1);
assert.match(nodes['#verdict'].textContent,/사당포차/);
const otherShop={...corner,clientX:250+2*23.8,clientY:254-2*23.8};
nodes['#bev'].pointerdown(otherShop);
nodes['#bev'].pointerup(otherShop);
assert.equal(multi.focusStore,'B');
document.body.dataset.role='council';
draw(multi);
assert.equal(multi.focusStore,'D');
select('ALL');
nodes['#bev'].pointerdown(otherShop);
nodes['#bev'].pointerup(otherShop);
assert.equal(multi.focusStore,'D');

const clips={pocha_out:'B',pocha_fix:'B',hof_block:'D',hof_fix:'D',iza_out:'F',iza_fix:'F',tent_out:'G',tent_fix:'G',late:'E'};
for (const [clip,s] of Object.entries(clips)) {
  const v='alley_'+clip, geo='media/'+v+'.geo.json', detection='media/'+v+'.det.json';
  if (!existsSync(file(geo))) { console.log(v,'pending geo'); continue; }
  const scene=json(geo), closed=clip==='late';
  assert.equal(scene.scale.method,'alley-pole-cctv');
  assert.deepEqual(scene.zones.map(z=>z.id).sort(),['B','D','F','G']);
  for (const z of scene.zones) for (const p of [...z.polygon_m,...z.walk_line_m]) {
    const q=G.project(scene.H_img2ground,G.project(scene.H_ground2img,p));
    assert(Math.hypot(q[0]-p[0],q[1]-p[1])<1e-4,v+' projection');
  }
  if (!existsSync(file(detection))) { console.log(v,'pending detections'); continue; }
  routes={[geo]:scene,[detection]:json(detection)};
  const c=await G.load({s,cam:{v,closed,mode:closed?'zero':'ok'}},()=>assert.fail(v+' legacy'));
  assert.equal(c.m.frames.length,closed?8:12);
  assert.equal(c.m.fps,2);
  draw(c);
  assert.equal(c.focusStore,closed?scene.default_store:s);
  for (let frame=0;frame<c.m.frames.length;frame++) {
    G.draw(c,{currentTime:frame/c.m.fps},nodes['#ov']);
    const states=c.results.map(o=>o.v);
    const expected=closed?'late':(frame<5)!==clip.endsWith('_fix')?'ok':s==='D'?'block':'out';
    if (frame===0 || frame===5) console.log(v,frame,states.join(','));
    assert(states.includes(expected),v+' frame '+frame+' expected '+expected);
    if (expected==='ok') assert(!states.some(v=>['out','block','late'].includes(v)),v);
    else assert.match(nodes['#phoneMsg'].textContent,{out:/허가선 밖/,block:/보행로 침범/,late:/마감 후 남음/}[expected]);
  }
}
{
  const v='alley_live_v5', geo='media/'+v+'.geo.json', detection='media/'+v+'.det.json';
  const scene=json(geo), detv5=json(detection);
  assert.equal(scene.scale.method,'alley-pole-cctv');
  assert(['usable','good'].includes(scene.quality));
  assert.deepEqual(scene.zones.map(z=>z.id).sort(),['B','D','F','G']);
  for (const z of scene.zones) for (const p of [...z.polygon_m,...z.walk_line_m]) {
    const q=G.project(scene.H_img2ground,G.project(scene.H_ground2img,p));
    assert(Math.hypot(q[0]-p[0],q[1]-p[1])<1e-4,v+' projection');
  }
  routes={[geo]:scene,[detection]:detv5};
  const cb=await G.load({s:'B',cam:{v,mode:'ok'}},()=>assert.fail(v+' legacy'));
  assert.equal(cb.m.frames.length,83);
  assert.equal(cb.m.fps,8);
  draw(cb);
  assert.equal(cb.focusStore,'B');
  G.draw(cb,{currentTime:0},nodes['#ov']);
  assert(!cb.results.some(o=>['out','block','late'].includes(o.v)));
  G.draw(cb,{currentTime:42/cb.m.fps},nodes['#ov']);
  assert(cb.results.some(o=>o.v==='out'));
  assert.match(nodes['#phoneMsg'].textContent,/허가선 밖/);
  const cd=await G.load({s:'D',cam:{v,mode:'ok'}},()=>assert.fail(v+' legacy'));
  draw(cd);
  assert.equal(cd.focusStore,'D');
  G.draw(cd,{currentTime:0},nodes['#ov']);
  assert(cd.results.some(o=>o.v==='out'));
  G.draw(cd,{currentTime:26/cd.m.fps},nodes['#ov']);
  assert(!cd.results.some(o=>['out','block','late'].includes(o.v)));
  console.log(v,'B/D continuous transition verified (83 frames @ 8fps)');
}
{
  const v='alley_live_30s', geo='media/'+v+'.geo.json', detection='media/'+v+'.det.json';
  const scene=json(geo), det30=json(detection);
  assert.equal(scene.scale.method,'alley-pole-cctv');
  assert(['usable','good'].includes(scene.quality));
  assert.deepEqual(scene.zones.map(z=>z.id).sort(),['B','D','F','G']);
  for (const z of scene.zones) for (const p of [...z.polygon_m,...z.walk_line_m]) {
    const q=G.project(scene.H_img2ground,G.project(scene.H_ground2img,p));
    assert(Math.hypot(q[0]-p[0],q[1]-p[1])<1e-4,v+' projection');
  }
  routes={[geo]:scene,[detection]:det30};
  const cb=await G.load({s:'B',cam:{v,mode:'ok'}},()=>assert.fail(v+' legacy'));
  assert.equal(cb.m.frames.length,247);
  assert.equal(cb.m.fps,8);
  draw(cb);
  const cd=await G.load({s:'D',cam:{v,mode:'ok'}},()=>assert.fail(v+' legacy'));
  draw(cd);
  const bad=c=>c.results.some(o=>['out','block','late'].includes(o.v));
  const at=(c,fi)=>{G.draw(c,{currentTime:fi/c.m.fps},nodes['#ov']);return bad(c);};
  assert.equal(at(cb,0),false);   assert.equal(at(cd,0),true);    // 0.0s: D out
  assert.equal(at(cb,32),true);   assert.equal(at(cd,32),false);  // 4.0s: B out, D ok
  assert.equal(at(cb,120),false); assert.equal(at(cd,120),false); // 15.0s: all ok
  assert.equal(at(cb,160),false); assert.equal(at(cd,160),true);  // 20.0s: D out
  assert.equal(at(cb,216),true);  assert.equal(at(cd,216),true);  // 27.0s: B+D simultaneous alert
  assert.equal(at(cb,240),true);  assert.equal(at(cd,240),false); // 30.0s: D recovered
  console.log(v,'6-stage continuous transition verified (247 frames @ 8fps)');
}
console.log('geo tests passed');
