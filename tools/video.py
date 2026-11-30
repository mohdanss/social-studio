#!/usr/bin/env python3
"""Record a self-contained animated HTML page to a video (post.mp4 when ffmpeg exists, otherwise post.webm).

  python3 tools/video.py --html scene.html --out content/linkedin/leafline/2026-11-24/post --size 1080x1080 --duration 12

--out is the path WITHOUT extension. The page plays in real time from load; recording stops after --duration
seconds, or earlier when the page sets `window.__videoDone = true`. Keep animations to CSS/JS timelines that start on load.
"""
import argparse, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright, Error as PlaywrightError


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", required=True)
    ap.add_argument("--out", required=True, help="output path without extension")
    ap.add_argument("--size", required=True, help="WIDTHxHEIGHT, e.g. 1080x1080")
    ap.add_argument("--duration", type=float, default=10, help="seconds, 3 to 90")
    a = ap.parse_args()
    if not 3 <= a.duration <= 90:
        sys.exit("--duration must be between 3 and 90 seconds")
    w, h = (int(x) for x in a.size.lower().split("x"))
    html = Path(a.html).resolve()
    out = Path(a.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="social-video-"))
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel="chrome")
            ctx = b.new_context(viewport={"width": w, "height": h}, device_scale_factor=1,
                                record_video_dir=str(tmp), record_video_size={"width": w, "height": h})
            pg = ctx.new_page()
            pg.goto(f"file://{html}", wait_until="networkidle")
            pg.evaluate("document.fonts.ready")
            start = time.monotonic()
            while time.monotonic() - start < a.duration:
                if pg.evaluate("window.__videoDone === true"):
                    pg.wait_for_timeout(400)
                    break
                pg.wait_for_timeout(100)
            ctx.close()  # finalises the recording
            b.close()
        raw = next(tmp.glob("*.webm"), None)
        if not raw:
            sys.exit("No video was recorded")
        webm, mp4 = out.with_suffix(".webm"), out.with_suffix(".mp4")
        for old in (webm, mp4):
            old.unlink(missing_ok=True)
        if shutil.which("ffmpeg"):
            r = subprocess.run(["ffmpeg", "-y", "-i", str(raw), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", str(mp4)],
                               capture_output=True, text=True)
            if r.returncode == 0:
                print(f"OK {mp4} {w}x{h} (mp4)")
                return
            print("ffmpeg failed, keeping webm:", r.stderr[-300:])
        shutil.move(str(raw), webm)
        print(f"OK {webm} {w}x{h} (webm: install ffmpeg to get mp4, which LinkedIn, Instagram and Facebook require)")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    try:
        main()
    except PlaywrightError as exc:
        sys.exit("Chrome could not record the video: " + str(exc))
