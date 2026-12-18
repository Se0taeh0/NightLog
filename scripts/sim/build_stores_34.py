"""Run with -B in nl3dpreview (render), then det (detect). Optional store names: late tent iza."""

import sys, os, math, json, tempfile, random, time
from pathlib import Path
from math import sin, cos, pi
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "web/media"
scratch = Path(
    os.environ.get("NL34_TMP", Path(tempfile.gettempdir()) / "nl345_cctv_final")
)
scratch.mkdir(exist_ok=True)
order = {"late": 5, "tent": 4, "iza": 3}
stores = sys.argv[2:] or list(order)


def stem(k):
    return "sim_" + k + ("" if k == "late" else "_out")


def save(path, data):
    path.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )


if sys.argv[1] == "render":
    import bpy as b, bmesh
    from mathutils import Vector
    from PIL import Image, ImageDraw, ImageFont, ImageFilter

    D = b.data
r = random.random


def rgb(c):
    return tuple((int(c[i : i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)) + (1,)


def mat(c, rough=0.5, metal=0, light=0, noise=0, bump=0.002):
    m = D.materials.new(c)
    m.use_nodes = True
    n = m.node_tree.nodes
    link = m.node_tree.links.new
    p = n.get("Principled BSDF").inputs
    p["Base Color"].default_value = rgb(c)
    p["Roughness"].default_value = rough
    p["Metallic"].default_value = metal
    if light:
        p["Emission Color"].default_value = rgb(c)
        p["Emission Strength"].default_value = light
    return m


def obj(mesh, loc, rot=(0, 0, 0)):
    ob = D.objects.new("o", mesh)
    s.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = rot
    return ob


cache = {}


def shape(key, m, fn, bev):
    if key not in cache:
        bm = bmesh.new()
        fn(bm)
        if bev:
            bmesh.ops.bevel(
                bm, geom=list(bm.edges), offset=bev, segments=3, affect="EDGES"
            )
        me = D.meshes.new("geo")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(m)
        cache[key] = me
    return cache[key]


def box(x, y, z, w, d, h, m, e=0, a=0):
    def fn(bm):
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)

    return obj(shape((w, d, h, m, e), m, fn, e), (x, y, z), (0, 0, a))


def rod(A, B, rad, m, top=None, N=12):
    A = Vector(A)
    B = Vector(B)
    v = B - A
    L = round(v.length, 5)

    def fn(bm):
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=N, radius1=rad, radius2=top or rad, depth=L
        )

    return obj(
        shape((L, rad, m, top, N), m, fn, 0),
        (A + B) * 0.5,
        v.to_track_quat("Z", "Y").to_euler(),
    )


def cyl(x, y, z, R, H, m, N=40, top=None):
    return rod((x, y, z - H / 2), (x, y, z + H / 2), R, m, top, N)


def ball(x, y, z, R, m):
    def fn(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=16, v_segments=10, radius=R)

    return obj(shape((R, m), m, fn, 0), (x, y, z))


def poster(x, y, z, w, h, m):
    me = D.meshes.new("print")
    me.from_pydata(
        [
            (-w / 2, 0, -h / 2),
            (w / 2, 0, -h / 2),
            (w / 2, 0, h / 2),
            (-w / 2, 0, h / 2),
        ],
        [],
        [[0, 1, 2, 3]],
    )
    uv = me.uv_layers.new()
    for i, p in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]):
        uv.data[i].uv = p
    me.materials.append(m)
    return obj(me, (x, y, z))


def lamp(x, y, z, p, c, size, aim=None):
    l = D.lights.new("lamp", "AREA" if aim else "POINT")
    l.energy = p
    l.color = rgb(c)[:3]
    if aim:
        l.shape = "DISK"
        l.size = size
    else:
        l.shadow_soft_size = size
    ob = obj(l, (x, y, z))
    if aim:
        ob.rotation_euler = (
            (Vector(aim) - ob.location).to_track_quat("-Z", "Y").to_euler()
        )
    return ob


def u8(x):
    return np.clip(x, 0, 255).astype("uint8")


def image_mat(im, rough=0.55, metal=0, glow=0, uv=False):
    m = mat("ffffff", 0.5, metal, glow)
    nodes = m.node_tree.nodes
    link = m.node_tree.links.new
    p = nodes["Principled BSDF"].inputs
    tc = nodes.new("ShaderNodeTexCoord")

    def tex(pic, raw=False):
        f = tmp / (str(len(D.images)) + ".png")
        pic.save(f, compress_level=1)
        t = nodes.new("ShaderNodeTexImage")
        t.image = D.images.load(str(f))
        if raw:
            t.image.colorspace_settings.name = "Non-Color"
        if not uv:
            t.projection = "BOX"
            link(tc.outputs["Generated"], t.inputs[0])
        return t.outputs[0]

    col = tex(im)
    link(col, p["Base Color"])
    if glow:
        link(col, p["Emission Color"])
    if isinstance(rough, Image.Image):
        link(tex(rough, True), p["Roughness"])
    else:
        p["Roughness"].default_value = rough
    return m


