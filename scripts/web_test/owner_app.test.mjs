import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import app from '../../web/owner.js';

const read=path=>readFileSync(new URL('../../web/'+path,import.meta.url),'utf8');
const forbidden=/자진 시정|시정|허가선 이탈|아직 선 밖|위반|침범|소명 리포트|단속|처분|경고/;
const aliases=['A호프','B포차','C치킨','D호프','E포차','F이자카야','G포차','H전집'];
const expected={B:[30,4],D:[52,13],F:[30,7],G:[32,19]};
const views={},all=[];
function raw(v) {
  const file=ext=>JSON.parse(read('media/'+v+'.'+ext+'.json'));
  return {e:{cam:{v,mode:'ok'}},g:file('geo'),m:file('det')};
}
for(const [id,shop] of Object.entries(app.shops)) {
  views[id]=shop.pair.map(v=>app.analyze(id,raw(v)));
  all.push(...app.timeline(id,...views[id]));
}

test('화면 카피와 동적 문구에 행정 용어가 없다',()=>{
  for(const file of ['owner.html','owner.js','owner.css']) assert.doesNotMatch(read(file),forbidden);
  assert.doesNotMatch(JSON.stringify(all),forbidden);
  assert.doesNotMatch(read('owner.html'),/사당포차|황금생맥|저녁꼬치|한밤포차/);
  assert.equal(read('admin.html').match(/href="owner\.html"/g)?.length,1);
});
test('점포 선택은 지정된 키만 허용하고 영상과 기록의 점포를 대조한다',()=>{
  for(const invalid of ['A','toString','__proto__','',null,'GG']) assert.equal(app.choose(invalid),'B');
  assert.throws(()=>app.analyze('D',raw(app.shops.B.pair[1])));
  assert.throws(()=>app.analyze('F',raw('alley_live_v5')));
  assert.throws(()=>app.timeline('B',views.B[0],views.G[1]));
  const mixed=[...all,{store:'F',kind:'open',title:'다른 가게 기록'}];
  assert.deepEqual(app.selectEvents(mixed,'B'),app.timeline('B',...views.B));
});

for(const [id,[cm,duration]] of Object.entries(expected)) {
  const [out,fix]=views[id];
  test(id+' · 인식 프레임과 정리 시간, 누적 알림 필터',()=>{
    assert.equal(out.peak.cm,cm);
    assert.equal(app.cleared(out.frames),false);
    assert.equal(app.cleared(fix.frames),true);
    assert.ok(out.frames[0].every(item=>!item.outside));
    assert.ok(fix.frames.at(-1).every(item=>!item.outside));
    assert.equal(app.selectEvents(all,id,'open').length,1);
    const done=app.selectEvents(all,id,'done');
    assert.equal(done.length,2);
    assert.equal(done[0].duration,duration);
    const extra={store:id,t:'01:30',kind:'open'};
    assert.equal(app.selectEvents([...all,extra],id,'open').length,2);
    assert.equal(app.selectEvents([...all,extra],id,'done').length,2);
  });
  test(id+' · 영상·썸네일·확대 영역이 선택한 쪽에 있고 바깥 기물 전체를 포함한다',()=>{
    for(const view of [out,fix]) for(const aspect of [310/189,16/9,151/98,1.42,1.25]) {
      const {x,y,w,h}=app.cropRect(view,aspect);
      assert.ok(x>=0 && y>=0 && w>0 && h>0 && x+w<=1 && y+h<=1);
      assert.ok(Math.abs(w*view.ratio/h-aspect)<1e-8);
      assert.ok(view.left?x+w<=.5:x>=.5);
      assert.ok(view.line.some(([px])=>px>=x && px<=x+w));
      for(const item of view.frames.flat()) {
        if(!item.outside) continue;
        assert.ok(['out','block'].includes(item.status));
        const [l,t,r,b]=item.box;
        assert.ok(l>=x&&r<=x+w&&t>=y&&b<=y+h);
      }
    }
  });
  test(id+' · 점포별 SHA-256과 기존 리포트 UTF-8 호환',async()=>{
    const data=app.records(id,all);
    const hash=await app.digest(data);
    assert.equal(hash,createHash('sha256').update(JSON.stringify(data)).digest('hex'));
    assert.notEqual(hash,await app.digest({...data,outMin:data.outMin+1}));
    const url=app.reportURL(data,hash,31874,'사당역');
    assert.ok(url.startsWith('report.html#'));
    const text=Buffer.from(decodeURIComponent(url.split('#')[1]),'base64').toString('utf8');
    const decoded=JSON.parse(text);
    assert.equal(decoded.store,app.shops[id].name);
    assert.equal(decoded.hash,hash);
    assert.equal(decoded.outMin,duration+2);
    assert.equal(decoded.ev.length,6);
    assert.equal(decoded.ev.at(-1).t,app.shops[id].times[2]);
    assert.doesNotMatch(text,forbidden);
    assert.doesNotMatch(text,/\+\d+cm/);
    for(const alias of aliases) assert.ok(!text.includes(alias));
    for(const [other,shop] of Object.entries(app.shops)) if(other!==id) assert.ok(!text.includes(shop.name));
  });
}
test('빈 화면과 경계 판정, 한 프레임 가림으로는 정리 완료가 되지 않는다',()=>{
  const outside=[{outside:true,status:'out'}],inside=[{status:'ok'}];
  assert.equal(app.cleared([outside,[],[]]),false);
  assert.equal(app.cleared([outside,inside,[{status:'unknown'}],inside]),false);
  assert.equal(app.cleared([outside,inside,inside]),true);
});
