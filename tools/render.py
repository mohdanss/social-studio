#!/usr/bin/env python3
"""Render a self-contained HTML file to a PNG at an exact size, failing if a font did not load.

  python3 tools/render.py --html page.html --out post.png --size 1200x627 \
      --font "700 40px 'Bricolage Grotesque'" --font "500 20px Outfit"
"""
import argparse, struct, sys, json, time, uuid
from pathlib import Path
from playwright.sync_api import sync_playwright, Error as PlaywrightError


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    return struct.unpack(">II", head[16:24])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--html", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--size", required=True, help="WIDTHxHEIGHT, e.g. 1200x627")
    ap.add_argument("--font", action="append", default=[], help="CSS font shorthand to verify, repeatable")
    ap.add_argument("--wait", type=int, default=800, help="extra ms to wait after fonts load")
    ap.add_argument('--direct', action='store_true', help='Launch Chrome in this process instead of the app render worker')
    a = ap.parse_args()
    w, h = (int(x) for x in a.size.lower().split("x"))
    html = Path(a.html).resolve()
    out = Path(a.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    queue = Path(__file__).resolve().parents[1] / 'db' / 'render-queue'
    heartbeat = queue / 'heartbeat'
    if not a.direct and heartbeat.exists() and time.time() - heartbeat.stat().st_mtime < 5:
        key = str(uuid.uuid4())
        request = queue / (key + '.request.json')
        response = queue / (key + '.response.json')
        pending = queue / (key + '.tmp')
        pending.write_text(json.dumps(dict(html=str(html), out=str(out), size=a.size, fonts=a.font, wait=a.wait)))
        pending.rename(request)
        deadline = time.monotonic() + 90
        while time.monotonic() < deadline:
            if response.exists():
                result = json.loads(response.read_text())
                response.unlink()
                if result.get('stdout'): print(result['stdout'], end='')
                if not result.get('ok'): sys.exit(result.get('stderr') or 'Render worker failed')
                return
            time.sleep(.2)
        request.unlink(missing_ok=True)
        sys.exit('Render worker timed out. Check that Social Studio is running and try again.')
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
        pg.goto(f"file://{html}", wait_until="networkidle")
        missing = []
        for f in a.font:
            pg.evaluate("f => document.fonts.load(f)", f)
        pg.evaluate("document.fonts.ready")
        pg.wait_for_timeout(a.wait)
        for f in a.font:
            # document.fonts.check() is true when nothing matches, so also require a declared, loaded face.
            ok = pg.evaluate("""f => {
                const m = f.match(/\\d+(?:\\.\\d+)?px\\s+(.+)$/);
                const fam = (m ? m[1] : f).split(',')[0].trim().replace(/^['"]|['"]$/g, '');
                const faces = [...document.fonts].filter(x => x.family.replace(/^['"]|['"]$/g, '') === fam);
                return faces.some(x => x.status === 'loaded');
            }""", f)
            if not ok:
                missing.append(f)
        overflow = pg.evaluate("[document.documentElement.scrollWidth, document.documentElement.scrollHeight]")
        if missing:
            b.close()
            sys.exit(f"FONT NOT LOADED: {missing}. Fix the @font-face or font URL and render again.")
        pg.screenshot(path=str(out))
        b.close()
    got = png_size(out)
    if got != (w, h):
        sys.exit(f"Wrong PNG size {got}, wanted {(w, h)}")
    if overflow[0] > w or overflow[1] > h:
        print(f"WARNING: page content is {overflow[0]}x{overflow[1]}, larger than the canvas; something may be clipped.")
    print(f"OK {out} {w}x{h}, fonts verified: {len(a.font)}")


if __name__ == "__main__":
    try:
        main()
    except PlaywrightError as exc:
        if 'BrowserType.launch' in str(exc):
            sys.exit('Chrome could not start. In sandboxed generation, start Social Studio with ./social.sh app in a normal terminal first; render.py will use its dedicated PNG worker.\n' + str(exc))
        raise
