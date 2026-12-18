// 한 화면에는 선택한 가게의 시연 기록과 판정 결과만 넘긴다.
((G) => {
  'use strict';
  const shops = {
    B: {name:'사당포차', pair:['alley_live_v5','alley_pocha_fix'], times:['21:43','21:47','22:15'], noun:'스툴'},
    D: {name:'황금생맥', pair:['alley_hof_block','alley_live_v5'], times:['22:30','22:43','22:58'], noun:'의자'},
    F: {name:'저녁꼬치', pair:['alley_iza_out','alley_iza_fix'], times:['23:22','23:29','23:42'], noun:'의자'},
    G: {name:'한밤포차', pair:['alley_tent_out','alley_tent_fix'], times:['00:52','01:11','01:18'], noun:'의자'}
  };
  const date = '2026-12-18';
  const choose = key => Object.hasOwn(shops,key) ? key : 'B';
  const pad = n => String(n).padStart(2,'0');
  const elapsed = seconds => Math.floor(seconds/60)+':'+pad(Math.floor(seconds%60));
  const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
  function minutes(t) {
    const [h,m]=t.split(':').map(Number);
    return (h<12?h+24:h)*60+m;
  }

  // 영상의 화면 좌우가 아닌 접지점의 미터 좌표로 점포를 구분한다.
  function analyze(id,scene) {
    const {g,m,e}=scene;
    const zone=g?.zones?.find(z=>z.id===id);
    if(!zone || !shops[id]?.pair.includes(e.cam.v)) throw Error('scene');
    const [left,bottom,right,top]=zone.assign_bounds_m;
    const shape=G.scenario({zone},'ok');
    const frames=m.frames.map(frame=>{
      const items=frame.filter(item=>{
        if(item.c==='person') return false;
        const p=item.foot||[(item.b[0]+item.b[2])/2,item.b[3]];
        const q=G.project(g.H_img2ground,p);
        return q && G.measure(p,g.ground_poly).inside &&
          q[0]>=left && q[0]<=right && q[1]>=bottom && q[1]<=top;
      });
      return G.judge({...shape,g,e,items}).filter(o=>o.q).map((o,i)=>{
        const measure=G.measure(o.q,shape.zone);
        return {box:items[i].b, point:o.p, status:o.v, cm:measure.cm,
          outside:!measure.inside && ['out','block'].includes(o.v)};
      });
    });
    const polygon=zone.polygon_m.map(p=>G.project(g.H_ground2img,p));
    // 가게 앞 가장 안쪽의 두 꼭짓점을 이어 도로 쪽 경계를 구한다.
    const line=zone.polygon_m.slice().sort((a,b)=>Math.abs(a[0])-Math.abs(b[0]))
      .slice(0,2).map(p=>G.project(g.H_ground2img,p)).sort((a,b)=>a[1]-b[1]);
    const peak=frames.flat().filter(o=>o.outside).sort((a,b)=>b.cm-a.cm)[0];
    const keyFrame=frames.findLastIndex(frame=>frame.some(o=>o.outside));
    return {id,frames,line,polygon,peak,keyFrame,fps:m.fps,ratio:g.frame.w/g.frame.h,
      left:zone.store_side==='left',far:bottom>0};
  }

  // 프레임마다 흔들리지 않게 한 영상의 모든 판정 대상을 기준으로 고정한다.
  function cropRect(view,aspect) {
    const {line,polygon,frames,left,far,ratio}=view;
    const ys=polygon.map(p=>p[1]);
    const boxes=frames.flat().filter(o=>o.outside).map(o=>o.box);
    const front=(line[0][0]+line[1][0])/2;
    const x0=Math.min(front,...boxes.map(b=>b[0]));
    const x1=Math.max(front,...boxes.map(b=>b[2]));
    const y0=boxes.length?Math.min(...boxes.map(b=>b[1])):Math.min(...ys);
    const y1=boxes.length?Math.max(...boxes.map(b=>b[3])):Math.max(...ys);
    const width=Math.max(...polygon.map(([x,y])=>{
      const edge=line.find(p=>Math.abs(p[1]-y)<1e-6);
      return Math.abs(x-(edge?.[0]??front));
    }));
    const height=Math.max(.25, (y1-y0)*2.15, width*ratio*.82, (x1-x0+.055)*ratio/aspect);
    const h=Math.min(height,.45,ratio/aspect*.48),w=h*aspect/ratio;
    const x=clamp(left?x1-.76*w:x0-.24*w, left?0:.5, left ? .5-w : 1-w);
    const floor=far?Math.max(...ys):1;
    const y=clamp((y0+y1)/2-h*.48,0,floor-h);
    return {x,y,w,h};
  }

  // 정리 영상에서 바깥 기물이 관찰된 뒤 안쪽 기물이 두 프레임 연속 확인되면 완료한다.
  // 재생/탐색은 기록을 변경하지 않는다.
  function cleared(frames) {
    let seen=false,inside=0;
    for(const frame of frames) {
      if(frame.some(o=>o.outside)) { seen=true;inside=0;continue; }
      inside=seen && frame.some(o=>o.status==='ok') ? inside+1 : 0;
      if(inside>=2) return true;
    }
    return false;
  }
  function timeline(id,out,fix) {
    if(id!==out.id || id!==fix.id || !out.peak) throw Error('store');
    const shop=shops[id], [before,after,now]=shop.times;
    const frame=out.frames[out.keyFrame];
    const walkway=frame.filter(o=>o.outside&&o.status==='block').length;
    const title=walkway?`의자 ${walkway}개가 보행로 쪽으로 조금 밀렸어요`:
      `${shop.noun} ${frame.filter(o=>o.outside).length}개가 선 밖으로 살짝 나왔어요`;
    const alert=t=>({store:id,t,title,cm:out.peak.cm,kind:'open'});
    const settled=cleared(fix.frames);
    // 피드 시연에서 같은 영상 쌍을 앞선 기록과 직전 기록에 재사용한다.
    const past=[['21:10','21:12'],[before,after]].map(([start,end])=>settled?
      {...alert(start),kind:'done',end,duration:minutes(end)-minutes(start)}:alert(start));
    // 시연(폰 속 앱·진행 바)에서는 21:43→21:47 이야기만 보이게 이후(22:15) 알림을 숨긴다.
    const demo=typeof location!=='undefined' && /[?&](embed|demo)=1/.test(location.search);
    return (demo?past:[...past,alert(now)]).reverse();
  }
  const selectEvents=(events,id,filter='all')=>events.filter(e=>e.store===id && (filter==='all'||filter===e.kind));
  function records(id,events) {
    const ev=[{t:'21:00',k:'시작',m:'오늘 밤 기록을 시작했어요'}];
    let outMin=0;
    for(const e of selectEvents(events,id).reverse()) {
      ev.push({t:e.t,k:'선 밖 알림',m:e.title});
      if(e.kind==='done') {
        ev.push({t:e.end,k:'정리 완료',m:`${e.duration}분 만에 선 안으로 들어왔어요.`});
        outMin+=e.duration;
      }
    }
    return {store:shops[id].name,date,ev,closed:'—',outMin,gapMin:0,rate:'—'};
  }
  async function digest(data) {
    const bytes=new TextEncoder().encode(JSON.stringify(data));
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  }
  function reportURL(data,hash,pop,city) {
    const buf=new TextEncoder().encode(JSON.stringify({...data,hash,pop,city}));
    return 'report.html#'+encodeURIComponent(btoa(String.fromCharCode(...buf)));
  }
  if(typeof module!=='undefined') {
    module.exports={shops,choose,analyze,cropRect,cleared,timeline,selectEvents,records,digest,reportURL};
    return;
  }

  const $=selector=>document.querySelector(selector);
  const id=choose(new URLSearchParams(location.search).get('store'));
  const shop=shops[id];
  const player=$('#viewer').content.firstElementChild;
  const screen=player.querySelector('canvas'), slider=player.querySelector('input');
  const play=player.querySelector('.play'), expand=player.querySelector('.expand');
  const zoom=$('#zoom'), menu=$('#shops');
  let page='feed',filter='all',events=[],selection=0,active=null,clips=[];
  const media=[];
  const nextIcon='<svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg>';
  const openEvents=()=>selectEvents(events,id,'open');
  const doneEvents=()=>selectEvents(events,id,'done');

  $('#store span').textContent=shop.name;
  document.title=shop.name+' · 나이트로그';
  $('#store').onclick=()=>{
    menu.innerHTML='<div class="zoomhead"><b>가게 선택</b><button>닫기</button></div>';
    menu.querySelector('button').onclick=()=>menu.close();
    for(const [key,s] of Object.entries(shops)) {
      const b=document.createElement('button');
      b.textContent=s.name;
      b.setAttribute('aria-current',String(id===key));
      b.onclick=()=>{
        menu.close();
        if(key!==id) location.assign('owner.html?store='+key);
      };
      menu.append(b);
    }
    menu.showModal();
  };
  menu.onclose=()=>menu.replaceChildren();
  for(const d of [menu,zoom]) d.addEventListener('click',ev=>{
    const r=d.getBoundingClientRect();
    if(ev.target===d && (ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)) d.close();
  });

  // 원본은 숨긴 영상 요소로 디코딩하고 화면에는 확대 영역만 그린다.
  async function loadClip(v) {
    const scene=await G.load({s:id,cam:{v,mode:'ok'}},async()=>null);
    const view=analyze(id,scene);
    const video=document.createElement('video');
    video.hidden=true;
    video.muted=video.defaultMuted=video.loop=video.playsInline=true;
    video.disablePictureInPicture=true;
    video.disableRemotePlayback=true;
    video.preload='auto';
    document.body.append(video);
    const still=document.createElement('canvas');
    // Range 요청을 안 받는 호스트(pages.dev)에서도 탐색되도록 blob으로 받아 재생한다.
    const src=await fetch('media/'+v+'.mp4').then(r=>r.ok?r.blob():Promise.reject(Error('media'))).then(b=>URL.createObjectURL(b)).catch(()=>'media/'+v+'.mp4');
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('timeout')),15000);
      video.onerror=()=>{clearTimeout(timeout);reject(Error('media'));};
      video.onloadedmetadata=()=>{video.currentTime=Math.min(video.duration-.1,Math.ceil(view.frames.length/2)/view.fps);};
      video.onseeked=()=>{
        clearTimeout(timeout);
        video.onseeked=video.onloadedmetadata=video.onerror=null;
        still.width=video.videoWidth;
        still.height=video.videoHeight;
        still.getContext('2d').drawImage(video,0,0);
        resolve();
      };
      video.src=src;
    });
    const asset={view,video,still,at:video.currentTime};
    // 2fps 합성 클립은 앞 절반이 '변화 전' 사진이라 재생하면 장면이 튄다 → 사건 장면(뒤 절반)만 반복한다.
    if(view.fps<=2) {
      video.loop=false;
      const from=Math.min(video.duration-.1,Math.floor(view.frames.length/2)/view.fps);
      video.addEventListener('ended',()=>{video.currentTime=from;video.play().catch(()=>{});});
      const hold=()=>{if(!video.seeking&&video.readyState>=2&&video.currentTime<from-.05) video.currentTime=from;};
      video.addEventListener('timeupdate',hold);video.addEventListener('play',hold);
    }
    for(const event of ['play','pause','seeked','loadeddata','timeupdate']) {
      video.addEventListener(event,()=>{if(active?.asset===asset) draw();});
    }
    return asset;
  }

  function drawCrop(canvas,asset,thumbnail=false) {
    const {view,still,video}=asset;
    const {width:w,height:h}=canvas.getBoundingClientRect();
    if(!w||!h||(!thumbnail && video.readyState<2)) return;
    const scale=Math.min(devicePixelRatio||1,3);
    const cw=Math.round(w*scale),ch=Math.round(h*scale);
    if(canvas.width!==cw||canvas.height!==ch) {canvas.width=cw;canvas.height=ch;}
    const c=canvas.getContext('2d');
    c.setTransform(cw/w,0,0,ch/h,0,0);
    const rect=cropRect(view,w/h);
    const project=([x,y])=>[(x-rect.x)*w/rect.w,(y-rect.y)*h/rect.h];
    const sw=video.videoWidth,sh=video.videoHeight;
    c.drawImage(thumbnail?still:video,rect.x*sw,rect.y*sh,rect.w*sw,rect.h*sh,0,0,w,h);

    const [[ax,ay],[bx,by]]=view.line.map(project);
    const edge=y=>ax+(bx-ax)*(y-ay)/(by-ay);
    c.beginPath();c.moveTo(edge(0),0);c.lineTo(edge(h),h);
    c.strokeStyle='#65f59a';c.lineWidth=thumbnail?1.5:2.5;c.stroke();
    const instant=thumbnail?asset.at:video.currentTime;
    const frame=view.frames[Math.min(view.frames.length-1,Math.floor(instant*view.fps))];
    const used=[];
    for(const o of frame.filter(o=>o.outside).sort((a,b)=>b.cm-a.cm)) {
      const [l,t,r,b]=o.box;
      const [x,y]=project([l,t]),[x2,y2]=project([r,b]);
      const d=thumbnail?1:2;
      c.strokeStyle='#f85b42';c.lineWidth=d;
      c.beginPath();c.roundRect(x,y,x2-x,y2-y,3);c.stroke();
      c.beginPath();
      for(const [u,v,dx,dy] of [[x,y,1,1],[x2,y,-1,1],[x2,y2,-1,-1],[x,y2,1,-1]]) {
        c.moveTo(u+dx*5*d,v);
        c.lineTo(u,v);c.lineTo(u,v+dy*5*d);
      }
      c.strokeStyle='white';c.lineWidth=d*1.2;c.lineJoin='round';c.stroke();
      if(thumbnail) continue;
      const text='선 밖';
      const size=clamp(w*.042,12,19),height=size+9;
      c.font='bold '+size+'px Pretendard, sans-serif';
      const width=c.measureText(text).width+15;
      const center=clamp((x+x2)/2,width/2+3,w-width/2-3);
      let top=Math.max(3,y-height-6);
      while(used.some(p=>Math.abs(center-p.center)<width+3 && Math.abs(top-p.top)<height+3)) top-=height+3;
      if(top<2) top=y2+3;
      used.push({center,top});
      c.fillStyle='#c63729';c.beginPath();c.roundRect(center-width/2,top,width,height,5);c.fill();
      c.fillStyle='white';c.textAlign='center';c.textBaseline='middle';c.fillText(text,center,top+height/2+.5);
    }
  }
  function draw() {
    if(!active||!player.isConnected) return;
    const video=active.asset.video;
    drawCrop(screen,active.asset);
    slider.max=video.duration;
    slider.value=video.currentTime;
    slider.style.setProperty('--progress',(100*video.currentTime/video.duration)+'%');
    player.querySelector('.elapsed').textContent=elapsed(video.currentTime);
    player.querySelector('.duration').textContent=elapsed(video.duration);
    player.querySelector('.stamp').textContent=active.time+':'+pad(Math.floor(video.currentTime));
    if(play.dataset.paused!==String(video.paused)) {
      play.dataset.paused=String(video.paused);
      play.setAttribute('aria-label',video.paused?'재생':'잠시 멈춤');
      play.querySelector('path').setAttribute('d',video.paused?'M6 4v16l13-8Z':'M6 4h4v16H6zM14 4h4v16h-4z');
    }
  }
  let raf;
  function animate() {
    draw();
    if(active && !active.asset.video.paused) raf=requestAnimationFrame(animate);
  }
  function resume() {
    const video=active.asset.video;
    video.play().then(()=>{
      cancelAnimationFrame(raf);
      animate();
    }).catch(draw);
  }
  function showPlayer(host,clip,autoplay=false) {
    if(active) active.asset.video.pause();
    active=clip;
    player.classList.toggle('right',!clip.asset.view.left);
    host.append(player);
    const {video,at}=active.asset;
    if(Math.abs(video.currentTime-at)>.01) video.currentTime=at;
    draw();
    if(autoplay) resume();
  }
  play.onclick=screen.onclick=()=>{
    if(active.asset.video.paused) resume();
    else active.asset.video.pause();
  };
  slider.oninput=()=>{
    const video=active.asset.video;
    video.pause();
    video.currentTime=Math.min(+slider.value,video.duration-.01);
  };
  expand.onclick=()=>{
    if(zoom.open) return zoom.close();
    zoom.querySelector('b').textContent=active.time+' · '+active.label;
    zoom.append(player);zoom.showModal();draw();
  };
  zoom.querySelector('button').onclick=()=>zoom.close();
  zoom.onclose=()=>{
    const host=page==='clips'?$('#clipPlayer'):$('#nowPlayer');
    if(host) host.append(player);
    draw();
  };
  const resize=new ResizeObserver(()=>{
    draw();
    drawThumbs();
  });
  resize.observe($('main'));
  resize.observe(player);
  function drawThumbs() {
    for(const canvas of document.querySelectorAll('canvas[data-thumb]')) {
      const asset=media[+canvas.dataset.thumb];
      if(asset) drawCrop(canvas,asset,true);
    }
  }

  function pair(e) {
    return `<div class="pair">
      <button data-clip="2" data-time="${e.t}"><canvas data-thumb="0"></canvas><span>${e.t} 선 밖 알림</span></button>
      <button data-clip="1" data-time="${e.end}"><canvas data-thumb="1"></canvas><span>${e.end} 정리 완료</span></button>
    </div>`;
  }
  function completed(e) {
    return `<article class="done"><button class="message" data-clip="1" data-time="${e.end}">
      <b>정리 완료</b><time>${e.end}</time></button>
      <p>${e.duration}분 만에 선 안으로 들어왔어요.</p>${pair(e)}</article>`;
  }
  function renderFeed() {
    const pending=openEvents(),done=doneEvents();
    $('#summary [data-filter=open] b').textContent=pending.length;
    $('#summary [data-filter=done] b').textContent=done.length;
    for(const b of document.querySelectorAll('#summary button')) {
      b.setAttribute('aria-pressed',String(filter===b.dataset.filter));
    }
    const rows=[];
    if(filter==='all'||filter==='open') {
      if(pending.length) rows.push('<div class="divider">지금</div>');
      pending.forEach((e,i)=>rows.push(`<article>
        <button class="message" data-clip="0" data-time="${e.t}"><b>${e.title}</b><time>${e.t}</time></button>
        ${i===0?'<div id="nowPlayer"></div>':''}
        <p>안쪽으로 정리되면 자동으로 정상 기록돼요.</p>
      </article>`));
    }
    if(done.length&&(filter==='all'||filter==='done')) {
      rows.push('<div class="divider">조금 전</div>',completed(done[0]));
      if(filter==='done') rows.push(...done.slice(1).map(completed));
    }
    if(filter==='close') {
      rows.push('<div class="divider">마감</div><article><h3>00:00 · 오늘 밤 마감</h3><p>마감 전에 바깥 의자와 탁자를 한 번 살펴봐 주세요.</p></article>');
    }
    rows.push(filter==='all'?'<div class="start">21:00 · 오늘 밤 기록을 시작했어요</div>':
      '<button class="reset" data-filter="all">전체 알림 보기</button>');
    $('#feed').innerHTML=rows.join('');
    if($('#nowPlayer')) showPlayer($('#nowPlayer'),clips[0]);
  }
  function renderClips(index,at,autoplay) {
    selection=index;
    $('#clipList').innerHTML=clips.map((clip,i)=>`
      <button class="clip" data-clip="${i}" aria-current="${i===index}">
        <canvas data-thumb="${clip.asset===media[0]?0:1}"></canvas>
        ${clip.label}<time>${i===index&&at?at:clip.time}</time>${nextIcon}
      </button>`).join('');
    const clip=clips[index];
    showPlayer($('#clipPlayer'),at?{...clip,time:at}:clip,autoplay);
  }
  function renderHistory() {
    const done=doneEvents();
    const parts=done.length?[completed(done[0])]:[];
    for(const e of done.slice(1)) {
      parts.push(`<button class="recent" data-clip="1" data-time="${e.end}"><span>정리 완료 · ${e.duration}분</span><time>${e.end}</time></button>`);
    }
    for(const e of openEvents()) {
      parts.push(`<button class="pending" data-clip="0" data-time="${e.t}"><span>${e.t}　확인 필요</span><strong>선 밖</strong></button>`);
    }
    $('#history').innerHTML=parts.join('');
  }
  async function seal() {
    const data=records(id,events);
    try {
      const hash=await digest(data);
      $('#digest').textContent=hash;
      try {
        localStorage.setItem('nightlog:'+id+':'+date,JSON.stringify({data,hash}));
        $('#sealLabel').textContent='SHA-256 · 내 폰 사본 보관';
      } catch { $('#sealLabel').textContent='SHA-256 · 이 화면에서 확인'; }
      const json=async path=>{
        try {return await (await fetch('data/'+path+'.json')).json();} catch {return null;}
      };
      const [pop,city]=await Promise.all([json('sadang_pop'),json('citydata_snapshot')]);
      const hour=shop.times[0].slice(0,2);
      const c=city?.fcst?.find(row=>row.t.slice(11,13)===hour)||city;
      $('#report').href=reportURL(data,hash,pop?.[21]?.fri_sat??'—',
        c?`${c.level} ${c.min}~${c.max}명 (${c.t||c.time} 기준)`:'—');
      $('#report').hidden=false;
    } catch {
      $('#sealLabel').textContent='기록 봉인은 보안 연결에서 이용해 주세요.';
    }
  }
  function navigate(tab,index=0,at=null,autoplay=false) {
    if(active) active.asset.video.pause();
    player.remove();
    active=null;
    page=tab;
    for(const b of document.querySelectorAll('nav button')) {
      const selected=b.dataset.tab===tab;
      b.setAttribute('aria-current',String(selected));
      $('#'+b.dataset.tab).hidden=!selected;
    }
    $('#summary').hidden=tab!=='feed';
    $('#content').scrollTop=0;
    if(!clips.length) return;
    if(tab==='feed') renderFeed();
    if(tab==='clips') renderClips(index,at,autoplay);
    if(tab==='record') renderHistory();
    drawThumbs();
  }
  $('main').addEventListener('click',ev=>{
    const button=ev.target.closest('button');
    if(!button) return;
    const {tab,filter:mode,clip,time}=button.dataset;
    if(tab) {
      if(tab==='feed') filter='all';
      navigate(tab,tab==='clips'?selection:0);
    } else if(mode) {
      filter=filter===mode?'all':mode;
      navigate('feed');
    } else if(clip!=null) navigate('clips',+clip,time,true);
  });

  async function start() {
    try {
      const [out,fix]=await Promise.all(shop.pair.map(loadClip));
      media.push(out,fix);
      events=timeline(id,out.view,fix.view);
      const [before,after,now]=shop.times;
      clips=[{label:'지금 선 밖 알림',time:now,asset:out}];
      if(doneEvents().length) clips.push({label:'정리 완료',time:after,asset:fix});
      else clips.push({label:'정리 중',time:after,asset:fix});
      clips.push({label:'이전 선 밖 알림',time:before,asset:out});
      $('#loading').hidden=true;
      navigate(page);
      seal();
    } catch {
      $('#loading').innerHTML='영상을 불러오지 못했어요.<button>다시 불러오기</button>';
      $('#loading button').onclick=()=>location.reload();
    }
  }
  start();
})(typeof module==='undefined'?Geo:require('./geo.js'));
