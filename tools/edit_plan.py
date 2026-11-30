#!/usr/bin/env python3
"""Phase 3 of the video editor: the edit plan (edit/edit.json) and the checks around it. Standard library only.

  python3 tools/edit_plan.py words <post folder>   # write edit/words.txt: the transcript with a time on every word and the gaps marked
  python3 tools/edit_plan.py check <post folder>   # validate edit/edit.json, snap cuts to word boundaries, rewrite it, write edit/edit.report.txt
  python3 tools/edit_plan.py timeline <post folder>  # the plan on the OUTPUT timeline, as JSON (the review screen's player uses this)
  python3 tools/edit_plan.py locate <post folder> 7.2 14  # what is on screen at these output times: source time, words, zoom (JSON)

The planner (the social-editor agent) reads words.txt and writes edit.json. `check` makes that file safe to render:
cuts never clip a word, zooms stay inside kept footage, durations are sane. tools/edit.py imports this module, so the
renderer and the checker always agree on the timeline.

edit.json (times are seconds in the SOURCE footage):
  {
    "version": 1,
    "source": "source/raw-take.mp4",             optional: defaults to the only clip in source/
    "summary": "one line: what was cut and why",
    "output":  {"width": 1080, "height": 1920, "fps": 30},
    "reframe": {"mode": "crop" | "fit", "focus_x": 0.5, "focus_y": 0.5},
    "keep":    [{"start": 4.9, "end": 12.0, "note": "hook"}, ...],      what stays, in playing order
    "zooms":   [{"start": 5.0, "end": 6.5, "scale": 1.15, "note": "..."}],   punch-ins on kept footage
    "captions": {"enabled": true, ...any field in CAPTION_DEFAULTS},
    "broll":   [{"asset": "launch-post", "start": 5.2, "duration": 3, "mode": "cutaway", "fit": "auto", "motion": "zoom-in", "note": "..."}],
    "broll_wanted": [{"at": 9.0, "what": "a screenshot of the announcement page"}],
    "audio":   {"loudnorm": true, "lufs": -14,
                "music": {"track": "lofi-bounce", "volume_db": -12, "fade_in": 0.3, "fade_out": 1.0, "duck": true},     optional bed under the speech
                "sfx":   [{"sound": "pop", "zoom": 1}, {"sound": "whoosh", "join": 1}, {"sound": "ding", "at": 9.0, "volume_db": -8}]}
  }

B-roll is shown while the speaker keeps talking (the audio never changes). "asset" is an id from this post's B-roll list
(python3 tools/broll_lib.py list <post folder>); "start" is source seconds inside kept footage, never in the first second of the
video; "duration" 0.8 to 6 seconds; "mode": "cutaway" (fills the frame: screenshots sit on a blurred backdrop) or "card" (a framed
panel, "position": "top" (default) or "bottom", with the speaker still visible); "fit": "auto" | "cover" | "contain"; "motion": "zoom-in" | "none" (a slow push
on a still; videos use "from": seconds into the clip). "broll_wanted" asks the person for material that would help.

Sounds come from the library (python3 tools/audio_lib.py list). "volume_db" is relative to ordinary speech level: music -12 is a
comfortable bed, -20 barely there, louder than -8 fights the voice; it also dips about 9 dB automatically while someone speaks ("duck"). An effect is anchored to ONE of:
"at" (source seconds, inside kept footage), "join": N (the Nth cut, where run N meets run N+1) or "zoom": N (when zoom N starts),
and "offset" (seconds, -1 to 1) nudges it.
"""
import json, math, re, sys
from pathlib import Path

import audio_lib
import broll_lib

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}

OUTPUT_DEFAULTS = {"width": 1080, "height": 1920, "fps": 30}
REFRAME_DEFAULTS = {"mode": "crop", "focus_x": 0.5, "focus_y": 0.5}
AUDIO_DEFAULTS = {"loudnorm": True, "lufs": -14}
# Heavy sans fonts for burned-in captions, in order of preference. The first that exists is the default; a plan can name
# any other .ttf/.otf file. Covers macOS, common Linux distributions and Windows.
CAPTION_FONTS = [
    "/System/Library/Fonts/Supplemental/Arial Black.ttf",
    "/Library/Fonts/Arial Black.ttf",
    "/usr/share/fonts/truetype/msttcorefonts/Arial_Black.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "C:/Windows/Fonts/ariblk.ttf",
    "C:/Windows/Fonts/arialbd.ttf",
]


def default_caption_font():
    return next((f for f in CAPTION_FONTS if Path(f).is_file()), CAPTION_FONTS[0])


# Look of the burned-in captions. The planner only sets what a style file says to change.
CAPTION_DEFAULTS = {
    "enabled": True,
    "words_per_chunk": 3,        # words on screen at once
    "uppercase": True,
    "strip_punctuation": True,   # drop , . ; : at word ends (keeps ? and !)
    "font": default_caption_font(),  # the first of CAPTION_FONTS found on this machine
    "font_size_pct": 7.2,        # of the video width
    "color": "#FFFFFF",
    "highlight": "#CCFF00",      # the word being said; "" turns the highlight off
    "outline": "#000000",
    "outline_pct": 0.9,          # outline thickness as % of the video width
    "y_pct": 66,                 # vertical centre of the captions, % of the video height (bottom ~20% is covered by app UI)
    "margin_pct": 7,             # side margin, % of the video width
    "max_gap": 0.6,              # seconds of silence that starts a new caption chunk
}

