'use strict';
const $ = id => document.getElementById(id);
const {project,judge,score,roiRect,restorePrediction} = window.SimCore;
const label = {ok:'구역 안',out:'허가선 밖',block:'보행로 침범',unknown:'판정 불가(경계 근처)'};
const pad = n => String(n).padStart(2,'0');
const nameOf = item => `${pad(item.id)}번 ${item.kind==='chair'?'의자':'테이블'}`;
const cm = m => Math.round(Math.abs(m)*100)+'cm';
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
let scene, result, editing=false, layout=[], selected, closed=false, drag;
let ready=false, busy=false, revision=0, net, loadedBase;

function invalidate() {
  revision++;
  result=null;
  $('status').textContent='시험 전';
  $('run').disabled=busy || !ready;
}

function resetLayout() {
  layout=scene.items.map(i=>({...i}));
  closed=false;
  selected=null;
  render();
}

function choose(s,button) {
  scene=s;
  ready=false;
  invalidate();
  for (const b of document.querySelectorAll('.scenes button')) b.setAttribute('aria-pressed',b===button);
  $('title').textContent=s.title;
  $('meta').textContent=s.subtitle;
  $('stamp').textContent='가상 카메라　'+s.timestamp;
  $('permit').value=s.default_permit_m;
  $('walk').value=s.default_walk_m;
  $('overlay').setAttribute('viewBox',`0 0 ${s.width} ${s.height}`);
  const photo=$('photo');
  photo.style.aspectRatio=s.width+'/'+s.height;
  photo.onload=()=>{
    ready=photo.naturalWidth===s.width && photo.naturalHeight===s.height;
    $('run').disabled=busy || !ready;
    $('stamp').textContent=ready?'가상 카메라　'+s.timestamp:'장면 해상도 불일치';
  };
  photo.onerror=()=>{ $('stamp').textContent='장면 이미지를 불러오지 못했습니다'; };
  photo.src=s.image;
  resetLayout();
}

async function init() {
  const response=await fetch('scenes.json');
  if (!response.ok) throw Error('장면 파일 없음');
  const data=await response.json();
  for (const s of data.scenes) {
    const b=document.createElement('button');
    b.textContent=s.title;
    b.onclick=()=>choose(s,b);
    $(s.group).append(b);
    if (s.id===data.default_scene) choose(s,b);
    else b.setAttribute('aria-pressed',false);
  }
  if (!scene) document.querySelector('.scenes button').click();
  $('loading').hidden=true;
  $('workspace').hidden=false;
}

$('run').onclick=async()=>{
  if (!ready || busy) return;
  busy=true;
  invalidate();
  render();
  const token=revision, base=$('base').value, threshold=+$('confidence').value;
  try {
    // 표시선과 정답은 별도 SVG에만 존재한다.
    const input=document.createElement('canvas');
    const rect=$('roi').checked ? roiRect(scene) :
      {x:0,y:0,width:scene.width,height:scene.height};
    const {x,y,width,height}=rect;
    input.width=width;
    input.height=height;
    input.getContext('2d').drawImage($('photo'),x,y,width,height,0,0,width,height);
    $('status').textContent='모델 준비 중…';
    if (!window.cocoSsd) throw Error('CDN 연결을 확인한 뒤 다시 시도하세요.');
    if (!net || loadedBase!==base) {
      net?.dispose();
      net=null;
      net=await window.cocoSsd.load({base});
      loadedBase=base;
    }
    if (revision!==token) return;
    $('status').textContent='원본 이미지 분석 중…';
    const predictions=await net.detect(input,100,threshold);
    if (revision!==token) return;
    result=score(scene,predictions.filter(p=>p.score>=threshold).map(p=>restorePrediction(p,rect)));
    $('status').textContent='채점 완료 · 일치 '+result.pairs.size+'개';
    render();
  } catch (err) {
    if (revision===token) $('status').textContent='시험 실패 · '+err.message;
  } finally {
    busy=false;
    $('run').disabled=!ready;
  }
};
$('roi').onchange=$('confidence').oninput=$('base').onchange=()=>{
  $('threshold').textContent=(+$('confidence').value).toFixed(2);
  invalidate();
  render();
};
$('permit').oninput=()=>{
  if (+$('permit').value>+$('walk').value) $('walk').value=$('permit').value;
  render();
};
$('walk').onkeydown=e=>{
  const direction={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1}[e.key];
  if (!direction) return;
  e.preventDefault();
  const round=direction>0?Math.floor:Math.ceil;
  $('walk').value=(round(+$('walk').value*20)+direction)/20;
  $('walk').oninput();
};
$('walk').oninput=()=>{
  // 기본값 2.32는 5cm 격자 밖이다. 키보드도 진행 방향으로 다음 눈금에 맞춘다.
  $('walk').value=Math.round(+$('walk').value*20)/20;
  if (+$('permit').value>+$('walk').value) $('permit').value=$('walk').value;
  render();
};
for (const id of ['truth','model','lines']) $(id).onchange=render;
for (const id of ['detect','place']) $(id).onclick=()=>{
  editing=id==='place';
  document.body.classList.toggle('editing',editing);
  $('detect').setAttribute('aria-pressed',!editing);
  $('place').setAttribute('aria-pressed',editing);
  $('planTitle').textContent=editing?'기물을 끌어 이동하세요':'정답·추정 비교 평면도';
  $('actual').textContent=editing?'현재 배치':'정답';
  selected=null;
  if (scene) render();
};

