// 바닥 좌표는 m, 영상 좌표는 0~1. Node 시험에서도 같은 함수를 사용한다.
const Geo = (() => {
  const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  function project(H, [x,y]) {
    const [u,v,w] = H.map(([a,b,c]) => a*x + b*y + c);
    return Math.abs(w) < 1e-10 ? null : [u/w,v/w];
  }
  function distance([x,y], [a,b], [c,d]) {
    const dx = c-a, dy = d-b;
    const t = Math.max(0, Math.min(1, ((x-a)*dx + (y-b)*dy)/(dx*dx + dy*dy || 1)));
    return Math.hypot(x-a-t*dx,y-b-t*dy);
  }
  function measure(p, polygon) {
    let inside = false, meters = Infinity;
    polygon.forEach(([x,y],i) => {
      const [a,b] = polygon[(i+1)%polygon.length];
      meters = Math.min(meters,distance(p,[x,y],[a,b]));
      if ((y>p[1]) !== (b>p[1]) && p[0] < x+(p[1]-y)*(a-x)/(b-y)) inside = !inside;
    });
    return {inside: inside || meters < 1e-8, cm: Math.round(meters*100)};
  }

  // 보행선에 수직이며 가게를 향하는 단위 벡터. 끝점 순서와 무관하다.
  const dot = ([x,y],[a,b]) => x*a+y*b;
  const shift = ([x,y],[a,b],d) => [x+a*d,y+b*d];
  function scenario(g,mode,depth,clear) {
    const z = g.zone, line = z.walk_line_m;
    const [[x,y],[a,b]] = line;
    const direction = {far:[0,1],near:[0,-1],left:[-1,0],right:[1,0]}[z.store_side];
    const normal = [y-b,a-x];
    const n = normal.map(v => v * Math.sign(dot(normal,direction))/Math.hypot(...normal));
    const front = Math.max(...z.polygon_m.map(p => dot(p,n)));
    const factor = depth == null ? (mode === 'tight' || mode === 'walk' ? 0.5 : 1) : depth/z.assumed_depth_m;
    const extra = clear == null ? 0 : clear-z.assumed_walk_clear_m;
    const zone = z.polygon_m.map(p => shift(p,n,(front-dot(p,n))*(1-factor)));
    // 보도가 좁은 장면은 가게 쪽 법선 기준 가장 바깥 변에 보행선을 붙인다.
    const scores = zone.map((p,i)=>dot(p,n)+dot(zone[(i+1)%zone.length],n));
    const edge = mode === 'walk' ? scores.indexOf(Math.min(...scores)) : null;
    const walk = edge == null ? line.map(p => shift(p,n,extra)) : [zone[edge],zone[(edge+1)%zone.length]];
    return {zone,walk,n,edge,depth:z.assumed_depth_m*factor,clear:z.assumed_walk_clear_m+extra};
  }
  // 원본 영상의 상하좌우 두 픽셀 중 가장 큰 바닥 이동량을 사용한다.
  function pixelCm(g,[x,y],q,pixels=2) {
    const dx = pixels/g.frame.w, dy = pixels/g.frame.h;
    return Math.max(...[[x+dx,y],[x-dx,y],[x,y+dy],[x,y-dy]].map(p => {
      const r = project(g.H_img2ground,p);
      return point(r) ? 100*Math.hypot(r[0]-q[0],r[1]-q[1]) : Infinity;
    }));
  }
  function judge(c) {
    let number = 0;
    return c.items.map(it => {
      const p = point(it.foot) ? it.foot : [(it.b[0]+it.b[2])/2,it.b[3]];
      const q = project(c.g.H_img2ground,p);
      if (!point(q) || !measure(p,c.g.ground_poly).inside)
        return {p,v:'excluded',label:'이 카메라의 판정 대상 아님(바닥 범위 밖)'};
      const num = c.idOrder?.get(it.id) ?? ++number;
      const name = `${num}번 ${it.c === 'table' ? '테이블' : '의자'}`;
      const {inside,cm} = measure(q,c.zone);
      const walkDistance = dot(q,c.n)-dot(c.walk[0],c.n);
      const block = c.edge != null ? !inside : walkDistance < -1e-8;
      const error = pixelCm(c.g,p,q);
      const limit = Math.max(5,error)+1e-8;
      const near = c.zone.some((a,i)=>100*distance(q,a,c.zone[(i+1)%c.zone.length]) <= limit)
        || (c.edge == null && Math.abs(walkDistance)*100 <= limit);
      const length = '약 '+cm+'cm (±'+Math.ceil(error)+'cm)';
      if (near) return {p,q,num,name,v:'unknown',label:name+' — 판정 불가(경계 근처) · 허가선까지 '+length};
      const v = c.e.cam.closed || c.e.cam.mode === 'zero' ? 'late' : block ? 'block' : inside ? 'ok' : 'out';
      if (v === 'block' && c.edge != null) return {p,q,num,name,v,label:name+' — 보행로 침범 '+length};
      const suffix = v === 'late' ? ' · 마감 후 남음' : block ? ' · 보행로 침범' : '';
      return {p,q,num,name,v,label:`${name} — 허가선 ${inside?'안':'밖'} ${length}${suffix}`};
    });
  }

  async function read(path) {
    try {
      const r = await fetch(path,{signal:AbortSignal.timeout(4500)});
      if (r.ok) return await r.json();
    } catch { /* 선택 파일이 없거나 정적 서버가 HTML을 돌려주는 경우 */ }
    return null;
  }
  async function load(e,legacy) {
    const {v,mode} = e.cam;
    const [g,det] = await Promise.all(['geo','det'].map(ext => read('media/'+v+'.'+ext+'.json')));
    const tracked = isTracked({g}) && det?.frames?.length > 1;
    const m = det?.frames?.length && (tracked || Array.isArray(det.registered)) && det.fps > 0 ? det : await legacy(v);
    if (det && m === det && ['usable','good'].includes(g?.quality)) {
      // 기존 화면의 프레임 관측 비율을 유지한다. 화면 가로 위치 대신 ground_poly로 대상을 가린다.
      const items = tracked ? m.frames[0].filter(o=>o.c!=='person') :
        m.registered.filter(o => o.c !== 'person' && o.hits.length >= Math.ceil(m.frames.length/4));
      const c = {e,m,g,items,...scenario(g,mode)};
      if (isAlley(c)) initZones(c);
      return c;
    }
    return {e,m};
  }
  const $ = s => document.querySelector(s);
  const virtual = c => c.g.scale?.method === 'virtual-3d';
  const isTracked = c => ['virtual-3d','alley-pole-cctv'].includes(c.g?.scale?.method);
  const isAlley = c => Array.isArray(c.g?.zones) && c.g.zones.length > 1;
  const focused = c => isAlley(c) ? c.zones.find(z=>z.id===c.focusStore) : c;
  const owner = () => document.body.dataset?.role === 'owner';
  function initZones(c) {
    c.zones = c.g.zones.map(z=>({
      ...z, ...scenario({zone:z},c.e.cam.mode), edited:false, results:[], idOrder:new Map()
    }));
  }
  function assign(c,item) {
    const p = point(item.foot) ? item.foot : [(item.b[0]+item.b[2])/2,item.b[3]];
    const q = project(c.g.H_img2ground,p);
    if (!point(q) || !measure(p,c.g.ground_poly).inside) return null;
    return c.zones.find(({assign_bounds_m:[l,b,r,t]})=>q[0]>=l && q[0]<=r && q[1]>=b && q[1]<=t);
  }
  function judgeAlley(c) {
    for (const z of c.zones) z.items=[];
    c.excluded=[];
    for (const item of c.items) {
      const z=assign(c,item);
      if (!z) { c.excluded.push({item,v:'excluded'}); continue; }
      z.items.push(item);
    }
    for (const z of c.zones) {
      // 같은 추적 ID의 번호는 유지하고 컷이 바뀌어 사라진 번호는 재사용한다.
      const ids=new Set(z.items.map(o=>o.id));
      const used=new Set();
      for (const [id,num] of z.idOrder) {
        if (!ids.has(id) || num>ids.size) z.idOrder.delete(id);
        else used.add(num);
      }
      let next=1;
      for (const id of ids) if (!z.idOrder.has(id)) {
        while (used.has(next)) next++;
        z.idOrder.set(id,next++);
      }
      z.items.sort((a,b)=>z.idOrder.get(a.id)-z.idOrder.get(b.id));
      const results=judge({...z,g:c.g,e:c.e});
      z.results=results.map((o,i)=>({...o,item:z.items[i],store:z.id}));
      z.status=['block','out','late','unknown','ok'].find(v=>results.some(o=>o.v===v)) || 'excluded';
    }
    c.results=focused(c)?.results ?? c.zones.flatMap(z=>z.results.map(o=>({...o,label:'['+z.short+'] '+o.label})));
  }
  function selectStore(c,id) {
    if (active!==c || held || (owner() && id!=='B')) return;
    c.focusStore=id;
    update(c);
    paint(c,$('#bev'));
    paint(c,$('#ov'),c.frame);
  }
  function mountTabs(c) {
    const tabs=$('#geoTabs');
    tabs.replaceChildren();
    tabs.hidden=!isAlley(c);
    if (tabs.hidden) return;
    if (!c.zones) initZones(c);
    const has=id=>c.zones.some(z=>z.id===id);
    c.focusStore=owner()?'B':has(c.e.s)?c.e.s:has(c.g.default_store)?c.g.default_store:'ALL';
    const ordered=['B','D','F','G'].map(id=>c.zones.find(z=>z.id===id)).filter(Boolean);
    const choices=owner()?ordered.filter(z=>z.id==='B'):
      [{id:'ALL',short:'골목 전체 ('+c.zones.length+'곳)'},...ordered];
    c.tabs=choices.map(z=>{
      const button=document.createElement('button');
      button.type='button';
      button.setAttribute('role','tab');
      const dot=document.createElement('span');
      dot.className='gdot';
      if (z.id!=='ALL') button.append(dot);
      button.append(z.short);
      button.onclick=()=>selectStore(c,z.id);
      tabs.append(button);
      return {z,button,dot};
    });
  }
  function updateTabs(c) {
    const states={ok:'정상',out:'이탈',block:'침범',late:'마감 후 잔류',unknown:'경계',excluded:'판정 대상 없음'};
    for (const {z,button,dot} of c.tabs) {
      button.setAttribute('aria-selected',String(c.focusStore===z.id));
      if (z.id==='ALL') continue;
      dot.style.backgroundColor=colors[z.status];
      button.setAttribute('aria-label',z.short+' '+states[z.status]);
    }
  }
  const colors = {ok:'#3ddc84',out:'#ff6468',late:'#ff6468',block:'#ffb648',unknown:'#c4d0e3',excluded:'#929eb0'};
  let active, held;
  function layout(c,canvas) {
    const {width:w,height:h} = canvas.getBoundingClientRect();
    if (canvas.id === 'ov') return {
      w,h,to:p => {
        const q = project(c.g.H_ground2img,p);
        return q && [q[0]*w,q[1]*h];
      }, from:([x,y]) => project(c.g.H_img2ground,[x/w,y/h])
    };
    const [l,b,r,t] = c.extent;
    const scale = Math.min((w-36)/(r-l),(h-32)/(t-b));
    const ox = (w-(l+r)*scale)/2, oy = (h+(b+t)*scale)/2;
    return {w,h,scale,to:([x,y])=>[ox+x*scale,oy-y*scale],from:([x,y])=>[(x-ox)/scale,(oy-y)/scale]};
  }
  function paint(c,canvas,frame) {
    const {w,h,to,scale} = layout(c,canvas);
    if (!w || !h) return;
    const d = devicePixelRatio || 1, ctx = canvas.getContext('2d');
    canvas.width = Math.round(w*d);
    canvas.height = Math.round(h*d);
    ctx.scale(d,d);
    ctx.lineJoin = 'round';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    function path(pts,color,width,fill) {
      const xy = pts.map(to);
      if (!xy.every(point)) return;
      ctx.beginPath();
      xy.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    function circle([x,y],color,r) {
      ctx.beginPath(); ctx.arc(x,y,r,0,2*Math.PI);
      ctx.fillStyle = color; ctx.fill();
      ctx.strokeStyle = '#07101d'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    const handles=[];
    function alleyLayers() {
      const road=c.g.corridor_m;
      const {left_line_x:a,right_line_x:b,y_min:y0,y_max:y1}=road;
      const all=c.focusStore==='ALL';
      if (scale) {
        path([[a,y0],[b,y0],[b,y1],[a,y1]],'#273448',1,'#202d41');
        for (const x of [road.left_wall_x,road.right_wall_x]) path([[x,y0],[x,y1]],'#62758a',5);
        // 허가 구역의 외곽선과 노란 실선이 같은 자리에 놓여도 두 색을 구분한다.
        for (const x of [a,b]) path([[x,y0],[x,y1]],'#f4c85e',5);
        ctx.font='bold 11px sans-serif';
        ctx.fillStyle='#ffde91';
        ctx.fillText('중앙 보행로',w/2,12);
      }
      for (const z of c.zones) {
        const focus=z.id===c.focusStore, muted=!focus && !all;
        if (owner() && muted) continue;
        const alert=all && ['out','late','block'].includes(z.status);
        const stroke=scale && alert?colors[z.status]:colors.ok;
        ctx.save();
        ctx.globalAlpha=muted ? .3 : 1;
        path(z.zone,stroke,focus?3:2,stroke+(muted?'10':'26'));
        if (focus) {
          ctx.setLineDash([7,5]);
          path(z.walk,colors.out,2);
          ctx.setLineDash([]);
          for (const p of z.zone.map(to).filter(point)) {
            handles.push(p);
            circle(p,colors.ok,scale?5:7);
          }
        }
        ctx.restore();
        const left=z.store_side==='left';
        const wall=left?road.left_wall_x:road.right_wall_x;
        const [,low,,high]=z.assign_bounds_m;
        const anchor=to([wall,(low+high)/2]);
        if (!anchor) continue;
        const width=scale?62:72;
        const x=Math.max(width/2+2,Math.min(w-width/2-2,anchor[0]+(left?-1:1)*(width/2+6)));
        const y=Math.max(14,Math.min(h-14,anchor[1]));
        ctx.save();
        ctx.globalAlpha=muted ? .65 : 1;
        ctx.fillStyle=focus?'#174337':'#0c1728da';
        ctx.beginPath();ctx.roundRect(x-width/2,y-10,width,20,9);ctx.fill();
        if (scale) circle([x-width/2+7,y],colors[z.status],4);
        ctx.fillStyle='#eff7ff';
        ctx.fillText(z.short,x+(scale?5:0),y+4,width-(scale?17:8));
        ctx.restore();
      }
      ctx.font='bold 12px sans-serif';
    }
    function singleLayers() {
      const [l,b,r,t] = c.extent;
      ctx.save();
      if (!scale) {
        ctx.beginPath();
        c.g.ground_poly.forEach(([x,y],i) => i ? ctx.lineTo(x*w,y*h) : ctx.moveTo(x*w,y*h));
        ctx.clip();
      }
      const grid = '#c7dafa35';
      for (let x=Math.ceil(l*2)/2;x<=r;x+=.5) path([[x,b],[x,t]],grid,1);
      for (let y=Math.ceil(b*2)/2;y<=t;y+=.5) path([[l,y],[r,y]],grid,1);
      ctx.restore();
      if (scale) {
        const step = Math.max(1,Math.ceil(38/scale));
        ctx.fillStyle = '#a4b4cb';
        for (let x=Math.ceil(l/step)*step;x<=r;x+=step) ctx.fillText(x+'m',to([x,b])[0],to([x,b])[1]+14);
      } else {
        ctx.strokeStyle = '#ffffff55';
        for (const o of c.m.frames[frame] || []) if (o.c !== 'person') {
          const [x,y,a,f] = o.b;
          ctx.strokeRect(x*w,y*h,(a-x)*w,(f-y)*h);
        }
      }
      path(c.zone,colors.ok,3,'#3ddc8426');
      if (scale && virtual(c)) {
        path([[-2.8,0],[2.8,0]],'#acc4d9cc',6);
        const [x,y] = to([0,0]);
        ctx.fillStyle = '#bfcee1';
        ctx.fillText('가게 전면',x,y-8);
      }
      ctx.setLineDash([9,6]);
      if (scale || !c.walkOutside) path(c.walk,colors.out,3);
      ctx.setLineDash([]);
      c.zone.map(to).filter(point).forEach(p => circle(p,colors.ok,7));
    }
    if (isAlley(c)) alleyLayers();
    else singleLayers();
    const labels = [];
    const badges = [];
    c.results.forEach(({p,q,v,item,num},i) => {
      const color = colors[v];
      if (scale && !q) return;
      const [x,y] = scale ? to(q) : [p[0]*w,p[1]*h];
      if (isAlley(c) && c.focusStore==='ALL' && v==='ok') {
        circle([x,y],color,4);
        return;
      }
      if (!scale) {
        const [a,b,r,t] = (item || c.items[i]).b;
        ctx.strokeStyle = color; ctx.lineWidth = q ? 2 : 1;
        ctx.strokeRect(a*w,b*h,(r-a)*w,(t-b)*h);
      }
      if (!q) return;
      // 실제 접지점은 그대로 두고, 번호가 겹치면 가까운 빈 자리로 옮긴다.
      let target = [x,y];
      for (let k=0;k<48;k++) {
        const angle = k*Math.PI/4, radius = Math.ceil(k/8)*21;
        const a = x+Math.sin(angle)*radius, b = y-Math.cos(angle)*radius;
        if (a<10 || b<10 || a>w-10 || b>h-10) continue;
        if (handles.some(([u,v])=>Math.hypot(a-u,b-v)<(scale?14:16))) continue;
        if (labels.every(([u,v])=>Math.hypot(a-u,b-v)>19)) { target=[a,b]; break; }
      }
      labels.push(target);
      badges.push({v,num});
      if (target[0]!==x || target[1]!==y) {
        ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(...target);
        ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.stroke();
        circle([x,y],color,3);
      }
    });
    badges.forEach(({v,num},i) => {
      const pos = labels[i];
      circle(pos,colors[v],9);
      ctx.fillStyle = '#06101e'; ctx.fillText(String(num),pos[0],pos[1]+4);
    });
  }
  function update(c) {
    const alley=isAlley(c), z=focused(c);
    if (alley) {
      judgeAlley(c);
      updateTabs(c);
    } else c.results = judge(c);
    const ends = (z?.walk || []).map(p => project(c.g.H_ground2img,p));
    c.walkOutside = !!z && (!ends.every(point) || [0,1].some(i => ends.every(p=>p[i]<0) || ends.every(p=>p[i]>1)));
    $('#walkOutside').textContent = c.walkOutside ? '보행 확보선은 화면 밖(평면도 참고)' : '';
    const reference = c.g.video === 'streetside' ? '성인 키' : '출입구 높이';
    $('#geoBasis').textContent = alley ?
      '전봇대 고정 CCTV 골목 시뮬레이션 (합성 이미지 · 양측 노란 경계선 호모그래피) · 기물 인식: YOLOv8l-worldv2 실추론 · 인물 프라이버시 제외' : virtual(c) ?
      '가상 3D 골목 전봇대 카메라 실측 변환(오차 < 0.01cm) · 구역 폭 1.5m와 보행선 2.32m는 시연용 가정 · 기물 인식: YOLOv8l-worldv2 실추론' :
      '길이는 '+reference+' 가정으로 맞춘 추정값 · 구역 폭 '+c.g.zone.assumed_depth_m+
      'm와 보행 폭 '+c.g.zone.assumed_walk_clear_m+'m는 시연용 가정 · 가게 전면 두 점은 설치 때 한 번 지정';
    const [l,b,r,t] = c.g.bev_extent_m;
    const all = alley ? c.zones.flatMap(s=>[...s.zone,...s.walk]) : [...c.zone,...c.walk];
    if (!isTracked(c)) all.push(...c.results.map(o=>o.q).filter(point));
    const xs = all.map(p=>p[0]), ys = all.map(p=>p[1]);
    if (!held) c.extent = [Math.min(l,...xs),Math.min(b,...ys),Math.max(r,...xs),Math.max(t,...ys)];
    function summary(results) {
      const count = v => results.filter(o=>o.v===v).length;
      const bad = count('out')+count('block')+count('late');
      return [
        count('out') && '허가선 밖 '+count('out')+'개',
        count('late') && '마감 후 '+count('late')+'개 남음',
        count('block') && '보행로 침범 '+count('block')+'개',
        !bad && count('ok') && '구역 안 '+count('ok')+'개'+(count('unknown')?'':' · 정상'),
        count('unknown') && '경계 근처 '+count('unknown')+'개'+(bad?'(판정 불가)':'')
      ].filter(Boolean).join(' · ') || '판정 대상 없음';
    }
    const bad = c.results.filter(o => ['out','block','late'].includes(o.v));
    const verdict = $('#verdict');
    const neutral=c.results.some(o=>o.v==='unknown') || !c.results.some(o=>o.v==='ok');
    verdict.className = 'verdict' + (bad.length ? ' bad' : neutral ? ' neutral' : '');
    const heading=alley && z?'['+z.short+'] ':'';
    let listed = c.results.filter(o=>o.q);
    if (!z) {
      const issues=c.zones.filter(s=>s.status!=='ok');
      const normal=c.zones.length-issues.length;
      const lines=issues.map(s=>s.short+' '+summary(s.results));
      if (normal) lines.push(issues.length?'나머지 '+normal+'곳 정상':normal+'곳 모두 정상');
      verdict.textContent=lines.join(' · ');
      listed=listed.filter(o=>o.v!=='ok');
      if (!listed.length) listed=c.zones.map(s=>({v:s.status,label:'['+s.short+'] '+summary(s.results)}));
    } else verdict.textContent=heading+summary(c.results);
    const excluded = c.results.find(o=>!o.q);
    if (excluded) listed.push(excluded);
    $('#items').replaceChildren(...listed.map(o => {
      const li = document.createElement('li');
      li.style.color = colors[o.v]; li.textContent = o.label;
      return li;
    }));
    $('#phoneMsg').textContent = bad.length ? '🔔 나이트로그'+(heading?' '+heading.trim():'')+'\n'+bad.map(o => o.label).join('\n')+'\n기물을 안으로 옮겨 주세요.' : verdict.textContent;
    const u = c.g.scale?.uncertainty_pct;
    const pixels = c.results.filter(o=>o.q).map(o=>pixelCm(c.g,o.p,o.q,1)).sort((a,b)=>a-b);
    const mid = Math.floor(pixels.length/2);
    const median = pixels.length%2 ? pixels[mid] : (pixels[mid-1]+pixels[mid])/2;
    $('#geoPrecision').textContent = Number.isFinite(median) ? '이 영상에서는 화면 1픽셀이 바닥 약 '+Math.round(median)+'cm' : '판정 대상이 없어 픽셀당 거리 미산정';
    $('#geoHelp').textContent=!z?'개별 가게 탭을 누르면 허가 깊이·꼭짓점을 조정할 수 있어요':
      alley?'초록 꼭짓점을 끌어 구역을 조정하세요.':'초록 꼭짓점을 끌어 보세요. 한 칸은 0.5m입니다.';
    $('#geoEdit').hidden=!z;
    const uncertainty=Number.isFinite(u)?' · 축척 약 ±'+u+'%':'';
    if (z) {
      const prefix = z.edited ? '꼭짓점 직접 조정 · 기준 깊이 ' :
        z.edge != null ? '이 가게는 보도가 좁아 협약 깊이 ' : '이 가게 협약 깊이 ';
      $('#geoNote').textContent = heading+prefix+Number(z.depth.toFixed(2))+'m'+
        (z.edge != null ? ', 그 밖은 바로 보행로' : alley?' · 보행 폭 '+Number(z.clear.toFixed(2))+'m':'')+' (시연 설정)'+
        (virtual(c)?' · 가상 3D 실측 축척':uncertainty);
      $('#geoClearLabel').hidden = z.edge != null;
      if (document.activeElement !== $('#geoDepth')) $('#geoDepth').value = z.edited ? '' : Number(z.depth.toFixed(2));
      if (document.activeElement !== $('#geoClear')) $('#geoClear').value = Number(z.clear.toFixed(2));
    } else $('#geoNote').textContent='골목 전체'+uncertainty;
    c.dirty = true;
  }
  function setFrame(c,frame) {
    if (c.m.frames.length > 1) {
      // 전체 재생 순서로 번호를 한 번 배정해 중간 탐색·가림·재등장에도 유지한다.
      if (!c.idOrder) {
        c.idOrder = new Map();
        for (const items of c.m.frames) for (const o of items) {
          if (o.c !== 'person' && !c.idOrder.has(o.id)) c.idOrder.set(o.id,c.idOrder.size+1);
        }
      }
      c.items = c.m.frames[frame].filter(o=>o.c!=='person')
        .sort((a,b)=>c.idOrder.get(a.id)-c.idOrder.get(b.id));
    }
    $('#geoSeek').value = frame;
    $('#geoTime').textContent = (frame/c.m.fps).toFixed(2)+'초';
    update(c);
  }
  function draw(c,video,canvas) {
    const frame = Math.min(c.m.frames.length-1,Math.floor(video.currentTime*c.m.fps));
    if (isTracked(c) && c.frame !== frame) setFrame(c,frame);
    const size = [canvas.clientWidth,canvas.clientHeight,devicePixelRatio,$('#bev').clientWidth].join('/');
    if (c.dirty || size !== c.size) paint(c,$('#bev'));
    if (c.dirty || size !== c.size || c.frame !== frame) paint(c,canvas,frame);
    Object.assign(c,{frame,size,dirty:false});
  }
  function bind(canvas) {
    const pos = ev => {
      const r = canvas.getBoundingClientRect();
      return [ev.clientX-r.left,ev.clientY-r.top];
    };
    let tap;
    canvas.addEventListener('pointerdown',ev => {
      tap=null;
      if (!active) return;
      ev.stopImmediatePropagation();
      const p = pos(ev), {to,from} = layout(active,canvas);
      const z=focused(active);
      const distances = (z?.zone || []).map(to).map(q => q ? distance(p,q,q) : Infinity);
      const best = Math.min(...distances);
      if (best > (isAlley(active)?14:22)) {
        if (isAlley(active) && !owner()) {
          const q=from(p);
          const store=q && active.zones.find(s=>measure(q,s.zone).inside);
          if (store && store!==z) tap={c:active,p,id:ev.pointerId,store};
        }
        return;
      }
      held = {id:ev.pointerId,index:distances.indexOf(best),z};
      canvas.setPointerCapture(ev.pointerId);
      ev.preventDefault();
    },true);
    canvas.addEventListener('pointerup',ev=>{
      if (tap && tap.id===ev.pointerId && distance(pos(ev),tap.p,tap.p)<6) selectStore(tap.c,tap.store.id);
      tap=null;
    });
    canvas.addEventListener('pointermove',ev => {
      if (!active || ev.pointerId !== held?.id) return;
      const q = layout(active,canvas).from(pos(ev));
      const [l,b,r,t] = active.extent;
      if (!point(q) || q[0]<l || q[0]>r || q[1]<b || q[1]>t) return;
      const z=held.z;
      const zone = z.zone.slice();
      zone[held.index] = q;
      // 꼭짓점이 반대편 변을 넘어 뒤집히는 것을 막는다.
      const turns = zone.map(([x,y],i) => {
        const [a,b] = zone[(i+1)%zone.length], [f,g] = zone[(i+2)%zone.length];
        return (a-x)*(g-y)-(b-y)*(f-x);
      });
      if (turns.some(v => v*turns[0]<=0)) return;
      z.zone = zone;
      if (z.edge != null) z.walk = [zone[z.edge],zone[(z.edge+1)%zone.length]];
      z.edited = true;
      update(active);
    });
    canvas.addEventListener('lostpointercapture',()=> { held = null; });
  }
  function mount(c) {
    if (!$('#geoPanel')) {
      $('.stage').insertAdjacentHTML('afterbegin','<div id="geoTabs" role="tablist" aria-label="골목 점포 선택" hidden></div>');
      $('.stage').insertAdjacentHTML('beforeend',`
        <div id="geoPlayback" hidden>
          <button type="button" id="geoPlay">재생</button>
          <input id="geoSeek" type="range" min="0" step="1" value="0" aria-label="시뮬레이션 프레임">
          <output id="geoTime" for="geoSeek">0.00초</output>
        </div>
        <section id="geoPanel">
          <canvas id="bev" aria-label="가게 앞 평면도"></canvas>
          <div><b id="geoTitle">가게 앞 · 위에서 본 모습</b>
            <p><span>초록 실선</span> 허가 구역 · <em>빨간 점선</em> 보행 확보선</p>
            <div id="geoHelp"></div>
            <div id="geoPrecision"></div>
            <div>거리의 ± 값은 원본 영상 2픽셀의 바닥 이동량입니다.</div>
            <div id="walkOutside"></div>
            <p id="geoNote"></p>
            <div id="geoEdit">
            <label>허가 깊이 <input id="geoDepth" type="number" min="0.1" max="10" step="any">m</label>
            <label id="geoClearLabel">보행 폭 <input id="geoClear" type="number" min="0.1" max="10" step="any">m</label>
            <button type="button" id="geoReset">처음 구역으로</button>
            </div>
          </div>
          <div id="geoBasis"></div>
        </section>`);
      bind($('#ov')); bind($('#bev'));
      const video = $('#vid');
      const showPlay = () => { $('#geoPlay').textContent = video.paused ? '재생' : '일시정지'; };
      video.addEventListener('play',showPlay);
      video.addEventListener('pause',showPlay);
      video.addEventListener('seeked',() => { if (active && isTracked(active)) draw(active,video,$('#ov')); });
      $('#geoPlay').onclick = () => {
        if (video.paused) video.play().catch(showPlay);
        else video.pause();
      };
      $('#geoSeek').oninput = () => {
        if (!active || !isTracked(active)) return;
        const target = Number($('#geoSeek').value);
        video.pause();
        video.currentTime = target/active.m.fps;
        if (active.frame !== target) { setFrame(active,target); active.frame = target; }
        paint(active,$('#bev')); paint(active,$('#ov'),target);
      };
      $('#vid').addEventListener('loadedmetadata',() => {
        const video = $('#vid');
        $('#cam').classList.toggle('portraitVideo',video.videoHeight>video.videoWidth);
        if (!active) $('#ov').width = 0;
      });
      for (const field of [$('#geoDepth'),$('#geoClear')]) field.onchange = () => {
        const z=active && focused(active);
        if (!z) return;
        const source=isAlley(active)?{zone:z}:active.g;
        const value = field.valueAsNumber;
        if (Number.isFinite(value) && field.validity.valid) {
          if (field.id === 'geoDepth') {
            Object.assign(z,scenario(source,active.e.cam.mode,value,z.clear),{edited:false});
          } else {
            const {walk,clear} = scenario(source,active.e.cam.mode,z.depth,value);
            Object.assign(z,{walk,clear});
          }
        }
        update(active);
      };
      $('#geoReset').onclick = () => {
        const z=active && focused(active);
        if (!z) return;
        Object.assign(z,scenario(isAlley(active)?{zone:z}:active.g,active.e.cam.mode),{edited:false});
        update(active);
      };
    }
    held = null;
    active = c.g ? c : null;
    $('#cam').classList.toggle('metric',!!active);
    $('#cam').classList.toggle('alley',isAlley(c));
    $('#geoTitle').textContent=isAlley(c)?'골목 · 위에서 본 모습':'가게 앞 · 위에서 본 모습';
    mountTabs(c);
    $('#geoPlayback').hidden = !active || !isTracked(c);
    if (active && isTracked(c)) {
      $('#geoSeek').max = c.m.frames.length-1;
      $('#geoPlay').textContent = $('#vid').paused ? '재생' : '일시정지';
      c.frame = 0;
      setFrame(c,0);
    } else if (active) update(c);
  }
  const streets = {OC3CL200118:'남부순환로257가길', V02Q1940194:'동작대로13길'};
  function el(tag,text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  // drawCity가 매시간 내용을 교체하므로 기존 노드를 다시 연결한다.
  const sections = {};
  let expanded = false;
  function sources() {
    const details = $('#city details.src');
    if (!details) return;
    if (sections.summary) details.before(sections.summary);
    for (const node of [sections.noise,sections.sales,sections.trains]) if (node) details.append(node);
    if (!details.ontoggle) {
      details.open = expanded;
      details.ontoggle = () => { if (details.isConnected) expanded = details.open; };
    }
  }
  // 파일을 기다리는 사이 구청으로 전환했다면 판정 창을 열지 않는다.
  const canOpen = () => !document.body.classList.contains('anon');
  async function noise(map) {
    const sensors = d => d?.sensors?.filter(s => Number.isFinite(s.noise_avg)) || [];
    let data = await read('/api/sdot');
    const live = data?.live === true && sensors(data).length > 0;
    if (!live) data = await read('data/sdot_snapshot.json');
    const rows = sensors(data);
    if (!rows.length) return;
    const panel = el('section','');
    panel.className = 'localData';
    const values = rows.map(s=>s.noise_avg);
    const range = [...new Set([Math.min(...values),Math.max(...values)])].join('~');
    sections.summary = el('div','골목 배경 소음(개별 업소 측정 아님) · '+range+' dB');
    sections.summary.className = 'noiseSummary';
    panel.append(el('b','S-DoT 골목 배경 소음'));
    for (const s of rows) {
      const name = streets[s.serial] || s.dong || s.serial;
      const label = name+' · '+s.noise_avg+' dB';
      const row = el('button',label);
      row.title = s.serial+' · '+(s.time || data.time);
      if (map && Number.isFinite(s.lat) && Number.isFinite(s.lon)) {
        const marker = L.circleMarker([s.lat,s.lon],{
          radius:7,color:'#fff',weight:2,fillColor:'#00a6a6',fillOpacity:1
        }).addTo(map).bindTooltip(el('span',label+' · '+s.serial));
        row.onclick = () => { map.panTo(marker.getLatLng()); marker.openTooltip(); };
        row.title += ' · 지도에서 보기';
      }
      panel.append(row);
    }
    const times = [...new Set(rows.map(s => s.time || data.time))].join(' / ');
    panel.append(el('small','S-DoT · '+times+' · '+(live?'실시간':'저장본')));
    sections.noise = panel;
    sources();
    return panel;
  }
  function salesRows(industries) {
    const pub = industries.filter(r=>r.code==='CS100009');
    return [pub,industries].map(rows => ['sales_21_24','sales_00_06'].map(k => {
      const values = rows.map(r=>r[k]).filter(Number.isFinite);
      return values.length ? values.reduce((sum,v)=>sum+v,0) : null;
    }));
  }
  async function sales() {
    const data = await read('data/night_sales_snapshot.json');
    if (!data?.industries?.length) return;
    const panel = el('section','');
    panel.className = 'localData';
    const table = el('table','');
    const sums = salesRows(data.industries);
    const rows = [['단위 원','21~24시','00~06시'],['호프-간이주점',...sums[0]],['전체 외식업',...sums[1]]];
    rows.forEach((cells,i) => {
      const tr = el('tr','');
      cells.forEach((v,j) => tr.append(el(i && j ? 'td':'th',v?.toLocaleString('ko-KR') ?? '—')));
      table.append(tr);
    });
    const headline = Number.isFinite(data.night_share_pub)
      ? '호프·간이주점 매출의 '+(data.night_share_pub*100).toFixed(1)+'%가 21~06시('+data.time+' 추정)'
      : '밤 매출('+data.time+' 추정)';
    panel.append(el('b',headline),el('small','사당1동 먹자골목 · 상권 단위'),table,
      el('small','개별 점포나 특정 밤의 실적이 아닙니다. 시간대별 결측은 합계에서 제외했습니다.'));
    sections.sales = panel;
    sources();
    return panel;
  }
  async function trains() {
    const data = await read('data/last_train_snapshot.json');
    if (!data?.trains?.length) return;
    const times = ['내선','외선','상행','하행'].map((dir,i) =>
      data.trains.find(t=>t.dow==='평일' && t.line===(i<2?'2호선':'4호선') && t.dir===dir)?.last);
    if (!times.every(Boolean)) return;
    const [a,b,c,d] = times;
    const line = el('div',`${data.station}역 2호선 막차 ${a}(내선)·${b}(외선), 4호선 ${c}·${d} — 평일 시간표 기준`);
    line.className = 'localData';
    sections.trains = line;
    sources();
    return line;
  }
  return {load,mount,draw,project,distance,measure,scenario,judge,pixelCm,noise,sales,salesRows,trains,sources,canOpen};
})();
if (typeof module !== 'undefined') module.exports = Geo;
