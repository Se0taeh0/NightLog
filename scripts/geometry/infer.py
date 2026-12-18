"""CPU-only depth cache for the geometry builder. No detections or camera metadata needed."""

import argparse
import sys
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
import torch
from frames import NAMES, REPORT, frame, jpg
from moge.model.v2 import MoGeModel


def infer(model, name):
    start = perf_counter()
    image, t = frame(name)
    h, w = image.shape[:2]
    jpg(REPORT / "frames" / f"{name}.jpg", image)
    ratio = 800 / max(w, h)
    small = cv2.resize(image, (round(w * ratio), round(h * ratio)), interpolation=cv2.INTER_AREA)
    rgb = torch.from_numpy(cv2.cvtColor(small, cv2.COLOR_BGR2RGB)).permute(2, 0, 1)
    result = model.infer(rgb.float() / 255, num_tokens=1400, use_fp16=False)
    k = result["intrinsics"].numpy()
    fov = np.degrees(2 * np.arctan(0.5 / k[0, 0]))
    path = Path(sys.prefix) / "clouds"
    path.mkdir(exist_ok=True)
    np.savez(
        path / f"{name}.npz",
        w=w,
        h=h,
        t=t,
        K=k,
        points=result["points"].numpy(),
        valid=result["mask"].numpy(),
    )
    print(f"{name}: {perf_counter() - start:.2f} s, horizontal FOV {fov:.1f} deg", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("names", nargs="*", default=NAMES)
    args = parser.parse_args()
    torch.set_num_threads(3)
    checkpoint = Path(sys.prefix) / "model.pt"
    model = (
        MoGeModel.from_pretrained(
            checkpoint if checkpoint.exists() else "microsoft/moge-2-vits-normal"
        )
        .cpu()
        .eval()
    )
    for name in args.names:
        if name not in NAMES:
            parser.error(name)
        infer(model, name)
