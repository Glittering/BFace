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

    print(json.dumps({
        "ok": False,
        "error": "usage: snapshot <pid> <png> | analyze-snapshot <png> <scale> <x> <y> <width> <gap>",
    }))
    return 64


if __name__ == "__main__":
    sys.exit(main())
