#!/usr/bin/env python3
"""Faceless animated videos: pick a format preset, a theme and a voice, write or bring a script, render.

  python3 tools/faceless.py options                         themes, presets, voices and which voice engines work (JSON)
  python3 tools/faceless.py init <folder> --preset explainer [--theme t] [--voice v] [--size 1080x1920] [--topic "..."] [--script-file f.txt]
  python3 tools/faceless.py split <folder>                  your script (faceless/given-script.txt) into scenes, no AI, words kept as written
  python3 tools/faceless.py check <folder>                  validate faceless/script.json (the agent runs this until it passes)
  python3 tools/faceless.py voice <folder>                  speak every scene that changed (cached), then write narration.wav
  python3 tools/faceless.py spec <folder> [--draft]         print the compiled timeline (what the app's live preview draws)
  python3 tools/faceless.py render <folder> [--draft]       voice + frames + sound -> faceless/draft.mp4, or post.mp4 for the final
  python3 tools/faceless.py still <folder> --t 1.5 [--out f.png]   one frame as a picture
  python3 tools/faceless.py sample <voice id> [--out f.wav]       hear a voice preset (cached in faceless/.cache/)
  python3 tools/faceless.py theme-check  < theme.json             validate a theme (errors and warnings, JSON)
  python3 tools/faceless.py theme-save [--overwrite] < theme.json save a custom theme to faceless/themes/
  python3 tools/faceless.py theme-delete <slug>                   delete a custom theme (curated ones are kept)
  python3 tools/faceless.py preview < {"theme"?, "settings"?, "size"?}   a sample spec for previewing a theme (JSON)

<folder> is a post folder (content/<platform>/<product>/<date>/). The format of every file is documented in
tools/faceless_lib.py. Voice engines and their one-time setup: tools/faceless_voice.py.
"""
import argparse, json, shutil, sys, time
from pathlib import Path

import _venv
import faceless_lib as fl

ROOT = fl.ROOT


def folder_arg(p):
    d = Path(p).expanduser()
    d = d if d.is_absolute() else (Path.cwd() / d)
    if not d.is_dir():
        sys.exit(f"Post folder not found: {p}")
    return d.resolve()


def need_script(folder, s):
    script = fl.load_script(folder)
    if script is None:
        sys.exit(f"No faceless/script.json in {folder}. Write one (faceless-writer agent), or bring a script and run: python3 tools/faceless.py split {folder}")
    errors, warnings = fl.check_script(script, s)
    if errors:
        sys.exit("script.json has problems:\n" + "\n".join(f"  - {e}" for e in errors))
    return script, warnings


def cmd_options(a):
    _venv.ensure("numpy")  # the voice engines live in the video venv, so ask there what works
    import faceless_voice as fv
    vs, sample = fl.voices()
    engines = fv.engines()
    voices = []
    for voice in vs.values():
        if voice["engine"] == "say":
            name = fv.installed_say_voice(voice["voice"], engines["say"].get("voices"))
            voice = {**voice, "voice": name or voice["voice"]}
        voices.append(voice)
    print(json.dumps({"themes": list(fl.themes().values()),
                      "retired_themes": [t for t in fl.themes(include_retired=True).values() if t.get("retired")],
                      "product_logos": fl.product_logos(), "presets": list(fl.presets().values()), "voices": voices,
                      "sample": sample, "sizes": fl.SIZES, "engines": engines, "fonts": list(fl.fonts().values()),
                      "enums": {f"{g}.{k}": v for (g, k), v in fl.ENUMS.items()}}, indent=2, ensure_ascii=False))


def read_stdin_json():
    try:
        return json.loads(sys.stdin.read() or "{}")
    except ValueError as e:
        sys.exit(f"Not valid JSON: {e}")


def cmd_theme_check(a):
    errors, warnings = fl.check_theme(read_stdin_json(), partial=a.partial)
    print(json.dumps({"errors": errors, "warnings": warnings}))
    sys.exit(1 if errors else 0)


def cmd_theme_save(a):
    try:
        warnings = fl.save_theme(read_stdin_json(), overwrite=a.overwrite)
    except ValueError as e:
        sys.exit(str(e))
    print(json.dumps({"ok": True, "warnings": warnings}))


