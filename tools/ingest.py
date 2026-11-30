#!/usr/bin/env python3
"""Phase 1 of the video editor: bring raw footage into a post folder and probe it.

  python3 tools/ingest.py content/instagram/leafline/2026-12-01 --file ~/Movies/raw-take.mov
  python3 tools/ingest.py content/instagram/leafline/2026-12-01            # probe what is already in source/

Raw footage is copied to <post folder>/source/ (git-ignored: it is large). Pass --move to move instead of copy.
The probe is written to <post folder>/edit/probe.json and summarised on screen. Only needs ffprobe (ships with ffmpeg).
"""
import argparse, json, shutil, subprocess, sys
from fractions import Fraction
from pathlib import Path

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}


def probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"ffprobe could not read {path}: {r.stderr.strip() or 'unknown error'}")
    return json.loads(r.stdout)


def summarise(path, info):
    streams = info.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = [s for s in streams if s.get("codec_type") == "audio"]
    if not v:
        sys.exit(f"{path.name} has no video stream.")
    w, h = int(v["width"]), int(v["height"])
    rotation = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd:
            rotation = int(sd["rotation"]) % 360
    if rotation in (90, 270):  # phone footage: stored sideways, displayed rotated
        w, h = h, w
    try:
        fps = float(Fraction(v.get("avg_frame_rate") or v.get("r_frame_rate") or "0"))
    except (ZeroDivisionError, ValueError):
        fps = 0.0
    duration = float(info.get("format", {}).get("duration") or v.get("duration") or 0)
    orientation = "portrait" if h > w else "landscape" if w > h else "square"
    warnings = []
    if not audio:
        warnings.append("no audio track: there is nothing to transcribe")
    if duration <= 0:
        warnings.append("duration is unknown")
    if fps and fps < 24:
        warnings.append(f"low frame rate ({fps:.1f} fps)")
    if min(w, h) < 720:
        warnings.append(f"low resolution ({w}x{h}); 1080x1920 output will be upscaled")
    return {
        "file": path.name,
        "duration": round(duration, 3),
        "width": w, "height": h, "orientation": orientation, "rotation": rotation,
        "fps": round(fps, 3),
        "video_codec": v.get("codec_name"),
        "audio_tracks": len(audio),
        "audio_codec": audio[0].get("codec_name") if audio else None,
        "audio_channels": audio[0].get("channels") if audio else None,
        "size_mb": round(path.stat().st_size / 1_000_000, 1),
        "warnings": warnings,
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", help="post folder, e.g. content/instagram/leafline/2026-12-01")
    ap.add_argument("--file", help="raw footage to bring in (copied to <folder>/source/)")
    ap.add_argument("--move", action="store_true", help="move the file instead of copying it")
    a = ap.parse_args()

    folder = Path(a.folder).expanduser().resolve()
    if not folder.is_dir():
        sys.exit(f"Post folder not found: {folder}\nRegister the post first (node server/cli.js register ...).")
    if not shutil.which("ffprobe"):
        sys.exit("ffprobe not found. Install ffmpeg (https://ffmpeg.org).")
    source = folder / "source"
    source.mkdir(exist_ok=True)

    if a.file:
        src = Path(a.file).expanduser().resolve()
        if not src.is_file():
            sys.exit(f"File not found: {src}")
        if src.suffix.lower() not in VIDEO_EXT:
            sys.exit(f"Unsupported file type {src.suffix!r}. Expected one of: {', '.join(sorted(VIDEO_EXT))}")
        dest = source / src.name
        if dest.exists() and dest.resolve() != src:
            sys.exit(f"{dest} already exists. Rename the file or remove the old one first.")
        if dest.resolve() != src:
            (shutil.move if a.move else shutil.copy2)(src, dest)
            print(f"{'moved' if a.move else 'copied'} {src.name} -> source/{dest.name}")
        files = [dest]
    else:
        files = sorted(p for p in source.iterdir() if p.suffix.lower() in VIDEO_EXT)
        if not files:
            sys.exit(f"No footage in {source}. Pass --file <video>.")

    out = []
    for f in files:
        s = summarise(f, probe(f))
        out.append(s)
        print(f"{s['file']}: {s['duration']:.1f}s, {s['width']}x{s['height']} {s['orientation']}, {s['fps']:g} fps, "
              f"{s['video_codec']}/{s['audio_codec'] or 'no audio'}, {s['size_mb']} MB")
        for w in s["warnings"]:
            print(f"  warning: {w}")

    edit = folder / "edit"
    edit.mkdir(exist_ok=True)
    (edit / "probe.json").write_text(json.dumps({"clips": out}, indent=2) + "\n")
    print(f"probe written to {edit / 'probe.json'}")


if __name__ == "__main__":
    main()
