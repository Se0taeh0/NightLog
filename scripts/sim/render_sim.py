"""Run with nl3dpreview Python in the shared workspace (requires the modeler's source)."""
import json
import os
import tempfile
from pathlib import Path

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT.parent / "orchestration/reports/3d모델러/3안_현실형/src/render.py"
OUT = ROOT / "web/sim"
VIEWS = [
    ("wet_night", 2, "젖은 노면 · 전봇대 시점", "22:16:52", "젖은 바닥 반사와 빨간 통 오인 확인"),
    ("night_clear", 1, "야간 맑음 · 관제 시점", "21:43:08", "마른 노면의 야간 기준 장면"),
    ("day_high", 3, "주간 상부 · 고각 시점", "16:04:13", "상부에서 본 의자와 식탁"),
    ("late_mono", 4, "심야 흑백 · 저조도 시점", "00:32:20", "색상 단서가 없는 심야 장면"),
    ("close_edge", 5, "경계 근접 · 저고도 시점", "21:45:03", "가까운 의자와 허가선 비교"),
    ("scenario_ok", 2, "정상 영업", "22:16:52", "기물 중심 8개 모두 허가선 안"),
    ("scenario_block", 2, "보행로 막힘", "22:16:52", "보행 확보선 밖 2개와 두 선 사이 2개"),
    ("scenario_occluded", 2, "가림 상황", "22:16:52", "배달 상자가 01·03 의자를 가리는 상황"),
]
CORNERS = [(-2.8, 0), (2.8, 0), (2.8, 3), (-2.8, 3)]


def visible_polygon(points):
    """Clip the projected evaluation area to the normalized viewport."""
    for axis, edge in [(0,0), (0,1), (1,0), (1,1)]:
        output = []
        for a, b in zip(points[-1:] + points[:-1], points):
            inside_a = a[axis] >= 0 if edge == 0 else a[axis] <= 1
            inside_b = b[axis] >= 0 if edge == 0 else b[axis] <= 1
            if inside_a != inside_b:
                t = (edge - a[axis]) / (b[axis] - a[axis])
                point = [x + t*(y-x) for x,y in zip(a,b)]
                point[axis] = edge
                output.append(point)
            if inside_b:
                output.append(b)
        points = output
    return points


def homography(project):
    rows = []
    for x in (-2.8, 0, 2.8):
        for y in (0, 1.5, 3):
            u, v = project(x, y)
            rows.extend([[x,y,1,0,0,0,-u*x,-u*y,-u],
                         [0,0,0,x,y,1,-v*x,-v*y,-v]])
    h = np.linalg.svd(rows, full_matrices=False)[2][-1].reshape(3, 3)
    return h / h[2, 2]


def build(name, index, title, timestamp, notes, tmp):
    # Execute the original model and camera setup, omitting its rounded annotations.
    source = SOURCE.read_text(encoding="utf-8-sig")
    model, loop = source.split("for arg in sys.argv[1:]:")
    geometry, layout = model.rsplit("for j in [-1,0,1]:", 1)
    env = {"__file__": str(tmp / "render.py"), "sys_index": index}
    exec(geometry, env)
    parts = {}
    original = env["obj"]

    def record(*args):
        ob = original(*args)
        if current:
            parts[current].append(ob)
        return ob

    def track(fn):
        def place(*args):
            nonlocal current
            current = args[-1]
            if current:
                parts[current] = []
            fn(*args)
            current = 0
        return place

    current = 0
    env.update(obj=record, chair=track(env["chair"]), table=track(env["table"]))
    exec("for j in [-1,0,1]:" + layout, env)
    exec("for arg in [sys_index]:" + loop.split(" def proj(")[0], env)
    scene, cam = env["s"], env["cam"]
    positions = {}
    if name == "scenario_ok":
        positions = {1:(-2,.63), 2:(-1.22,.55), 3:(-1.14,1.28), 4:(-.46,.61),
                     5:(.28,.61), 6:(1.04,.55), 7:(1.82,.94), 8:(.98,1.28)}
    if name == "scenario_block":
        positions = {3:(-1.09,2.43), 4:(-.38,1.85), 7:(1.84,1.91), 8:(.94,2.46)}
    hidden = []
    if name == "scenario_occluded":
        hidden = [1, 3]
        box = env["box"]
        cardboard, tape = env["mat"]("b88a58"), env["mat"]("e4c693")
        for x, y in [(-2.38,1.79), (-1.61,2.49)]:
            for k in range(3 if x < -2 else 2):
                z = .212 + k*.425
                box(x,-y,z,.64,.55,.423,cardboard,.009)
                box(x,-y,z,.085,.552,.425,tape,.002)
                box(x+.15,-y-.277,z,.15,.00188,.094,env["white"])
    for n, _, x, y, _ in env["items"]:
        if n in positions:
            X, Y = positions[n]
            for ob in parts[n]:
                ob.location += Vector((X-x, y-Y, 0))
    bpy.context.view_layer.update()

    def project(x, y):
        u,v,_ = world_to_camera_view(scene, cam, Vector((x,-y,0)))
        return [u, 1-v]

    h = homography(project)
    items = []
    width, height = env["sz"]
    clip = cam.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=width, y=height) @ cam.matrix_world.inverted()
    for n, kind, x, y, angle in sorted(env["items"]):
        x, y = positions.get(n, (x, y))
        # Project actual furniture vertices. Exclude dishes above the tabletop.
        points = []
        for ob in parts[n]:
            if kind == "T" and ob.location.z > .743:
                continue
            mat = clip @ ob.matrix_world
            for vert in ob.data.vertices:
                p = mat @ vert.co.to_4d()
                points.append((.5+.5*p.x/p.w, .5-.5*p.y/p.w))
        u, v = zip(*points)
        bounds = np.clip([min(u),min(v),max(u),max(v)], 0, 1).tolist()
        items.append(dict(id=n, kind="chair" if kind=="C" else "table", x_m=x, y_m=y,
                          angle_rad=angle, gt_box=bounds, gt_foot=project(x,y), occluded=n in hidden))

    px, py, z = env["pos"]
    lens = env["lens"]
    mono = name == "late_mono"
    path = f"assets/{name}.jpg"
    scene.render.filepath = str(tmp / "frame.png")
    bpy.ops.render.render(write_still=True)
    with Image.open(scene.render.filepath) as frame:
        frame.convert("L" if mono else "RGB").save(OUT / path, quality=90, optimize=True)
    return dict(id=name, group="scenario" if name.startswith("scenario_") else "view",
                title=title, subtitle=f"높이 {z} m · 초점거리 {lens} mm · {timestamp}",
                timestamp=timestamp, camera=dict(height_m=z, lens_mm=lens, pos_m=[px,-py,z]),
                image=path, width=width, height=height, grayscale=mono,
                H_img2ground=np.linalg.inv(h).tolist(), H_ground2img=h.tolist(),
                eval_bounds_m=dict(xmin=-2.8,xmax=2.8,ymin=0.,ymax=3.),
                ground_poly_img=visible_polygon([project(*p) for p in CORNERS]),
                default_permit_m=1.5, default_walk_m=2.32, items=items, notes=notes)


if __name__ == "__main__":
    (OUT / "assets").mkdir(parents=True, exist_ok=True)
    cwd = Path.cwd()
    with tempfile.TemporaryDirectory() as tmp:
        try:
            scenes = [build(*view, Path(tmp)) for view in VIEWS]
        finally:
            os.chdir(cwd)
    data = dict(version=1, default_scene="wet_night", store_name="B포차 (가상 3D 골목)", scenes=scenes)
    (OUT / "scenes.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf8")
