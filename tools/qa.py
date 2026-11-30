#!/usr/bin/env python3
"""Phase 5 of the video editor: quality-check a rendered video and make pictures the reviewer can look at.

  python3 tools/qa.py content/instagram/leafline/2026-12-01            # checks post.mp4 (or edit/draft.mp4 if there is no post.mp4)
  python3 tools/qa.py content/instagram/leafline/2026-12-01 --file edit/draft.mp4

Checks (each is PASS, WARN or FAIL): the file exists and matches the plan's size and length; audio is present; audio and
video start together and end together (sync); no black frames (the hook above all); no frozen picture; no dead air at the
start, end or middle; loudness near target and no clipping; the render is not older than the plan.

Also writes, in <post folder>/edit/qa/:
  sheet.png            contact sheet of frames at the hook, after each join, mid-zoom and the last frame
  source-framing.png   one full source frame with the crop window drawn on it, so a reviewer can see whether the
                       speaker sits inside the frame (crop mode only)
  qa.json, ../qa.txt   the machine and human reports
Exit code 1 if any check FAILs; WARNs exit 0. Needs ffmpeg and Pillow (see tools/_venv.py).
"""
import argparse, json, re, shutil, subprocess, sys
from pathlib import Path

import _venv
_venv.ensure("PIL")
from PIL import Image, ImageDraw, ImageFont

import edit_plan as ep
from ingest import probe, summarise

# Labels on the contact sheet: the first bold sans found on this machine (macOS, Linux, Windows), else Pillow's own font.
FONTS = ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/Library/Fonts/Arial Bold.ttf",
         "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
         "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", "C:/Windows/Fonts/arialbd.ttf"]
FONT = next((f for f in FONTS if Path(f).is_file()), FONTS[0])
TARGET_LUFS_TOLERANCE = 2.0     # LU either side of the plan's target
TRUE_PEAK_LIMIT = -1.0          # dBFS
BLACK_WARN, BLACK_FAIL_EDGE = 0.3, 0.1      # seconds of black in the middle (warn); at the very start or end (fail)
FREEZE_WARN = 1.5
LEAD_SILENCE_WARN, TRAIL_SILENCE_WARN, MID_SILENCE_WARN = 0.4, 1.0, 0.9
SYNC_TOLERANCE = 0.15           # seconds between audio and video length / start
LENGTH_TOLERANCE = 0.25         # seconds between plan and render
MAX_FRAMES = 9


# --- measuring -------------------------------------------------------------------------------------------------------

