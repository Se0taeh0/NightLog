"""Build 2 fps pole-camera time lapses. Run with the det environment and -B."""
import sys
import subprocess
import json
from pathlib import Path
from collections import Counter
import cv2 as cv
import numpy as np
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[2]
REPORT = ROOT.parent/"orchestration/reports/전봇대_골목시안"
OUT = ROOT/"web/media"
VERIFY = REPORT/"검증"
WEIGHT = Path.home()/"Downloads/dopamineseoul24/models/yolov8l-worldv2.pt"
sys.path.insert(0,str(ROOT/"scripts/detect"))
import run
import check_det

W,H = 1344,756
SIZE = (1280,720)
STORES = {"B":"사당포차","D":"황금생맥","F":"저녁꼬치","G":"한밤포차"}
CLIPS = {}
for index,(sid,event) in enumerate(zip(STORES,["pocha_out","hof_block","iza_out","tent_out"]),1):
    CLIPS["alley_"+event] = (sid,[0]*5+[index]*7)
    CLIPS["alley_"+event.split("_")[0]+"_fix"] = (sid,[index]*5+[0]*7)
CLIPS["alley_late"] = ("D",[5]*8)
cv.setNumThreads(3)


def mask(poly):
    return cv.fillPoly(np.zeros((H,W),np.uint8),[np.array(poly,np.int32)],255)


def align():
    cv.setRNGSeed(712)
    images = [cv.imread(str(next((REPORT/"cuts").glob(f"cut{i}_*.jpg")))) for i in range(6)]
    assert all(im.shape==(H,W,3) for im in images)
    ref = images[0]
    fixed = mask([(0,0),(1343,0),(1343,403),(1100,306),(934,220),
                  (825,200),(701,110),(533,104),(465,134),(336,248),(185,454),(0,570)])
    cv.line(fixed,(564,164),(560,753),255,9)
    cv.line(fixed,(690,173),(1019,752),255,9)
    orb = cv.ORB_create(nfeatures=7000,fastThreshold=10)
    def features(im):
        return orb.detectAndCompute(cv.cvtColor(im,cv.COLOR_BGR2GRAY),fixed)
    base,desc = features(ref)
    matcher = cv.BFMatcher(cv.NORM_HAMMING)
    result = [ref]
    for i,im in enumerate(images[1:],1):
        kp,d = features(im)
        pairs = [(kp[m.queryIdx].pt,base[m.trainIdx].pt)
                 for m,n in matcher.knnMatch(d,desc,k=2) if m.distance<.72*n.distance]
        p,q = np.float32(pairs).transpose(1,0,2)
        h,good = cv.findHomography(p,q,cv.RANSAC,1.25,maxIters=5000)
        im = cv.warpPerspective(im,h,(W,H),flags=cv.INTER_LANCZOS4,borderMode=cv.BORDER_REFLECT)
        # Keep the same physical structures between cuts. The foreground mask
        # includes cast shadows and all pedestrians that change between states.
        if i in (1,2):
            # Replace only the opposite shop's foreground. Keep seams on
            # unobstructed asphalt and off the foreground heads and shadows.
            polygon = ([(795,439),(1343,439),(1343,755),(705,755),(705,508)]
                       if i==1 else [(0,448),(556,448),(641,477),(641,755),(0,755)])
            a = cv.GaussianBlur(mask(polygon),(33,33),5,borderType=cv.BORDER_REPLICATE)
            alpha = a[:,:,None].astype(np.float32)/255
            dst = (alpha*ref+(1-alpha)*im).round().astype(np.uint8)
        else:
            dst = im

        result.append(dst)
        err = np.linalg.norm(cv.perspectiveTransform(p[:,None],h)[:,0]-q,axis=1)[good.ravel()>0]
        assert len(err)>50 and np.sqrt(np.mean(err**2))<.5
        print("alignment",i,len(err),np.round(np.percentile(err,[50,95]),3),
              "rms",round(float(np.sqrt(np.mean(err**2))),3),flush=True)
    return result


def encode(cuts):
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    raw = [cv.resize(im,SIZE,interpolation=cv.INTER_AREA).tobytes() for im in cuts]
    for name,(_,order) in CLIPS.items():
        args = [ffmpeg,"-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","bgr24",
                "-s","1280x720","-r","2","-i","pipe:0","-an","-c:v","libx264","-threads","4",
                "-preset","veryfast","-qp","17","-g","1","-pix_fmt","yuv420p","-movflags","+faststart",
                str(OUT/(name+".mp4"))]
        subprocess.run(args,input=b"".join(raw[i] for i in order),check=True)


