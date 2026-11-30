#!/usr/bin/env python3
"""The sound library: music beds and sound effects the video editor can use. Standard library only.

  python3 tools/audio_lib.py list [--kind music|sfx]     compact catalog (what the editor agent reads to choose sounds)
  python3 tools/audio_lib.py path <id>                   where a sound's file is

Files live in audio/music/ and audio/sfx/ with a catalog, audio/library.json. They are git-ignored: licences differ per track, so
what is in your library is your call. SOCIAL_AUDIO_DIR points the tools at a different folder (the tests use this).

Catalog item: {"id", "kind": "music"|"sfx", "file": "music/x.wav", "name", "tags": [...], "mood", "duration": seconds,
               "bpm": number|null, "loop": bool, "license": "where it is from and what it allows", "source": "generated"|"uploaded", "added": "YYYY-MM-DD"}
"""
import json, os, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KINDS = ("music", "sfx")
ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")


def audio_dir():
    return Path(os.environ.get("SOCIAL_AUDIO_DIR") or ROOT / "audio")


def load():
    try:
        lib = json.loads((audio_dir() / "library.json").read_text())
    except (OSError, ValueError):
        lib = {}
    items = [i for i in lib.get("items", []) if isinstance(i, dict) and ID_RE.match(str(i.get("id", ""))) and i.get("kind") in KINDS]
    return {"version": 1, "items": items}


def save(lib):
    d = audio_dir()
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / "library.json.tmp"
    tmp.write_text(json.dumps(lib, indent=2) + "\n")
    tmp.replace(d / "library.json")


def get(lib, sound_id):
    return next((i for i in lib["items"] if i["id"] == sound_id), None)


def path_of(item):
    return audio_dir() / item["file"]


def describe(item):
    bits = [item["id"], item["kind"], f"{item.get('duration', 0):.1f}s"]
    if item.get("bpm"):
        bits.append(f"{item['bpm']:g}bpm")
    bits.append("tags: " + ", ".join(item.get("tags", [])))
    if item.get("mood"):
        bits.append(f"mood: {item['mood']}")
    return " | ".join(bits) + (f" | {item['name']}" if item.get("name") else "")


def main():
    args = sys.argv[1:]
    lib = load()
    if args[:1] == ["list"]:
        kind = args[args.index("--kind") + 1] if "--kind" in args else None
        items = [i for i in lib["items"] if not kind or i["kind"] == kind]
        if not items:
            print("(the sound library is empty: no music or effects are available)")
        for i in items:
            print(describe(i))
    elif args[:1] == ["path"] and len(args) == 2:
        item = get(lib, args[1])
        if not item:
            sys.exit(f"No sound called {args[1]!r}.")
        print(path_of(item))
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