def analyse(path):
    """One ffmpeg pass: black frames, frozen picture, silence, loudness. Returns raw measurements."""
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", str(path),
           "-vf", "blackdetect=d=0.1:pix_th=0.10,freezedetect=n=-60dB:d=1.0",
           "-af", "silencedetect=n=-35dB:d=0.5,ebur128=peak=true:framelog=quiet", "-f", "null", "-"]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"ffmpeg could not analyse {path}:\n{r.stderr[-1500:]}")
    log = r.stderr
    black = [(float(a), float(b)) for a, b in re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", log)]
    freeze_starts = [float(x) for x in re.findall(r"freeze_start: ([\d.]+)", log)]
    freeze_durs = [float(x) for x in re.findall(r"freeze_duration: ([\d.]+)", log)]
    frozen = [(s, s + d) for s, d in zip(freeze_starts, freeze_durs)]
    sil_starts = [max(float(x), 0.0) for x in re.findall(r"silence_start: (-?[\d.]+)", log)]
    sil_ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", log)]
    silences = [(s, sil_ends[i] if i < len(sil_ends) else None) for i, s in enumerate(sil_starts)]  # None = runs to the end

    def last(pattern):
        m = re.findall(pattern, log)
        return float(m[-1]) if m else None
    return {"black": black, "frozen": frozen, "silences": silences,
            "lufs": last(r"\bI:\s+(-?[\d.]+) LUFS"), "lra": last(r"\bLRA:\s+(-?[\d.]+) LU"),
            "true_peak": last(r"\bPeak:\s+(-?[\d.]+) dBFS")}


def stream_times(path):
    info = probe(path)
    v = next((s for s in info["streams"] if s["codec_type"] == "video"), None)
    a = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
    num = lambda s, k: float(s.get(k) or 0) if s else None
    return {"v_start": num(v, "start_time"), "v_dur": num(v, "duration"), "a_start": num(a, "start_time"), "a_dur": num(a, "duration"),
            "format_dur": float(info["format"].get("duration") or 0)}


# --- checks ----------------------------------------------------------------------------------------------------------

def run_checks(video, plan, is_draft, m, st, info, plan_mtime, folder=None):
    checks = []

    def add(level, cid, msg):
        checks.append({"level": level, "id": cid, "message": msg})

    _, expected = ep.pieces(plan)
    W, H = plan["output"]["width"], plan["output"]["height"]
    dur = st["format_dur"]

    # size, length, audio
    want = (ep.even_half(W), ep.even_half(H)) if is_draft else (W, H)
    if (info["width"], info["height"]) != want:
        add("FAIL", "size", f"video is {info['width']}x{info['height']} but the plan says {want[0]}x{want[1]}")
    else:
        add("PASS", "size", f"{info['width']}x{info['height']}")
    if abs(dur - expected) > LENGTH_TOLERANCE:
        add("FAIL", "length", f"video is {dur:.2f}s but the plan adds up to {expected:.2f}s")
    else:
        add("PASS", "length", f"{dur:.1f}s (plan {expected:.1f}s)")
    if not info["audio_tracks"]:
        add("FAIL", "audio", "no audio track")
    else:
        # sync: both streams must start together and end together
        problems = []
        if st["a_start"] is not None and st["v_start"] is not None and abs(st["a_start"] - st["v_start"]) > SYNC_TOLERANCE:
            problems.append(f"audio starts {st['a_start'] - st['v_start']:+.2f}s from the video")
        if st["a_dur"] and st["v_dur"] and abs(st["a_dur"] - st["v_dur"]) > SYNC_TOLERANCE:
            problems.append(f"audio is {st['a_dur']:.2f}s, video {st['v_dur']:.2f}s")
        add("FAIL" if problems else "PASS", "sync", "; ".join(problems) if problems else "audio and video start and end together")

    # black frames: the opening matters most
    bad = []
    for a, b in m["black"]:
        if a <= BLACK_FAIL_EDGE:
            add("FAIL", "black-start", f"the video opens on black until {b:.1f}s: the hook frame is empty")
        elif b >= dur - BLACK_FAIL_EDGE:
            add("FAIL", "black-end", f"the video ends on black from {a:.1f}s")
        elif b - a >= BLACK_WARN:
            bad.append(f"{ep.stamp(a)}-{ep.stamp(b)}")
    if bad:
        add("WARN", "black", "black frames at " + ", ".join(bad))
    if not m["black"]:
        add("PASS", "black", "no black frames")
    long_freeze = [(a, b) for a, b in m["frozen"] if b - a >= FREEZE_WARN]
    if long_freeze:
        add("WARN", "frozen", "picture frozen at " + ", ".join(f"{ep.stamp(a)}-{ep.stamp(b)}" for a, b in long_freeze)
            + " (a still slide is fine, a stuck decoder is not)")
    else:
        add("PASS", "frozen", "no frozen picture")

    # dead air
    sil = [(a, b if b is not None else dur) for a, b in m["silences"]]
    lead = next((b - a for a, b in sil if a <= 0.05), 0.0)
    trail = next((b - a for a, b in sil if b >= dur - 0.05 and a > 0.05), 0.0) if sil else 0.0
    if lead > LEAD_SILENCE_WARN:
        add("WARN", "silence-start", f"{lead:.1f}s of silence before the first word: the hook starts late")
    if trail > TRAIL_SILENCE_WARN:
        add("WARN", "silence-end", f"{trail:.1f}s of silence at the end")
    mids = [(a, b) for a, b in sil if a > 0.05 and b < dur - 0.05 and b - a >= MID_SILENCE_WARN]
    if mids:
        add("WARN", "dead-air", "pauses of 0.9s or more at " + ", ".join(f"{ep.stamp(a)} ({b - a:.1f}s)" for a, b in mids))
    if lead <= LEAD_SILENCE_WARN and trail <= TRAIL_SILENCE_WARN and not mids:
        add("PASS", "silence", "no dead air")

    # loudness
    target = plan["audio"]["lufs"]
    if m["lufs"] is None:
        add("WARN", "loudness", "loudness could not be measured")
    elif plan["audio"]["loudnorm"] and abs(m["lufs"] - target) > TARGET_LUFS_TOLERANCE:
        add("WARN", "loudness", f"{m['lufs']:.1f} LUFS, target {target:g} (±{TARGET_LUFS_TOLERANCE:g})")
    else:
        add("PASS", "loudness", f"{m['lufs']:.1f} LUFS")
    if m["true_peak"] is not None and m["true_peak"] > TRUE_PEAK_LIMIT:
        add("WARN", "clipping", f"true peak {m['true_peak']:.1f} dBFS is above {TRUE_PEAK_LIMIT:g}: risk of distortion")

    # sound: say what was mixed, so a reviewer knows what they are hearing
    ev = ep.sound_events(plan)
    if ev["music"] or ev["sfx"]:
        bits = ([f"music {ev['music']['name']} at {ev['music']['volume_db']:g} dB{', ducked under speech' if ev['music']['duck'] else ''}"] if ev["music"] else []) + ([f"{len(ev['sfx'])} effect{'s' if len(ev['sfx']) != 1 else ''}"] if ev["sfx"] else [])
        add("PASS", "sound", ", ".join(bits))

    # b-roll: what is shown over the speaker, and that every file is still there
    shots = ep.broll_events(folder, plan) if folder is not None else []
    if shots:
        gone = [b["name"] for b in shots if not Path(b["path"]).is_file()]
        seconds = sum(b["out_end"] - b["out_start"] for b in shots)
        if gone:
            add("WARN", "broll", f"B-roll file missing for {', '.join(gone)}: the picture could not be shown")
        else:
            add("PASS", "broll", f"{len(shots)} shot{'s' if len(shots) != 1 else ''}, {seconds:.1f}s of {expected:.1f}s over the speaker")

    # freshness
    if video.stat().st_mtime + 1 < plan_mtime:
        add("WARN", "stale", "edit.json is newer than this render: render again before trusting these results")
    return checks


# --- pictures --------------------------------------------------------------------------------------------------------

def frame_times(plan, dur, shots=None):
    """(time, label) pairs worth looking at, on the output timeline."""
    pcs, total = ep.pieces(plan)
    want = [(0.3, "hook")]
    runs = [p for p in pcs if p["run_first"]]
    for n, p in enumerate(runs[1:], 2):
        want.append((p["out_start"] + 0.25, f"after cut {n - 1}"))
    for n, z in enumerate(plan["zooms"], 1):
        p = next((q for q in pcs if q["src_start"] <= z["start"] + 1e-6 and z["end"] <= q["src_end"] + 1e-6 and q["zoom"] > 1), None)
        if p:
            want.append((p["out_start"] + (p["src_end"] - p["src_start"]) / 2, f"zoom {n} (x{z['scale']})"))
    for n, b in enumerate(shots or [], 1):
        want.append(((b["out_start"] + b["out_end"]) / 2, f"b-roll {n}: {b['name']}"))
    want.append((max(dur - 0.3, 0.0), "last frame"))
    want = [(min(max(t, 0.0), max(dur - 0.05, 0.0)), label) for t, label in sorted(want)]
    out = []
    for t, label in want:                           # drop near-duplicates
        if not out or t - out[-1][0] >= 0.4:
            out.append((t, label))
    while len(out) > MAX_FRAMES:                    # thin from the middle, keep first and last
        drop = min(range(1, len(out) - 1), key=lambda i: out[i + 1][0] - out[i - 1][0])
        out.pop(drop)
    return out


def grab(video, t, dest, width):
    """Save the frame at time t. Returns False (and writes nothing) when the video has no frame there."""
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", str(video), "-frames:v", "1",
                    "-vf", f"scale={width}:-2", str(dest)], capture_output=True)
    return Path(dest).is_file()


