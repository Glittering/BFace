"""Measure pixels just outside a rounded WebContentsView corner."""
import json, sys
import numpy as np
from PIL import Image

def analyze(path, scale, x, y, radius, fixture):
    pixels = np.asarray(Image.open(path).convert("RGB")).astype(np.int16)
    ox, oy, r = round(x * scale), round(y * scale), round(radius * scale)
    pad = max(8, r + 5)
    crop = pixels[oy:oy + pad, ox:ox + pad]
    yy, xx = np.mgrid[0:pad, 0:pad]
    dist = np.sqrt((xx + 0.5 - r) ** 2 + (yy + 0.5 - r) ** 2)
    ring = (xx < r + 4) & (yy < r + 4) & (dist >= r) & (dist <= r + 2.0)
    refs = []
    if oy >= 4:
        refs.extend(pixels[max(0, oy - 4):max(1, oy - 1), ox + r + 5:ox + r + 15].reshape(-1, 3))
    if ox >= 4:
        refs.extend(pixels[oy + r + 5:oy + r + 15, max(0, ox - 4):max(1, ox - 1)].reshape(-1, 3))
    if not refs:
        return {"ok": False, "error": "cannot-sample-surrounding-surface"}
    background = np.median(np.asarray(refs), axis=0)
    center = pixels[oy + round(80 * scale), ox + round(80 * scale)]
    delta = np.max(np.abs(crop - background), axis=2)
    contaminated = ring & (delta > 12)
    return {
        "ok": True, "image": [int(pixels.shape[1]), int(pixels.shape[0])],
        "scale": scale, "page_origin_px": [ox, oy], "radius_px": r,
        "surrounding_rgb": [round(float(v), 2) for v in background],
        "ring_pixels": int(ring.sum()), "contaminated_pixels": int(contaminated.sum()),
        "center_rgb": center.tolist(), "fixture": fixture,
        "max_ring_delta": round(float(delta[ring].max()), 2),
        "mean_ring_delta": round(float(delta[ring].mean()), 2),
    }

if __name__ == "__main__":
    if len(sys.argv) != 7:
        print(json.dumps({"ok": False, "error": "usage: image scale page_x page_y radius fixture"})); sys.exit(64)
    result = analyze(sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5]), sys.argv[6])
    print(json.dumps(result)); sys.exit(0 if result.get("ok") else 1)