PAD_IN, PAD_OUT = 0.08, 0.15        # breathing room around a kept run of words, bounded by the gap to the neighbouring word
MIN_KEEP, MIN_ZOOM = 0.3, 0.6       # seconds
ZOOM_MIN, ZOOM_MAX = 1.05, 1.5
MAX_ZOOMS_PER_30S = 6
MUSIC_DEFAULTS = {"track": "", "volume_db": -12, "fade_in": 0.3, "fade_out": 1.0, "duck": True}
MUSIC_DB = (-36, -6)
SFX_DEFAULT_DB, SFX_DB = -6, (-30, 0)
MAX_SFX, SFX_PER_30S = 20, 6
BROLL_MIN, BROLL_MAX, BROLL_HOOK, MAX_BROLL, BROLL_COVER_WARN = 0.8, 6.0, 1.0, 12, 0.5
BROLL_MODES, BROLL_FITS, BROLL_MOTIONS, BROLL_POSITIONS = ("cutaway", "card"), ("auto", "cover", "contain"), ("zoom-in", "none"), ("top", "bottom")
MAX_WANTED = 6
TARGET_MIN, TARGET_MAX = 8.0, 60.0  # warn outside this output length (short-form)
GAP_MARK = 0.4                      # words.txt marks silences at least this long


class PlanError(Exception):
    pass


def even_half(n):
    """Half of n, rounded up to an even number: the size of a --draft render."""
    h = int(math.ceil(n / 2))
    return h + (h % 2)


def stamp(t):
    m, s = divmod(max(t, 0.0), 60)
    return f"{int(m)}:{s:04.1f}"


# --- loading ---------------------------------------------------------------------------------------------------------

def load_transcript(folder):
    p = Path(folder) / "edit" / "transcript.json"
    if not p.is_file():
        raise PlanError(f"{p} not found. Run tools/transcribe.py first.")
    return json.loads(p.read_text())


def transcript_words(tr):
    """Flat list of words: {i, word, start, end}."""
    out = []
    for seg in tr["segments"]:
        for w in seg.get("words", []):
            out.append({"i": len(out), "word": w["word"], "start": w["start"], "end": w["end"]})
    return out


def find_source(folder, name=None):
    src = Path(folder) / "source"
    clips = sorted(p for p in src.iterdir() if p.suffix.lower() in VIDEO_EXT) if src.is_dir() else []
    if name:
        for p in clips:
            if name in (p.name, f"source/{p.name}"):
                return p
        raise PlanError(f"Source {name!r} is not in {src}.")
    if len(clips) != 1:
        raise PlanError(f"Expected exactly one clip in {src}, found {len(clips)}. Name it in edit.json as \"source\".")
    return clips[0]


# --- words.txt -------------------------------------------------------------------------------------------------------

def write_words(folder):
    tr = load_transcript(folder)
    lines = [f"# {tr['source']}  ({stamp(tr['duration'])} long, {len(transcript_words(tr))} words)",
             "# Each word is  text@start  in SOURCE seconds. <gap Ns> marks a silence of at least "
             f"{GAP_MARK}s. Every line is one transcript segment, ending with |end.",
             "# Cut times are snapped to word boundaries by `check`, so aim at the words, not at exact fractions.", ""]
    prev_end = 0.0
    for seg in tr["segments"]:
        parts = []
        for w in seg.get("words", []):
            gap = w["start"] - prev_end
            if gap >= GAP_MARK and (parts or prev_end > 0):
                parts.append(f"<gap {gap:.1f}s>")
            parts.append(f"{w['word']}@{w['start']:.2f}")
            prev_end = w["end"]
        lines.append(f"S{seg['id']} " + " ".join(parts) + f" |{prev_end:.2f}")
    out = Path(folder) / "edit" / "words.txt"
    out.write_text("\n".join(lines) + "\n")
    return out


# --- plan: defaults, snapping, checks --------------------------------------------------------------------------------

def _num(v, name, errors):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        errors.append(f"{name} must be a number, got {v!r}")
        return None
    return float(v)


def snap_keep(words, start, end):
    """Snap a requested [start, end] to the words inside it, with padding that never reaches the neighbouring words."""
    inside = [w for w in words if start <= (w["start"] + w["end"]) / 2 <= end]
    if not inside:
        return None
    first, last = inside[0], inside[-1]
    prev = words[first["i"] - 1] if first["i"] > 0 else None
    nxt = words[last["i"] + 1] if last["i"] + 1 < len(words) else None
    s = first["start"] - PAD_IN
    if prev:
        s = max(s, (prev["end"] + first["start"]) / 2)
    e = last["end"] + PAD_OUT
    if nxt:
        e = min(e, (last["end"] + nxt["start"]) / 2)
    return max(s, 0.0), e, first["i"], last["i"]


