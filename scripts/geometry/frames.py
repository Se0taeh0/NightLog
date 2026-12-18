"""Choose an actual video frame close to the temporal median in the ground region."""

from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
MEDIA = ROOT / "web/media"
REPORT = ROOT.parent / "orchestration/reports/가"
NAMES = ("pocha1", "izakaya", "pocha2", "pocha3", "pocha4", "streetside", "terrace", "haeundae")


def frame(name):
    video = cv2.VideoCapture(str(MEDIA / f"{name}.mp4"))
    indices = np.linspace(0, int(video.get(cv2.CAP_PROP_FRAME_COUNT)) - 1, 19, dtype=int)
    samples = []
    for i in range(indices[-1] + 1):
        if not video.grab():
            raise RuntimeError(f"{name}: cannot decode frame {i}")
        if i in indices:
            samples.append(
                cv2.resize(video.retrieve()[1], (192, 108), interpolation=cv2.INTER_AREA)[38:]
            )
    med = np.median(samples, axis=0)
    index = indices[np.argmin(np.abs(samples - med).mean(axis=(1, 2, 3)))]
    video.set(cv2.CAP_PROP_POS_FRAMES, int(index))
    ok, image = video.read()
    t = index / video.get(cv2.CAP_PROP_FPS)
    video.release()
    if not ok:
        raise RuntimeError(name)
    return image, round(t, 4)


def jpg(path, img):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 95])[1].tobytes())


if __name__ == "__main__":
    for name in NAMES:
        img, t = frame(name)
        print(name, img.shape, t)
        jpg(REPORT / "frames" / f"{name}.jpg", img)
