"""Run with nl3dpreview: render pocha/hof, then with det: detect pocha/hof."""
import sys
import os
import tempfile
import shutil
import json
from pathlib import Path
from build_media import ROOT, SOURCE, OUT, geometry, save

PROOF = ROOT.parent/"orchestration/reports/개발자1_확인"
CLIPS = {"pocha":("sim_pocha_out","sim_pocha_fix"),"hof":("sim_hof_block","sim_hof_fix")}


def encode(scene, files, path):
    import bpy
    scene.sequence_editor_clear()
    seq = scene.sequence_editor_create().sequences
    for i,p in enumerate(files,1):
        seq.new_image(str(i),str(p),1,i).frame_final_duration = 1
    scene.frame_start,scene.frame_end = 1,16
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0
    r = scene.render
    r.use_sequencer = True
    r.fps,r.fps_base = 4,1
    r.image_settings.file_format = "FFMPEG"
    r.ffmpeg.format,r.ffmpeg.codec = "MPEG4","H264"
    r.ffmpeg.constant_rate_factor = "HIGH"
    r.ffmpeg.gopsize = 1
    r.filepath = str(path)
    bpy.ops.render.render(animation=True)


def pocha(env,source):
    model,loop = source.split("for arg in sys.argv[1:]:")
    setup,layout = model.rsplit("for j in [-1,0,1]:",1)
    exec(setup,env)
    chairs = env["chair"]
    tables = env["table"]
    places = {1:(-2.15,-.72),2:(-1.46,-.52),4:(-.62,-.44),
              5:(.53,-.44),6:(1.35,-.52),7:(2.06,-.98)}
    def chair(x,y,a,m,n):
        if n not in (3,8):
            chairs(*places.get(n,(x,y)),a,m,n)
    env.update(chair=chair,table=lambda x,y,n:tables(*places.get(n,(x,y)),n))
    exec("for j in [-1,0,1]:"+layout,env)
    exec("for arg in [2]:"+loop.split(" def proj(")[0],env)
    env["chair"] = chairs
    env["cam"].data.shift_y = .036
    return [(-1.09,-1.04,-1.88,3.25,.25),(.94,-1.04,-1.88,3.02,-.25)],env["red"]


def render(store,tmp):
    import bpy
    from mathutils import Vector
    PROOF.mkdir(exist_ok=True)
    source = SOURCE.read_text(encoding="utf-8-sig").replace("s.render.threads=6","s.render.threads=4")
    env = {"__file__":str(tmp/"render.py")}
    moves,color = (pocha if store=="pocha" else hof)(env,source)
    scene,cam = env["s"],env["cam"]
    scene.cycles.samples = 8
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.render.resolution_x,scene.render.resolution_y = 960,552
    rigs = []
    for x,y,end,a,turn in moves:
        old = set(scene.objects)
        env["chair"](0,0,0,color)
        rig = env["obj"](None,(x,y,0))
        for ob in set(scene.objects)-old-{rig}:
            ob.parent = rig
        rigs.append((rig,y,end,a,turn))
    bpy.context.view_layer.update()
    geo = geometry(CLIPS[store][0],scene,cam)
    from bpy_extras.object_utils import world_to_camera_view
    geo["ground_poly"] = []
    for x,y in [(-2.45,0),(2.45,0),(2.45,-2.95),(-2.45,-2.95)]:
        u,v,_ = world_to_camera_view(scene,cam,Vector((x,y,0)))
        geo["ground_poly"].append([u,1-v])
    files = [tmp/f"{i}.png" for i in range(9)]
    scene.render.use_persistent_data = True
    for i in [0,8,1,2,3,4,5,6,7]:
        t = i/8
        s = 3*t*t-2*t*t*t
        for rig,y,end,a,turn in rigs:
            rig.location.y = y+(end-y)*s
            rig.rotation_euler.z = a+turn*s
        scene.render.filepath = str(files[i])
        bpy.ops.render.render(write_still=True)
        if i in (0,8):
            shutil.copyfile(files[i],PROOF/f"{store}_{15 if i else 0}.png")
    sequence = [files[max(0,min(8,f-3))] for f in range(16)]
    for name in CLIPS[store]:
        path = tmp/(name+".mp4")
        encode(scene,sequence,path)
        shutil.copyfile(path,OUT/path.name)
        save(OUT/(name+".geo.json"),dict(geo,video=name))
        sequence.reverse()


