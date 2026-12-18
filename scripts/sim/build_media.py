"""Run build_media.py render with nl3dpreview, then build_media.py detect with det.
Optional arguments after the action select individual clips.
"""
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT.parent / "orchestration/reports/3d모델러/3안_현실형/src/render.py"
OUT = ROOT / "web/media"
NAMES = ("sim_ok", "sim_out", "sim_block", "sim_night")
# Blender world coordinates. Override only the central storefront.
LAYOUTS = {
    "sim_ok": {1:(-2.06,-.67), 2:(-1.31,-.52), 3:(-.76,-1.04), 4:(-.46,-.43),
               5:(.22,-.43), 6:(1.04,-.52), 7:(1.82,-.94), 8:(.49,-1.04)},
    "sim_block": {3:(-1.09,-2.43), 4:(-.38,-1.85), 7:(1.84,-1.91), 8:(.94,-2.46)}
}


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf8")


def geometry(name, scene, cam):
    import numpy as np
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector

    def project(x,y):
        u,v,_ = world_to_camera_view(scene, cam, Vector((x,y,0)))
        return [u,1-v]

    rows, points = [], []
    for x in (-2.8,0,2.8):
        for y in (0,-1.5,-3):
            u,v = project(x,y)
            points.append([x,y,u,v])
            rows.extend([[x,y,1,0,0,0,-u*x,-u*y,-u],
                         [0,0,0,x,y,1,-v*x,-v*y,-v]])
    h = np.linalg.svd(rows, full_matrices=False)[2][-1].reshape(3,3)
    h /= h[2,2]
    inv = np.linalg.inv(h)

    def apply(m,p):
        v = m @ [*p,1]
        return v[:2]/v[2]

    errors = [np.linalg.norm(apply(inv,(u,v))-[x,y]) for x,y,u,v in points]
    rt = max(np.linalg.norm(apply(inv,apply(h,(x,y)))-[x,y]) for x,y,_,_ in points)
    print(name, "roundtrip m", rt, "projection m", max(errors), flush=True)
    assert rt < 1e-5 and max(errors) < 1e-5
    return dict(version=1, video=name,
        frame=dict(w=scene.render.resolution_x,h=scene.render.resolution_y,t=.5),
        H_img2ground=inv.tolist(), H_ground2img=h.tolist(),
        scale=dict(method="virtual-3d",reference="가상 3D 골목 실측 좌표",uncertainty_pct=0),
        ground_fit=dict(n_points=9,inlier_ratio=1,rms_cm=100*np.sqrt(np.mean(np.square(errors)))),
        ground_poly=[project(x,y) for x,y in [(-2.35,0),(2.25,0),(2.25,-2.95),(-2.35,-2.95)]],
        zone=dict(polygon_m=[[-2.8,0],[2.8,0],[2.8,-1.5],[-2.8,-1.5]],
                  walk_line_m=[[-2.8,-2.32],[2.8,-2.32]],store_side="far",source="scene-edge",
                  basis="가상 3D 골목 가게 전면 벽(Y=0) 기준 · 허가 깊이 1.5m · 보행 확보선 2.32m(시연용 가정)",
                  assumed_depth_m=1.5,assumed_walk_clear_m=2.0),
        bev_extent_m=[-3.3,-3.1,3.3,.4],quality="good",
        model=dict(name="Blender 4.3 Cycles",license="GPL",url="https://www.blender.org/"),
        notes="가상 고정 카메라 · 기물 접지점은 인식 박스 하단 중앙 추정값")


def render(name,tmp):
    import bpy
    model, loop = SOURCE.read_text(encoding="utf-8-sig").split("for arg in sys.argv[1:]:")
    setup, layout = model.rsplit("for j in [-1,0,1]:",1)
    env = {"__file__":str(tmp/"render.py"), "index":1 if name=="sim_night" else 2}
    exec(setup,env)

    def placed(fn):
        def create(x,y,*args):
            x,y = LAYOUTS.get(name,{}).get(args[-1],(x,y))
            fn(x,y,*args)
        return create

    env.update(chair=placed(env["chair"]),table=placed(env["table"]))
    exec("for j in [-1,0,1]:"+layout,env)
    exec("for arg in [index]:"+loop.split(" def proj(")[0],env)
    scene = env["s"]
    geo = geometry(name,scene,env["cam"])
    still = tmp/(name+".png")
    scene.render.filepath = str(still)
    bpy.ops.render.render(write_still=True)
    strip = scene.sequence_editor_create().sequences.new_image(name,str(still),1,1)
    strip.frame_final_duration = 8
    scene.frame_start, scene.frame_end = 1,8
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0
    r = scene.render
    r.use_sequencer = True
    r.fps, r.fps_base = 4,1
    r.image_settings.file_format = "FFMPEG"
    r.ffmpeg.format, r.ffmpeg.codec = "MPEG4","H264"
    r.ffmpeg.constant_rate_factor = "HIGH"
    path = tmp/(name+".mp4")
    r.filepath = str(path)
    bpy.ops.render.render(animation=True)
    assert 0 < path.stat().st_size <= 300000
    (OUT/path.name).write_bytes(path.read_bytes())
    save(OUT/(name+".geo.json"),geo)


