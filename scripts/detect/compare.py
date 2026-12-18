"""Render two matched before/after frames per video into a supplied report directory."""
import json
from pathlib import Path
import sys

import cv2
import numpy as np

from run import samples


def panel(image, objects, label):
    h, w = image.shape[:2]
    scale = min(900/w, 960/h)
    canvas = cv2.resize(image, (round(w*scale), round(h*scale)))
    h, w = canvas.shape[:2]
    for i, obj in enumerate(objects):
        if obj["c"] == "person":
            continue
        color = (0, 200, 255) if obj["c"] == "table" else (100, 255, 80)
        x, y, r, b = np.rint(np.array(obj["b"])*[w, h, w, h]).astype(int)
        cv2.rectangle(canvas, (x, y), (r, b), color, 1)
        if "foot" in obj:
            cv2.circle(canvas, tuple(np.rint(np.array(obj["foot"])*[w, h]).astype(int)), 3, color, -1)
        tag = obj["c"][0].upper()+str(i+1)
        for ink, width in [((0, 0, 0), 3), (color, 1)]:
            cv2.putText(canvas, tag, (x, max(12, y-2)), 0, .43, ink, width, cv2.LINE_AA)
    cv2.rectangle(canvas, (0, 0), (265, 27), (15, 15, 15), -1)
    cv2.putText(canvas, label, (6, 19), 0, .55, (255, 255, 255), 1, cv2.LINE_AA)
    return canvas


if __name__ == "__main__":
    out = Path(sys.argv[1])
    for arg in sys.argv[2:]:
        video = Path(arg)
        old, new = (json.loads(video.with_suffix(s).read_text())["frames"]
                    for s in (".json", ".det.json"))
        n = len(old)
        for i, image in enumerate(samples(video, n)):
            if i in (n//4, 3*n//4):
                label = f"{video.stem} f{i}  "
                pair = np.hstack([panel(image, old[i], label+"BEFORE"),
                                  panel(image, new[i], label+"AFTER")])
                cv2.imencode(".jpg", pair)[1].tofile(str(out / f"{video.stem}_f{i}.jpg"))
