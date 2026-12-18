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
  getBoundingClientRect:()=>({width:500,height:270,left:0,top:0}),replaceChildren(){},args:[],append(...args){this.args.push(...args)},after(e){panel=e},before(e){panel=e},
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
console.log('geo tests passed');
