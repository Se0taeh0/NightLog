"""Camera coordinates are right/down/forward. Pixel coordinates are normalized."""

import cv2
import numpy as np


def unit(a):
    return a / np.linalg.norm(a)


def project(H, xy):
    xy = np.atleast_2d(xy)
    q = np.column_stack((xy, np.ones(len(xy)))) @ H.T
    return q[:, :2] / q[:, 2:]


def sample(cloud, regions):
    points = cloud["points"]
    h, w = points.shape[:2]
    pixels = np.array([cloud["w"], cloud["h"]])
    mask = np.zeros((h, w), np.uint8)
    for poly in regions:
        cv2.fillPoly(mask, [np.int32(np.array(poly) * [w, h] / pixels)], 1)
    valid = cloud["valid"] & np.isfinite(points).all(axis=2) & (points[:, :, 2] > 0)
    return points[valid & (mask > 0)].astype(float)


def fit(points):
    """RANSAC restricted to plausible floor normals. Refine by orthogonal regression."""
    rng = np.random.default_rng(42)
    subset = points[rng.choice(len(points), min(3000, len(points)), replace=False)]
    a, b, c = subset[rng.integers(len(subset), size=(3, 512))]
    normals = np.cross(b - a, c - a)
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-10)
    normals *= np.sign(normals[:, 1:2])
    offsets = (normals * a).sum(axis=1)
    ok = (normals[:, 1] > 0.87) & (offsets > 0.25)
    if not np.any(ok):
        raise ValueError("No support for floor")
    normals, offsets = normals[ok], offsets[ok]
    residuals = np.abs(subset @ normals.T - offsets)
    n, d = (arr[(residuals < 0.06).sum(axis=0).argmax()] for arr in (normals, offsets))
    for _ in range(4):
        support = points[np.abs(points @ n - d) < 0.06]
        mid = support.mean(axis=0)
        q = support - mid
        normal = np.linalg.eigh(q.T @ q)[1][:, 0]
        if abs(normal[1]) < 0.87:
            break
        n = normal * np.sign(normal[1])
        d = mid @ n
    return n, d


def camera(K, n, height):
    # n points down, n . camera_point = height
    forward = np.array([0.0, 0.0, 1.0])
    right = unit(np.cross(n, forward))
    along = np.cross(right, n)
    ray = np.linalg.solve(K, [0.5, 1, 1])
    origin = ray * height / (n @ ray)
    world = np.column_stack((right, along, origin))
    return K @ world


def vertical(K, n, d, wh, bottom, top):
    # Solve for the height above the ray/plane intersection nearest to the top ray.
    rays = np.linalg.solve(K, np.column_stack((np.array([bottom, top]) / wh, [1, 1])).T)
    base = rays[:, 0] * d / (n @ rays[:, 0])
    return np.linalg.lstsq(np.column_stack((n, rays[:, 1])), base, rcond=None)[0][0]