def cmd_theme_delete(a):
    p = fl.LIBRARY / "themes" / f"{a.slug}.json"
    if not fl.SLUG_RE.match(a.slug) or not p.exists():
        sys.exit(f"No theme called {a.slug!r}.")
    if not fl.read_json(p, {}).get("custom"):
        sys.exit(f"{a.slug!r} is a curated theme and cannot be deleted.")
    p.unlink()
    print(json.dumps({"ok": True}))


def cmd_preview(a):
    """A spec of the sample script (estimated timing, no voice) in a theme, saved or not."""
    req = read_stdin_json()
    theme = req.get("theme")
    if theme is not None:
        errors, _ = fl.check_theme(theme)
        if errors:
            sys.exit("; ".join(errors))
    base = req.get("settings") or {}
    names = fl.themes()
    s = {"preset": "explainer", "theme": theme["slug"] if theme else (base.get("theme") if base.get("theme") in names else fl.presets()["explainer"]["theme"]),
         "voice": next(iter(fl.voices()[0])), "size": req.get("size") if req.get("size") in fl.SIZES else "1080x1920", "captions": "auto",
         "music": "none", "music_db": None, "sfx": False, "speed": 1.0, "brand_accent": False, "watermark": str(base.get("watermark") or "")[:40],
         "mode": "generate", "topic": "", "notes": "", "product": "", "appearance": base.get("appearance") if base.get("appearance") in ("light", "dark") else "theme",
         "font_display": base.get("font_display") or "", "font_body": base.get("font_body") or "",
         "theme_overrides": base.get("theme_overrides") if isinstance(base.get("theme_overrides"), dict) else {}}
    script = req.get("script") if isinstance(req.get("script"), dict) else json.loads(json.dumps(fl.SAMPLE_SCRIPT))
    errors, _ = fl.check_script(script)
    if errors:
        sys.exit("; ".join(errors))
    spec = fl.build_spec(None, script, s, {}, theme=theme)
    spec["warnings"] = spec["theme"].pop("notes", [])
    print(json.dumps(spec, ensure_ascii=False))


def cmd_init(a):
    folder = folder_arg(a.folder)
    cur = fl.read_json(fl.fdir(folder) / "settings.json", {}) or {}
    for k in ("preset", "theme", "voice", "size", "captions", "music", "topic", "notes", "watermark", "product"):
        v = getattr(a, k, None)
        if v is not None:
            cur[k] = v
    if a.script_file:
        text = Path(a.script_file).expanduser().read_text()
        (fl.fdir(folder)).mkdir(parents=True, exist_ok=True)
        (fl.fdir(folder) / "given-script.txt").write_text(text.strip() + "\n")
        cur["mode"] = "script"
    cur.setdefault("mode", "generate")
    errors = fl.check_settings(cur)
    if errors:
        sys.exit("\n".join(errors))
    if not cur.get("product"):
        parts = folder.relative_to(ROOT / "content").parts if str(folder).startswith(str(ROOT / "content")) else ()
        if len(parts) >= 2:
            cur["product"] = parts[1]
    fl.write_json(fl.fdir(folder) / "settings.json", cur)
    s = fl.settings(folder)
    print(f"settings: preset {s['preset']}, theme {s['theme']}, voice {s['voice']}, size {s['size']}, mode {s['mode']}")


def cmd_split(a):
    folder = folder_arg(a.folder)
    src = fl.fdir(folder) / "given-script.txt"
    if not src.exists():
        sys.exit(f"No script to split: put your text in {src}")
    s = fl.settings(folder)
    try:
        script = fl.split_script(src.read_text(), s["topic"])
    except ValueError as e:
        sys.exit(str(e))
    if (fl.fdir(folder) / "script.json").exists() and not a.force:
        sys.exit("faceless/script.json already exists. Re-run with --force to replace it.")
    errors, warnings = fl.check_script(script, s)
    if errors:
        sys.exit("The split did not give a valid script:\n" + "\n".join(errors))
    fl.write_json(fl.fdir(folder) / "script.json", script)
    print(f"wrote faceless/script.json: {len(script['scenes'])} scenes, about {fl.estimate_total(script, s):.0f}s")
    for w in warnings:
        print(f"  note: {w}")