def decoded(name):
    path = OUT/(name+".mp4")
    raw = path.read_bytes()
    assert 0<raw.index(b"moov")<raw.index(b"mdat")
    cap = cv.VideoCapture(str(path))
    try:
        assert cap.get(cv.CAP_PROP_FPS)==2
        assert int(cap.get(cv.CAP_PROP_FOURCC)).to_bytes(4,"little") in (b"avc1",b"h264")
        assert int(cap.get(cv.CAP_PROP_CODEC_PIXEL_FORMAT)).to_bytes(4,"little")==b"I420"
        for i in CLIPS[name][1]:
            ok,im = cap.read()
            assert ok and im.shape==(720,1280,3)
            yield i,im
        assert not cap.read()[0]
    finally:
        cap.release()


def model_for_alley():
    assert WEIGHT.is_file(),WEIGHT
    run.WEIGHT = str(WEIGHT)
    return run.load_model()


def infer(model,im):
    result = model.predict(im,imgsz=1280,conf=.15,iou=.45,agnostic_nms=True,verbose=False,device="cpu")[0]
    objects = []
    boxes = result.boxes
    for rect,cls,score in zip(boxes.xyxyn.tolist(),boxes.cls.tolist(),boxes.conf.tolist()):
        if cls>=7:
            continue
        b = [round(v,4) for v in rect]
        foot = [round((b[0]+b[2])/2,4),b[3]]
        objects.append(dict(c="chair" if cls<4 else "table",b=b,s=round(score,4),foot=foot))
    return objects


def samples():
    images = {}
    for name in CLIPS:
        for i,im in decoded(name):
            if i not in images:
                images[i]=im
            else:
                assert np.array_equal(images[i],im),name
    return images

def save(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False)+"\n",encoding="utf8")


def track_frames(frames):
    """One-to-one matches. Allow a short displacement at the time-lapse cut."""
    tracks = []
    for i,frame in enumerate(frames):
        candidates = []
        for j,obj in enumerate(frame):
            for k,track in enumerate(tracks):
                last_idx,last = track[-1]
                if last_idx!=i-1 or obj["c"]!=last["c"]:
                    continue
                overlap = run.iou(obj["b"],last["b"])
                dist = np.linalg.norm(np.subtract(obj["foot"],last["foot"])*SIZE)
                widths = [1280*(v["b"][2]-v["b"][0]) for v in (last,obj)]
                radius = min(120,1.4*min(widths))
                if overlap>=.35 or (dist<radius and max(widths)<1.8*min(widths)):
                    candidates.append((overlap+.25*max(0,1-dist/max(radius,1)),j,k))
        used = set()
        for _,j,k in sorted(candidates,reverse=True):
            if j not in used and tracks[k][-1][0]!=i:
                tracks[k].append((i,frame[j]))
                used.add(j)
        tracks.extend([(i,obj)] for j,obj in enumerate(frame) if j not in used)
    return tracks


def detect_all():
    model = model_for_alley()
    for name in CLIPS:
        frames = [infer(model,im) for i,im in decoded(name)]
        register(name,frames)


def register(name,frames):
    reg = []
    counts = Counter()
    for track in track_frames(frames):
        cls = track[0][1]["c"]
        counts[cls]+=1
        key = cls[0].upper()+str(counts[cls])
        for _,o in track:
            o["id"]=key
        if len(track)<2:
            continue
        b = run.center(o["b"] for _,o in track)
        foot = run.center(o["foot"] for _,o in track)
        reg.append(dict(id=key,c=cls,b=b,foot=foot,foot_box=foot,foot_src="box",
                        static=run.stationary(track,b),hits=[i for i,o in track]))
    for frame in frames:
        frame.sort(key=lambda o:o["id"])
    det = dict(version=2,fps=2,frames=frames,registered=reg,
               model=dict(name="YOLOv8l-worldv2",license="AGPL-3.0",
                          url="https://github.com/ultralytics/ultralytics",
                          prompt=", ".join(run.PROMPTS),imgsz=1280,conf=.15,iou=.45,
                          agnostic_nms=True))
    for ext in (".det.json",".json"):
        save(OUT/(name+ext),det)
    print(name,len(frames),[len(f) for f in frames],flush=True)


def project(matrix,p):
    a,b,w = np.asarray(matrix) @ [*p,1.]
    return [float(a/w),float(b/w)]