def font(size):
    try:
        return ImageFont.truetype(FONT, size)
    except OSError:
        return ImageFont.load_default()


def contact_sheet(frames, dest, cols=3, tile_w=360):
    imgs = [(Image.open(p).convert("RGB"), t, label) for p, t, label in frames]
    tile_h = max(i.height for i, _, _ in imgs)
    label_h = 30
    rows = (len(imgs) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * tile_w, rows * (tile_h + label_h)), (24, 24, 24))
    d, f = ImageDraw.Draw(sheet), font(15)
    for n, (img, t, label) in enumerate(imgs):
        x, y = (n % cols) * tile_w, (n // cols) * (tile_h + label_h)
        sheet.paste(img.resize((tile_w, round(img.height * tile_w / img.width))), (x, y))
        d.text((x + 8, y + tile_h + 7), f"{ep.stamp(t)}  {label}", font=f, fill=(235, 235, 235))
    sheet.save(dest)


def source_framing(folder, plan, info_src, dest):
    """A full source frame with the crop window(s) drawn on it. Returns a description, or None when there is nothing to show."""
    if plan["reframe"]["mode"] != "crop":
        return None
    sw, sh = info_src["width"], info_src["height"]
    W, H = plan["output"]["width"], plan["output"]["height"]
    t0 = plan["keep"][0]["start"] + 0.5
    src = folder / plan["source"]
    if not grab(src, t0, dest, 960):
        return None
    img = Image.open(dest).convert("RGB")
    k = img.width / sw
    d, f = ImageDraw.Draw(img), font(14)
    fx, fy = plan["reframe"]["focus_x"], plan["reframe"]["focus_y"]

    def window(z):
        cover = max(W / sw, H / sh) * z                 # source pixels -> output pixels
        w, h = W / cover, H / cover
        x0, y0 = (sw - w) * fx, (sh - h) * fy
        return [x0 * k, y0 * k, (x0 + w) * k, (y0 + h) * k]

    d.rectangle(window(1.0), outline=(60, 220, 90), width=3)
    d.text((window(1.0)[0] + 6, window(1.0)[1] + 6), "frame (no zoom)", font=f, fill=(60, 220, 90))
    zmax = max([z["scale"] for z in plan["zooms"]] or [1.0])
    if zmax > 1:
        d.rectangle(window(zmax), outline=(250, 200, 40), width=3)
        d.text((window(zmax)[0] + 6, window(zmax)[3] - 22), f"tightest zoom x{zmax}", font=f, fill=(250, 200, 40))
    img.save(dest)
    return (f"The whole source frame at {ep.stamp(t0)}. The green box is what the video shows (focus_x {fx}, focus_y {fy}); "
            f"everything outside it is cropped away." + (f" The yellow box is the tightest zoom." if zmax > 1 else ""))


# --- report ----------------------------------------------------------------------------------------------------------

def render_report(video_rel, checks, m, frames, framing):
    status = "FAIL" if any(c["level"] == "FAIL" for c in checks) else "WARN" if any(c["level"] == "WARN" for c in checks) else "PASS"
    lines = [f"QA REPORT  {video_rel}  ->  {status}", ""]
    for level in ("FAIL", "WARN", "PASS"):
        for c in checks:
            if c["level"] == level:
                lines.append(f"  {level:<4}  {c['id']:<14} {c['message']}")
    lines += ["", "LOOK AT"]
    lines.append("  edit/qa/sheet.png  contact sheet: " + ", ".join(f"{ep.stamp(t)} {label}" for _, t, label in frames) if frames
                else "  (no frames could be extracted: the video has no picture to look at)")
    if framing:
        lines.append(f"  edit/qa/source-framing.png  {framing}")
    lines.append("  (what a script cannot judge: is the speaker inside the frame, do captions cover the face or on-screen text, is a zoom soft)")
    return status, "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", help="post folder")
    ap.add_argument("--file", help="video to check, relative to the post folder (default post.mp4, else edit/draft.mp4)")
    a = ap.parse_args()
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg not found. Install ffmpeg (https://ffmpeg.org).")
    folder = Path(a.folder).expanduser().resolve()
    try:
        plan, _ = ep.load_plan(folder)
    except ep.PlanError as e:
        sys.exit(f"edit.json is not valid:\n{e}")

    if a.file:
        video = folder / a.file
    else:
        video = next((p for p in (folder / "post.mp4", folder / "edit" / "draft.mp4") if p.exists()), None)
    if not video or not video.is_file():
        sys.exit("Nothing to check. Render first: python3 tools/edit.py " + a.folder + " [--draft]")
    is_draft = video.name == "draft.mp4"
    rel = video.relative_to(folder)

    info = summarise(video, probe(video))
    st = stream_times(video)
    m = analyse(video)
    plan_mtime = (folder / "edit" / "edit.json").stat().st_mtime
    checks = run_checks(video, plan, is_draft, m, st, info, plan_mtime, folder)

    qa = folder / "edit" / "qa"
    shutil.rmtree(qa, ignore_errors=True)
    qa.mkdir(parents=True)
    frames = []
    # Use the video stream's own length: if audio overruns (a sync fault) there is no picture past it.
    for n, (t, label) in enumerate(frame_times(plan, st["v_dur"] or st["format_dur"], ep.broll_events(folder, plan))):
        p = qa / f"frame-{n:02d}.png"
        if grab(video, t, p, 360):
            frames.append((p, t, label))
    if frames:
        contact_sheet(frames, qa / "sheet.png")
    src_info = summarise(folder / plan["source"], probe(folder / plan["source"]))
    framing = source_framing(folder, plan, src_info, qa / "source-framing.png")

    status, text = render_report(str(rel), checks, m, frames, framing)
    (folder / "edit" / "qa.txt").write_text(text)
    (qa / "qa.json").write_text(json.dumps({"file": str(rel), "status": status, "checks": checks, "metrics": m, "framing": framing,
                                            "frames": [{"t": round(t, 2), "label": l, "path": f"edit/qa/{p.name}"} for p, t, l in frames]}, indent=2) + "\n")
    print(text, end="")
    print(f"report: {folder / 'edit' / 'qa.txt'}")
    sys.exit(1 if status == "FAIL" else 0)


if __name__ == "__main__":
    main()