def normalise(folder, plan):
    """Return (plan, warnings). Raises PlanError listing every problem if the plan cannot be rendered."""
    errors, warnings = [], []
    tr = load_transcript(folder)
    words = transcript_words(tr)
    duration = tr["duration"]
    if not words:
        raise PlanError("The transcript has no words.")

    plan = dict(plan)
    plan["version"] = 1
    plan["source"] = f"source/{find_source(folder, plan.get('source')).name}"
    plan["output"] = {**OUTPUT_DEFAULTS, **(plan.get("output") or {})}
    plan["reframe"] = {**REFRAME_DEFAULTS, **(plan.get("reframe") or {})}
    plan["captions"] = {**CAPTION_DEFAULTS, **(plan.get("captions") or {})}
    plan["audio"] = {**AUDIO_DEFAULTS, **(plan.get("audio") or {})}

    out = plan["output"]
    for k in ("width", "height"):
        if not isinstance(out[k], int) or out[k] < 240 or out[k] > 4320 or out[k] % 2:
            errors.append(f"output.{k} must be an even whole number from 240 to 4320, got {out[k]!r}")
    if not isinstance(out["fps"], (int, float)) or not 12 <= out["fps"] <= 60:
        errors.append(f"output.fps must be 12 to 60, got {out['fps']!r}")
    rf = plan["reframe"]
    if rf["mode"] not in ("crop", "fit"):
        errors.append(f"reframe.mode must be \"crop\" or \"fit\", got {rf['mode']!r}")
    for k in ("focus_x", "focus_y"):
        if _num(rf[k], f"reframe.{k}", errors) is not None and not 0 <= rf[k] <= 1:
            errors.append(f"reframe.{k} must be between 0 and 1")

    # keep: snap each run to word boundaries
    keeps = plan.get("keep")
    if not isinstance(keeps, list) or not keeps:
        errors.append("keep must be a non-empty list of {start, end} runs")
        keeps = []
    snapped = []
    for n, k in enumerate(keeps, 1):
        s, e = _num(k.get("start"), f"keep[{n}].start", errors), _num(k.get("end"), f"keep[{n}].end", errors)
        if s is None or e is None:
            continue
        if not (0 <= s < e <= duration + 0.5):
            errors.append(f"keep[{n}] {s}-{e} is outside the footage (0-{duration:.1f}s) or backwards")
            continue
        sn = snap_keep(words, s, e)
        if not sn:
            errors.append(f"keep[{n}] {s}-{e} contains no spoken words; cut silence by leaving it out, not by keeping it")
            continue
        ns, ne, wi, wj = sn
        if ne - ns < MIN_KEEP:
            errors.append(f"keep[{n}] is only {ne - ns:.2f}s after snapping; merge it into a neighbour or drop it")
            continue
        snapped.append({"start": round(ns, 3), "end": round(ne, 3), "note": str(k.get("note", "")), "first_word": wi, "last_word": wj})
    # no word may be kept twice
    seen = {}
    for n, k in enumerate(snapped, 1):
        for i in range(k["first_word"], k["last_word"] + 1):
            if i in seen:
                errors.append(f"keep runs {seen[i]} and {n} both contain the word {words[i]['word']!r} (at {words[i]['start']:.2f}s); runs must not overlap")
                break
            seen[i] = n
    plan["keep"] = snapped

    # zooms: must sit inside kept footage; clip them to a single run
    zooms, zin = [], plan.get("zooms") or []
    for n, z in enumerate(zin, 1):
        s, e, sc = (_num(z.get("start"), f"zooms[{n}].start", errors), _num(z.get("end"), f"zooms[{n}].end", errors),
                    _num(z.get("scale", 1.15), f"zooms[{n}].scale", errors))
        if None in (s, e, sc):
            continue
        host = next((k for k in snapped if k["start"] - 1e-6 <= s < k["end"]), None)
        if not host:
            warnings.append(f"zooms[{n}] at {s:.1f}s is not inside kept footage; dropped")
            continue
        e = min(e, host["end"])
        if e - s < MIN_ZOOM:
            warnings.append(f"zooms[{n}] is shorter than {MIN_ZOOM}s after fitting the kept run; dropped")
            continue
        if not ZOOM_MIN <= sc <= ZOOM_MAX:
            warnings.append(f"zooms[{n}] scale {sc} clamped to {ZOOM_MIN}-{ZOOM_MAX}")
            sc = min(max(sc, ZOOM_MIN), ZOOM_MAX)
        zooms.append({"start": round(s, 3), "end": round(e, 3), "scale": round(sc, 3), "note": str(z.get("note", ""))})
    zooms.sort(key=lambda z: z["start"])
    for a, b in zip(zooms, zooms[1:]):
        if b["start"] < a["end"]:
            errors.append(f"zooms at {a['start']:.1f}-{a['end']:.1f}s and {b['start']:.1f}-{b['end']:.1f}s overlap")
    plan["zooms"] = zooms
    _normalise_sound(plan, snapped, zooms, errors, warnings)
    _normalise_broll(folder, plan, snapped, errors, warnings)

    cap = plan["captions"]
    if not isinstance(cap["words_per_chunk"], int) or not 1 <= cap["words_per_chunk"] <= 6:
        errors.append("captions.words_per_chunk must be a whole number from 1 to 6")
    for k in ("color", "highlight", "outline"):
        if cap[k] and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(cap[k])):
            errors.append(f"captions.{k} must be a #RRGGBB colour (or \"\" for highlight), got {cap[k]!r}")
    if cap["enabled"] and not Path(cap["font"]).is_file():
        errors.append(f"captions.font {cap['font']!r} does not exist on this machine")
    if not 15 <= float(cap["y_pct"]) <= 90:
        errors.append("captions.y_pct must be between 15 and 90")

    if errors:
        raise PlanError("\n".join(f"- {e}" for e in errors))

    total = sum(k["end"] - k["start"] for k in snapped)
    if total < 1:
        raise PlanError("- the edit is shorter than one second")
    if total < TARGET_MIN:
        warnings.append(f"output is {total:.1f}s; short-form under {TARGET_MIN:g}s rarely lands")
    if total > TARGET_MAX:
        warnings.append(f"output is {total:.1f}s; Reels and Shorts perform best under {TARGET_MAX:g}s")
    if len(zooms) > MAX_ZOOMS_PER_30S * max(total / 30, 1):
        warnings.append(f"{len(zooms)} zooms in {total:.0f}s is busy; the style rule is at most {MAX_ZOOMS_PER_30S} per 30s")
    if [k["start"] for k in snapped] != sorted(k["start"] for k in snapped):
        warnings.append("keep runs are out of source order: the edit rearranges the footage. Check it is intentional")
    return plan, warnings