def stripe(hsv,slope,intercept):
    # Locate the two edges of the paint, not its shadow or adjacent furniture.
    rows = []
    for y in range(245,H):
        u = int(slope*y+intercept)
        h,s,v = hsv[y,u-28:u+29].T
        good = ((h>=12)&(h<=29)&(s>=105)&(v>=90)).astype("uint8")
        good = cv.morphologyEx(good[None,:],cv.MORPH_CLOSE,np.ones((1,3),np.uint8))[0]
        edges = np.flatnonzero(np.diff(np.r_[0,good,0]))
        candidates = [(a+b-1)/2-28 for a,b in edges.reshape(-1,2)
                      if 4<=b-a<=26 and a>0 and b<57]
        if candidates and abs(min(candidates,key=abs))<13:
            rows.append((y,u+min(candidates,key=abs)))
    y,x = np.float64(rows).T
    keep = np.ones(len(y),bool)
    for _ in range(5):
        a,b = np.polyfit(y[keep],x[keep],1)
        error = (a*y+b-x)/np.hypot(1,a)
        keep = abs(error)<3
    assert keep.sum()>200
    print("line x=ay+b",a,b,"samples",len(y),"inliers",keep.sum(),"rms px",np.sqrt(np.mean(error[keep]**2)))
    return a,b,np.c_[x[keep],y[keep]],len(y)


def geometry():
    ref = cv.imread(str(REPORT/"cuts/cut0_ok.jpg"))
    hsv = cv.cvtColor(ref,cv.COLOR_BGR2HSV)
    a,b,l,n = stripe(hsv,0,559)
    c,d,r,m = stripe(hsv,.54,614)
    # W(y) is image separation of the two lines. The common denominator
    # sends their vanishing point to infinity. Image rows define transverse
    # sections; the far reference is the start of the tent frontage.
    L,far = 1.20,250
    slope,offset = c-a,d-b
    k = 10.5*(slope*far+offset)/(H-far)
    h = np.array([[2*L,-L*(a+c),-L*(b+d)],[0,-k,k*H],[0,slope,offset]]) @ np.diag([W,H,1])
    h /= h[2,2]
    inv = np.linalg.inv(h)
    def ground(x,y):
        return project(h,[x/W,y/H])
    errors = [ground(x,y)[0]-expected for points,expected in ((l,-L),(r,L)) for x,y in points]
    rms = 100*np.sqrt(np.mean(np.square(errors)))
    rt = max(np.linalg.norm(np.subtract(project(h,project(inv,(x,y))),(x,y)))
             for x in np.linspace(-2.7,2.7,21) for y in np.linspace(0,10.5,43))
    print("lateral rms cm",rms,"roundtrip m",rt)
    assert rt<1e-5
    # Sidewalk boundaries follow the tent skirt, storefront thresholds and
    # drains. Keep indoor seating, the deep background and the tent interior out.
    floor = [(299,756),(354,544),(383,436),(515,427),(520,250),
             (839,250),(948,406),(1040,519),(1207,756)]
    zones = []
    for sid in ("B","D","G","F"):
        sign = -1 if sid in "BG" else 1
        side = "left" if sign<0 else "right"
        split = round(ground(0,556 if sign<0 else 544)[1],4)
        ymin,ymax = (0,split) if sid in "BD" else (split,10.5)
        left,right = sorted([sign*L,sign*(L+1.5)])
        walk = round(sign*(2-L),5)
        zones.append(dict(id=sid,name=sid+("호프" if sid=="D" else "포차" if sid!="F" else "이자카야")+
                          " ("+STORES[sid]+")",short=STORES[sid],store_side=side,
                          polygon_m=[[left,ymin],[right,ymin],[right,ymax],[left,ymax]],
                          walk_line_m=[[walk,ymin],[walk,ymax]],
                          assign_bounds_m=[min(0,left),ymin,max(0,right),ymax],
                          assumed_depth_m=1.5,assumed_walk_clear_m=2.0,source="scene-edge",
                          basis="양쪽 노란 실선의 간격 2.4m와 허가 깊이 1.5m, 보행 확보 폭 2m를 가정"))
    return dict(version=1,frame=dict(w=1280,h=720,t=.5),
                H_img2ground=h.tolist(),H_ground2img=inv.tolist(),
                scale=dict(method="alley-pole-cctv",reference="전봇대 고정 CCTV · 양측 노란 경계선 간격 및 협약 깊이 1.5m 기준",uncertainty_pct=10),
                corridor_m=dict(left_line_x=-L,right_line_x=L,left_wall_x=-L-1.5,right_wall_x=L+1.5,y_min=0.,y_max=10.5),
                zones=zones,ground_poly=[[x/W,y/H] for x,y in floor],
                ground_fit=dict(n_points=n+m,inlier_ratio=len(errors)/(n+m),rms_cm=rms),
                bev_extent_m=[-3.1,-.3,3.1,10.8],quality="usable",
                model=dict(name="OpenCV · painted line fit",license="Apache-2.0",url="https://opencv.org/"),
                notes="가상 타임랩스. 영상 하단 0m, 천막 안쪽 끝 10.5m로 가정. 평행선만으로 절대 거리와 종방향 축척은 확정할 수 없음.")