def main():
    names = sys.argv[2:] or NAMES
    assert all(n in NAMES for n in names)
    if sys.argv[1] == "render":
        cwd = Path.cwd()
        with tempfile.TemporaryDirectory() as tmp:
            try:
                for name in names:
                    render(name,Path(tmp))
            finally:
                os.chdir(cwd)
    elif sys.argv[1] == "detect":
        detect(names)
    else:
        raise ValueError("Expected render or detect")


def decode(path,geo):
    import cv2
    cap = cv2.VideoCapture(str(path))
    try:
        def fourcc(key):
            value = int(cap.get(key))
            return value.to_bytes(4,"little").decode("ascii")
        codec = fourcc(cv2.CAP_PROP_FOURCC)
        pix = fourcc(cv2.CAP_PROP_CODEC_PIXEL_FORMAT)
        print(path.name,path.stat().st_size,codec,pix,flush=True)
        assert codec.lower() in ("avc1","h264") and pix == "I420"
        assert cap.get(cv2.CAP_PROP_FPS) == 4
        for _ in range(8):
            ok,im = cap.read()
            assert ok and im.shape[:2] == (geo["frame"]["h"],geo["frame"]["w"])
            yield im
        assert not cap.read()[0]
    finally:
        cap.release()


def storefront(data,geo):
    """Apply the fixed ground ROI to stable tracks, never to the permit outcome."""
    import numpy as np
    def inside(obj):
        x,y,w = np.array(geo["H_img2ground"]) @ [*obj["foot"],1]
        return -2.35 <= x/w <= 2.25 and -2.95 <= y/w <= 0
    data["registered"] = [o for o in data["registered"] if inside(o)]
    ids = {o["id"] for o in data["registered"]}
    data["frames"] = [[o for o in frame if o["id"] in ids] for frame in data["frames"]]
    data["model"]["filter"] = "8/8 frames, median foot inside ground_poly"


def detect(names):
    import numpy as np
    sys.path.insert(0,str(ROOT/"scripts/detect"))
    import run
    import check_det
    model = run.load_model()
    for name in names:
        geo = check_det.read(OUT/(name+".geo.json"))
        frames = []
        for image in decode(OUT/(name+".mp4"),geo):
            boxes = model.predict(image,imgsz=1280,conf=.15,iou=.45,agnostic_nms=True,
                                  device="cpu",verbose=False)[0].boxes
            frame = []
            for box,cls,score in zip(boxes.xyxyn.tolist(),boxes.cls.tolist(),boxes.conf.tolist()):
                if cls >= 7:
                    continue
                b = [round(v,4) for v in box]
                foot = [round((b[0]+b[2])/2,4),b[3]]
                frame.append(dict(c="chair" if cls<4 else "table",s=round(score,4),b=b,foot=foot))
            frames.append(frame)
        registered = []
        for i,track in enumerate(run.track_frames(frames),1):
            kind = track[0][1]["c"]
            key = ("C" if kind=="chair" else "T")+str(i)
            for _,o in track:
                o["id"] = key
            if len(track)!=8:
                continue
            b = run.center(o["b"] for _,o in track)
            foot = run.center(o["foot"] for _,o in track)
            x,y,w = np.array(geo["H_img2ground"]) @ [*foot,1]
            print(key,round(x/w,3),round(y/w,3),track[0][1]["s"],flush=True)
            registered.append(dict(id=key,c=kind,b=b,foot=foot,foot_box=foot,foot_src="box",
                                   hits=[j for j,_ in track],static=True))
        data = dict(version=2,fps=4,frames=frames,registered=registered,
                    model=dict(name="YOLOv8l-worldv2",license="AGPL-3.0",
                               url="https://github.com/ultralytics/ultralytics",
                               prompt=", ".join(run.PROMPTS),imgsz=1280,conf=.15,iou=.45,agnostic_nms=True))
        storefront(data,geo)
        check_det.check(data,data)
        for suffix in (".json",".det.json"):
            save(OUT/(name+suffix),data)


if __name__ == "__main__":
    main()