# --- B-roll: pictures and clips shown while the speaker keeps talking ---------------------------------------------------

def _normalise_broll(folder, plan, keep, errors, warnings):
    lib = broll_lib.load(folder)
    ids = [a["id"] for a in lib["assets"]]
    starts, total = _run_starts(keep)
    raw = plan.get("broll") or []
    if not isinstance(raw, list):
        errors.append("broll must be a list")
        raw = []
    clean = []
    for n, e in enumerate(raw, 1):
        if not isinstance(e, dict):
            errors.append(f"broll[{n}] must be an object")
            continue
        asset = broll_lib.get(lib, str(e.get("asset", "")))
        if not asset:
            errors.append(f"broll[{n}].asset {e.get('asset')!r} is not in this post's B-roll. Available: {', '.join(ids) or 'none (this post has no B-roll: add none)'}")
            continue
        start = e.get("start")
        dur = e.get("duration", (e["end"] - start) if _is_num(e.get("end")) and _is_num(start) else 3.0)
        mode, fit, motion = e.get("mode", "cutaway"), e.get("fit", "auto"), e.get("motion", "zoom-in" if asset["kind"] == "image" else "none")
        frm = e.get("from", 0)
        pos = e.get("position", "top")
        bad = [m for m, ok in ((f"broll[{n}].start must be a number of source seconds", _is_num(start)),
                               (f"broll[{n}].duration must be a number of seconds", _is_num(dur)),
                               (f"broll[{n}].mode must be one of: {', '.join(BROLL_MODES)}", mode in BROLL_MODES),
                               (f"broll[{n}].fit must be one of: {', '.join(BROLL_FITS)}", fit in BROLL_FITS),
                               (f"broll[{n}].motion must be one of: {', '.join(BROLL_MOTIONS)}", motion in BROLL_MOTIONS),
                               (f"broll[{n}].position must be one of: {', '.join(BROLL_POSITIONS)}", pos in BROLL_POSITIONS),
                               (f"broll[{n}].from must be a number of seconds, 0 or more", _is_num(frm) and frm >= 0)) if not ok]
        if bad:
            errors.extend(bad)
            continue
        host = next((i for i, k in enumerate(keep) if k["start"] - 1e-6 <= start < k["end"]), None)
        if host is None:
            warnings.append(f"broll[{n}] at {start:.1f}s is not inside kept footage; dropped")
            continue
        room = keep[host]["end"] - start
        if asset["kind"] == "video":
            room = min(room, max(asset.get("duration", 0) - frm, 0))
        if dur > BROLL_MAX:
            warnings.append(f"broll[{n}] is {dur:.1f}s; shortened to the {BROLL_MAX:g}s maximum")
            dur = BROLL_MAX
        if dur > room + 1e-6:
            warnings.append(f"broll[{n}] runs out of {'footage' if room < keep[host]['end'] - start else 'the kept run'} after {room:.1f}s; shortened")
            dur = room
        if dur < BROLL_MIN:
            warnings.append(f"broll[{n}] would last only {max(dur, 0):.1f}s (the minimum is {BROLL_MIN:g}s); dropped")
            continue
        out_start = starts[host] + start - keep[host]["start"]
        if out_start < BROLL_HOOK - 1e-6:
            errors.append(f"broll[{n}] starts at {out_start:.1f}s of the video: keep the first {BROLL_HOOK:g}s on the speaker, the hook needs their face")
            continue
        clean.append({"asset": asset["id"], "start": round(start, 3), "duration": round(dur, 3), "mode": mode, "fit": fit, "motion": motion,
                      "from": frm, "position": pos, "note": str(e.get("note", "")), "_out": out_start})
    clean.sort(key=lambda x: x["_out"])
    for a, b in zip(clean, clean[1:]):
        if b["_out"] < a["_out"] + a["duration"] - 1e-6:
            errors.append(f"B-roll at {a['_out']:.1f}s and at {b['_out']:.1f}s overlap")
    if len(clean) > MAX_BROLL:
        errors.append(f"{len(clean)} B-roll shots is far too many; the limit is {MAX_BROLL}")
    covered = sum(c["duration"] for c in clean)
    if total and covered / total > BROLL_COVER_WARN:
        warnings.append(f"B-roll covers {covered / total:.0%} of the video; the speaker should be on screen most of the time")
    plan["broll"] = [{k: v for k, v in c.items() if k != "_out"} for c in clean]

    wanted = []
    for w in plan.get("broll_wanted") or []:
        what = str(w.get("what", "")).strip() if isinstance(w, dict) else ""
        if 3 <= len(what) <= 160:
            wanted.append({"at": round(float(w["at"]), 2) if _is_num(w.get("at")) else None, "what": what})
    plan["broll_wanted"] = wanted[:MAX_WANTED]