def save_geometry():
    base = geometry()
    for name,(sid,order) in CLIPS.items():
        zone = next(z for z in base["zones"] if z["id"]==sid)
        save(OUT/(name+".geo.json"),dict(base,video=name,default_store=sid,
                                     zone=zone,closed=order[0]==5))

# Call the site's own boundary tests, including the 2-pixel uncertainty rule.
JUDGE = r"""
const fs=require('fs'), geo=require('./geo.js');
const all={};
for(const name of JSON.parse(fs.readFileSync(0,'utf8'))){
 const g=require('./media/'+name+'.geo.json');
 const m=require('./media/'+name+'.det.json');
 const e={cam:{mode:'ok',closed:g.closed}};
 all[name]=m.frames.map(frame=>frame.map(o=>{
    const q=geo.project(g.H_img2ground,o.foot);
    const z=g.zones.find(({assign_bounds_m:[l,b,r,t]})=>
        q[0]>=l&&q[0]<=r&&q[1]>=b&&q[1]<=t);
    if(!z||!geo.measure(o.foot,g.ground_poly).inside)return {...o,v:'excluded'};
    const result=geo.judge({g,e,items:[o],...geo.scenario({zone:z},'ok')})[0];
    return {...o,store:z.id,q,v:result.v};
 }));
}
process.stdout.write(JSON.stringify(all));
"""


