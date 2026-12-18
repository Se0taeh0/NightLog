"""Run with nl3dpreview python -B build_stores_34.py render iza tent, then det python -B ... detect iza tent and det python -B ... track iza tent."""

import sys, os, tempfile, math, json
from pathlib import Path
import numpy as np
from build_media import SOURCE, OUT, ROOT, geometry, save

review = SOURCE.parents[3] / "개발자3_확인"
review.mkdir(exist_ok=True)
scratch = Path(
    os.environ.get("NL34_TMP", Path(tempfile.gettempdir()) / "NightLog_stores34")
)
scratch.mkdir(exist_ok=True)


def render(k, tmp):
    global s
    code = SOURCE.read_text(encoding="utf-8-sig").split("box(0,0,-.12,40")[0]
    old = os.getcwd()
    exec(
        code.replace("threads=6", "threads=4")
        .replace("samples=12", "samples=8")
        .replace("os.chdir(os.path.dirname(os.path.abspath(__file__)))", ""),
        globals(),
    )
    os.chdir(tmp)
    cache.clear()
    tent = k == "tent"
    s.render.resolution_x, s.render.resolution_y = 960, 552
    s.render.use_persistent_data = True
    s.view_settings.exposure = 0.6
    cam = obj(
        D.cameras.new("CCTV"), (2.65, -6.65, 4.65) if tent else (2.25, -6.45, 4.4)
    )
    cam.rotation_euler = (
        (Vector((0, -0.95, 0.86)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    )
    cam.data.lens = 30 if tent else 28
    s.camera = cam
    b.context.view_layer.update()
    name = "sim_" + k + "_out"
    geo = geometry(name, s, cam)

    def proj(x, y):
        u, v, _ = world_to_camera_view(s, cam, Vector((x, y, 0)))
        return [u, 1 - v]

    geo["ground_poly"] = [
        proj(x, y) for x, y in [(-2.45, 0), (2.45, 0), (2.45, -2.95), (-2.45, -2.95)]
    ]
    for suffix in ("out", "fix"):
        save(OUT / f"sim_{k}_{suffix}.geo.json", geo)
    oak = mat("bf8756", 0.42, noise=7)
    walnut = mat("70422c", 0.4, noise=5)
    seat = mat("e7ac32", 0.29) if tent else walnut
    orange = mat("f26020", 0.36, light=0.23, noise=6)
    box(0, 0, -0.105, 30, 30, 0.1, road)
    box(0, -2.76, -0.02, 20, 0.16, 0.08, pale, 0.01)
    box(0, -3.34, -0.05, 20, 0.07, 0.009, paint)
    box(0, 2, 1.7, 20, 0.2, 4, black)
    for a in [-1, 1]:
        box(a * 5.2, 0.35, 1.5, 4, 0.5, 3.5, dark)
        for i in range(26):
            box(a * 5.2, 0.07, i * 0.11, 4, 0.06, 0.085, steel, 0.01)
        cyl(a * 3.23, 0, 1.5, 0.055, 3, steel)
    lamp(2, -3, 4.8, 550, "dceaff" if tent else "ffe2bd", 4, (0, -1, 0))
    lamp(-3, -2, 3, 230, "fff1d5", 3, (0, -0.7, 0.6))
    if tent:
        box(
            0,
            0,
            -0.028,
            20,
            5.4,
            0.056,
            mat("29282a", 0.22, 0.18, noise=75, bump=0.002),
        )
        box(0, -2.55, 0.004, 9, 0.19, 0.01, black)
        for i in range(-85, 86):
            box(i * 0.05, -2.55, 0.012, 0.022, 0.19, 0.013, steel)
        box(0, 0.93, 2.56, 6.32, 2.25, 0.09, orange, 0.03).rotation_euler.x = 0.23
        for a in [-1, 1]:
            box(3 * a, 1, 1.2, 0.06, 2, 2.4, orange)
            cyl(2.94 * a, 0, 1.2, 0.03, 2.4, tin)
        box(0, 1.78, 1.3, 6, 0.04, 3, orange)
        box(0, 0.65, 0.45, 5.8, 0.76, 0.9, orange, 0.02)
        box(0, 0.65, 0.92, 5.85, 0.8, 0.06, tin, 0.02)
        rod((-2.95, 0.1, 1.91), (2.95, 0.1, 1.91), 0.075, glass)
        for x in [-2, 0, 2]:
            cyl(x, 0.22, 1.85, 0.012, 0.45, black)
            ball(x, 0.22, 1.65, 0.086, bulb)
            lamp(x, 0.17, 1.56, 68, "ffad61", 0.16)
            box(x, 0.55, 1.05, 0.63, 0.41, 0.21, tin, 0.03)
            box(x, 0.55, 1.16, 0.57, 0.36, 0.01, wood)
            for i in range(9):
                u = x - 0.24 + i * 0.06
                rod((u, 0.53, 1.14), (u + r() * 0.1, 0.56, 1.42), 0.01, oak)
                box(u, 0.54, 1.22, 0.052, 0.07, 0.11, cream, 0.018)
            ball(x + 0.6, 0.5, 1.09, 0.155, tin)
            cyl(x + 0.6, 0.5, 1.24, 0.1, 0.025, black)
            rod((x + 0.68, 0.5, 1.08), (x + 0.86, 0.5, 1.23), 0.06, tin, 0.025)
        box(-2.93, -1.35, 0.24, 0.77, 0.55, 0.48, blue, 0.035)
        box(-2.93, -1.35, 0.5, 0.79, 0.56, 0.07, white, 0.02)
        for z in [0.17, 0.52]:
            box(2.85, -0.43, z, 0.59, 0.46, 0.33, green, 0.02)
            for i in range(10):
                box(2.59 + i * 0.057, -0.67, z, 0.018, 0.02, 0.3, green)
        cyl(-2.74, -2.13, 0.44, 0.17, 0.06, red)
        for i in range(4):
            rod(
                (-2.74 + 0.15 * cos(i * pi / 2), -2.13 + 0.15 * sin(i * pi / 2), 0),
                (-2.74 + 0.1 * cos(i * pi / 2), -2.13 + 0.1 * sin(i * pi / 2), 0.43),
                0.025,
                red,
            )
    else:
        for i in range(-7, 8):
            for j in range(4):
                box(
                    i * 0.9,
                    -0.335 - 0.67 * j,
                    -0.026,
                    0.895,
                    0.665,
                    0.052,
                    random.choice(tile),
                    0.004,
                )
        box(0, 0.25, 1.4, 6.3, 0.4, 3, walnut)
        box(0, -0.03, 0.03, 6, 0.12, 0.06, mat("bc9355", 0.26, 0.78))
        for a in [-1, 1]:
            box(a * 1.83, 0.015, 1.21, 2.12, 0.04, 1.57, mat("ffbd70", light=1.6))
            for i in range(23):
                box(
                    a * (0.79 + i * 0.094), -0.034, 1.2, 0.032, 0.085, 1.65, wood, 0.004
                )
            for z in [0.42, 1.15, 2]:
                box(a * 1.83, -0.06, z, 2.2, 0.09, 0.071, walnut)
            x = 0.74 * a
            ball(x, -0.24, 1.63, 0.18, mat("ff3510", light=3)).scale.z = 1.48
            for i in range(-7, 8):
                cyl(
                    x,
                    -0.24,
                    1.63 + i * 0.034,
                    0.182 * math.sqrt(1 - (i / 8) ** 2),
                    0.009,
                    red,
                )
            for z in [1.38, 1.88]:
                cyl(x, -0.24, z, 0.09, 0.05, black)
            lamp(x, -0.43, 1.61, 36, "ff7629", 0.17)
            lamp(a * 1.36, -0.65, 2.85, 60, "ffe1b2", 0.8, (a * 1.36, 0, 2.22))
        for i in range(5):
            box(
                (i - 2) * 0.268,
                -0.09,
                1.71,
                0.255,
                0.04,
                0.6,
                mat("162847", noise=18),
                0.009,
            )
        for a in [-1, 1]:
            for x in [-3.07, -2.58]:
                rod((x, -1.36 + a * 0.24, 0), (x, -1.36, 0.99), 0.033, oak)
        poster(
            -2.825,
            -1.53,
            0.57,
            0.54,
            0.78,
            label(
                "menu",
                420,
                600,
                "231915",
                [
                    (210, 130, 92, "꼬치", "fffacb"),
                    (210, 310, 65, "닭  3,000", "ffffff"),
                    (210, 460, 65, "술  5,000", "ffffff"),
                ],
            ),
        ).rotation_euler.x = -0.22
        box(-2.87, -0.47, 0.29, 0.6, 0.5, 0.58, wood, 0.02)
        cyl(2.82, -0.54, 0.24, 0.2, 0.48, wood, top=0.29)
        for i in range(37):
            leaf = ball(
                2.82 + r() * 0.45 - 0.22,
                -0.54 + r() * 0.4 - 0.2,
                0.74 + r() * 0.28,
                0.07,
                green,
            )
            leaf.scale.z = 4
            leaf.rotation_euler.y = r() * 2 - 1
    bg, word, fg = (
        ("a9271f", "한밤포차 · 어묵·우동·소주", "ffffff")
        if tent
        else ("38251f", "을지로3가 · 저녁꼬치", "f4e2be")
    )
    box(0, -0.08, 2.19, 6.2, 0.17, 0.51, orange if tent else walnut, 0.02)
    poster(
        0,
        -0.17,
        2.19,
        6.14,
        0.45,
        label("sign", 2456, 180, bg, [(1228, 84, 147, word, fg)], 0.65),
    )
    moving = []
    for a in [-1, 1]:
        x = 1.15 * a
        if tent:
            cyl(x, -0.75, 0.735, 0.372, 0.055, tin, 64)
            for i in [-1, 1]:
                for j in [-1, 1]:
                    rod(
                        (x + i * 0.22, -0.75 + j * 0.2, 0),
                        (x - i * 0.22, -0.75 + j * 0.2, 0.72),
                        0.023,
                        steel,
                    )
            cyl(x, -0.75, 0.83, 0.15, 0.13, steel)
            cyl(x, -0.75, 0.899, 0.14, 0.01, cream)
        else:
            box(x, -0.75, 0.735, 0.76, 0.59, 0.06, oak, 0.013)
            for i in [-1, 1]:
                for j in [-1, 1]:
                    box(
                        x + i * 0.31,
                        -0.75 + j * 0.225,
                        0.36,
                        0.065,
                        0.065,
                        0.72,
                        oak,
                        0.005,
                    )
            box(x, -0.78, 0.78, 0.34, 0.19, 0.03, white, 0.012)
            for j in range(3):
                rod(
                    (x - 0.19, -0.84 + j * 0.06, 0.808),
                    (x + 0.19, -0.84 + j * 0.06, 0.808),
                    0.008,
                    oak,
                )
                for i in range(4):
                    ball(x - 0.09 + i * 0.058, -0.84 + j * 0.06, 0.822, 0.034, wood)
        cyl(x + 0.21, -0.64, 0.86, 0.042, 0.19, green)
        cyl(x + 0.21, -0.64, 0.99, 0.019, 0.1, green)
        cyl(x + 0.21, -0.64, 0.87, 0.043, 0.08, white)
        cyl(x - 0.21, -0.65, 0.81, 0.035, 0.09, white)
        for j in [-1, 1, 0]:
            parent = obj(None, (x + j * 0.69, -0.58 if j else -1.02, 0))
            parent.rotation_euler.z = j * pi / 2
            if not j:
                moving.append((parent, a))

            def part(*args):
                ob = box(*args)
                ob.parent = parent

            part(0, 0, 0.442, 0.434, 0.41, 0.053, seat, 0.021)
            for i in [-1, 1]:
                for l in [-1, 1]:
                    part(i * 0.177, l * 0.167, 0.217, 0.049, 0.048, 0.435, seat, 0.009)
                part(i * 0.188, -0.193, 0.635, 0.046, 0.047, 0.42, seat, 0.011)
            if tent:
                part(0, -0.193, 0.794, 0.413, 0.05, 0.105, seat, 0.022)
                for i in range(-3, 4):
                    part(i * 0.046, -0.193, 0.64, 0.028, 0.04, 0.23, seat, 0.01)
            else:
                for z in [0.59, 0.697, 0.81]:
                    part(0, -0.193, z, 0.38, 0.044, 0.066, seat, 0.008)
    # Holds reuse rendered endpoints, leaving nine unique poses.
    for f in [0, 11, *range(4, 11)]:
        t = max(0, (f - 3) / 8)
        ease = t * t * (3 - 2 * t)
        for ob, a in moving:
            ob.location.y = -1.02 - 0.86 * ease
            ob.rotation_euler.z = 0.25 * a * ease
        s.render.filepath = str(tmp / f"{k}{f}.png")
        b.ops.render.render(write_still=True)
        print("DONE", k, f, flush=True)
    os.chdir(old)


if sys.argv[1] == "render":
    for k in sys.argv[2:]:
        render(k, scratch)


def detect(k, model):
    import cv2, imageio_ffmpeg as ff, shutil, time

    tmp = scratch

    def path(f):
        return tmp / f"{k}{0 if f < 4 else min(f, 11)}.png"

    images = []
    for f in range(16):
        while not path(f).exists():
            time.sleep(1)
        time.sleep(0.15)
        im = cv2.imread(str(path(f)))
        assert im is not None
        images.append(im)
        if f in (0, 15):
            shutil.copyfile(path(f), review / f"{k}_{f}.png")
    stem = "sim_" + k + "_"
    for suffix, seq in [("out", images), ("fix", images[::-1])]:
        writer = ff.write_frames(
            str(OUT / (stem + suffix + ".mp4")),
            (960, 552),
            fps=4,
            codec="libx264",
            pix_fmt_in="bgr24",
            pix_fmt_out="yuv420p",
            macro_block_size=1,
            output_params=["-threads", "4", "-crf", "14"],
            ffmpeg_log_level="error",
        )
        next(writer)
        for im in seq:
            writer.send(im)
        writer.close()
    frames = []
    for im in run.samples(OUT / (stem + "out.mp4"), 16):
        boxes = model.predict(
            im,
            imgsz=1280,
            conf=0.15,
            iou=0.45,
            agnostic_nms=True,
            device="cpu",
            verbose=False,
        )[0].boxes
        frame = []
        for box, c, score in zip(
            boxes.xyxyn.tolist(), boxes.cls.tolist(), boxes.conf.tolist()
        ):
            if c >= 7:
                continue
            q = [round(v, 4) for v in box]
            frame.append(
                dict(
                    b=q,
                    c="chair" if c < 4 else "table",
                    s=round(score, 4),
                    foot=[round((q[0] + q[2]) / 2, 4), q[3]],
                )
            )
        frames.append(frame)
        print(k, len(frames), len(frame), flush=True)
    save(tmp / f"sim_{k}_raw.json", frames)


if sys.argv[1] == "detect":
    sys.path.insert(0, str(ROOT / "scripts/detect"))
    import run

    model = run.load_model()
    for k in sys.argv[2:]:
        detect(k, model)


def track(k):
    from statistics import median
    import check_det

    tmp = scratch
    raw = check_det.read(tmp / f"sim_{k}_raw.json")
    stem = "sim_" + k + "_"
    g = check_det.read(OUT / (stem + "out.geo.json"))
    H = np.array(g["H_img2ground"])

    def ground(o):
        x, y, w = H @ [*o["foot"], 1]
        return x / w, y / w

    def valid(o):
        x, y = ground(o)
        return abs(x) <= 2.45 and -2.95 <= y <= 0

    def center(o):
        b = o["b"]
        return ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)

    tracks = []
    for i, frame in enumerate(raw):
        choices = []
        for j, t in enumerate(tracks):
            prev = t[max(t)]
            for h, o in enumerate(frame):
                if o["c"] != prev["c"] or not valid(o):
                    continue
                d = math.dist(center(o), center(prev))
                if d <= 0.12:
                    choices.append((d / 0.12 - run.iou(prev["b"], o["b"]), j, h))
        # Greedy one-to-one assignment within the normalized 0.12 center gate.
        used = set()
        for _, j, h in sorted(choices):
            if h in used or i in tracks[j]:
                continue
            tracks[j][i] = frame[h]
            used.add(h)
        for h, o in enumerate(frame):
            if h not in used and valid(o):
                tracks.append({i: o})
    frames = [[] for _ in raw]
    registered = []
    for kind, count in [("chair", 6), ("table", 2)]:
        group = [t for t in tracks if next(iter(t.values()))["c"] == kind]
        group.sort(
            key=lambda t: (len(t), sum(o["s"] for o in t.values())), reverse=True
        )
        for t in group:
            print(
                k,
                kind,
                len(t),
                [
                    (i, tuple(round(a, 2) for a in ground(o)), o["s"])
                    for i, o in t.items()
                    if i in (0, 7, 15, min(t), max(t))
                ],
            )
        group = sorted(group[:count], key=lambda t: center(next(iter(t.values())))[0])
        assert len(group) == count
        for n, t in enumerate(group, 1):
            assert len(t) == 16
            key = kind[0].upper() + str(n)
            for i in range(16):
                assert i in t, (key, i, "missing detection")
                assert valid(t[i])
                t[i]["id"] = key
                frames[i].append(t[i])

            def mid(field):
                return [
                    round(median(col), 4)
                    for col in zip(*(o[field] for o in t.values()))
                ]

            foot = mid("foot")
            registered.append(
                dict(
                    id=key,
                    c=kind,
                    b=mid("b"),
                    foot=foot,
                    foot_box=foot,
                    foot_src="box",
                    hits=list(range(16)),
                    static=math.dist(center(t[0]), center(t[15])) < 0.045,
                )
            )
    for suffix, seq in [("out", frames), ("fix", frames[::-1])]:
        data = dict(
            version=2,
            fps=4,
            frames=seq,
            registered=registered,
            model=dict(
                name="YOLOv8l-worldv2",
                license="AGPL-3.0",
                url="https://github.com/ultralytics/ultralytics",
                prompt=", ".join(run.PROMPTS),
                imgsz=1280,
                conf=0.15,
                iou=0.45,
                agnostic_nms=True,
            ),
        )
        check_det.check(data, data)
        for ext in [".det.json", ".json"]:
            save(OUT / (stem + suffix + ext), data)


if sys.argv[1] == "track":
    sys.path.insert(0, str(ROOT / "scripts/detect"))
    import run

    for k in sys.argv[2:]:
        track(k)