def broll_events(folder, plan):
    """B-roll placements resolved to files and OUTPUT times, for the renderer and the review screen."""
    lib = broll_lib.load(folder)
    starts, total = _run_starts(plan["keep"])
    events = []
    for index, e in enumerate(plan.get("broll", [])):
        asset = broll_lib.get(lib, e["asset"])
        host = next(i for i, k in enumerate(plan["keep"]) if k["start"] - 1e-6 <= e["start"] < k["end"])
        t0 = starts[host] + e["start"] - plan["keep"][host]["start"]
        events.append({"index": index, "asset": asset["id"], "name": asset.get("name", asset["id"]), "kind": asset["kind"], "path": str(broll_lib.path_of(folder, asset)),
                       "width": asset.get("width"), "height": asset.get("height"), "out_start": round(t0, 3), "out_end": round(min(t0 + e["duration"], total), 3),
                       "mode": e["mode"], "fit": e["fit"], "motion": e["motion"], "from": e["from"], "position": e.get("position", "top"), "note": e["note"]})
    events.sort(key=lambda x: x["out_start"])
    return events


# --- sound: music bed and effects --------------------------------------------------------------------------------------

def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _run_starts(keep):
    """Output start time of each kept run."""
    out, t = [], 0.0
    for k in keep:
        out.append(t)
        t += k["end"] - k["start"]
    return out, t


def _normalise_sound(plan, keep, zooms, errors, warnings):
    audio = plan["audio"]
    library = audio_lib.load()
    starts, total = _run_starts(keep)
    music_ids = [i["id"] for i in library["items"] if i["kind"] == "music"]
    sfx_ids = [i["id"] for i in library["items"] if i["kind"] == "sfx"]

    m = audio.pop("music", None)
    if isinstance(m, str):
        m = {"track": m}
    if m:
        if not isinstance(m, dict):
            errors.append("audio.music must be an object like {\"track\": \"lofi-bounce\"}")
        else:
            cfg = {**MUSIC_DEFAULTS, **m}
            item = audio_lib.get(library, str(cfg["track"]))
            if not item or item["kind"] != "music":
                errors.append(f"audio.music.track {cfg['track']!r} is not a music track in the library. Available: {', '.join(music_ids) or 'none (the library has no music)'}")
            if not _is_num(cfg["volume_db"]) or not MUSIC_DB[0] <= cfg["volume_db"] <= MUSIC_DB[1]:
                errors.append(f"audio.music.volume_db must be a number from {MUSIC_DB[0]} to {MUSIC_DB[1]}, got {cfg['volume_db']!r}")
            for k in ("fade_in", "fade_out"):
                if not _is_num(cfg[k]) or not 0 <= cfg[k] <= 5:
                    errors.append(f"audio.music.{k} must be a number of seconds from 0 to 5")
            if not isinstance(cfg["duck"], bool):
                errors.append("audio.music.duck must be true or false")
            if not errors:
                audio["music"] = {k: cfg[k] for k in MUSIC_DEFAULTS}

    raw = audio.get("sfx") or []
    if not isinstance(raw, list):
        errors.append("audio.sfx must be a list")
        raw = []
    clean = []
    for n, e in enumerate(raw, 1):
        if not isinstance(e, dict):
            errors.append(f"audio.sfx[{n}] must be an object")
            continue
        item = audio_lib.get(library, str(e.get("sound", "")))
        if not item or item["kind"] != "sfx":
            errors.append(f"audio.sfx[{n}].sound {e.get('sound')!r} is not a sound effect in the library. Available: {', '.join(sfx_ids) or 'none (the library has no effects)'}")
            continue
        anchors = [k for k in ("at", "join", "zoom") if k in e]
        if len(anchors) != 1:
            errors.append(f"audio.sfx[{n}] needs exactly one of \"at\" (source seconds), \"join\" (cut number) or \"zoom\" (zoom number); it has {len(anchors)}")
            continue
        vol, off = e.get("volume_db", SFX_DEFAULT_DB), e.get("offset", 0)
        if not _is_num(vol) or not SFX_DB[0] <= vol <= SFX_DB[1]:
            errors.append(f"audio.sfx[{n}].volume_db must be a number from {SFX_DB[0]} to {SFX_DB[1]}")
            continue
        if not _is_num(off) or not -1 <= off <= 1:
            errors.append(f"audio.sfx[{n}].offset must be a number of seconds from -1 to 1")
            continue
        kind, v = anchors[0], e[anchors[0]]
        entry = {"sound": item["id"], kind: v, "volume_db": vol, "offset": off, "note": str(e.get("note", ""))}
        if kind == "at":
            if not _is_num(v) or not any(k["start"] - 1e-6 <= v < k["end"] for k in keep):
                warnings.append(f"audio.sfx[{n}] at {v!r} is not inside kept footage; dropped")
                continue
        else:
            limit = len(keep) - 1 if kind == "join" else len(zooms)
            if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= limit:
                warnings.append(f"audio.sfx[{n}] {kind} {v!r} does not exist (there {'is' if limit == 1 else 'are'} {limit}); dropped")
                continue
        clean.append(entry)
    if len(clean) > MAX_SFX:
        errors.append(f"{len(clean)} sound effects is far too many; the limit is {MAX_SFX}")
    elif len(clean) > SFX_PER_30S * max(total / 30, 1):
        warnings.append(f"{len(clean)} sound effects in {total:.0f}s is busy; the style rule is at most {SFX_PER_30S} per 30s")
    audio["sfx"] = clean


