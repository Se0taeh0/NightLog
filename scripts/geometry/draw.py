"""Diagnostic views. Orange is frontage, green permit area, cyan walk clearance."""

import cv2
import numpy as np
from frames import REPORT, jpg
from plane import project


def draw(data):
    name = data["video"]
    src = REPORT / "frames" / f"{name}.jpg"
    image = cv2.imdecode(np.frombuffer(src.read_bytes(), np.uint8), cv2.IMREAD_COLOR)
    h, w = image.shape[:2]
    g = np.array(data["H_ground2img"])
    x0, y0, x1, y1 = data["bev_extent_m"]
    r = min(1040 / (x1 - x0), 574 / (y1 - y0))
    bev = np.full((720, 1120, 3), (32, 26, 21), np.uint8)
    z = data["zone"]
    zone = np.array(z["polygon_m"])
    walk = np.array(z["walk_line_m"])
    text = f"{name}   {data['quality'].upper()}   |   grid 0.5 m   |   depth {z['assumed_depth_m']} m   |   +2 m walk"
    if data["quality"] == "poor":
        text += "   -   DO NOT USE"
    for overlay, canvas in [(True, image), (False, bev)]:

        def px(xy, overlay=overlay):
            if overlay:
                pts = project(g, xy) * [w, h]
            else:
                pts = (np.array(xy) - [(x0 + x1) / 2, (y0 + y1) / 2]) * [r, -r] + [560, 351]
            return np.rint(pts).astype(np.int32)

        floor = (
            np.int32(np.array(data["ground_poly"]) * [w, h])
            if overlay
            else px([(x0, y0), (x0, y1), (x1, y1), (x1, y0)])
        )
        grid = canvas.copy()
        for x in np.arange(x0, x1 + 0.01, 0.5):
            cv2.line(grid, *px([(x, y0), (x, y1)]), (189, 159, 109), 1, cv2.LINE_AA)
        for y in np.arange(y0, y1 + 0.01, 0.5):
            cv2.line(grid, *px([(x0, y), (x1, y)]), (189, 159, 109), 1, cv2.LINE_AA)
        mask = cv2.fillPoly(np.zeros(canvas.shape[:2], np.uint8), [floor], 1).astype(bool)
        canvas[mask] = cv2.addWeighted(grid, 0.61, canvas, 0.39, 0)[mask]
        layer = canvas.copy()
        green, orange, blue = (105, 238, 134), (49, 171, 255), (255, 220, 57)
        cv2.fillPoly(layer, [px(zone)], green)
        cv2.addWeighted(canvas, 0.74, layer, 0.26, 0, canvas)
        cv2.polylines(canvas, [px(zone)], True, green, 3, cv2.LINE_AA)
        cv2.line(canvas, *px(zone[:2]), orange, 4, cv2.LINE_AA)
        cv2.line(canvas, *px(walk), blue, 3, cv2.LINE_AA)
        cv2.rectangle(canvas, (0, 0), (canvas.shape[1], 44), (32, 26, 21), -1)
        cv2.putText(
            canvas, text, (18, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.69, (248, 248, 248), 2, cv2.LINE_AA
        )
        legend_y = canvas.shape[0] - 14
        if overlay:
            legend_y = 74
            cv2.rectangle(canvas, (0, 44), (401, 86), (32, 26, 21), -1)
        for x, label, color in [
            (18, "frontage", orange),
            (179, "permit", green),
            (308, "walk", blue),
        ]:
            cv2.putText(
                canvas, label, (x, legend_y), cv2.FONT_HERSHEY_SIMPLEX, 0.68, color, 2, cv2.LINE_AA
            )
        if overlay and np.all(px(walk)[:, 1] >= h):
            cv2.rectangle(canvas, (401, 44), (733, 86), (32, 26, 21), -1)
            cv2.putText(
                canvas,
                "(below frame, see plan)",
                (409, 74),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.68,
                blue,
                2,
                cv2.LINE_AA,
            )
        if not overlay:
            cv2.putText(
                canvas,
                "+X right    +Y away    |    assumed scale",
                (540, 705),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.66,
                (220, 220, 220),
                1,
                cv2.LINE_AA,
            )
        jpg(REPORT / f"{name}_{'overlay' if overlay else 'bev'}.jpg", canvas)