function entries() {
  const rows=(editing?layout:scene.items).map(gt=>{
    const pair=editing?null:result?.pairs.get(gt);
    return {key:'g'+gt.id,gt,det:pair?.det,error:pair?.error,name:nameOf(gt),
      type:editing?'배치':!result?'시험 전':pair?'일치':'놓침'};
  });
  if (!editing && result) result.falsePositives.forEach((det,i)=>{
    rows.push({key:'f'+i,det,name:'F'+pad(i+1)+' '+(det.kind==='chair'?'의자':'테이블'),type:'오인'});
  });
  return rows;
}

function line(a,b,color,dash='',width=2) {
  return `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${color}" stroke-width="${width}" stroke-dasharray="${dash}"/>`;
}
function circle(x,y,r,fill,stroke='none') {
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`;
}
function textAt(x,y,value,color='var(--ink)') {
  return `<text x="${x}" y="${y}" fill="${color}" text-anchor="middle">${value}</text>`;
}
const teal='var(--accent)', orange='var(--warn)', gray='var(--muted)';
function draw(rows,permit,walk) {
  const {width:w,height:h,eval_bounds_m:b}=scene;
  const pixel=([u,v])=>[u*w,v*h];
  const cameraPoint=(x,y)=>pixel(project(scene.H_ground2img,[x,y])||[-1,-1]);
  const showGT=editing || $('truth').checked, showDet=!editing && $('model').checked;
  let cam='', plan=`<defs><pattern id="grid" width="50" height="50" patternUnits="userSpaceOnUse" x="20" y="50">
    <path d="M0 50V0H50" fill="none" stroke="#d3dfe2"/></pattern></defs>
    <rect width="640" height="398" fill="url(#grid)"/>
    ${line([40,44],[277,44],gray,'',12)}${line([363,44],[600,44],gray,'',12)}
    ${textAt(320,28,'B포차 출입구')}${line([40,373],[140,373],gray)}
    ${line([40,368],[40,378],gray)}${line([140,368],[140,378],gray)}${textAt(165,378,'1 m')}`;
  if ($('lines').checked) {
    plan+=`<rect x="40" y="50" width="560" height="${100*permit}" fill="${teal}" opacity=".08"/>`;
    for (const [y,color,bright,dash,title] of [[permit,teal,'var(--camera-ok)','','허가선'],[walk,orange,'var(--camera-out)','10 6','보행 확보선']]) {
      cam+=line(cameraPoint(b.xmin,y),cameraPoint(b.xmax,y),bright,dash,4);
      const py=50+100*y;
      plan+=line([40,py],[600,py],color,dash)+textAt(550,py+(dash?20:-7),title,color);
    }
  }
  for (const r of rows) {
    const {gt,det,key}=r, active=selected===key, missed=r.type==='놓침';
    let c='',p='';
    const id=gt?pad(gt.id):r.name.split(' ')[0];
    function box(coords,color,dash,title) {
      const [x,y,x2,y2]=coords;
      return `<rect x="${x*w}" y="${y*h}" width="${(x2-x)*w}" height="${(y2-y)*h}" stroke="${color}" stroke-width="${active?4:2}" stroke-dasharray="${dash}" fill="${color}" fill-opacity=".045"/>
        <rect x="${x*w}" y="${Math.max(0,y*h-25)}" width="${title.length*15}" height="25" fill="${color}"/>
        ${textAt(x*w+title.length*7.5,Math.max(0,y*h-25)+18,title)}`;
    }
    if (gt && showGT) {
      const x=320+100*gt.x_m,y=50+100*gt.y_m;
      const state=r.a.state;
      const color=missed?orange:editing && state!=='ok'?(state==='unknown'?gray:orange):active?teal:gray;
      const labelY=gt.y_m>permit-.15 ? y+(gt.kind==='chair'?36:52) : y-(gt.kind==='chair'?25:40);
      const shape=gt.kind==='chair'?'<rect x="-19" y="-19" width="38" height="38" rx="4"/><path d="M-19 -18H19" stroke-width="6"/>':
        '<circle r="34"/><circle r="29"/><path d="M0 -28V-20"/>';
      p+=`<g transform="translate(${x} ${y}) rotate(${-gt.angle_rad*180/Math.PI})" fill="white" stroke="${color}" stroke-width="2" stroke-dasharray="${missed?'5 3':''}">${shape}</g>
        ${circle(x,y,6,'white',color)}${textAt(x,labelY,id+(missed?' 놓침':''),color)}`;
      if (active) p+=circle(x,y,gt.kind==='chair'?25:39,'none',teal);
      if (editing) {
        const [u,v]=cameraPoint(gt.x_m,gt.y_m);
        const tone=state==='ok'?'ok':state==='unknown'?'unknown':'out';
        c+=circle(u,v,19,`var(--camera-${tone})`,'white')+textAt(u,v+6,id);
      } else {
        if (!det || !showDet) c+=box(gt.gt_box,missed?'#ffd27a':'white','7 5',id+(missed?' 놓침':''));
        c+=circle(...pixel(gt.gt_foot),7,'none','white');
      }
    }
    if (det && showDet) {
      const x=320+100*det.x_m,y=50+100*det.y_m;
      const color=gt?'var(--camera-ok)':'var(--camera-out)';
      c+=box(det.box,color,'',id+(gt?'':' 오인'))+circle(...pixel(det.foot),6,color,'#142631');
      p+=gt?circle(x,y,5,teal,'white'):
        circle(x,y,13,'white',orange)+line([x-6,y-6],[x+6,y+6],orange)+line([x+6,y-6],[x-6,y+6],orange)+textAt(x,y-17,id,orange);
      if (active) p+=circle(x,y,16,'none',teal);
    }
    cam+=`<g data-key="${key}">${c}</g>`;
    plan+=`<g data-key="${key}">${p}</g>`;
  }
  $('overlay').innerHTML=cam;
  $('plan').innerHTML=plan;
}

function description(j) {
  return j ? `${label[j.state]} · 허가선 ${j.delta>0?'밖':'안'} ${cm(j.delta)}` : '—';
}
function details(r) {
  $('rotate').disabled=$('remove').disabled=!r;
  if (!r) return '기물이 없습니다.';
  const max=Math.max(.5,Math.abs(r.a?.delta||0),Math.abs(r.d?.delta||0));
  const bar=(title,j,style)=>`<div class="bar">${title}<i class="${style}" style="width:${j?100*Math.abs(j.delta)/max:0}%"></i>
    <span>${j?(j.delta>0?'밖 ':'안 ')+cm(j.delta):'—'}</span></div>
    ${j?`<small>${title} · ${label[j.state]} · 경계 보류 ±${Math.ceil(j.limit*100)}cm</small>`:''}`;
  return `<h3>${r.name} / 허가선 거리 · ${r.type}</h3>`+bar(editing?'배치':'정답',r.a,'')+
    (editing?'':bar('추정',r.d,'estimate'));
}

function summarize(rows) {
  const count=(key,state)=>rows.filter(r=>r[key]?.state===state).length;
  const outside=k=>count(k,'out')+count(k,'block');
  const stats=editing ? [
    ['배치 기물',rows.length],['구역 안',count('a','ok')],['허가선 이탈',count('a','out')],
    ['보행로 침범',count('a','block')],['판정 보류',count('a','unknown')]
  ] : [
    ['정답 기물',scene.items.length],['일치',result?.pairs.size],['놓침',result?.missed.length],
    ['오인',result?.falsePositives.length],['평균 위치 오차',!result?'—':result.meanCm===null?'계산 불가':result.meanCm.toFixed(1)+' cm'],
    ['허가선 밖 (추정·정답)',(result?outside('d'):'—')+' / '+outside('a')]
  ];
  $('summary').innerHTML=stats.map(([title,value])=>`<div>${title}<span>${value??'—'}</span></div>`).join('');
  if (!editing) return;
  const bad=rows.find(r=>r.a.state==='block') || rows.find(r=>r.a.state==='out');
  let msg='자진 시정 완료 · 정상';
  if (bad) {
    const j=bad.a;
    msg=`${bad.name} ${label[j.state]} ${cm(j.state==='block'?j.crossing:j.delta)} (안으로 들여 주세요)`;
  } else if (closed && rows.length) msg='마감 후 기물 '+rows.length+'개가 남았습니다. 철수해 주세요.';
  else if (count('a','unknown')) msg='경계 근처 기물의 위치를 확인해 주세요.';
  $('phone').innerHTML=`<b>사장님 휴대폰 · 알림 미리보기</b><br>B포차 사장님 알림: ${msg}`;
}

function render() {
  const permit=+$('permit').value, walk=+$('walk').value;
  $('depth').value=permit.toFixed(2)+' m';
  $('clear').value=walk.toFixed(2)+' m';
  const rows=entries();
  for (const r of rows) {
    if (r.gt) r.a=judge(scene,r.gt,permit,walk);
    if (r.det) r.d=judge(scene,r.det,permit,walk);
  }
  const chosen=rows.find(r=>r.key===selected)||rows[0];
  selected=chosen?.key;
  draw(rows,permit,walk);
  $('detail').innerHTML=details(chosen);
  summarize(rows);
  $('rows').innerHTML=rows.map(r=>`<tr data-key="${r.key}"><td><button>${r.name}</button></td>
    <td>${r.type}</td><td>${description(r.a)}</td><td class="test">${description(r.d)}</td>
    <td class="test">${r.error==null?'—':cm(r.error)}</td></tr>`).join('');
}

const current=()=>layout.find(i=>'g'+i.id===selected);
for (const id of ['overlay','plan','rows']) $(id).onclick=e=>{
  const key=e.target.closest('[data-key]')?.dataset.key;
  if (key) {selected=key; render();}
};
const plan=$('plan');
function ground(e) {
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(plan.getScreenCTM().inverse());
  return [(p.x-320)/100,(p.y-50)/100];
}
plan.onpointerdown=e=>{
  if (!editing || drag) return;
  const key=e.target.closest('[data-key]')?.dataset.key;
  if (!key) return;
  selected=key;
  const item=current(), [x,y]=ground(e);
  drag={id:e.pointerId,item,dx:item.x_m-x,dy:item.y_m-y};
  plan.setPointerCapture(e.pointerId);
  render();
};
plan.onpointermove=e=>{
  if (drag?.id!==e.pointerId) return;
  const [x,y]=ground(e), b=scene.eval_bounds_m;
  drag.item.x_m=clamp(x+drag.dx,b.xmin,b.xmax);
  drag.item.y_m=clamp(y+drag.dy,b.ymin,b.ymax);
  render();
};
plan.onpointerup=plan.onpointercancel=plan.onlostpointercapture=e=>{
  if (drag?.id===e.pointerId) drag=null;
};
$('rotate').onclick=()=>{current().angle_rad+=Math.PI/4;render();};
$('remove').onclick=()=>{layout=layout.filter(i=>'g'+i.id!==selected);render();};
$('reset').onclick=resetLayout;
for (const kind of ['chair','table']) $(kind).onclick=()=>{
  const id=Math.max(0,...layout.map(i=>i.id))+1;
  layout.push({kind,id,x_m:((id-1)%7-3)*.65,y_m:.45,angle_rad:0});
  selected='g'+id;
  render();
};
Array.from($('presets').children).forEach((button,n)=>{
  button.onclick=()=>{
    closed=n===3;
    const points=closed?[[0,.8,'table'],[.75,.85]]:[
      [-2,.7],[-1.25,.7,'table'],[-.5,.7],[.5,.7],[1.25,.7,'table'],[2,.7]
    ];
    if (n===1) points.push([-1.25,1.82],[1.25,1.9]);
    if (n===2) points.push([0,2.55]);
    layout=points.map(([x_m,y_m,kind='chair'],i)=>({id:i+1,x_m,y_m,kind,angle_rad:0}));
    selected='g'+layout.length;
    render();
  };
});
init().catch(err=>{
  $('loading').textContent='장면을 열 수 없습니다. scenes.json과 정적 서버를 확인해 주세요. '+err.message;
});
