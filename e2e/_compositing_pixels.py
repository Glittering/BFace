#!/usr/bin/env python3
"""Analyze a page marker and the Chrome gap in captured BFace window frames."""
import sys, json, os, glob, shutil, subprocess
import numpy as np
from PIL import Image

def main():
    if len(sys.argv) != 10:
        print(json.dumps({"ok": False, "error": "usage: movie crop scale x y width height frame_dir"}))
        return 64
    movie, crop = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3])
    x, y, width, height = map(float, sys.argv[4:8])
    out = sys.argv[8]
    # Last argument is reserved for an explicit marker color, so the CLI stays unambiguous.
    marker = tuple(map(int, sys.argv[9].split(",")))
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out, exist_ok=True)
    r = subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", movie, "-vf", f"crop={crop}", f"{out}/f%04d.png"],
        capture_output=True, text=True,
    )
    if r.returncode != 0:
        print(json.dumps({"ok": False, "error": "ffmpeg-extract-failed", "detail": r.stderr[-500:]}))
        return 2
    files = sorted(glob.glob(os.path.join(out, "f*.png")))
    if len(files) < 30:
        print(json.dumps({"ok": False, "error": "too-few-frames", "frames": len(files)}))
        return 3

    def marker_ratio(frame, rx, ry, rw, rh):
        px, py = round(rx * scale), round(ry * scale)
        pw, ph = max(1, round(rw * scale)), max(1, round(rh * scale))
        region = frame[py:py + ph, px:px + pw, :]
        if region.size == 0:
            return 0.0
        # H.264 changes exact RGB values slightly; tolerate chroma subsampling.
        m = (region[:, :, 0] > 160) & (region[:, :, 1] < 105) & (region[:, :, 2] > 160)
        return float(m.mean())

    gap_ratios, page_ratios, diffs = [], [], []
    prev = None
    for f in files:
        a = np.asarray(Image.open(f).convert("RGB"))
        if prev is not None:
            diffs.append(float(np.abs(a.astype(np.int16) - prev.astype(np.int16)).mean()))
        prev = a
        gap_ratios.append(marker_ratio(a, x, y, width, height))
        page_ratios.append(marker_ratio(a, x, y + height + 1, width, 8))
    changed = sum(1 for d in diffs if d > 0.25)
    print(json.dumps({
        "ok": True,
        "frames": len(files),
        "gap_marker_frames": sum(1 for v in gap_ratios if v > 0.0005),
        "gap_marker_max_ratio": round(max(gap_ratios, default=0), 6),
        "page_marker_frames": sum(1 for v in page_ratios if v > 0.01),
        "page_marker_median_ratio": round(float(np.median(page_ratios)), 4),
        "changed_frames": changed,
        "diff_max": round(max(diffs, default=0), 3),
    }))
    return 0

if __name__ == "__main__":
    sys.exit(main())