def sound_events(plan):
    """The music bed and the effects, resolved to files and OUTPUT times, for the renderer and the review screen."""
    library = audio_lib.load()
    audio = plan["audio"]
    starts, total = _run_starts(plan["keep"])

    def out_time(kind, v):
        if kind == "at":
            i = next(i for i, k in enumerate(plan["keep"]) if k["start"] - 1e-6 <= v < k["end"])
            return starts[i] + v - plan["keep"][i]["start"]
        if kind == "join":
            return starts[v]
        z = plan["zooms"][v - 1]
        i = next(i for i, k in enumerate(plan["keep"]) if k["start"] - 1e-6 <= z["start"] < k["end"])
        return starts[i] + z["start"] - plan["keep"][i]["start"]

    music = None
    if audio.get("music"):
        item = audio_lib.get(library, audio["music"]["track"])
        music = {**audio["music"], "name": item.get("name", item["id"]), "path": str(audio_lib.path_of(item)), "duration": item.get("duration", 0)}
    sfx = []
    for index, e in enumerate(audio.get("sfx", [])):
        item = audio_lib.get(library, e["sound"])
        kind = next(k for k in ("at", "join", "zoom") if k in e)
        t = min(max(out_time(kind, e[kind]) + e.get("offset", 0), 0.0), max(total - 0.05, 0.0))
        sfx.append({"index": index, "sound": e["sound"], "name": item.get("name", item["id"]), "path": str(audio_lib.path_of(item)), "out": round(t, 3),
                    "volume_db": e["volume_db"], "note": e.get("note", "")})
    sfx.sort(key=lambda x: x["out"])
    return {"music": music, "sfx": sfx}


# --- timeline --------------------------------------------------------------------------------------------------------

def pieces(plan):
    """Cut the kept runs further at zoom edges. Each piece: src_start, src_end, zoom, out_start, first/last of its run."""
    out, t = [], 0.0
    for run in plan["keep"]:
        edges = {run["start"], run["end"]}
        for z in plan["zooms"]:
            for x in (z["start"], z["end"]):
                if run["start"] < x < run["end"]:
                    edges.add(x)
        edges = sorted(edges)
        for n, (a, b) in enumerate(zip(edges, edges[1:])):
            zoom = next((z["scale"] for z in plan["zooms"] if z["start"] <= a + 1e-6 and b <= z["end"] + 1e-6), 1.0)
            out.append({"src_start": a, "src_end": b, "zoom": zoom, "out_start": t,
                        "run_first": n == 0, "run_last": n == len(edges) - 2})
            t += b - a
    return out, t


def output_words(folder, plan):
    """Transcript words that survive the cut, on the OUTPUT timeline."""
    words = transcript_words(load_transcript(folder))
    spans, t = [], 0.0
    for run in plan["keep"]:
        spans.append((run["start"], run["end"], t))
        t += run["end"] - run["start"]
    res = []
    for w in words:
        mid = (w["start"] + w["end"]) / 2
        for s, e, o in spans:
            if s <= mid <= e:
                res.append({"word": w["word"], "start": o + max(w["start"], s) - s, "end": o + min(w["end"], e) - s})
                break
    return res