def main():
    action,store = sys.argv[1:]
    if action=="render":
        cwd = Path.cwd()
        with tempfile.TemporaryDirectory() as tmp:
            try:
                render(store,Path(tmp))
            finally:
                os.chdir(cwd)
    elif action=="detect":
        detect(store)


def hof(e,source):
    from mathutils import Vector
    exec(source.split("box(0,0,-.12")[0]+"items=[]\n"+source[source.index("def chair("):source.index("def table(")],e)
    box,rod,cyl,ball,lamp,mat,poster,label,chair = [e[k] for k in
        "box rod cyl ball lamp mat poster label chair".split()]
    steel,dark,black,wood,glass,bulb,white,strip = [e[k] for k in
        "steel dark black wood glass bulb white strip".split()]
    red,green,yellow = mat("D9352D",.32),mat("268752",.29),mat("FFD13B",.34)
    box(0,0,-.1,40,35,.2,e["road"])
    for x in range(-11,12):
        box(x,-3,.002,.994,.083,.003,e["paint"])
        for _ in range(16):
            box(x+e["r"]()-.5,-3+e["r"]()*.08-.04,.004,.04,.012,.002,e["road"])
    for x in (-2.2,2.1):
        box(x,-2.75,.005,.63,.26,.009,steel)
        for i in range(16):
            box(x-.276+i*.036,-2.75,.011,.021,.227,.004,black)
    for sign in (-1,1):
        x = sign*6.35
        box(x,.11,2,6,.2,4,dark)
        for i in range(55):
            box(x,-.01,i*.052,5.9,.052,.048,steel,.005)
        box(x,-.08,2.95,6,.24,.47,dark)
        poster(x,-.209,2.95,5.88,.46,label("shop"+str(sign),1700,142,"414649",
               [(850,70,83,"동 일 공 구    ·    전 기 자 재","dedcce")],.45))
        box(sign*3.36,0,1.9,.15,.32,3.8,e["pale"])
    box(0,2.18,1.9,6.7,.2,4,e["wall"])
    box(0,.1,3.8,6.7,.2,2,dark)
    box(0,1.22,.47,6,.6,.94,wood)
    box(0,1.22,.98,6.1,.69,.08,steel)
    for i in range(13):
        x = -2.89+i*.48
        cyl(x,1.14,1.26,.056,.52,steel)
        rod((x,1.14,1.41),(x,.91,1.41),.024,steel)
        cyl(x,.91,1.5,.027,.19,black)
        ball(x,.91,1.61,.039,yellow)
        cyl(x+.14,.99,1.15,.072,.26,glass)
    for j in (-1,0,1):
        x = j*2.2
        box(x,0,1.1,2.16,.03,2.2,glass)
        for dx in (-1.08,0,1.08):
            box(x+dx,-.045,1.12,.043,.08,2.24,dark)
        for z in (.06,.87,2.18):
            box(x,-.049,z,2.2,.08,.055,steel)
        cyl(x+.1,-.13,1,.021,.52,steel)
        lamp(x,.58,1.97,97,"ffe5c8",1.4,(x,1,0))
        rod((x-.94,-.47,2.08),(x+.94,-.47,2.08),.033,strip)
        lamp(x,-.58,2.02,65,"fff3e5",1.9,(x,-1.4,.1))
    for i in range(36):
        x = (i-17.5)*.184
        m = red if i%2 else white
        box(x,-.28,2.34,.184,.59,.03,m).rotation_euler.x=.28
        box(x,-.56,2.18,.184,.026,.17,m)
    box(0,-.1,2.86,6.65,.24,.81,yellow)
    board = label("gold",2000,240,"FFD13B",[(352,120,80,"을지로 · 노가리","BD261F"),
                 (1230,112,185,"황 금 생 맥","BD261F"),(1850,117,58,"生 500","BD261F")],.86)
    poster(0,-.225,2.86,6.59,.78,board)
    for z in (2.45,3.28):
        box(0,-.23,z,6.7,.05,.045,dark)
    for i in range(-8,9):
        x = .8*i
        z = 3.18+.017*x*x
        rod((x,-2.12,z),(x+.8,-2.12,3.18+.017*(x+.8)**2),.013,black)
        cyl(x,-2.12,z-.08,.021,.16,black)
        ball(x,-2.12,z-.19,.054,bulb)
        if i%2==0:
            lamp(x,-2.12,z-.23,23,"ffb56a",.14)
    for x in (-2.87,2.89):
        for i in range(3):
            z = .16+i*.32
            box(x,-.32,z,.51,.39,.31,yellow,.014)
            for dz in (-.12,.12):
                box(x,-.32,z+dz,.53,.41,.021,red)
            box(x,-.52,z+.062,.16,.015,.049,black,.006)
            for j in range(6):
                box(x-.21+.084*j,-.521,z-.051,.048,.015,.067,dark)
        for j in range(4):
            cyl(x-.18+.12*j,-.38,1.03,.035,.15,e["green"])
    cyl(3.14,-1.16,.06,.21,.12,black)
    cyl(3.14,-1.16,1.11,.025,2.19,steel)
    for i in range(8):
        import math
        cyl(3.14+.063*math.sin(i*.785),-1.16+.063*math.cos(i*.785),1.55,
            .089,1.23,red if i%2 else white,12,.014)
    cyl(3.14,-1.16,1.34,.143,.052,dark)
    box(-3.29,-1.2,.54,.57,.1,1.08,wood,.015)
    poster(-3.29,-1.26,.54,.52,.96,label("menu",400,740,"232522",
           [(200,132,94,"노가리","fff2af"),(200,310,93,"3,000","ffffff"),
            (200,488,88,"생맥주","fff2af"),(200,629,86,"4,500","ffffff")],.31))
    for x in (-1.25,1.15):
        y = -.75
        box(x,y,.71,.78,.69,.077,red,.024)
        for side in (-1,1):
            for k in (-1,1):
                rod((x+side*.31,y+k*.26,.015),(x+side*.28,y-k*.24,.68),.023,dark)
            cyl(x+side*.22,y,.85,.065,.2,yellow)
            cyl(x+side*.22,y,.957,.067,.031,white)
        cyl(x,y,.767,.14,.035,white)
        for k in range(5):
            box(x,y+.038*(k-2),.798,.208,.034,.024,wood,.008,.11*k)
        chair(x-.78,-.406,1.57,green)
        chair(x+.78,-.62,-1.56,green)
    scene = e["s"]
    cam = e["obj"](e["D"].cameras.new("hof"),(-1.83,-6.85,4.8))
    scene.camera = cam
    cam.rotation_euler = (Vector((0,-1.18,1.09))-cam.location).to_track_quat("-Z","Y").to_euler()
    cam.data.lens = 27
    e["cam"] = cam
    e["sky"][1].default_value = .21
    scene.view_settings.exposure = -.48
    lamp(-3,-4,5,320,"c7ddff",3,(0,-1,0))
    return [(-1.91,-1.02,-2.50,3.14,.25),(.49,-1.02,-2.50,3.14,-.25)],green


