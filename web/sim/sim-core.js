'use strict';
(() => {
  function project(H, [x,y]) {
    const [a,b,w] = H.map(([p,q,r]) => p*x + q*y + r);
    return Math.abs(w)>1e-10 && Number.isFinite(a/w+b/w) ? [a/w,b/w] : null;
  }

  function tolerance(scene, {x_m:x,y_m:y}) {
    const uv = project(scene.H_ground2img,[x,y]);
    if (!uv) return Infinity;
    const dx = 2/scene.width, dy = 2/scene.height;
    return Math.max(.05, ...[[dx,0],[-dx,0],[0,dy],[0,-dy]].map(([a,b]) => {
      const p = project(scene.H_img2ground,[uv[0]+a,uv[1]+b]);
      return p ? Math.hypot(p[0]-x,p[1]-y) : Infinity;
    }));
  }

  function judge(scene,item,permit,walk) {
    const limit = tolerance(scene,item);
    const delta = item.y_m-permit, crossing = item.y_m-walk;
    const near = Math.min(Math.abs(delta),Math.abs(crossing)) <= limit+1e-9;
    const state = near ? 'unknown' : crossing>0 ? 'block' : delta>0 ? 'out' : 'ok';
    return {state,delta,crossing,limit};
  }

  function iou(a,b) {
    const area = ([l,t,r,d]) => Math.max(0,r-l)*Math.max(0,d-t);
    const overlap = area([Math.max(a[0],b[0]),Math.max(a[1],b[1]),
      Math.min(a[2],b[2]),Math.min(a[3],b[3])]);
    return overlap/(area(a)+area(b)-overlap || 1);
  }

  function detections(scene,predictions) {
    const {width:w,height:h,eval_bounds_m:b} = scene;
    const results = [];
    for (const p of predictions) {
      const kind = p.class==='dining table' ? 'table' :
        ['chair','bench'].includes(p.class) ? 'chair' : null;
      if (!kind) continue;
      const [x,y,dx,dy] = p.bbox;
      const box = [x/w,y/h,(x+dx)/w,(y+dy)/h];
      const foot = [(box[0]+box[2])/2,box[3]];
      const xy = project(scene.H_img2ground,foot);
      if (!xy) continue;
      const [x_m,y_m] = xy;
      if (x_m<b.xmin-.35 || x_m>b.xmax+.35 || y_m<b.ymin-.35 || y_m>b.ymax+.35) continue;
      results.push({kind,box,foot,x_m,y_m,score:p.score});
    }
    return results;
  }

  function score(scene,predictions) {
    const estimates = detections(scene,predictions);
    const candidates = [];
    for (const gt of scene.items) for (const det of estimates) {
      if (gt.kind!==det.kind) continue;
      const overlap = iou(gt.gt_box,det.box);
      const error = Math.hypot(gt.x_m-det.x_m,gt.y_m-det.y_m);
      if (overlap>=.20 || error<=.55)
        candidates.push({gt,det,error,priority:overlap>=.20 ? overlap : 0});
    }
    // IoU 기준을 넘긴 쌍부터 배정한 뒤 나머지는 거리순으로 배정한다.
    candidates.sort((a,b)=>b.priority-a.priority || a.error-b.error);
    const pairs = new Map(), used = new Set();
    let total = 0;
    for (const pair of candidates) {
      if (pairs.has(pair.gt) || used.has(pair.det)) continue;
      pairs.set(pair.gt,pair);
      used.add(pair.det);
      total += pair.error;
    }
    const missed = scene.items.filter(g=>!pairs.has(g));
    const falsePositives = estimates.filter(d=>!used.has(d));
    return {pairs,missed,falsePositives,meanCm:pairs.size ? 100*total/pairs.size : null};
  }

  // 정적 평가 영역의 바깥쪽 픽셀까지 포함한다. 원본 해상도를 유지한다.
  function roiRect({ground_poly_img,width,height}) {
    const xs=ground_poly_img.map(p=>p[0]), ys=ground_poly_img.map(p=>p[1]);
    const eps=1e-9; // 정수 픽셀 경계의 부동소수점 오차 보정
    const x=Math.max(0,Math.floor((Math.min(...xs)-.04)*width+eps));
    const y=Math.max(0,Math.floor((Math.min(...ys)-.14)*height+eps));
    const right=Math.min(width,Math.ceil((Math.max(...xs)+.04)*width-eps));
    const bottom=Math.min(height,Math.ceil((Math.max(...ys)+.04)*height-eps));
    return {x,y,width:right-x,height:bottom-y};
  }

  function restorePrediction(prediction,rect) {
    const [x,y,w,h]=prediction.bbox;
    return {...prediction,bbox:[x+rect.x,y+rect.y,w,h]};
  }

  const api = {project,tolerance,judge,iou,detections,score,roiRect,restorePrediction};
  if (typeof window!=='undefined') window.SimCore = api;
  if (typeof module!=='undefined') module.exports = api;
})();