def overlay(i,im,g,items):
    from PIL import Image,ImageDraw,ImageFont
    canvas = Image.fromarray(cv.cvtColor(im,cv.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(canvas,"RGBA")
    fonts = {s:ImageFont.truetype("C:/Windows/Fonts/malgunbd.ttf",s) for s in [12,14,17,19]}
    def text(x,y,word,sz=14,color="white"):
        draw.text((x,y),word,font=fonts[sz],fill=color,stroke_width=2,stroke_fill="#07121d")
    def pixel(point):
        return tuple(round(v*d) for v,d in zip(point,SIZE))
    def project_px(p):
        return pixel(project(g["H_ground2img"],p))
    def dashed(p,q):
        start,end = map(np.asarray,(p,q))
        dist = np.linalg.norm(end-start)
        for j in range(0,int(dist),14):
            xy = [tuple(start+(end-start)*t/dist) for t in (j,min(j+8,dist))]
            draw.line(xy,fill="#59ddff",width=2)
    palette = dict(ok="#64efad",out="#ff982f",block="#ff4b69",late="#ff80ce",
                   unknown="#cdb4ff",excluded="#9aadbf")
    labels = dict(ok="정상",out="이탈",block="침범",late="잔류",unknown="보류",excluded="제외")
    for z in g["zones"]:
        points = list(map(project_px,z["polygon_m"]))
        draw.polygon(points,fill=(48,218,176,21),outline=(94,237,189,205),width=2)
        dashed(*map(project_px,z["walk_line_m"]))
    for x in (-1.2,1.2):
        draw.line([project_px([x,y]) for y in (0,10.5)],fill="#ffe44e",width=2)
    occupied,tags = [],[]
    for o in sorted(items,key=lambda o:o["v"] in ("out","late","block")):
        x,y = pixel(o["b"][:2])
        u,v = pixel(o["b"][2:])
        col = palette[o["v"]]
        focus = o["v"] in ("out","block","late")
        draw.rectangle((x,y,min(1279,u),min(719,v)),outline=col,width=3 if focus else 1)
        px,py = pixel(o["foot"])
        draw.ellipse((px-4,py-4,px+4,py+4),fill=col,outline="black")
        tag = o.get("store","–")+" "+o["id"]
        if o["v"]!="ok":
            tag+=" "+labels[o["v"]]
        width = int(draw.textlength(tag,font=fonts[12]))+6
        for dy in (0,-18,18,-36,36,-54,54):
            for x0 in (x,u-width,x-width-4,u+4):
                tx = max(2,min(x0,1277-width))
                ty = max(82,min(y-18+dy,699))
                if not any(a<tx+width and tx<a+b and abs(ty-t)<18 for a,t,b in occupied):
                    break
            else:
                continue
            break
        occupied.append((tx,ty,width))
        tags.append((tx,ty,width,tag,col))
        if abs(tx-x)>15 or dy:
            draw.line([(tx+width//2,ty+9),(x,y)],fill=col,width=1)
    for tx,ty,width,tag,col in tags:
        draw.rounded_rectangle((tx,ty,tx+width,ty+17),3,fill=(5,9,17,195))
        text(tx+3,ty,tag,12,col)
    draw.rectangle((0,0,1279,79),fill=(6,15,26,234))
    text(18,8,f"CUT {i}   /   "+["기준 장면","사당포차 이탈","황금생맥 보행로 침범","저녁꼬치 이탈",
                                "한밤포차 이탈","00:20  마감 후 잔류"][i],19)
    text(540,11,"노란 실선  허가선",14,"#ffe44e")
    text(710,11,"하늘색 점선  보행선",14,"#59ddff")
    text(901,11,"●  박스 하단 중앙",14)
    text(1090,11,"회색  구역 밖",14,palette["excluded"])
    for j,sid in enumerate(STORES):
        vals = Counter(o["v"] for o in items if o.get("store")==sid)
        status = next((v for v in ["block","out","late","unknown","ok"] if vals[v]),"excluded")
        words = "  ".join(labels[v]+str(vals[v]) for v in labels if vals[v]) or "대상 없음"
        text(18+315*j,43,sid+" "+STORES[sid]+"   "+words,17,palette[status])
    VERIFY.mkdir(exist_ok=True)
    canvas.convert("RGB").save(VERIFY/f"verify_cut{i}.png")


def verify_stability(images):
    # Independent measurement on fixed architecture after H.264 decoding.
    gray = [cv.cvtColor(images[i],cv.COLOR_BGR2GRAY) for i in range(6)]
    drift = []
    for i in range(1,6):
        offsets = []
        for x,y,w,h in [(24,18,240,128),(270,8,160,64),(923,8,272,72),
                         (15,307,144,128),(1110,180,160,110)]:
            a,b = [im[y:y+h,x:x+w].astype(np.float32) for im in (gray[0],gray[i])]
            window = cv.createHanningWindow((w,h),cv.CV_32F)
            assert np.linalg.norm(cv.phaseCorrelate(a,a)[0])<.01  # guard odd DFT padding bias
            (dx,dy),response = cv.phaseCorrelate(a,b,window)
            offsets.append(float(np.hypot(dx,dy)))
        drift.extend(offsets)
        print("fixed patch drift px",i,np.round(offsets,3))
    assert max(drift)<.5,drift

def verify():
    images = samples()
    verify_stability(images)
    proc = subprocess.run(["node","-e",JUDGE],cwd=ROOT/"web",input=json.dumps(list(CLIPS)),
                          text=True,capture_output=True,encoding="utf8")
    if proc.returncode:
        raise RuntimeError(proc.stderr)
    results = json.loads(proc.stdout)
    seen = set()
    problems = []
    for name,(sid,order) in CLIPS.items():
        g = check_det.read(OUT/(name+".geo.json"))
        det = check_det.read(OUT/(name+".det.json"))
        fallback = check_det.read(OUT/(name+".json"))
        assert det==fallback and len(order)==len(det["frames"])
        assert g["zone"]["id"]==sid==g["default_store"]
        for frame,(i,items) in enumerate(zip(order,results[name])):
            if i not in seen:
                seen.add(i)
                overlay(i,images[i],g,items)
                print(i,{s:dict(Counter(o["v"] for o in items if o.get("store")==s)) for s in STORES})
                print([(o["id"],o.get("store"),o["v"],np.round(o.get("q",[]),3).tolist())
                       for o in items if o["v"]!="ok"])
            events = Counter((o["store"],o["v"]) for o in items if o["v"] in ("out","block","late"))
            expected = [None,("B","out"),("D","block"),("F","out"),("G","out"),("D","late")][i]
            if (i==0 and events) or (i and (events[expected]<(3 if i==5 else 1)
                or any(s!=sid for s,v in events) or
                (i==5 and any(o.get("store") not in (None,sid) for o in items)))):
                problems.append((name,frame,events))
    subprocess.run([sys.executable,"-B","-X","utf8",str(ROOT/"scripts/detect/check_det.py")],check=True)
    assert not problems,problems[:3]
    print("PASS 9 clips / 104 decoded frames")


if __name__=="__main__":
    if "--verify" not in sys.argv:
        encode(align())
        samples()
        save_geometry()
        detect_all()
    verify()