def decode(name):
    import cv2
    cap = cv2.VideoCapture(str(OUT/(name+".mp4")))
    try:
        assert cap.get(cv2.CAP_PROP_FPS)==4
        for prop,allowed in [(cv2.CAP_PROP_FOURCC,("avc1","h264")),
                             (cv2.CAP_PROP_CODEC_PIXEL_FORMAT,("I420",))]:
            assert int(cap.get(prop)).to_bytes(4,"little").decode() in allowed
        for i in range(16):
            ok,im = cap.read()
            assert ok and im.shape==(552,960,3)
            yield im
        assert not cap.read()[0]
    finally:
        cap.release()


def track(frames,run):
    import math
    last = {}
    counts = {"chair":0,"table":0}
    def center(b):
        return ((b[0]+b[2])/2,(b[1]+b[3])/2)
    for i,frame in enumerate(frames):
        candidates = []
        for j,o in enumerate(frame):
            for key,(idx,p) in last.items():
                if p["c"]!=o["c"] or i-idx>4:
                    continue
                d = math.dist(center(p["b"]),center(o["b"]))
                if d<=.12:
                    candidates.append((run.iou(p["b"],o["b"])-d/.12,j,key))
        used = set()
        for score,j,key in sorted(candidates,reverse=True):
            if key not in used and "id" not in frame[j]:
                frame[j]["id"] = key
                used.add(key)
        for o in frame:
            c = o["c"]
            if "id" not in o:
                counts[c]+=1
                o["id"] = c[0].upper()+str(counts[c])
            last[o["id"]] = (i,o)
        frame.sort(key=lambda o:o["id"])


