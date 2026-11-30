#!/usr/bin/env python3
"""Capture a live page (or one element) with Playwright, for use as a post screenshot.

  python3 tools/shot.py https://example.com/#features shot.png --selector "#features"
  python3 tools/shot.py https://example.com shot.png --click "Accept" --click "Pricing"

--click can be repeated; each value is matched against visible text or a button name.
Screenshots are taken at 2x so you can crop them cleanly. Always look at the result before using it.
"""
import argparse
from playwright.sync_api import sync_playwright


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("out")
    ap.add_argument("--selector", help="screenshot only this element")
    ap.add_argument("--click", action="append", default=[], help="text to click before capturing (cookie banners, region pickers)")
    ap.add_argument("--viewport", default="1440x900")
    ap.add_argument("--scale", type=float, default=2)
    ap.add_argument("--wait", type=int, default=2500)
    ap.add_argument("--scroll", help="CSS selector to scroll into view first")
    a = ap.parse_args()
    w, h = (int(x) for x in a.viewport.lower().split("x"))
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chrome")
        pg = b.new_page(viewport={"width": w, "height": h}, device_scale_factor=a.scale)
        pg.goto(a.url, wait_until="networkidle", timeout=60000)
        pg.wait_for_timeout(1500)
        for t in a.click:
            pg.get_by_text(t, exact=True).first.click()
            pg.wait_for_timeout(500)
        if a.scroll:
            pg.evaluate("s => document.querySelector(s).scrollIntoView()", a.scroll)
        pg.wait_for_timeout(a.wait)
        if a.selector:
            loc = pg.locator(a.selector)
            loc.scroll_into_view_if_needed()
            pg.wait_for_timeout(800)
            loc.screenshot(path=a.out)
        else:
            pg.screenshot(path=a.out)
        print("saved", a.out, pg.url)
        b.close()


if __name__ == "__main__":
    main()