def cmd_check(a):
    folder = folder_arg(a.folder)
    s = fl.settings(folder)
    script = fl.load_script(folder)
    if script is None:
        sys.exit("No faceless/script.json (or it is not valid JSON).")
    errors, warnings = fl.check_script(script, s)
    for w in warnings:
        print(f"WARNING {w}")
    if errors:
        for e in errors:
            print(f"ERROR {e}")
        sys.exit(1)
    if script != fl.load_script(folder):  # only when the check filled in ids, so the file's time means "last edited"
        fl.write_json(fl.fdir(folder) / "script.json", script)
    words = sum(len(fl.tokens(sc.get("narration"))) for sc in script["scenes"])
    print(f"OK script is valid: {len(script['scenes'])} scenes, {words} words, about {fl.estimate_total(script, s):.0f}s "
          f"(preset {s['preset']} aims for {'-'.join(map(str, fl.presets()[s['preset']].get('seconds', [])))}s)")
    print("scenes: " + ", ".join(f"{sc['id']}={sc['visual']['type']}" for sc in script["scenes"]))


def do_voice(folder, s, script, align=True):
    _venv.ensure("numpy")
    import faceless_voice as fv
    vdir = fl.fdir(folder) / "voice"
    vdir.mkdir(parents=True, exist_ok=True)  # also for a script of silent scenes only
    voice = fl.voices()[0][s["voice"]]
    avail = fv.engines()
    eng = fv.pick(voice, avail)
    if eng.get("fallback"):
        print(f"note: {voice['engine']} is not available ({avail[voice['engine']]['why']}); using the fallback {eng['engine']} voice {eng['voice']}", flush=True)
    todo = [sc for sc in script["scenes"] if (sc.get("narration") or "").strip()]
    keep = set()
    t0 = time.monotonic()
    for i, sc in enumerate(todo):
        key = fl.voice_key(sc["narration"], voice, s["speed"])
        cached = (vdir / f"{key}.json").exists() and (vdir / f"{key}.wav").exists()
        key, entry = fv.voice_scene(sc["narration"], voice, s["speed"], vdir, avail, align=align)
        keep.add(key)
        print(f"  voice {i + 1}/{len(todo)} {sc['id']}: {entry['duration']:.1f}s{' (cached)' if cached else ''}", flush=True)
    for f in list(vdir.glob("*.wav")) + list(vdir.glob("*.json")):  # clips no scene uses any more
        if f.stem not in keep and f.stem != "narration":
            f.unlink()
    timing = fv.load_timing(vdir)
    spec = fl.build_spec(folder, script, s, timing)
    fv.narration_track(spec, vdir, vdir / "narration.wav")
    fl.write_json(vdir / "narration.json", {"keys": [sc["key"] for sc in spec["scenes"]], "starts": [sc["voice_start"] for sc in spec["scenes"]],
                                            "voice": s["voice"], "duration": spec["duration"]})
    print(f"voice done in {time.monotonic() - t0:.0f}s: {spec['duration']:.1f}s of video", flush=True)
    return timing


def narration_fresh(folder, spec):
    """The narration.wav matches this spec: same clips at the same places."""
    n = fl.read_json(fl.fdir(folder) / "voice" / "narration.json")
    return bool(n and (fl.fdir(folder) / "voice" / "narration.wav").exists() and spec["voiced"] == spec["voice_scenes"]
                and n["keys"] == [sc["key"] for sc in spec["scenes"]] and n["starts"] == [sc["voice_start"] for sc in spec["scenes"]])


def current_spec(folder, draft=False):
    s = fl.settings(folder)
    script, warnings = need_script(folder, s)
    try:
        import faceless_voice as fv
        timing = fv.load_timing(fl.fdir(folder) / "voice")
    except ImportError:
        timing = {}
    spec = fl.build_spec(folder, script, s, timing, draft=draft)
    spec["narration_fresh"] = narration_fresh(folder, spec)
    spec["warnings"] = warnings + spec["theme"].pop("notes", [])
    return spec


def cmd_voice(a):
    folder = folder_arg(a.folder)
    s = fl.settings(folder)
    script, _ = need_script(folder, s)
    do_voice(folder, s, script, align=not a.no_align)


def cmd_spec(a):
    print(json.dumps(current_spec(folder_arg(a.folder), a.draft), ensure_ascii=False))


