"""Capture and inspect exact BFace window pixels for compositing boundary E2E."""
import json
import sys

import numpy as np
import Quartz
import AppKit
from PIL import Image


def snapshot_window(pid, out):
    windows = Quartz.CGWindowListCopyWindowInfo(
        Quartz.kCGWindowListOptionOnScreenOnly, Quartz.kCGNullWindowID
    )
    matches = [
        window for window in windows
        if int(window.get("kCGWindowOwnerPID", 0)) == pid
        and int(window.get("kCGWindowLayer", -1)) == 0
        and window.get("kCGWindowBounds")
    ]
    if not matches:
        return {"ok": False, "error": "target-window-not-on-screen"}

    # The process may own utility windows too; choose its largest normal window.
    window = max(
        matches,
        key=lambda item: float(item["kCGWindowBounds"]["Width"])
        * float(item["kCGWindowBounds"]["Height"]),
    )
    window_id = int(window["kCGWindowNumber"])
    image = Quartz.CGWindowListCreateImage(
        Quartz.CGRectNull,
        Quartz.kCGWindowListOptionIncludingWindow,
        window_id,
        Quartz.kCGWindowImageBoundsIgnoreFraming,
    )
    if image is None:
        return {"ok": False, "error": "window-image-capture-failed", "window_id": window_id}

    width = Quartz.CGImageGetWidth(image)
    height = Quartz.CGImageGetHeight(image)
    bounds = window["kCGWindowBounds"]
    scale = width / float(bounds["Width"])
    bitmap = AppKit.NSBitmapImageRep.alloc().initWithCGImage_(image)
    data = bitmap.representationUsingType_properties_(AppKit.NSBitmapImageFileTypePNG, {})
    if not data.writeToFile_atomically_(out, True):
        return {"ok": False, "error": "png-write-failed", "window_id": window_id}

    return {
        "ok": True,
        "window_id": window_id,
        "window_bounds": {
            "x": float(bounds["X"]),
            "y": float(bounds["Y"]),
            "width": float(bounds["Width"]),
            "height": float(bounds["Height"]),
        },
        "image": [width, height],
        "scale": round(scale, 4),
        "path": out,
    }


def analyze_snapshot(path, scale, x, y, width, gap):
    pixels = np.asarray(Image.open(path).convert("RGB"))

    def marker_ratio(rx, ry, rw, rh):
        px, py = round(rx * scale), round(ry * scale)
        pw, ph = max(1, round(rw * scale)), max(1, round(rh * scale))
        region = pixels[py:py + ph, px:px + pw, :]
        if region.size == 0:
            return 0.0
        # Quartz color conversion shifts CSS magenta; use chroma separation,
        # not exact RGB equality, while remaining distinct from the page color.
        red, green, blue = region[:, :, 0], region[:, :, 1], region[:, :, 2]
        marker = (
            (red > 160) & (green < 120) & (blue > 160)
            & ((red - green) > 90) & ((blue - green) > 90)
        )
        return float(marker.mean())

    gap_ratio = marker_ratio(x, y, width, gap)
    page_ratio = marker_ratio(x, y + gap + 1, width, 8)
    return {
        "ok": True,
        "image_size": [int(pixels.shape[1]), int(pixels.shape[0])],
        "gap_marker_ratio": round(gap_ratio, 6),
        "page_marker_ratio": round(page_ratio, 6),
        "gap_marker_present": gap_ratio > 0.0005,
        "page_marker_present": page_ratio > 0.01,
    }


def analyze_theme(path, scale, gap_rect, center, card_rect):
    pixels = np.asarray(Image.open(path).convert("RGB"))
    x, y, width, height = gap_rect
    px, py = round(x * scale), round(y * scale)
    pw, ph = max(1, round(width * scale)), max(1, round(height * scale))
    region = pixels[py:py + ph, px:px + pw, :]
    gap_mean = [int(round(v)) for v in region.reshape(-1, 3).mean(axis=0)] if region.size else None
    gap_std = float(region.std(axis=0).max()) if region.size else None

    cx, cy = round(center[0] * scale), round(center[1] * scale)
    cx = max(0, min(pixels.shape[1] - 1, cx))
    cy = max(0, min(pixels.shape[0] - 1, cy))
    center_rgb = [int(v) for v in pixels[cy, cx, :]]

    # Points just inside each bounding-box corner but outside the 12px rounded
    # card clip: they must stay chrome background, never page fixture color.
    cx0, cy0, cw, ch = card_rect
    corner_points = [
        (cx0 + 1, cy0 + 1), (cx0 + cw - 2, cy0 + 1),
        (cx0 + 1, cy0 + ch - 2), (cx0 + cw - 2, cy0 + ch - 2),
    ]
    corners = []
    for gx, gy in corner_points:
        ix = max(0, min(pixels.shape[1] - 1, round(gx * scale)))
        iy = max(0, min(pixels.shape[0] - 1, round(gy * scale)))
        corners.append([int(v) for v in pixels[iy, ix, :]])

    return {
        "ok": bool(gap_mean),
        "image_size": [int(pixels.shape[1]), int(pixels.shape[0])],
        "gap_mean": gap_mean,
        "gap_std": round(gap_std, 4) if gap_std is not None else None,
        "center": center_rgb,
        "corners": corners,
    }


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "snapshot":
        result = snapshot_window(int(sys.argv[2]), sys.argv[3])
        print(json.dumps(result))
        return 0 if result.get("ok") else 5

    if len(sys.argv) == 8 and sys.argv[1] == "analyze-snapshot":
        _, _, path, scale, x, y, width, gap = sys.argv
        result = analyze_snapshot(
            path, float(scale), float(x), float(y), float(width), float(gap)
        )
        print(json.dumps(result))
        return 0 if result.get("ok") else 6

    if len(sys.argv) == 7 and sys.argv[1] == "analyze-theme":
        _, _, path, scale, gap_json, center_json, card_json = sys.argv
        result = analyze_theme(
            path, float(scale), json.loads(gap_json),
            json.loads(center_json), json.loads(card_json),
        )
        print(json.dumps(result))
        return 0 if result.get("ok") else 7

    print(json.dumps({
        "ok": False,
        "error": "usage: snapshot <pid> <png> | analyze-snapshot <path> <scale> <x> <y> <width> <gap> | analyze-theme <path> <scale> <gapRect> <center> <cardRect>",
    }))
    return 64
    return 64


if __name__ == "__main__":
    sys.exit(main())
