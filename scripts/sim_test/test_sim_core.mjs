import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../../web/sim/sim-core.js';
const gt = {kind:'chair',x_m:1,y_m:1,gt_box:[0,0,.5,.5]};
const scene = {width:400,height:400,eval_bounds_m:{xmin:0,xmax:3,ymin:0,ymax:3},
  H_ground2img:[[.25,0,0],[0,.25,0],[0,0,1]],
  H_img2ground:[[4,0,0],[0,4,0],[0,0,1]],items:[gt]};
const pred = (cls='chair',bbox=[0,0,200,200])=>({class:cls,bbox,score:.8});
test('고정 폴리곤 ROI 여유·클램프 및 원본 픽셀 복원',()=>{
  const rect=core.roiRect({width:1000,height:500,ground_poly_img:[[.24,.34],[.98,.5],[.5,.99]]});
  assert.deepEqual(rect,{x:200,y:100,width:800,height:400});
  assert.deepEqual(core.roiRect({width:1000,height:500,ground_poly_img:[[0,0],[.46,.1],[.2,.46]]}),
    {x:0,y:0,width:500,height:250});
  const p=pred('chair',[1,2,30,40]);
  assert.deepEqual(core.restorePrediction(p,rect),pred('chair',[201,102,30,40]));
  assert.deepEqual(p.bbox,[1,2,30,40]);
});
test('원근 왕복 및 특이점',()=>{
  const p = core.project([[1,0,0],[0,1,0],[0,.1,1]],[2,3]);
  const q = core.project([[1,0,0],[0,1,0],[0,-.1,1]],p);
  assert.ok(Math.hypot(q[0]-2,q[1]-3)<1e-5);
  assert.equal(core.project([[1,0,0],[0,1,0],[0,0,0]],p),null);
});
test('두 선의 경계 포함 및 2px 하한',()=>{
  const state = (y_m,width=400)=>core.judge({...scene,width},{...gt,y_m},1.5,2.32).state;
  assert.equal(state(1.44),'ok');
  assert.equal(state(1.45),'unknown');
  assert.equal(state(1.55),'unknown');
  assert.equal(state(1.56),'out');
  assert.equal(state(1.56,100),'unknown');
  assert.equal(state(2.27),'unknown');
  assert.equal(state(2.38),'block');
});
test('종류 필터, 아래 중심, 평가 여유',()=>{
  const d = core.detections(scene,[pred('person'),pred('bench'),
    pred('dining table',[300,0,70,100]),pred('chair',[300,0,72,100])]);
  assert.deepEqual(d.map(x=>x.kind),['chair','table']);
  assert.deepEqual(d[0].foot,[.25,.5]);
  assert.equal(d[0].y_m,2);
});
test('IoU 우선 및 중복 오인',()=>{
  const s=core.score(scene,[pred('chair',[90,80,20,20]),pred(),pred()]);
  assert.equal(s.pairs.size,1);
  assert.equal(s.falsePositives.length,2);
  assert.equal(s.meanCm,100);
  assert.equal(core.iou([0,0,1,1],[0,0,.2,1]),.2);
});
test('거리 보조 매칭 및 1:1',()=>{
  const s=core.score({...scene,items:[gt,{...gt,x_m:1.4}]},[pred('bench',[90,80,20,20])]);
  assert.equal(s.missed.length,1);
  assert.equal(s.meanCm,0);
});
test('일치 없음은 계산 불가',()=>{
  const s=core.score(scene,[pred('dining table'),pred('chair',[250,80,20,20])]);
  assert.equal(s.meanCm,null);
  assert.equal(s.falsePositives.length,2);
  assert.deepEqual(s.missed,[gt]);
  assert.equal(core.score(scene,[]).meanCm,null);
});