def export(store,frames,run):
    import check_det
    keys = sorted({o["id"] for f in frames for o in f})
    for name in CLIPS[store]:
        regs = []
        for key in keys:
            hits = [(i,o) for i,f in enumerate(frames) for o in f if o["id"]==key]
            if len(hits)<2:
                continue
            foot = run.center(o["foot"] for i,o in hits)
            box = run.center(o["b"] for i,o in hits)
            regs.append(dict(id=key,c=hits[0][1]["c"],b=box,foot=foot,foot_src="box",
                             foot_box=foot,hits=[i for i,o in hits],static=run.stationary(hits,box)))
        data = dict(version=2,fps=4,frames=frames,registered=regs,
                    model=dict(name="YOLOv8l-worldv2",license="AGPL-3.0",
                               url="https://github.com/ultralytics/ultralytics",
                               prompt=", ".join(run.PROMPTS),imgsz=1280,conf=.15,iou=.45,agnostic_nms=True))
        print(name,[(o["id"],len(o["hits"]),o["static"]) for o in regs],flush=True)
        check_det.check(data,data)
        for ext in (".det.json",".json"):
            save(OUT/(name+ext),data)
        frames = frames[::-1]


def detect(store):
    import numpy as np

    import cv2
    cv2.setNumThreads(1)
    sys.path.insert(0,str(ROOT/"scripts/detect"))
    import run
    name,fix = CLIPS[store]
    g = json.loads((OUT/(name+".geo.json")).read_text(encoding="utf8"))
    poly = np.array(g["ground_poly"],np.float32)
    images = list(decode(name))
    for a,b in zip(images[::-1],decode(fix)):
        # Independent H.264 encodes can choose different quantizers.
        small = [cv2.resize(x,(240,138),interpolation=cv2.INTER_AREA) for x in (a,b)]
        diff = cv2.cvtColor(cv2.absdiff(*small),cv2.COLOR_BGR2GRAY)
        assert cv2.countNonZero(diff > 18) < 10
    model = run.load_model()
    frames = []
    for i,image in enumerate(images):
        boxes = model.predict(image,imgsz=1280,conf=.15,iou=.45,agnostic_nms=True,
                              device="cpu",verbose=False)[0].boxes
        frame = []
        for box,cls,score in zip(boxes.xyxyn.tolist(),boxes.cls.tolist(),boxes.conf.tolist()):
            if cls>=7:
                continue
            b = [round(v,4) for v in box]
            foot = [round((b[0]+b[2])/2,4),b[3]]
            if cv2.pointPolygonTest(poly,tuple(foot),False)>=0:
                frame.append(dict(c="chair" if cls<4 else "table",s=round(score,4),b=b,foot=foot))
        print(i,[(o["c"][0],o["foot"]) for o in frame],flush=True)
        frames.append(frame)
    track(frames,run)
    export(store,frames,run)


if __name__=="__main__":
    main()