def artwork():
    # Print and weather at 600 pixels per metre. Separate RNG keeps furniture intact.
    w, h = 3480, 330
    rng2 = np.random.default_rng(307 if iz else 405)
    y, x = np.ogrid[:h, :w]
    if iz:
        grain = (
            x + 4 * np.sin(0.031 * x + 0.031 * y) + 1.8 * np.cos(0.19 * x + 0.044 * y)
        )
        v = (
            1
            + 0.16 * np.sin(grain * 0.87)
            + 0.09 * np.cos(grain * 0.23)
            + 0.08 * np.sin(2.3 * grain)
        )
        v += rng2.normal(0, 0.12, 24)[x // 145] + rng2.normal(0, 0.08, w)
        im = Image.fromarray(u8(v[:, :, None] * [79, 46, 27]))
    else:
        v = 1 - 0.17 * y / h + 0.044 * np.cos(x * 1.57) + 0.035 * np.sin(y * 1.57)
        im = Image.fromarray(
            u8(v[:, :, None] * ([165, 58, 40] if closed else [195, 42, 20]))
        )
    d = ImageDraw.Draw(im)

    def letters(text, font, bounds, ink, stroke=0):
        f = ImageFont.truetype("C:/Windows/Fonts/" + font + ".TTF", 275)
        a, b, c, e = f.getbbox(text, stroke_width=stroke)
        mask = Image.new("L", (c - a, e - b))
        ImageDraw.Draw(mask).text((-a, -b), text, font=f, fill=255, stroke_width=stroke)
        x0, y0, x1, y1 = bounds
        im.paste(
            ink,
            bounds,
            mask.crop(mask.getbbox()).resize(
                (x1 - x0, y1 - y0), Image.Resampling.LANCZOS
            ),
        )

    if iz:
        letters("을지로3가", "H2GSRB", (84, 113, 731, 224), "#d3b785")
        for i, c in enumerate("저녁꼬치"):
            left = 810 + i * 338
            letters(c, "H2MKPB", (left + 7, 52, left + 299, 300), "#130a07", 6)
            letters(c, "H2MKPB", (left, 44, left + 292, 292), "#f7e4bc")
        d.rounded_rectangle(
            (2181, 122, 2338, 280), 10, "#bc2b12", outline="#ed6747", width=5
        )
        # Hand-cut three strokes of 夕; HY falls back to a missing-glyph box.
        for stroke in [
            [(2254, 140), (2237, 177), (2199, 211), (2230, 194), (2267, 150)],
            [
                (2244, 166),
                (2302, 154),
                (2318, 165),
                (2292, 211),
                (2258, 241),
                (2204, 263),
                (2242, 237),
                (2275, 205),
                (2293, 172),
                (2240, 180),
            ],
            [(2232, 194), (2267, 207), (2261, 222), (2248, 212)],
        ]:
            d.polygon(stroke, fill="#ffdfa9")
        letters("숯불꼬치 · 사케", "H2GSRB", (2444, 62, 3388, 156), "#f9dca6")
        letters("☎ 02-2268-1402", "H2HDRM", (2448, 190, 3384, 266), "#ddc49f")
        for i in range(1, 24):
            d.line((145 * i, 0, 145 * i, h), fill="#160f0b", width=4)
            d.line((145 * i + 3, 0, 145 * i + 3, h), fill="#90613a", width=1)
    else:
        for i in [9, 18]:
            d.rectangle((i, i, w - i, h - i), outline="#e5b788", width=3)
        title = "을지 포장마차" if closed else "한밤포차"
        letters(title, "H2GSRB", (152, 63, 1615, 305), "#211c13", 20)
        letters(title, "H2GSRB", (140, 44, 1603, 286), "#ffce36", 16)
        letters(title, "H2GSRB", (154, 58, 1589, 272), "#201816", 4)
        letters(title, "H2GSRB", (161, 63, 1582, 267), "#fff4d8")
        for i, name in enumerate(["어묵", "우동", "꼼장어", "소주"]):
            left = 1710 + i * 415
            d.rounded_rectangle(
                (left, 72, left + 390, 260),
                19,
                fill="#782521" if i % 2 else "#f7d892",
                outline="#ffedb4",
                width=6,
            )
            letters(
                name,
                "H2HDRM",
                (left + 39, 105, left + 351, 231),
                "#fff1c9" if i % 2 else "#601f17",
            )
    d = ImageDraw.Draw(im, "RGBA")
    for _ in range(1700):
        a = int(rng2.integers(w))
        b = int(rng2.choice([0, h]))
        d.line(
            (a, b, a - 3, b + (1 if b == 0 else -1) * rng2.random() ** 4 * 220),
            (45, 22, 9, int(rng2.integers(12, 81))),
            int(rng2.integers(1, 6)),
        )
    v = 1 + rng2.normal(0, 0.055, (h, w)) - 0.13 * (2 * y / h - 1) ** 6
    pixels = np.array(im) * v[:, :, None]
    if not iz:
        fade = (0.19 if closed else 0.095) * (
            (x / w * 2 - 1) ** 4 + (2 * y / h - 1) ** 4
        )
        pixels += fade[:, :, None] * (212 - pixels)
    return image_mat(Image.fromarray(u8(pixels)), 0.62 if iz else 0.49, 0, 0, True)


def flood(x, target, power):
    # Powder-coated yoke, cable, hood and tilted glass face.
    y = -0.737 if iz else -0.916
    z = 2.805 if iz else 2.819
    base_y = -0.162 if iz else -0.306
    box(x, base_y, z - 0.084, 0.134, 0.102, 0.143, black, 0.009)
    rod((x, base_y, z - 0.08), (x, y, z + 0.046), 0.021, dark)
    rod((x, base_y, z - 0.127), (x, y + 0.11, z - 0.016), 0.008, black)
    if not iz:
        box(x, base_y, 2.584, 0.067, 0.103, 0.374, black, 0.008)
        cyl(x, -0.377, 2.53, 0.035, 0.124, steel).rotation_euler.x = pi / 2
    origin = Vector((x, y, z))
    axis = (Vector(target) - origin).normalized()
    rot = axis.to_track_quat("Z", "Y").to_euler()
    for distance, width, height, depth, m in [
        (0, 0.243, 0.156, 0.079, black),
        (0.041, 0.205, 0.121, 0.009, stone if closed else bulb),
    ]:
        ob = box(*(origin + axis * distance), width, height, depth, m, 0.004)
        ob.rotation_euler = rot
    for a in [-1, 1]:
        rod((x + a * 0.128, y, z), (x + a * 0.128, y + 0.04, z + 0.079), 0.011, steel)
        rod((x, y + 0.04, z + 0.079), (x + a * 0.128, y + 0.04, z + 0.079), 0.011, dark)
    if not closed:
        l = D.lights.new("Sign projector", "SPOT")
        l.energy = power
        l.color = rgb("ffcb90" if iz else "fff2dc")[:3]
        l.spot_size = math.radians(116)
        l.spot_blend = 0.82
        l.shadow_soft_size = 0.075
        ob = obj(l, origin + axis * 0.094)
        ob.rotation_euler = axis.to_track_quat("-Z", "Y").to_euler()


def timber_sign():
    box(0, -0.084, 2.282, 6.03, 0.214, 0.597, wood, 0.012)
    poster(0, -0.201, 2.282, 5.982, 0.548, artwork())
    for z in [2.001, 2.563]:
        box(0, -0.207, z, 6.03, 0.043, 0.032, walnut, 0.004)
    for i in range(-11, 12):
        box(i * 0.24925, -0.204, 2.282, 0.004, 0.006, 0.545, soil)
    for x in [-2.952, -1.487, 0, 1.487, 2.952]:
        for z in [2.043, 2.518]:
            rod((x, -0.2, z), (x, -0.224, z), 0.018, steel, None, 6)
    for x in [-1.94, -0.08, 2.205]:
        flood(x, (x, -0.2, 2.191), 47)
    for z in [1.34, 1.882]:
        rod((2.914, 0, z), (2.914, -0.566, z), 0.014, dark)
    box(2.914, -0.586, 1.586, 0.299, 0.096, 0.816, wood, 0.014)
    poster(
        2.914,
        -0.637,
        1.586,
        0.265,
        0.766,
        sign(["꼬", "치"], "502c19", "f4d799", 0, 285, 759),
    )


def banner():
    nx, ny = 216, 24

    def xyz(u, v):
        x = (u - 0.5) * 5.94
        sag = 0.066 * abs(sin(3 * pi * u)) + 0.021 * sin(5 * pi * u) ** 2
        wave = (
            0.017 * sin(21 * x + v * 2)
            + 0.013 * sin(45 * x - 3 * v)
            + 0.011 * cos(11 * x + 6 * v)
        )
        return (
            x,
            -0.409 + wave * (0.33 + 0.35 * sin(v * pi)),
            2.046 + 0.532 * v - sag + 0.008 * sin(27 * x + v),
        )

    points = [xyz(i / nx, j / ny) for j in range(ny + 1) for i in range(nx + 1)]
    faces = []
    for j in range(ny):
        for i in range(nx):
            k = j * (nx + 1) + i
            faces.append((k, k + 1, k + nx + 2, k + nx + 1))
    ob = mesh(points, faces, artwork())
    uv = ob.data.uv_layers.new()
    for f in ob.data.polygons:
        f.use_smooth = True
    for loop in ob.data.loops:
        j, i = divmod(loop.vertex_index, nx + 1)
        uv.data[loop.index].uv = (i / nx, j / ny)
    for z in [1.966, 2.535]:
        rod((-3, -0.273, z), (3, -0.273, z), 0.014, dark)
    for u in [0.012, 0.167, 0.333, 0.5, 0.667, 0.833, 0.988]:
        for v in [0.081, 0.919]:
            x, y, z = xyz(u, v)
            rod((x, y - 0.032, z), (x, y - 0.044, z), 0.031, tin, None, 20)
            rod((x, y - 0.045, z), (x, y - 0.048, z), 0.018, black, None, 16)
            rod(
                (x, y - 0.05, z),
                (x + 0.044, -0.274, 2.535 if v > 0.5 else 1.966),
                0.006,
                stone,
            )
    for x in [-1.906, -0.032, 1.913]:
        flood(x, (x, -0.405, 2.152), 26)


def sign(words, bg, fg, glow=0, w=1800, h=168):
    im = Image.new("RGB", (w, h), "#" + bg)
    dr = ImageDraw.Draw(im)
    for i, line in enumerate(words):
        font = ImageFont.truetype(
            "C:/Windows/Fonts/H2PORM.TTF",
            int(min(h * 0.72 / len(words), w * 0.91 / len(line))),
        )
        dr.text(
            (w / 2, h * (i + 0.47) / len(words)),
            line,
            fill="#" + fg,
            font=font,
            anchor="mm",
        )
    dr.rectangle((6, 6, w - 7, h - 7), outline="#94775c", width=3)
    y, x = np.ogrid[-1 : 1 : h * 1j, -1 : 1 : w * 1j]
    v = 1 - 0.19 * x * x - 0.22 * y * y + rng.normal(0, 0.055, (h, w))
    return image_mat(
        Image.fromarray(u8(np.array(im) * v[:, :, None])), 0.48, 0, glow, True
    )


def fabric(kind, color):
    n = 1024
    y, x = np.indices((n, n), dtype="float32")
    dirt = (y / n) ** 6
    v = rng.normal(1, 0.09, x.shape) - dirt * (0.32 + rng.random(n) * 0.23)
    if kind == "wood":
        u = x + 4 * np.sin(y / 96 + x / 35) + 2 * np.sin(y / 45 + x / 24)
        v += (
            0.12 * np.sin(u * 1.7)
            + 0.08 * np.cos(u * 0.6)
            + rng.normal(0, 0.09, n)[x.astype(int) // 91]
        )
        v[x % 91 < 3] *= 0.25
    elif kind == "tarp":
        v += 0.06 * ((x % 5 == 0) + (y % 5 == 0)) + 0.04 * np.sin(x * 0.25)
        v[x % 251 < 4] *= 0.62
        v[y % 478 < 6] *= 0.65
        v -= rng.random(n) * 0.18 * np.maximum(0, (y - 650) / 380)
    else:
        v -= 0.22 * (y % 31 < 4)
    im = Image.fromarray(u8(v[:, :, None] * color))
    dr = ImageDraw.Draw(im, "RGBA")
    for i in range(1500):
        a = random.randrange(n)
        c = int(n * (1 - r() ** 2))
        dr.line(
            (a, c, a + random.randrange(-2, 3), c - r() ** 4 * 125),
            (100, 49, 23, random.randrange(25, 165)),
            random.randrange(1, 4),
        )
    return image_mat(
        im,
        Image.fromarray(u8(145 + 55 * dirt + rng.normal(0, 13, x.shape))),
        0.33 if kind == "rust" else 0,
    )


def pavement():
    w, h = 2048, 1024
    noise = rng.normal(0, 1, (h, w))
    v = 1 + 0.34 * noise
    v[noise > 1.95] += 0.9
    pool = Image.new("L", (w, h))
    dr = ImageDraw.Draw(pool)
    # Multi-scale erosion and branching runoff rather than repeated ellipses.
    wet = np.zeros((h, w), np.float32)
    for cols, rows, amp in [
        (9, 14, 37),
        (19, 29, 32),
        (42, 73, 23),
        (95, 190, 16),
        (260, 430, 12),
        (850, 870, 7),
    ]:
        wet += np.asarray(
            Image.fromarray(rng.normal(0, amp, (rows, cols)).astype("float32")).resize(
                (w, h), Image.Resampling.BICUBIC
            )
        )
    yy, xx = np.ogrid[0:h, 0:w]
    wet += 33 * np.exp(-(((yy - 865) / 85) ** 2)) + 13 * np.sin(xx / 177 + yy / 216)
    mask = wet > (126 if iz else 27)
    v[mask] *= 0.74
    v *= np.clip(1 - wet * 0.0023, 0.7, 1.16)
    rough = np.where(mask, 26 + noise * 4, 218 + noise * 6)
    im = Image.fromarray(u8(v[:, :, None] * ([65, 63, 58] if iz else [35, 36, 40])))
    dr = ImageDraw.Draw(im, "RGBA")
    for j in range(56):
        x = r() * w
        y = r() * h
        t = r() * 6.28
        pts = [(x, y)]
        for i in range(random.randrange(8, 47)):
            x += cos(t) * 7 + r() * 7 - 3
            y += sin(t) * 6 + r() * 6 - 3
            t += r() - 0.5
            pts.append((x, y))
        dr.line(pts, (10, 9, 9, 150), width=5 if j % 8 == 0 else 2)
    if iz:
        for i in range(0, w, 235):
            dr.line((i, 0, i, h), (10, 10, 10, 190), 3)
        for i in range(0, h, 197):
            dr.line((0, i, w, i), (10, 10, 10, 190), 3)
    return image_mat(im, Image.fromarray(u8(rough)))


def mesh(verts, faces, m):
    me = D.meshes.new("surface")
    me.from_pydata(verts, [], faces)
    me.materials.append(m)
    return obj(me, (0, 0, 0))


def curtain(x1, x2, z1, z2, y, m, roof=False):
    nx, ny = 170, 22
    verts = []
    faces = []
    for j in range(ny + 1):
        for i in range(nx + 1):
            u = i / nx
            v = j / ny
            x = x1 + (x2 - x1) * u
            phase = (
                x
                + (0.089 if roof else 0.023) * sin(x * 6 + v * 3)
                + 0.04 * v * sin(x * 2)
            )
            ripple = (
                (0.37 if roof else 0.64)
                * (
                    0.014 * sin(51 * phase + v * 3)
                    + 0.036 * sin(phase * 17 - v * 2)
                    + 0.009 * sin(87 * phase + v)
                )
                * (0.43 + 0.57 * sin(v * pi))
            )
            if roof:
                ripple += 0.048 * sin(5 * x + v * 2) * sin(v * pi)
            sag = 0.072 * abs(sin(3 * pi * u))
            verts.append(
                (
                    x,
                    y + (v * 1.85 if roof else ripple),
                    z1 + (z2 - z1) * v - sag + (ripple if roof else 0),
                )
            )
            k = len(verts) - 1
            if i * j:
                faces.append((k - nx - 2, k - nx - 1, k, k - 1))
    o = mesh(verts, faces, m)
    for f in o.data.polygons:
        f.use_smooth = True
    return o


def bottle(x, y, z, m):
    cyl(x, y, z + 0.097, 0.036, 0.194, m, 18)
    cyl(x, y, z + 0.205, 0.036, 0.038, m, 18, 0.016)
    cyl(x, y, z + 0.264, 0.016, 0.082, m, 18)
    cyl(x, y, z + 0.102, 0.037, 0.084, paper, 18)
    cyl(x, y, z + 0.3, 0.018, 0.014, tin)


chairs = []


def plastic(color):
    m = mat(color, 0.18)
    m.node_tree.nodes["Principled BSDF"].inputs["Coat Weight"].default_value = 0.35
    return m


def rounded(x, z, rx, rz, n=3.5, steps=48):
    def curve(v):
        return math.copysign(abs(v) ** (2 / n), v)

    return [
        (
            x + rx * curve(cos(k * 2 * pi / steps)),
            z + rz * curve(sin(k * 2 * pi / steps)),
        )
        for k in range(steps)
    ]


def shell(parent, m, outline, holes, project, thick=0.011):
    # Triangulate the actual openings before adding the injection-moulded edges.
    from mathutils.geometry import tessellate_polygon

    loops = [outline] + [h[::-1] for h in holes]
    faces = tessellate_polygon([[Vector(p) for p in loop] for loop in loops])
    ob = mesh([project(x, z) for loop in loops for x, z in loop], faces, m)
    ob.parent = parent
    for poly in ob.data.polygons:
        poly.use_smooth = True
    wall = ob.modifiers.new("Wall", "SOLIDIFY")
    wall.thickness = thick
    wall.offset = 0
    edge = ob.modifiers.new("Soft lip", "BEVEL")
    edge.width = 0.003
    edge.segments = 3
    edge.use_clamp_overlap = False
    ob.modifiers.new("Mould finish", "WEIGHTED_NORMAL")
    return ob


def stool(parent, m):
    shell(
        parent,
        m,
        rounded(0, 0, 0.161, 0.161, 7),
        [rounded(0, 0, 0.018, 0.018, 2, 24)],
        lambda x, y: (x, y, 0.447),
        0.019,
    )
    for side in range(4):
        turn = side * pi / 2

        def point(x, z, offset=0):
            y = -0.197 + 0.092 * z - offset
            return (x * cos(turn) - y * sin(turn), x * sin(turn) + y * cos(turn), z)

        # Four tapered windows and the tie bars under them.
        profile = [
            (-0.197, 0),
            (-0.139, 0),
            (-0.129, 0.062),
            (-0.119, 0.07),
            (0.119, 0.07),
            (0.129, 0.062),
            (0.139, 0),
            (0.197, 0),
            (0.155, 0.444),
            (-0.155, 0.444),
        ]
        hole = [
            (x * (1 - 0.98 * (z - 0.13)), z)
            for x, z in rounded(0, 0.244, 0.119, 0.107, 6)
        ]
        shell(parent, m, profile, [hole], point)
        for sign in [-1, 1]:
            rod(
                point(sign * 0.173, 0.004, 0.002),
                point(sign * 0.135, 0.44, 0.002),
                0.008,
                m,
                0.006,
                16,
            ).parent = parent
        rod(point(-0.188, 0.1), point(-0.157, 0.44), 0.01, m, 0.008, 16).parent = parent
    # Raised concentric moulding around the finger hole.
    for rad in [0.024, 0.115]:
        verts = []
        faces = []
        for k in range(64):
            for dr in [-0.0018, 0.0018]:
                verts.append(
                    (
                        (rad + dr) * cos(k * pi / 32),
                        (rad + dr) * sin(k * pi / 32),
                        0.457,
                    )
                )
            faces.append((k * 2, k * 2 + 1, (k * 2 + 3) % 128, (k * 2 + 2) % 128))
        mesh(verts, faces, m).parent = parent


def armless(parent, m):
    slots = [rounded(x, -0.123, 0.005, 0.032, 3, 16) for x in [-0.034, 0, 0.034]]
    shell(
        parent,
        m,
        rounded(0, 0, 0.218, 0.208, 8),
        slots,
        lambda x, y: (x, y, 0.438),
        0.025,
    )
    for side in range(4):
        t = side * pi / 2

        def project(x, z):
            y = -0.238 + 0.099 * z
            return (x * cos(t) - y * sin(t), x * sin(t) + y * cos(t), z)

        profile = [(-0.238, 0), (-0.201, 0), (-0.158, 0.284)]
        for i in range(13):
            a = pi - i * pi / 12
            profile.append((0.158 * cos(a), 0.284 + 0.093 * sin(a)))
        profile.extend([(0.201, 0), (0.238, 0), (0.196, 0.439), (-0.196, 0.439)])
        shell(parent, m, profile, [], project, 0.015)
    # The back flares into two tall ports separated by a central spine.
    outline = [(-0.207, 0.438), (0.207, 0.438), (0.214, 0.728)]
    for i in range(1, 33):
        a = pi * i / 32
        outline.append(
            (
                0.214 * math.copysign(abs(cos(a)) ** 0.74, cos(a)),
                0.728 + 0.181 * sin(a) ** 0.74,
            )
        )
    ports = [rounded(sign * 0.113, 0.628, 0.073, 0.142, 3.1) for sign in [-1, 1]]
    ports.append(rounded(0, 0.853, 0.052, 0.018, 3, 32))
    shell(
        parent,
        m,
        outline,
        ports,
        lambda x, z: (x, -0.199 - 0.165 * (z - 0.438), z),
        0.018,
    )


def red_table(x, y):
    # Rolled perimeter, folding steel legs, bolt heads and feet.
    cyl(x, y, 0.739, 0.414, 0.04, table_red, 96)
    for z, radius in [(0.755, 0.414), (0.725, 0.415)]:
        cyl(x, y, z, radius + 0.003, 0.008, table_red, 96)
    for j in [-1, 1]:
        for i in [-1, 1]:
            v = y + j * (0.19 + i * 0.017)
            rod(
                (x + 0.26 * i, v, 0.014),
                (x - 0.24 * i, v, 0.721),
                0.0165,
                enamel,
                None,
                24,
            )
            rod((x + 0.267 * i, v, 0.004), (x + 0.245 * i, v, 0.037), 0.0185, dark)
        rod((x, y + j * 0.15, 0.38), (x, y + j * 0.235, 0.38), 0.022, enamel)
        rod((x, y + j * 0.237, 0.38), (x, y + j * 0.244, 0.38), 0.009, steel)
    for i in [-1, 1]:
        rod(
            (x + 0.24 * i, y - 0.21, 0.715),
            (x + 0.24 * i, y + 0.21, 0.715),
            0.015,
            enamel,
        )


def chair(x, y, a):
    parent = obj(None, (x, y, 0))
    chairs.append(parent)
    parent.rotation_euler.z = math.radians(a)

    if not iz:
        if closed:
            armless(parent, seat if x < 0 else grey)
        else:
            stool(parent, seat)
        return parent

    def p(*args):
        box(*args).parent = parent

    p(0, 0, 0.437, 0.433, 0.422, 0.043, seat, 0.017)
    for i in [-1, 1]:
        for j in [-1, 1]:
            rod(
                (i * 0.197, j * 0.188, 0),
                (i * 0.166, j * 0.165, 0.43),
                0.021,
                seat,
                0.032,
                4,
            ).parent = parent
        p(i * 0.19, -0.192, 0.63, 0.04, 0.049, 0.43, seat, 0.009)
        if iz:
            p(i * 0.178, 0, 0.186, 0.025, 0.36, 0.029, seat, 0.004)
    if iz:
        for z in [0.59, 0.699, 0.808]:
            p(0, -0.192, z, 0.36, 0.037, 0.064, seat, 0.009)
    return parent


def table(x, y):
    if iz:
        box(x, y, 0.731, 0.735, 0.602, 0.052, oak, 0.008)
        for i in [-1, 1]:
            for j in [-1, 1]:
                box(
                    x + i * 0.31, y + j * 0.24, 0.353, 0.049, 0.05, 0.706, walnut, 0.004
                )
    else:
        red_table(x, y)
    if closed:
        box(x + 0.16, y, 0.764, 0.145, 0.09, 0.005, paper, 0, 0.71)
        return
    a = 1 if x > 0 else -1
    bottle(x + a * 0.224, y + 0.12, 0.76, green)
    for i in range(2 if x < 0 else 1):
        cyl(
            x - a * 0.206 + i * 0.075,
            y + 0.095 + r() * 0.08,
            0.808,
            0.033,
            0.095,
            tin,
            20,
        )
    if x > 0:
        cyl(x, y - 0.046, 0.816, 0.143, 0.116, tin, 36)
        cyl(x, y - 0.046, 0.878, 0.139, 0.01, food)
        for j in [-1, 1]:
            box(x + j * 0.163, y - 0.046, 0.839, 0.056, 0.052, 0.02, black, 0.006)
    else:
        cyl(x, y - 0.046, 0.783, 0.15, 0.045, paper if iz else tin, 36)
    for j in range(4):
        if iz and x < 0:
            rod(
                (x - 0.192, y - 0.11 + j * 0.04, 0.819),
                (x + 0.12, y - 0.11 + j * 0.04, 0.819),
                0.005,
                oak,
            )
        for i in range(4):
            ball(
                x - 0.08 + i * 0.045,
                y - 0.11 + j * 0.04,
                0.889 if x > 0 else 0.818,
                0.024,
                random.choice([food, cream]),
            )
    cyl(x + 0.18 * a, y - 0.164, 0.776, 0.052, 0.031, paper)


def alley():
    box(0, -1.27, -0.038, 10, 2.94, 0.076, pavement())
    box(0, -3.55, -0.115, 30, 9, 0.08, asphalt)
    for i in range(-6, 7):
        box(i * 0.83, -2.793, -0.04 + r() * 0.004, 0.822, 0.164, 0.105, stone, 0.008)
    for x in [-2.3, 1.65]:
        box(x, -2.58, 0.002, 0.785, 0.229, 0.005, black)
        for i in range(22):
            box(x - 0.367 + i * 0.035, -2.58, 0.007, 0.014, 0.22, 0.01, dark)
        for j in [-1, 0, 1]:
            box(x, -2.58 + 0.1 * j, 0.011, 0.78, 0.013, 0.01, steel)
    for i in range(43):
        x = r() * 7 - 3.5
        y = -2.65 + r() * 0.22 if i < 29 else -r() * 2.44
        box(
            x,
            y,
            0.006,
            0.012 + r() * 0.083,
            0.009 + r() * 0.033,
            0.004,
            random.choice([paper, food, wood, stone]),
            0,
            r() * pi,
        )
    for side in [-1, 1]:
        x = side * 4.65
        box(x, 0.09, 1.7, 3.3, 0.16, 3.4, rust)
        for i in range(39):
            box(x, -0.01, 0.045 + i * 0.08, 3.3, 0.025, 0.012, dark, 0.004)
        x = side * 3.09
        cyl(x, -0.091, 1.7, 0.046, 3.4, steel)
        for z in [0.21, 1.1, 1.36, 2.43]:
            cyl(x, -0.091, z, 0.061, 0.04, dark)
        box(x, -0.167, 1.3, 0.26, 0.143, 0.38, rust, 0.01)
        cyl(x, -0.264, 1.34, 0.086, 0.07, stone).rotation_euler.x = pi / 2
        poster(
            x,
            -0.275,
            1.12,
            0.22,
            0.098,
            sign(["전기 주의"], "c4ac65", "49241b", 0, 280, 108),
        )
        for h in range(3):
            for j in range(13):

                def cable(t):
                    return (
                        x + side * t * 0.12,
                        -0.16,
                        2.75 - 0.17 * h - 0.32 * sin(t * pi / 13),
                    )

                rod(cable(j), cable(j + 1), 0.009, black)
    box(-3.58, -0.32, 0.358, 0.76, 0.46, 0.61, stone, 0.015)
    for j in range(24):
        box(-3.64, -0.557, 0.126 + j * 0.02, 0.55, 0.014, 0.009, dark)
    cyl(-3.64, -0.58, 0.37, 0.205, 0.02, dark).rotation_euler.x = pi / 2
    for j in range(15):
        box(-3.64, -0.6, 0.177 + j * 0.027, 0.407, 0.012, 0.007, stone)
    box(0, 2.37, 1.55, 6, 0.12, 3.1, wood)
    box(0, 1.1, 0.004, 6, 2.3, 0.015, dark)
    for a in [-1, 1]:
        box(2.967 * a, 1.17, 1.48, 0.08, 2.34, 2.96, wood if iz else tarp)
    for x in [-2.36, -1.15, 0, 1.25, 2.18]:
        for h in [0.97, 1.42]:
            box(x, 1.95, h, 1.1, 0.285, 0.045, wood)
            for j in range(6):
                bottle(
                    x - 0.45 + r() * 0.9,
                    1.89,
                    h + 0.024,
                    random.choice([green, food, black]),
                )
    # Distant pole lamp with a defined shadow.
    lamp(
        -2.12,
        -3.61,
        4.46,
        545 if not closed else 365,
        "c1dbff" if not closed else "98c4fc",
        0.45,
        (0.1, -1.24, 0.2),
    )


def iza():
    for a in [-1, 1]:
        box(a * 1.834, 0.44, 0.41, 2.198, 0.45, 0.82, walnut)
        box(a * 1.834, 0.4, 0.843, 2.21, 0.55, 0.061, oak, 0.008)
    box(0, 2.07, 1.08, 1.02, 0.12, 2.16, navy)
    box(0.27, 2.0, 1.03, 0.041, 0.08, 0.48, brass, 0.008)
    for i in range(4):
        box(0, 0.18 + i * 0.29, 0.023, 1.396, 0.283, 0.03, walnut)
    for i in range(16):
        u = r() * 5.4 - 2.7
        if abs(u) > 0.81:
            bottle(u, 0.44, 0.875, green)
    for x in [-2.1, -1.22, 0.98, 1.77, 2.53]:
        cyl(x, 0.57, 2.043, 0.009, 1.11, black)
        cyl(x, 0.57, 1.544, 0.157, 0.154, food, 32, 0.043)
        ball(x, 0.57, 1.448, 0.061, bulb)
        lamp(x, 0.57, 1.385, 42, "ffb569", 0.153)
    for a in [-1, 1]:
        x = a * 1.85
        box(x, 0, 0.31, 2.21, 0.095, 0.62, wood)
        for j in range(18):
            box(
                a * (0.811 + j * 0.122),
                -0.041,
                1.342,
                0.024,
                0.056,
                1.463,
                walnut,
                0.003,
            )
        for z in [0.611, 1.019, 1.99]:
            box(x, -0.055, z, 2.24, 0.088, 0.056, walnut, 0.004)
        x = 0.743 * a
        box(x, -0.018, 1.07, 0.109, 0.131, 2.14, wood, 0.005)
        cyl(x, -0.265, 2.016, 0.009, 0.322, dark)
        ball(x, -0.256, 1.609, 0.166, mat("ff4518", 0.48, 0, 4.1)).scale.z = 1.52
        for j in range(-11, 12):
            cyl(
                x,
                -0.256,
                1.609 + 0.021 * j,
                0.168 * math.sqrt(1 - (j / 12) ** 2),
                0.006,
                food,
            )
        for z in [1.361, 1.858]:
            cyl(x, -0.256, z, 0.071, 0.034, black)
        lamp(x, -0.44, 1.57, 22, "ff7f39", 0.164)
    for x in [-2.7, -1.223, 1.02, 2.602]:
        poster(
            x,
            -0.087,
            1.23,
            0.146,
            0.473,
            sign(
                random.choice(
                    [["숯", "불", "구", "이"], ["생", "맥", "주"], ["사", "케"]]
                ),
                "ceb787",
                "472619",
                0.11,
                125,
                426,
            ),
        )
    for j in range(5):
        curtain(
            -0.67 + j * 0.27, -0.41 + j * 0.27, 1.499 + r() * 0.055, 2.09, -0.106, navy
        )
    box(0, -0.097, 0.034, 5.95, 0.161, 0.067, brass, 0.006)
    box(0, 0.31, 2.59, 6, 0.61, 1.2, wood)
    timber_sign()
    for a in [-1, 1]:
        for x in [-2.99, -2.5]:
            rod((x, -1.49 + a * 0.261, 0), (x, -1.49, 0.991), 0.028, walnut, None, 4)
    panel = box(-2.745, -1.602, 0.561, 0.535, 0.054, 0.811, wood, 0.006)
    panel.rotation_euler.x = -0.248
    poster(
        -2.745,
        -1.638,
        0.57,
        0.47,
        0.732,
        sign(
            [
                "저녁꼬치",
                "─────",
                "닭꼬치  3,500",
                "은행구이  4,000",
                "생맥주  4,500",
                "사 케   8,000",
            ],
            "211e18",
            "ebd797",
            0,
            440,
            650,
        ),
    ).rotation_euler.x = -0.248
    for x, y, w in [
        (2.747, -0.41, 0.244),
        (2.54, -0.786, 0.147),
        (-2.721, -0.39, 0.16),
    ]:
        cyl(x, y, w, 0.74 * w, 2 * w, terra, 32, w)
        cyl(x, y, w * 1.925, 1.072 * w, 0.24 * w, terra)
        cyl(x, y, w * 2.06, w, 0.02, soil)
        for j in range(104):
            t = 2 * pi * r()
            dx, dy = cos(t), sin(t)
            L = w * (1 + r() * 2.57)
            width = w * (0.06 + 0.103 * r())
            ht = 0.28 + r()
            verts = []
            for u in [0, 0.36, 0.72, 1]:
                for a in [-1, 1]:
                    b = width * a * sin(u * pi)
                    verts.append(
                        (
                            x + dx * L * 0.66 * u - dy * b,
                            y + dy * L * 0.66 * u + dx * b,
                            2 * w + L * (ht * u + 0.4 * sin(pi * u)),
                        )
                    )
            mesh(
                verts, [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 7, 6)], random.choice(leaves)
            )
    table(-1.21, -0.74)
    table(0.979, -0.673)
    for pose in [
        (-1.93, -0.81, -76),
        (-0.505, -0.75, 82),
        (0.26, -0.585, -102),
        (1.56, -1.958, 40),
    ]:
        chair(*pose)


def tent():
    curtain(-3.04, 3.04, 2.49, 3.19, -0.31, tarp, True)
    curtain(-2.98, 2.98, 2.01, 2.55, -0.289, tarp)
    curtain(-2.98, -2.48, 0, 2.23, 0.046, tarp)
    curtain(2.54, 2.98, 0, 2.23, 0.046, tarp)
    curtain(-2.47, 1.48 if closed else 2.53, 0, 0.896, 0.099, tarp)
    if closed:
        curtain(-2.45, 1.48, 0.79, 2.12, 0.024, tarp)
        for x in [-2.413, -1.217, 0.214, 1.414]:
            rod((x, -0.092, 0.053), (x, -0.092, 2.015), 0.013, dark)
        poster(
            -1.777,
            -0.076,
            1.346,
            0.438,
            0.207,
            sign(["영업 종료"], "e3ddcd", "542628", 0, 488, 212),
        ).rotation_euler.y = 0.093
        box(2, 0.65, 1, 0.91, 0.62, 2, steel, 0.01)
        box(2, 0.327, 1, 0.79, 0.02, 1.76, mat("a3d2df", 0.28, 0, 1.18))
        for z in [0.19, 0.58, 0.952, 1.34]:
            box(2, 0.251, z, 0.747, 0.194, 0.021, white)
            for j in range(7):
                bottle(
                    1.665 + j * 0.099, 0.255, z + 0.016, random.choice([green, food])
                )
        for x in [1.584, 2.397]:
            box(x, 0.205, 1, 0.035, 0.21, 1.881, white)
        lamp(1.997, 0.165, 1.03, 9, "9fdfff", 0.48)
    for x in [-2.93, 2.93, -2.485, 2.485]:
        cyl(x, -0.057, 1.234, 0.019, 2.468, tin)
        for z in [0.27, 0.88, 1.947]:
            cyl(x, -0.057, z, 0.027, 0.058, dark)
    for z in [0.08, 1.971, 2.451]:
        rod((-3, -0.091, z), (3, -0.091, z), 0.021, tin)
    banner()
    for x in [-2.04, -0.24, 1.84]:
        cyl(x, 0.074, 2.03, 0.008, 0.664, black)
        cyl(x, 0.074, 1.777, 0.038, 0.094, dark)
        ball(x, 0.074, 1.698, 0.069, stone if closed else bulb)
        if not closed:
            lamp(x, 0.066, 1.573, 63, "ffae5a", 0.125)
    if not closed:
        box(0, 0.43, 0.898, 5.45, 0.712, 0.083, tin, 0.009)
        for x in [-1.66, 0.16]:
            box(x, 0.345, 1.027, 0.742, 0.432, 0.188, steel, 0.015)
            box(x, 0.345, 1.126, 0.697, 0.392, 0.012, food)
            for i in range(26 if x < 0 else 10):
                u = x + r() * 0.61 - 0.307
                y = 0.195 + r() * 0.27
                rod(
                    (u, y, 1.117),
                    (u + 0.17 * r() - 0.085, y, 1.43 + 0.1 * r()),
                    0.005,
                    oak,
                )
                for j in range(3):
                    box(u, y, 1.14 + j * 0.039, 0.056, 0.056, 0.04, cream, 0.009, r())
        for x in [-0.904]:
            ball(x, 0.35, 1.065, 0.165, brass).scale.z = 0.79
            cyl(x, 0.35, 1.193, 0.114, 0.022, brass)
            rod((x + 0.11, 0.35, 1.053), (x + 0.244, 0.35, 1.22), 0.051, brass, 0.022)
            for j in range(14):

                def arc(i):
                    return (
                        x + 0.131 * cos(i * pi / 14),
                        0.35,
                        1.119 + 0.218 * sin(i * pi / 14),
                    )

                rod(arc(j), arc(j + 1), 0.013, black)
        for j in range(3):
            x = 0.861 + j * 0.268
            cyl(x, 0.341, 1.026, 0.124, 0.171, steel)
            cyl(x, 0.341, 1.122, 0.127, 0.022, tin)
            cyl(x, 0.341, 1.146, 0.035, 0.035, black)
        for x in [-2.19, 1.42]:
            poster(
                x,
                -0.048,
                1.414,
                0.321,
                0.58,
                sign(
                    ["어 묵", "2,000", "우 동", "5,000"],
                    "e2c795",
                    "592216",
                    0.21,
                    310,
                    560,
                ),
            )
        for i in range(7):
            bottle(1.83 + r() * 0.5, 0.25 + r() * 0.24, 0.941, green)
        for x in [-2.24, 0.883]:
            cyl(x, 0.334, 1.061, 0.079, 0.245, tin)
        lamp(-1.29, 1.32, 1.926, 74, "ff8e3f", 0.43)
    for x, y in [(-2.839, -1.186)]:
        box(x, y, 0.236, 0.76, 0.496, 0.472, fabric("rust", [32, 95, 151]), 0.035)
        box(x, y, 0.49, 0.795, 0.529, 0.077, stone, 0.025)
        poster(
            x,
            y - 0.253,
            0.207,
            0.413,
            0.124,
            sign(["얼음 · 냉장"], "24577a", "c8cac7", 0, 460, 135),
        )
        box(x, y - 0.277, 0.402, 0.15, 0.032, 0.14, paper, 0.012)
        for j in [-1, 1]:
            box(x + 0.27 * j, y - 0.261, 0.449, 0.049, 0.011, 0.085, black)
    for i in range(3):
        box(2.79, -0.448, 0.144 + i * 0.292, 0.527, 0.416, 0.282, green, 0.008)
        for j in range(8):
            box(2.565 + j * 0.064, -0.665, 0.144 + i * 0.292, 0.022, 0.026, 0.278, dark)
    if closed:
        table(-0.599, -1.146)
        for pose in [(-1.68, -1.74, 12), (0.72, -1.988, 161)]:
            chair(*pose)
    else:
        lamp(2.9, -3.82, 2.46, 58, "d6e2ff", 2.05, (1.37, -1.38, 0.3))
        lamp(-1.84, -2.4, 2.67, 68, "fff2dc", 1.6, (-1.31, -0.76, 0.41))
        table(-1.329, -0.746)
        table(1.055, -0.714)
        for pose in [
            (-2.044, -0.697, -76),
            (-0.618, -0.624, 102),
            (-1.343, -1.732, -23),
            (0.267, -2.191, 37),
            (1.816, -0.741, 113),
            (1.569, -1.885, 9),
        ]:
            chair(*pose)


def optics(im, seed):
    h, w = 552, 960
    light = im.point([0 if i <= 210 else i for i in range(256)] * 3)
    a = np.array(
        im.filter(ImageFilter.GaussianBlur(0.45)).filter(
            ImageFilter.UnsharpMask(1, 37, 2)
        ),
        np.float32,
    )
    for radius in [6, 18]:
        a += (
            np.asarray(light.filter(ImageFilter.GaussianBlur(radius)), np.float32)
            * 0.11
        )
    y, x = np.ogrid[-1:1:552j, -1:1:960j]
    a *= np.asarray(1 - 0.084 * (x * x + y * y), np.float32)[:, :, None]
    l = a.mean(axis=2, keepdims=True) / 255
    for j, (base_tint, slope) in enumerate([(2, 2), (6, -5), (10, -12)]):
        a[:, :, j] += base_tint + slope * l[:, :, 0]
    a += a * (1 - a / 255) * (a / 255 - 0.5) * 0.15
    gen = np.random.default_rng(seed)
    a += (
        gen.standard_normal((h, w, 1), dtype=np.float32) * (3.65 - 1.6 * l)
        + gen.standard_normal(a.shape, dtype=np.float32) * 1.05
    )
    return Image.fromarray(u8(a))


def build(i):
    global \
        s, \
        iz, \
        closed, \
        rng, \
        wood, \
        walnut, \
        oak, \
        tarp, \
        seat, \
        paper, \
        tin, \
        steel, \
        white, \
        stone, \
        black, \
        dark, \
        rust, \
        asphalt, \
        cream, \
        green, \
        bulb, \
        brass, \
        food, \
        leaves, \
        soil, \
        terra, \
        navy
    b.ops.wm.read_factory_settings(use_empty=True)
    cache.clear()
    chairs.clear()
    iz = i == 3
    closed = i == 5
    random.seed(43 + i)
    rng = np.random.default_rng(43 + i)
    s = b.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 12
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 4
    s.cycles.diffuse_bounces = 2
    s.cycles.sample_clamp_indirect = 4
    s.render.threads_mode = "FIXED"
    s.render.threads = 4
    s.render.resolution_x = 960
    s.render.resolution_y = 552
    s.render.resolution_percentage = 100
    s.render.use_persistent_data = True
    s.view_settings.view_transform = "AgX"
    s.view_settings.look = "AgX - Medium High Contrast"
    s.view_settings.exposure = -0.55
    s.world = D.worlds.new("sky")
    s.world.use_nodes = True
    sky = s.world.node_tree.nodes.get("Background").inputs
    sky[0].default_value = rgb("1a2844")
    sky[1].default_value = 0.02
    cam = obj(
        D.cameras.new("CCTV"),
        [(2.49, -6.32, 4.37), (2.82, -6.65, 4.61), (-2.64, -6.5, 4.66)][i - 3],
    )
    cam.rotation_euler = (
        (Vector((0, -1, 0.849)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    )
    cam.data.lens = [28, 30, 29][i - 3]
    s.camera = cam
    wood = fabric("wood", [112, 69, 42])
    rust = fabric("rust", [103, 104, 101])
    tarp = fabric("tarp", [204, 78, 27])
    walnut = mat("895535", 0.41)
    oak = fabric("wood", [187, 134, 83])
    global table_red, grey, enamel
    seat = walnut if iz else plastic("e01621")
    table_red = plastic("d7242d")
    grey = plastic("a8a6a1")
    enamel = mat("eeeae0", 0.31, 0.17)
    tin = mat("c6c3be", 0.31, 0.71)
    steel = mat("92999d", 0.32, 0.68)
    stone = mat("948e83", 0.71)
    black = mat("141417")
    dark = mat("444341", 0.4, 0.48)
    paper = mat("ddd3b8")
    white = mat("b6b7b4")
    asphalt = mat("242529", 0.76)
    cream = mat("d6a861")
    green = mat("225638", 0.2, 0.24)
    bulb = mat("ffd394", 0.25, 0, 26)
    brass = mat("b68746", 0.29, 0.6)
    food = mat("984720")
    navy = mat("182136")
    terra = mat("994e32")
    soil = mat("27170e")
    leaves = [mat(c) for c in ["375629", "617c37", "294e22", "718748"]]
    alley()
    if iz:
        iza()
    else:
        tent()


def geometry(k):
    from bpy_extras.object_utils import world_to_camera_view

    b.context.view_layer.update()

    def project(x, y):
        u, v, _ = world_to_camera_view(s, s.camera, Vector((x, y, 0)))
        return [u, 1 - v]

    rows = []
    samples = []
    for x in [-2.8, 0, 2.8]:
        for y in [0, -1.5, -3]:
            u, v = project(x, y)
            samples.append((x, y, u, v))
            rows.extend(
                [
                    [x, y, 1, 0, 0, 0, -u * x, -u * y, -u],
                    [0, 0, 0, x, y, 1, -v * x, -v * y, -v],
                ]
            )
    H = np.linalg.svd(rows, full_matrices=False)[2][-1].reshape(3, 3)
    H /= H[2, 2]
    inv = np.linalg.inv(H)
    errors = []
    for x, y, u, v in samples:
        p = inv @ [u, v, 1]
        errors.append(np.linalg.norm(p[:2] / p[2] - [x, y]))
    assert max(errors) < 1e-5
    return dict(
        version=1,
        video=stem(k),
        frame=dict(w=960, h=552, t=0.5),
        H_img2ground=inv.tolist(),
        H_ground2img=H.tolist(),
        ground_fit=dict(
            n_points=9, inlier_ratio=1, rms_cm=100 * np.sqrt(np.mean(np.square(errors)))
        ),
        ground_poly=[
            project(x, y)
            for x, y in [(-2.45, 0), (2.45, 0), (2.45, -2.95), (-2.45, -2.95)]
        ],
        scale=dict(
            method="virtual-3d", reference="가상 3D 골목 실측 좌표", uncertainty_pct=0
        ),
        zone=dict(
            polygon_m=[[-2.8, 0], [2.8, 0], [2.8, -1.5], [-2.8, -1.5]],
            walk_line_m=[[-2.8, -2.32], [2.8, -2.32]],
            store_side="far",
            source="scene-edge",
            basis="가상 3D 골목 가게 전면 벽(Y=0) 기준 · 허가 깊이 1.5m · 보행 확보선 2.32m(시연용 가정)",
            assumed_depth_m=1.5,
            assumed_walk_clear_m=2.0,
        ),
        bev_extent_m=[-3.3, -3.1, 3.3, 0.4],
        quality="good",
        model=dict(
            name="Blender 4.3 Cycles", license="GPL", url="https://www.blender.org/"
        ),
        notes="가상 고정 카메라 · 기물 접지점은 인식 박스 하단 중앙 추정값",
    )


# Seat index, last still frame, first fully displaced frame, initial pose.
motion = {
    "late": [],
    "iza": [(3, 3, 11, (1.1, -1.102, 0))],
    "tent": [
        (2, 3, 7, (-1.27, -1.118, 1)),
        (5, 5, 10, (1.275, -1.094, -12)),
        (3, 7, 12, (0.294, -0.761, -28)),
    ],
}


def render_store(k):
    i = order[k]
    build(i)
    save(scratch / (k + ".geo.json"), geometry(k))
    dest = [(o.location.x, o.location.y, o.rotation_euler.z) for o in chairs]
    s.render.image_settings.color_mode = "RGB"
    s.render.image_settings.compression = 8
    path = tmp / "raw.png"
    last = {"late": 0, "iza": 11, "tent": 12}[k]
    for f in range(8 if closed else 16):
        if f == 0 or 4 <= f <= last:
            for j, start, end, (x, y, angle) in motion[k]:
                t = min(1, max(0, (f - start) / (end - start)))
                u = t * t * (3 - 2 * t)
                X, Y, A = dest[j]
                chairs[j].location = (x + (X - x) * u, y + (Y - y) * u, 0)
                chairs[j].rotation_euler.z = math.radians(angle) * (1 - u) + A * u
            t0 = time.perf_counter()
            b.ops.render.render(write_still=False)
            print("POSE", k, f, round(time.perf_counter() - t0, 3), flush=True)
            D.images["Render Result"].save_render(str(path), scene=s)
            im = Image.open(path).convert("RGB")
        optics(im, i * 100 + f).save(scratch / f"{k}{f}.png", compress_level=1)
    (scratch / (k + ".ready")).write_text("done")


if sys.argv[1] == "render":
    for k in stores:
        (scratch / (k + ".ready")).unlink(missing_ok=True)
    with tempfile.TemporaryDirectory(prefix="nl345_render_") as folder:
        tmp = Path(folder)
        for k in stores:
            render_store(k)


def detect(k, model):
    import cv2, imageio_ffmpeg as ff

    n = 8 if k == "late" else 16
    tmp = scratch
    deadline = time.monotonic() + 1200
    while not (tmp / (k + ".ready")).exists():
        if time.monotonic() > deadline:
            raise TimeoutError(k)
        time.sleep(1)
    images = [
        cv2.imdecode(np.fromfile(tmp / f"{k}{f}.png", np.uint8), 1) for f in range(n)
    ]
    assert all(im.shape == (552, 960, 3) for im in images)
    clips = [(stem(k), images)]
    if k != "late":
        clips.append(("sim_" + k + "_fix", images[::-1]))
    for name, seq in clips:
        writer = ff.write_frames(
            str(tmp / (name + ".mp4")),
            (960, 552),
            fps=4,
            codec="libx264",
            pix_fmt_in="bgr24",
            pix_fmt_out="yuv420p",
            macro_block_size=1,
            output_params=["-threads", "4", "-crf", "12", "-tune", "grain"],
            ffmpeg_log_level="error",
        )
        next(writer)
        for im in seq:
            writer.send(im)
        writer.close()
    frames = []
    for im in run.samples(tmp / (stem(k) + ".mp4"), n):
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


def track(k):
    from statistics import median
    import check_det

    tmp = scratch
    raw = check_det.read(tmp / f"sim_{k}_raw.json")
    g = check_det.read(tmp / (k + ".geo.json"))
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
    for kind, count in [
        ("chair", {"late": 2, "iza": 4, "tent": 6}[k]),
        ("table", 1 if k == "late" else 2),
    ]:
        group = [t for t in tracks if next(iter(t.values()))["c"] == kind]
        group.sort(
            key=lambda t: (len(t), sum(o["s"] for o in t.values())), reverse=True
        )
        print(k, kind, [len(t) for t in group], flush=True)
        group = sorted(group[:count], key=lambda t: center(next(iter(t.values())))[0])
        assert len(group) == count
        for n, t in enumerate(group, 1):
            assert len(t) == len(raw), (k, kind, list(t))
            key = kind[0].upper() + str(n)
            for i in range(len(raw)):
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
                    hits=list(range(len(raw))),
                    static=math.dist(center(t[0]), center(t[len(raw) - 1])) < 0.045,
                )
            )
    clips = [(stem(k), frames)]
    if k != "late":
        clips.append(("sim_" + k + "_fix", frames[::-1]))
    for name, seq in clips:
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
            save(tmp / (name + ext), data)
        save(tmp / (name + ".geo.json"), g)
    for name, _ in clips:
        for ext in (".mp4", ".geo.json", ".det.json", ".json"):
            import shutil

            shutil.copyfile(tmp / (name + ext), OUT / (name + ext))


if sys.argv[1] in ("detect", "track"):
    sys.path.insert(0, str(ROOT / "scripts/detect"))
    import run

    if sys.argv[1] == "detect":
        model = run.load_model()
    errors = []
    for k in stores:
        if sys.argv[1] == "detect":
            detect(k, model)
        try:
            track(k)
        except AssertionError as error:
            print("Review", k, error, flush=True)
            errors.append(k)
    assert not errors, errors


def verify(k):
    import cv2, hashlib, check_det

    names = [stem(k)]
    if k != "late":
        names.append("sim_" + k + "_fix")
    n = 8 if k == "late" else 16
    decoded = []
    for name in names:

        def read(ext):
            return check_det.read(OUT / (name + ext))

        data = read(".det.json")
        assert data == read(".json")
        check_det.check(data, data)
        cap = cv2.VideoCapture(str(OUT / (name + ".mp4")))
        assert cap.get(cv2.CAP_PROP_FPS) == 4 and cap.get(cv2.CAP_PROP_FRAME_COUNT) == n
        codec = int(cap.get(cv2.CAP_PROP_FOURCC)).to_bytes(4, "little")
        pixel = int(cap.get(cv2.CAP_PROP_CODEC_PIXEL_FORMAT)).to_bytes(4, "little")
        assert codec.lower() in (b"h264", b"avc1") and pixel == b"I420"
        images = []
        for f in range(n):
            ok, im = cap.read()
            assert ok and im.shape == (552, 960, 3)
            images.append(im)
        assert not cap.read()[0]
        cap.release()
        assert len(set(hashlib.sha256(im).digest() for im in images)) == n
        decoded.append(images)
        print(name, codec, pixel, n, "distinct frames", flush=True)
        if len(decoded) == 1:
            forward = data["frames"]
            geo = read(".geo.json")
        else:
            assert data["frames"] == forward[::-1] and read(".geo.json") == geo
            errors = [
                np.mean(cv2.absdiff(a, b)) for a, b in zip(decoded[0], images[::-1])
            ]
            assert max(errors) < 5
            print("Reverse mean absolute pixel errors", min(errors), max(errors))


if sys.argv[1] == "verify":
    import subprocess

    sys.path.insert(0, str(ROOT / "scripts/detect"))
    judge = r"""
const Geo=require('./web/geo.js'),assert=require('node:assert/strict')
for(const name of process.argv.slice(1)){
 const p='./web/media/sim_'+name
 const g=require(p+'.geo.json'),d=require(p+'.det.json'),late=name==='late',cam=late?{mode:'zero',closed:true}:{mode:'normal',closed:false}
 const n=late?3:name.includes('iza')?6:8
 const results=d.frames.map(items=>Geo.judge({items,g,...Geo.scenario(g,cam.mode),e:{cam}}))
 const counts=results.map(f=>f.filter(o=>o.v==='out'||o.v==='block').length)
 const moving=d.registered.filter(o=>!o.static).map(o=>o.id)
 console.log(name,JSON.stringify(moving),counts.join(''))
 for(let i=0;i<results.length;i++){
   const row=results[i],items=d.frames[i]
   console.log(i,row.map((o,j)=>items[j].id+'='+o.v+'('+o.q[1].toFixed(2)+')').join(' '))
   assert.equal(row.length,n);assert.equal(new Set(items.map(o=>o.id)).size,n)
   assert(items.every((o,j)=>o.id===d.frames[0][j].id))
   if(late)assert(row.every(o=>o.v==='late'))
   else assert(row.every((o,j)=>items[j].c!=='table'||o.v==='ok'))
 }
 if(!late){
   if(name.endsWith('fix')){
     const out=p.replace('_fix','_out')
     assert.deepEqual(require(out+'.det.json').frames.slice().reverse(),d.frames)
     assert.deepEqual(require(out+'.geo.json'),g)
     results.reverse();counts.reverse()
   }
   assert(results.slice(0,4).flat().every(o=>o.v==='ok'))
   assert(counts.slice(-4).every(x=>x===(n===6?1:3)))
   assert.deepEqual([...new Set(counts)],n===6?[0,1]:[0,1,2,3])
 }
}
"""
    for k in stores:
        verify(k)
        names = [stem(k)[4:]] + ([] if k == "late" else [k + "_fix"])
        subprocess.run(["node", "-e", judge, *names], cwd=ROOT, check=True)
