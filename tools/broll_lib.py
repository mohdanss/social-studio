#!/usr/bin/env python3
"""A post's B-roll library: images, clips and web-page screenshots the editor may show while the speaker talks. Standard library only.

  python3 tools/broll_lib.py list <post folder>      compact catalog (what the editor agent reads to choose B-roll)

Files live in <post folder>/broll/ with a catalog, broll/assets.json. They are git-ignored (screenshots and clips are often
someone else's material). Asset: {"id", "kind": "image"|"video", "file": "broll/x.png", "name", "description" (what it SHOWS: the
editor decides where to use it from this), "source": "upload"|"screenshot", "url", "width", "height", "duration" (video, seconds),
"added"}.
"""
import json, re, sys
from pathlib import Path

ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")
KINDS = ("image", "video")


def broll_dir(folder):
    return Path(folder) / "broll"


def load(folder):
    try:
        data = json.loads((broll_dir(folder) / "assets.json").read_text())
    except (OSError, ValueError):
        data = {}
    items = [a for a in data.get("assets", []) if isinstance(a, dict) and ID_RE.match(str(a.get("id", ""))) and a.get("kind") in KINDS]
    return {"version": 1, "assets": items}


def save(folder, lib):
    d = broll_dir(folder)
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / "assets.json.tmp"
    tmp.write_text(json.dumps(lib, indent=2) + "\n")
    tmp.replace(d / "assets.json")


def get(lib, asset_id):
    return next((a for a in lib["assets"] if a["id"] == asset_id), None)


def path_of(folder, asset):
    return Path(folder) / asset["file"]


def describe(a):
    size = f"{a.get('width', '?')}x{a.get('height', '?')}"
    dur = f" | {a['duration']:.1f}s" if a.get("duration") else ""
    return f"{a['id']} | {a['kind']} | {size}{dur} | {a.get('name', '')} | shows: {a.get('description', '')} | {a.get('source', '')}"


def main():
    if len(sys.argv) == 3 and sys.argv[1] == "list":
        items = load(sys.argv[2])["assets"]
        if not items:
            print("(this post has no B-roll: do not add any)")
        for a in items:
            print(describe(a))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