def cmd_render(a):
    _venv.ensure("numpy", "playwright")
    import faceless_render as fr
    folder = folder_arg(a.folder)
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is not installed.")
    s = fl.settings(folder)
    script, warnings = need_script(folder, s)
    for w in warnings:
        print(f"note: {w}", flush=True)
    t0 = time.monotonic()
    timing = do_voice(folder, s, script, align=not a.no_align)
    spec = fl.build_spec(folder, script, s, timing, draft=a.draft)
    for n in spec["theme"].pop("notes", []):
        print(f"note: {n}", flush=True)
    fdir = fl.fdir(folder)
    fl.write_json(fdir / "spec.json", spec)
    out = fdir / "draft.mp4" if a.draft else folder / "post.mp4"
    silent = fdir / ".frames.mp4"
    fr.frames(spec, silent, draft=a.draft, workers=a.workers)
    print("mixing sound...", flush=True)
    tmp_out = out.with_name(out.stem + ".tmp.mp4")
    fr.mix(silent, fdir / "voice" / "narration.wav", spec, s, tmp_out)
    silent.unlink(missing_ok=True)
    if not a.draft:
        (folder / "post.webm").unlink(missing_ok=True)
    tmp_out.replace(out)
    poster = fdir / "poster.png"
    try:
        first = spec["scenes"][0]
        fr.still(spec, min(first["end"] - 0.3, first["start"] + 1.6), poster, scale=0.5)
    except Exception as e:  # a poster is a nicety; the video is what matters
        print(f"note: no poster frame ({e})")
    print(f"OK {out.relative_to(ROOT) if str(out).startswith(str(ROOT)) else out}: {spec['duration']:.1f}s, "
          f"{spec['size']['w']}x{spec['size']['h']}{' at half size' if a.draft else ''}, rendered in {time.monotonic() - t0:.0f}s")


def cmd_still(a):
    _venv.ensure("playwright")
    import faceless_render as fr
    folder = folder_arg(a.folder)
    spec = current_spec(folder)
    out = Path(a.out or fl.fdir(folder) / "still.png")
    fr.still(spec, a.t, out, scale=a.scale)
    print(f"OK {out}")


def cmd_sample(a):
    _venv.ensure("numpy")
    import faceless_voice as fv
    vs, text = fl.voices()
    if a.voice not in vs:
        sys.exit(f"Unknown voice {a.voice!r}: one of {', '.join(vs)}")
    voice = vs[a.voice]
    cache = fl.LIBRARY / ".cache" / "samples"
    cache.mkdir(parents=True, exist_ok=True)
    key = fl.voice_key(a.text or text, voice, 1.0)
    wav = cache / f"{a.voice}-{key}.wav"
    if not wav.exists():
        for old in cache.glob(f"{a.voice}-*.wav"):
            old.unlink()
        eng = fv.pick(voice)
        fv.synth(a.text or text, eng, 1.0, wav)
    if a.out:
        shutil.copyfile(wav, a.out)
    print(str(Path(a.out) if a.out else wav))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("options")
    p = sub.add_parser("init")
    p.add_argument("folder")
    for k in ("preset", "theme", "voice", "size", "captions", "music", "topic", "notes", "watermark", "product"):
        p.add_argument(f"--{k}")
    p.add_argument("--script-file")
    p = sub.add_parser("split"); p.add_argument("folder"); p.add_argument("--force", action="store_true")
    p = sub.add_parser("check"); p.add_argument("folder")
    p = sub.add_parser("voice"); p.add_argument("folder"); p.add_argument("--no-align", action="store_true")
    p = sub.add_parser("spec"); p.add_argument("folder"); p.add_argument("--draft", action="store_true")
    p = sub.add_parser("render"); p.add_argument("folder"); p.add_argument("--draft", action="store_true")
    p.add_argument("--workers", type=int); p.add_argument("--no-align", action="store_true")
    p = sub.add_parser("still"); p.add_argument("folder"); p.add_argument("--t", type=float, default=1.0); p.add_argument("--out"); p.add_argument("--scale", type=float, default=0.5)
    p = sub.add_parser("sample"); p.add_argument("voice"); p.add_argument("--out"); p.add_argument("--text")
    p = sub.add_parser("theme-check"); p.add_argument("--partial", action="store_true")
    p = sub.add_parser("theme-save"); p.add_argument("--overwrite", action="store_true")
    p = sub.add_parser("theme-delete"); p.add_argument("slug")
    sub.add_parser("preview")
    a = ap.parse_args()
    {"options": cmd_options, "init": cmd_init, "split": cmd_split, "check": cmd_check, "voice": cmd_voice, "spec": cmd_spec,
     "render": cmd_render, "still": cmd_still, "sample": cmd_sample, "theme-check": cmd_theme_check, "theme-save": cmd_theme_save,
     "theme-delete": cmd_theme_delete, "preview": cmd_preview}[a.cmd](a)


if __name__ == "__main__":
    main()