def caption_chunks(owords, cfg):
    """Group output words into caption chunks; each chunk is a list of words. Breaks at sentence ends and long silences."""
    chunks, cur = [], []
    for w in owords:
        text = w["word"]
        if cfg["strip_punctuation"]:
            text = re.sub(r"^[,.;:]+|[,.;:]+$", "", text)
        if cfg["uppercase"]:
            text = text.upper()
        if not text:
            continue
        w = {**w, "text": text}
        if cur and (len(cur) >= cfg["words_per_chunk"] or w["start"] - cur[-1]["end"] > cfg["max_gap"]):
            chunks.append(cur)
            cur = []
        cur.append(w)
        if re.search(r"[.?!]$", w["word"]):
            chunks.append(cur)
            cur = []
    if cur:
        chunks.append(cur)
    return chunks


# --- reading and reporting -------------------------------------------------------------------------------------------

def load_plan(folder):
    """Read edit/edit.json and return the normalised plan and warnings. Raises PlanError."""
    p = Path(folder) / "edit" / "edit.json"
    if not p.is_file():
        raise PlanError(f"{p} not found. Plan the edit first (node server/cli.js plan-edit {folder}).")
    try:
        raw = json.loads(p.read_text())
    except json.JSONDecodeError as e:
        raise PlanError(f"edit.json is not valid JSON: {e}")
    return normalise(folder, raw)


def report(folder, plan, warnings):
    words = transcript_words(load_transcript(folder))
    _, total = pieces(plan)
    lines = [f"EDIT REPORT  {plan['source']}  ->  {plan['output']['width']}x{plan['output']['height']}, {total:.1f}s "
             f"(from {load_transcript(folder)['duration']:.1f}s of footage)"]
    if plan.get("summary"):
        lines.append(f"Plan: {plan['summary']}")
    lines += ["", "KEPT"]
    out_t = 0.0
    for n, k in enumerate(plan["keep"], 1):
        text = " ".join(w["word"] for w in words[k["first_word"]:k["last_word"] + 1])
        lines.append(f"  {n}. src {stamp(k['start'])}-{stamp(k['end'])} -> out {stamp(out_t)}  {k['note'] + ': ' if k['note'] else ''}{text}")
        out_t += k["end"] - k["start"]
    lines += ["", "CUT"]
    prev = 0
    kept_idx = sorted((k["first_word"], k["last_word"]) for k in plan["keep"])
    gaps = []
    for a, b in kept_idx:
        if a > prev:
            gaps.append((prev, a - 1))
        prev = b + 1
    if prev < len(words):
        gaps.append((prev, len(words) - 1))
    for a, b in gaps:
        lines.append(f"  {stamp(words[a]['start'])}-{stamp(words[b]['end'])}  \"{' '.join(w['word'] for w in words[a:b + 1])}\"")
    if not gaps:
        lines.append("  (no spoken words cut; only silence at the edges)")
    if plan["zooms"]:
        lines += ["", "ZOOMS"] + [f"  {stamp(z['start'])}-{stamp(z['end'])} x{z['scale']}  {z['note']}" for z in plan["zooms"]]
    broll = broll_events(folder, plan)
    if broll or plan["broll_wanted"]:
        lines += ["", "B-ROLL"] + [f"  {stamp(b['out_start'])}-{stamp(b['out_end'])}  {b['name']} ({b['mode']}, {b['kind']})  {b['note']}" for b in broll]
        for w in plan["broll_wanted"]:
            when = " at " + stamp(w["at"]) if w["at"] is not None else ""
            lines.append(f"  wanted{when}: {w['what']}")
    ev = sound_events(plan)
    if ev["music"] or ev["sfx"]:
        lines += ["", "SOUND"]
        if ev["music"]:
            m = ev["music"]
            lines.append(f"  music: {m['name']} ({m['track']}) at {m['volume_db']:g} dB{', ducked under speech' if m['duck'] else ''}")
        lines += [f"  {stamp(e['out'])}  {e['name']} ({e['volume_db']:g} dB)  {e['note']}" for e in ev["sfx"]]
    if warnings:
        lines += ["", "WARNINGS"] + [f"  ! {w}" for w in warnings]
    return "\n".join(lines) + "\n"


# --- output timeline, for the review screen ------------------------------------------------------------------------

def _text(words, a, b):
    return " ".join(w["word"] for w in words[a:b + 1])


