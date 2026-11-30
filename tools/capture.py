#!/usr/bin/env python3
"""Capture a web page (or one element) as a PNG, for use as B-roll. Prints one line of JSON about what it saved.

  python3 tools/capture.py https://example.com --out broll/example.png
  python3 tools/capture.py https://example.com/post/1 --out shot.png --selector "article" --viewport 1280x800

Only http and https pages. Uses Playwright with the installed Google Chrome (see tools/_venv.py for the one-time setup).
Look at the result before using it: cookie banners and login walls end up in the picture.
"""
import argparse, json, sys
from pathlib import Path
from urllib.parse import urlparse

import _venv
_venv.ensure("playwright")
from playwright.sync_api import sync_playwright, Error as PlaywrightError

MAX_BYTES = 25 * 1024 * 1024


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("url")
    ap.add_argument("--out", required=True)
    ap.add_argument("--selector", help="screenshot only this element")
    ap.add_argument("--viewport", default="1440x900")
    ap.add_argument("--scale", type=float, default=2)
    ap.add_argument("--wait", type=int, default=1500, help="extra milliseconds to let the page settle")
    ap.add_argument("--full-page", action="store_true", help="the whole scrolling page, not just the first screen")
    a = ap.parse_args()

    u = urlparse(a.url)
    if u.scheme not in ("http", "https") or not u.netloc:
        sys.exit("Only http and https addresses can be captured.")
    if not a.viewport.lower().replace("x", "").isdigit():
        sys.exit("--viewport must look like 1440x900")
    w, h = (int(x) for x in a.viewport.lower().split("x"))
    if not (320 <= w <= 3000 and 240 <= h <= 3000) or not 1 <= a.scale <= 3:
        sys.exit("The viewport or scale is out of range.")
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel="chrome")
            try:
                pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=a.scale)
                pg.goto(a.url, wait_until="load", timeout=45000)
                try:
                    pg.wait_for_load_state("networkidle", timeout=8000)   # best effort: busy pages never go fully idle
                except PlaywrightError:
                    pass
                pg.wait_for_timeout(a.wait)
                title = (pg.title() or "").strip()
                if a.selector:
                    loc = pg.locator(a.selector).first
                    loc.wait_for(timeout=10000)
                    loc.scroll_into_view_if_needed()
                    pg.wait_for_timeout(500)
                    loc.screenshot(path=str(out))
                else:
                    pg.screenshot(path=str(out), full_page=a.full_page)
                final = pg.url
            finally:
                b.close()
    except PlaywrightError as e:
        sys.exit(f"Could not capture that page: {str(e).strip().splitlines()[0][:200]}")
    if out.stat().st_size > MAX_BYTES:
        out.unlink()
        sys.exit("The screenshot is larger than 25 MB. Try a smaller viewport, an element selector, or a lower scale.")
    from PIL import Image
    with Image.open(out) as im:
        width, height = im.size
    print(json.dumps({"title": title, "url": final, "width": width, "height": height, "file": str(out)}))


if __name__ == "__main__":
    main()