def timeline(folder):
    """The validated plan on the output timeline: runs, the words cut between them, zooms, and the settings in effect."""
    plan, warnings = load_plan(folder)
    words = transcript_words(load_transcript(folder))
    _, total = pieces(plan)
    runs, t = [], 0.0
    for n, k in enumerate(plan["keep"], 1):
        d = k["end"] - k["start"]
        runs.append({"n": n, "out_start": round(t, 3), "out_end": round(t + d, 3), "src_start": k["start"], "src_end": k["end"],
                     "note": k["note"], "text": _text(words, k["first_word"], k["last_word"])})
        t += d
    cuts = []
    first, last = plan["keep"][0], plan["keep"][-1]
    if first["first_word"] > 0:
        cuts.append({"kind": "start", "at": 0.0, "text": _text(words, 0, first["first_word"] - 1)})
    for a, b, run in zip(plan["keep"], plan["keep"][1:], runs[1:]):
        gap = (a["last_word"] + 1, b["first_word"] - 1)
        cuts.append({"kind": "join", "at": run["out_start"], "text": _text(words, *gap) if gap[0] <= gap[1] else ""})
    if last["last_word"] < len(words) - 1:
        cuts.append({"kind": "end", "at": round(total, 3), "text": _text(words, last["last_word"] + 1, len(words) - 1)})
    zooms = []
    for z in plan["zooms"]:
        r = next(r for r in runs if r["src_start"] - 1e-6 <= z["start"] < r["src_end"])
        zooms.append({"start": round(r["out_start"] + z["start"] - r["src_start"], 3), "end": round(r["out_start"] + z["end"] - r["src_start"], 3),
                      "scale": z["scale"], "note": z["note"]})
    cap = plan["captions"]
    ev = sound_events(plan)
    sound = {"music": {k: v for k, v in ev["music"].items() if k != "path"} if ev["music"] else None,
             "sfx": [{"index": e["index"], "at": e["out"], "sound": e["sound"], "name": e["name"], "volume_db": e["volume_db"], "note": e["note"]} for e in ev["sfx"]]}
    broll = [{k: v for k, v in e.items() if k != "path"} for e in broll_events(folder, plan)]
    return {"duration": round(total, 3), "source": plan["source"], "summary": plan.get("summary", ""), "sound": sound, "broll": broll, "broll_wanted": plan["broll_wanted"],
            "output": plan["output"], "reframe": plan["reframe"], "audio": plan["audio"],
            "captions": {k: cap[k] for k in ("enabled", "words_per_chunk", "uppercase", "highlight", "y_pct")},
            "runs": runs, "cuts": cuts, "zooms": zooms, "warnings": warnings}


def locate(folder, times, radius=1.5):
    """For each output time: which run it is in, the matching source time, the words spoken around it, and any zoom."""
    tl = timeline(folder)
    words = transcript_words(load_transcript(folder))
    out = []
    for t in times:
        run = next((r for r in tl["runs"] if r["out_start"] <= t <= r["out_end"]), tl["runs"][-1] if t > tl["duration"] else tl["runs"][0])
        src = run["src_start"] + (min(max(t, run["out_start"]), run["out_end"]) - run["out_start"])
        near = [w for w in words if run["src_start"] - 0.2 <= (w["start"] + w["end"]) / 2 <= run["src_end"] + 0.2 and abs((w["start"] + w["end"]) / 2 - src) <= radius]
        at = min(near, key=lambda w: abs((w["start"] + w["end"]) / 2 - src), default=None)
        zoom = next((z for z in tl["zooms"] if z["start"] <= t <= z["end"]), None)
        br = next((b for b in tl["broll"] if b["out_start"] <= t <= b["out_end"]), None)
        out.append({"output_time": round(t, 2), "source_time": round(src, 2), "run": run["n"], "run_note": run["note"], "broll": br["name"] if br else None,
                    "word_at": at["word"] if at else None,
                    "words_around": " ".join((f"[{w['word']}]" if w is at else w["word"]) for w in near), "zoom": zoom["scale"] if zoom else None})
    return out


def cmd_check(folder):
    try:
        plan, warnings = load_plan(folder)
    except PlanError as e:
        print(f"edit.json is not valid:\n{e}", file=sys.stderr)
        return 1
    edit = Path(folder) / "edit"
    (edit / "edit.json").write_text(json.dumps(plan, indent=2) + "\n")
    text = report(folder, plan, warnings)
    (edit / "edit.report.txt").write_text(text)
    print(text, end="")
    print(f"edit.json is valid (cuts snapped to word boundaries). Report: {edit / 'edit.report.txt'}")
    return 0


def main():
    cmds = ("words", "check", "timeline", "locate")
    if len(sys.argv) < 3 or sys.argv[1] not in cmds or (sys.argv[1] != "locate" and len(sys.argv) != 3) or (sys.argv[1] == "locate" and len(sys.argv) < 4):
        sys.exit(__doc__)
    folder = Path(sys.argv[2]).expanduser().resolve()
    try:
        if sys.argv[1] == "words":
            print(f"wrote {write_words(folder)}")
        elif sys.argv[1] == "timeline":
            print(json.dumps(timeline(folder)))
        elif sys.argv[1] == "locate":
            try:
                times = [float(x) for x in sys.argv[3:]]
            except ValueError:
                sys.exit("locate takes output times in seconds, e.g. 7.2 14")
            print(json.dumps(locate(folder, times)))
        else:
            sys.exit(cmd_check(folder))
    except PlanError as e:
        sys.exit(str(e))


if __name__ == "__main__":
    main()
