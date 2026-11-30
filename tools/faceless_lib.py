"""Faceless animated videos: themes, format presets, voice presets, scripts and the render spec. Standard library only.

Everything about one video lives in its post folder:

  faceless/settings.json     what to make: preset, theme, voice, size, music, captions, topic, notes  (the app or you write it)
  faceless/given-script.txt  your own script, when you bring one (optional)
  faceless/script.json       the scenes: what is said and what is on screen  (the faceless-writer agent, `split`, or you)
  faceless/voice/            one clip per scene, cached by a hash of its words and voice, plus narration.wav
  faceless/spec.json         the compiled timeline the player draws (rebuilt on every render)
  faceless/draft.mp4         quick half-size render;  post.mp4 is the final

Library files (shared, committed): faceless/themes/<slug>.json, faceless/presets/<slug>.json, faceless/voices.json.

script.json
-----------
{
  "version": 1,
  "title": "Why the Great Wall is not visible from space",
  "scenes": [
    {"id": "s1", "narration": "Can you really see the Great Wall from space?",
     "visual": {"type": "title", "text": "Visible from space?", "kicker": "Myth"}, "emphasis": ["space"]},
    ...
  ]
}

Every scene: "narration" (what the voice says, up to 400 characters; may be "" for a silent beat, which then needs "duration"),
"visual" (what is on screen, below), optional "emphasis" (words of the narration to highlight), optional "hold" (extra seconds
on screen after the voice, 0 to 4), optional "duration" (seconds, only for silent scenes, 0.8 to 8).

Visual types (a "kicker" — a short label above the main text — is allowed on every type):
  title    {"text"}                                   big hook headline
  kinetic  {"text"?}                                  the narration itself, in big synced chunks (the default look); "text" shows fixed words instead
  list     {"title"?, "items": [2..6 short strings]}  items appear as the voice reaches them
  steps    {"title"?, "items": [2..6 short strings]}  numbered steps joined by a line
  stat     {"value": number, "label", "prefix"?, "suffix"?, "decimals"?}   a number that counts up
  quote    {"text", "by"?}                            a real quotation
  compare  {"left": {"label", "text"}, "right": {"label", "text"}}       myth/fact, before/after, us/them
  icon     {"icon": one emoji, "text"}                a big emoji with a line of text
  chart    {"title"?, "unit"?, "bars": [{"label", "value"}] 2..6}        bars that grow
  outro    {"text", "sub"?}                           the call to action
"""
import hashlib, json, math, re
from difflib import SequenceMatcher
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LIBRARY = ROOT / "faceless"
SIZES = {"1080x1920": "Vertical 9:16 (Reels, Shorts, TikTok)", "1080x1350": "Portrait 4:5 (feed)",
         "1080x1080": "Square 1:1", "1920x1080": "Landscape 16:9 (YouTube)"}
CAPTION_MODES = ("auto", "on", "off")
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,40}$")
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,24}$")
WORDS_PER_SEC = 2.6  # a calm narrator at speed 1.0; only used until the voice exists

TYPES = {
    "title": {"text": "str"},
    "kinetic": {},
    "list": {"items": "items"},
    "steps": {"items": "items"},
    "stat": {"value": "num", "label": "str"},
    "quote": {"text": "str"},
    "compare": {"left": "side", "right": "side"},
    "icon": {"icon": "str", "text": "str"},
    "chart": {"bars": "bars"},
    "outro": {"text": "str"},
}
OPTIONAL = {"kicker": 40, "title": 70, "text": 160, "prefix": 6, "suffix": 12, "by": 60, "sub": 90, "unit": 12}
# Scene types that already show the narration as their main text, so captions would repeat it (captions "auto" skips them).
SELF_CAPTIONED = {"kinetic", "title", "quote"}


# --- library ---------------------------------------------------------------------------------------------------------

def _load_dir(name):
    out = {}
    for f in sorted((LIBRARY / name).glob("*.json")):
        try:
            d = json.loads(f.read_text())
        except ValueError as e:
            raise SystemExit(f"{f} is not valid JSON: {e}")
        if d.get("slug") != f.stem:
            raise SystemExit(f"{f}: \"slug\" must be {f.stem!r}")
        out[f.stem] = d
    return out


def themes(*, include_retired=False):
    active = _load_dir("themes")
    if not include_retired:
        return active
    retired = {slug: {**theme, "retired": True} for slug, theme in _load_dir("retired-themes").items()}
    return {**retired, **active}


def product_logos():
    return read_json(LIBRARY / "logos" / "index.json", {})


def presets():
    return _load_dir("presets")


def voices():
    d = json.loads((LIBRARY / "voices.json").read_text())
    return {v["id"]: v for v in d["voices"]}, d.get("sample", "")


# --- settings --------------------------------------------------------------------------------------------------------

def fdir(folder):
    return Path(folder) / "faceless"


def read_json(p, default=None):
    try:
        return json.loads(Path(p).read_text())
    except (OSError, ValueError):
        return default


def write_json(p, data):
    p = Path(p)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    tmp.replace(p)


def settings(folder):
    """settings.json merged over the preset's defaults. Unknown names fall back to the first available ones."""
    s = read_json(fdir(folder) / "settings.json", {}) or {}
    ps, th, vs = presets(), themes(include_retired=True), voices()[0]
    preset = ps.get(s.get("preset")) or ps.get("explainer") or next(iter(ps.values()))
    out = {
        "preset": preset["slug"],
        "theme": s.get("theme") if s.get("theme") in th else preset.get("theme"),
        "voice": s.get("voice") if s.get("voice") in vs else preset.get("voice"),
        "size": s.get("size") if s.get("size") in SIZES else "1080x1920",
        "captions": s.get("captions") if s.get("captions") in CAPTION_MODES else preset.get("captions", "auto"),
        "music": s.get("music") or "auto",
        "music_db": s.get("music_db"),
        "sfx": s.get("sfx", True) is not False,
        "speed": s.get("speed") if isinstance(s.get("speed"), (int, float)) and 0.7 <= s["speed"] <= 1.4 else 1.0,
        "brand_accent": bool(s.get("brand_accent")),
        "watermark": str(s.get("watermark") or "")[:40],
        "mode": s.get("mode") if s.get("mode") in ("generate", "script") else "generate",
        "topic": str(s.get("topic") or ""),
        "notes": str(s.get("notes") or ""),
        "product": str(s.get("product") or ""),
        "appearance": s.get("appearance") if s.get("appearance") in ("theme", "light", "dark") else "theme",
        "font_display": str(s.get("font_display") or ""),
        "font_body": str(s.get("font_body") or ""),
        "theme_overrides": s.get("theme_overrides") if isinstance(s.get("theme_overrides"), dict) else {},
    }
    if out["theme"] not in th:
        out["theme"] = next(iter(themes()))
    if out["voice"] not in vs:
        out["voice"] = next(iter(vs))
    return out


def check_settings(s):
    errors = []
    if s.get("preset") is not None and s["preset"] not in presets():
        errors.append(f"unknown preset {s['preset']!r}: one of {', '.join(presets())}")
    if s.get("theme") is not None and s["theme"] not in themes(include_retired=True):
        errors.append(f"unknown theme {s['theme']!r}: one of {', '.join(themes())}")
    if s.get("voice") is not None and s["voice"] not in voices()[0]:
        errors.append(f"unknown voice {s['voice']!r}: one of {', '.join(voices()[0])}")
    if s.get("size") is not None and s["size"] not in SIZES:
        errors.append(f"size must be one of {', '.join(SIZES)}")
    if s.get("captions") is not None and s["captions"] not in CAPTION_MODES:
        errors.append("captions must be auto, on or off")
    if s.get("appearance") is not None and s["appearance"] not in ("theme", "light", "dark"):
        errors.append("appearance must be theme, light or dark")
    for k in ("font_display", "font_body"):
        if s.get(k) and s[k] not in fonts():
            errors.append(f"{k}: {s[k]!r} is not in the font library (faceless/fonts/fonts.json)")
    if s.get("theme_overrides"):
        errors += [f"theme_overrides: {e}" for e in check_theme(s["theme_overrides"], partial=True)[0]]
    return errors


# --- script validation -----------------------------------------------------------------------------------------------

def norm(w):
    return re.sub(r"[^0-9a-z%]+", "", w.lower().replace("’", "'"))


def tokens(text):
    return [w for w in re.split(r"\s+", str(text or "").strip()) if w]


def _str(v, limit):
    return isinstance(v, str) and v.strip() and len(v) <= limit


def check_script(script, s=None):
    """Return (errors, warnings). Fills missing scene ids in place, so a checked script is always addressable."""
    errors, warnings = [], []
    if not isinstance(script, dict):
        return ["script.json must be an object with \"scenes\""], []
    if script.get("version", 1) != 1:
        errors.append("version must be 1")
    if script.get("title") is not None and not _str(script.get("title"), 120):
        errors.append("title must be a short string (120 characters at most)")
    scenes = script.get("scenes")
    if not isinstance(scenes, list) or not 2 <= len(scenes) <= 30:
        return errors + ["scenes must be a list of 2 to 30 scenes"], warnings
    seen = set()
    for i, sc in enumerate(scenes):
        where = f"scene {i + 1}"
        if not isinstance(sc, dict):
            errors.append(f"{where}: must be an object")
            continue
        sid = sc.get("id") or f"s{i + 1}"
        if not ID_RE.match(str(sid)) or sid in seen:
            sid = f"s{i + 1}"
            while sid in seen:
                sid += "x"
        sc["id"] = sid
        seen.add(sid)
        where = f"scene {i + 1} ({sid})"
        nar = sc.get("narration", "")
        if not isinstance(nar, str) or len(nar) > 400:
            errors.append(f"{where}: narration must be text of 400 characters at most")
            nar = ""
        if not nar.strip():
            d = sc.get("duration")
            if not isinstance(d, (int, float)) or not 0.8 <= d <= 8:
                errors.append(f"{where}: a scene with no narration needs \"duration\" between 0.8 and 8 seconds")
        elif sc.get("duration") is not None:
            warnings.append(f"{where}: \"duration\" is ignored when there is narration (the voice sets the length)")
        if len(tokens(nar)) > 45:
            warnings.append(f"{where}: {len(tokens(nar))} words is a lot for one scene; split it so the picture changes more often")
        h = sc.get("hold", 0)
        if not isinstance(h, (int, float)) or not 0 <= h <= 4:
            errors.append(f"{where}: hold must be 0 to 4 seconds")
        em = sc.get("emphasis", [])
        if not isinstance(em, list) or not all(isinstance(x, str) for x in em) or len(em) > 6:
            errors.append(f"{where}: emphasis must be a list of up to 6 words")
        else:
            said = {norm(w) for w in tokens(nar)}
            for x in em:
                if not all(norm(p) in said for p in tokens(x)):
                    warnings.append(f"{where}: emphasis {x!r} is not in the narration, so it will not be highlighted")
        v = sc.get("visual")
        if not isinstance(v, dict) or v.get("type") not in TYPES:
            errors.append(f"{where}: visual.type must be one of {', '.join(TYPES)}")
            continue
        errors += [f"{where} ({v['type']}): {e}" for e in _check_visual(v)]
    if s:
        lo, hi = presets()[s["preset"]].get("seconds", [10, 120])
        est = estimate_total(script, s)
        if est < lo * 0.75:
            warnings.append(f"about {est:.0f}s long; the {s['preset']} preset aims for {lo} to {hi}s")
        elif est > hi * 1.25:
            warnings.append(f"about {est:.0f}s long; the {s['preset']} preset aims for {lo} to {hi}s")
        if est > 180:
            errors.append(f"about {est:.0f}s long: three minutes is the most this renders")
    return errors, warnings


def _check_visual(v):
    errs = []
    for field, kind in TYPES[v["type"]].items():
        val = v.get(field)
        if kind == "str" and not _str(val, 12 if field == "icon" else 160):
            errs.append(f"\"{field}\" is required (short text)")
        elif kind == "num" and (not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(val) or abs(val) >= 1e12):
            errs.append(f"\"{field}\" must be a number")
        elif kind == "items" and (not isinstance(val, list) or not 2 <= len(val) <= 6 or not all(_str(x, 70) for x in val)):
            errs.append(f"\"{field}\" must be 2 to 6 short strings (70 characters each at most)")
        elif kind == "side" and (not isinstance(val, dict) or not _str(val.get("label"), 24) or not _str(val.get("text"), 110)):
            errs.append(f"\"{field}\" must be {{\"label\" (24 chars), \"text\" (110 chars)}}")
        elif kind == "bars":
            ok = isinstance(val, list) and 2 <= len(val) <= 6 and all(
                isinstance(b, dict) and _str(b.get("label"), 30) and isinstance(b.get("value"), (int, float)) and not isinstance(b.get("value"), bool)
                and b["value"] >= 0 for b in val)
            if not ok:
                errs.append("\"bars\" must be 2 to 6 of {\"label\", \"value\" >= 0}")
    for field, limit in OPTIONAL.items():
        if field in v and field not in TYPES[v["type"]] and v[field] is not None and not _str(v[field], limit):
            errs.append(f"\"{field}\" must be short text ({limit} characters at most)")
    if v["type"] == "stat" and v.get("decimals") is not None and v["decimals"] not in (0, 1, 2):
        errs.append("\"decimals\" must be 0, 1 or 2")
    return errs


def load_script(folder):
    return read_json(fdir(folder) / "script.json")


# --- timing ----------------------------------------------------------------------------------------------------------

def voice_key(narration, voice, speed):
    """Clips are cached by this: same words, same voice, same speed -> same audio."""
    raw = json.dumps([" ".join(tokens(narration)), voice.get("engine"), voice.get("voice"), voice.get("lang"),
                      round(voice.get("speed", 1.0) * speed, 3), voice.get("rate")], ensure_ascii=False)
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


def estimate_words(narration, rate=1.0):
    """Word times when there is no voice yet: longer words take longer, punctuation adds a pause."""
    ws, t, out = tokens(narration), 0.0, []
    base = 1 / (WORDS_PER_SEC * rate)
    for w in ws:
        d = base * (0.55 + 0.45 * min(len(norm(w)) or 1, 12) / 5)
        out.append({"w": w, "s": round(t, 3), "e": round(t + d, 3)})
        t += d + (base * 0.9 if w[-1] in ".!?" else base * 0.45 if w[-1] in ",;:—" else 0)
    return out, round(t, 3)


def align_words(narration, heard, duration):
    """Put the script's own words on the times a recogniser heard. heard: [{"w", "s", "e"}]. Unmatched words are spread
    between their matched neighbours by length, so the result always has one entry per script word, in order."""
    script = tokens(narration)
    if not script:
        return []
    a, b = [norm(w) for w in script], [norm(h["w"]) for h in heard]
    times = [None] * len(script)
    for blk in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            h = heard[blk.b + k]
            times[blk.a + k] = (float(h["s"]), float(h["e"]))
    i = 0
    while i < len(script):
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < len(script) and times[j] is None:
            j += 1
        lo = times[i - 1][1] if i > 0 else 0.0
        hi = times[j][0] if j < len(script) else max(duration, lo + 0.05)
        if hi <= lo:
            hi = lo + 0.05 * (j - i)
        weights = [max(len(a[k]), 1) for k in range(i, j)]
        total, cur = sum(weights), lo
        for k, wt in zip(range(i, j), weights):
            d = (hi - lo) * wt / total
            times[k] = (cur, cur + d)
            cur += d
        i = j
    out, prev = [], 0.0
    for w, (s, e) in zip(script, times):
        s = max(s, prev)
        e = max(e, s + 0.04)
        out.append({"w": w, "s": round(s, 3), "e": round(e, 3)})
        prev = s
    return out


def estimate_total(script, s):
    v = voices()[0][s["voice"]]
    rate = v.get("speed", 1.0) * s["speed"]
    pace = presets()[s["preset"]].get("pacing", {})
    total = pace.get("lead", 0.25) + pace.get("tail", 1.4)
    for sc in script.get("scenes", []):
        if not isinstance(sc, dict):
            continue
        nar = sc.get("narration") or ""
        total += (estimate_words(nar, rate)[1] if nar.strip() else (sc.get("duration") or 2)) + pace.get("gap", 0.3) + (sc.get("hold") or 0)
    return total


# --- the render spec -------------------------------------------------------------------------------------------------

def _rgb(hexs):
    h = hexs.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def contrast(c1, c2):
    def lum(c):
        r, g, b = (x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in _rgb(c))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    a, b = sorted((lum(c1), lum(c2)), reverse=True)
    return (a + 0.05) / (b + 0.05)


def product_accent(product):
    f = ROOT / "context" / "products" / product / "product.md"
    try:
        m = re.search(r'^accent:\s*"?(#[0-9A-Fa-f]{3,6})"?\s*$', f.read_text(), re.M)
    except OSError:
        return None
    return m.group(1) if m else None


# --- themes: validation, light/dark, fonts, per-video overrides ----------------------------------------------------------

COLOR_KEYS = ("bg", "bg2", "text", "muted", "accent", "accent2", "surface", "on_accent")
ENUMS = {
    ("background", "style"): ("orbs", "gradient", "paper", "shapes", "film", "chalk", "grid", "contour", "telemetry", "prism", "fold", "solid"),
    ("motion", "enter"): ("rise", "pop", "slide", "fade", "draw"),
    ("motion", "transition"): ("fade", "zoom", "slide", "wipe", "cut"),
    ("captions", "style"): ("pill", "box", "plain", "underline", "subtitle", "spotlight"),
    ("captions", "position"): ("bottom", "center"),
    ("fonts", "case"): ("upper", "none"),
}
RANGES = {("background", "grain"): (0, 0.3), ("background", "vignette"): (0, 0.9), ("motion", "speed"): (0.5, 1.6),
          ("captions", "max_words"): (1, 6), ("captions", "bottom_pct"): (2, 85), ("fonts", "display_weight"): (100, 900), ("fonts", "body_weight"): (100, 900),
          ("audio", "music_db"): (-40, -6), ("audio", "sfx_db"): (-40, -3)}
BOOLS = {("background", "grid"), ("motion", "glow"), ("chrome", "progress"), ("chrome", "letterbox"), ("chrome", "logo")}
COLOR_RE = re.compile(r"^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$")
FALLBACK = {"sans": "'Helvetica Neue', Arial, sans-serif", "serif": "Georgia, 'Times New Roman', serif", "condensed": "'Arial Narrow', Impact, sans-serif",
            "display": "'Helvetica Neue', Arial, sans-serif", "rounded": "'Avenir Next', 'Helvetica Neue', sans-serif",
            "handwriting": "'Marker Felt', 'Comic Sans MS', cursive", "mono": "Menlo, Consolas, monospace"}


def fonts():
    d = read_json(LIBRARY / "fonts" / "fonts.json", {"fonts": []})
    return {f["family"]: f for f in d["fonts"]}


def check_theme(t, partial=False):
    """(errors, warnings) for a theme file, or for a partial theme used as per-video overrides."""
    errors, warnings = [], []
    if not isinstance(t, dict):
        return ["a theme must be an object"], []
    if not partial:
        if not SLUG_RE.match(str(t.get("slug", ""))):
            errors.append("slug must be lowercase letters, digits and dashes")
        if not _str(t.get("label"), 40):
            errors.append("label is required (40 characters at most)")
        if t.get("description") is not None and not isinstance(t["description"], str):
            errors.append("description must be text")
    if "product" in t and (not isinstance(t["product"], str) or t["product"] not in product_logos()):
        errors.append("choose a product from the theme library")
    pals = t.get("palettes")
    if not partial and (not isinstance(pals, dict) or not pals or not set(pals) <= {"light", "dark"}):
        errors.append("palettes must have \"light\" and/or \"dark\"")
    elif isinstance(pals, dict):
        for name, pal in pals.items():
            if name not in ("light", "dark") or not isinstance(pal, dict):
                errors.append(f"palettes.{name}: unknown palette")
                continue
            for k in COLOR_KEYS:
                if k not in pal and partial:
                    continue
                if not COLOR_RE.match(str(pal.get(k, ""))):
                    errors.append(f"palettes.{name}.{k} must be a colour like #1a2b3c or rgba(0,0,0,0.5)")
            if all(COLOR_RE.match(str(pal.get(k, ""))) and str(pal.get(k, "")).startswith("#") for k in ("bg", "text")):
                if contrast(pal["text"], pal["bg"]) < 4.5:
                    warnings.append(f"palettes.{name}: text on bg has contrast {contrast(pal['text'], pal['bg']):.1f}:1, under 4.5:1; hard to read on a phone")
    if t.get("appearance") is not None and t["appearance"] not in ("light", "dark"):
        errors.append("appearance must be light or dark")
    elif not partial and isinstance(pals, dict) and t.get("appearance", "dark") not in pals:
        errors.append(f"appearance {t.get('appearance', 'dark')!r} has no palette")
    lib = fonts()
    f = t.get("fonts") or {}
    for k in ("display", "body"):
        if k in f or not partial:
            if not _str(f.get(k), 80):
                errors.append(f"fonts.{k} is required")
            elif f[k] not in lib:
                warnings.append(f"fonts.{k} {f[k]!r} is not in the font library; it works only if this computer has it installed")
    for (grp, key), allowed in ENUMS.items():
        v = (t.get(grp) or {}).get(key)
        if v is not None and v not in allowed:
            errors.append(f"{grp}.{key} must be one of {', '.join(allowed)}")
    for (grp, key), (lo, hi) in RANGES.items():
        v = (t.get(grp) or {}).get(key)
        if v is not None and (not isinstance(v, (int, float)) or isinstance(v, bool) or not lo <= v <= hi):
            errors.append(f"{grp}.{key} must be a number from {lo} to {hi}")
    for grp, key in BOOLS:
        v = (t.get(grp) or {}).get(key)
        if v is not None and not isinstance(v, bool):
            errors.append(f"{grp}.{key} must be true or false")
    if t.get("emphasis") is not None and t["emphasis"] not in ("color", "box", "underline"):
        errors.append("emphasis must be color, box or underline")
    return errors, warnings


def _merge(base, over):
    out = dict(base)
    for k, v in (over or {}).items():
        out[k] = _merge(out[k], v) if isinstance(v, dict) and isinstance(out.get(k), dict) else v
    return out


def font_stack(family, lib):
    f = lib.get(family)
    return f"'{family}', {FALLBACK.get(f['category'] if f else 'sans', FALLBACK['sans'])}"


def font_faces(families, lib):
    """@font-face data for the player: one entry per file, with the weight range the file covers."""
    out = []
    for fam in dict.fromkeys(families):
        f = lib.get(fam)
        if not f:
            continue
        by_file = {}
        for w in f["weights"]:
            by_file.setdefault(w["file"], []).append(w["weight"])
        for file, ws in by_file.items():
            out.append({"family": fam, "file": file, "weight": f"{min(ws)} {max(ws)}" if len(ws) > 1 else str(ws[0])})
    return out


def resolve_theme(s, base=None):
    """The theme as the player needs it: one palette (light or dark), font stacks, the files to load, per-video overrides.
    base: a theme object to use instead of the saved one (the theme editor previews unsaved changes this way)."""
    th = _merge(json.loads(json.dumps(base or themes(include_retired=True)[s["theme"]])), s.get("theme_overrides") or {})
    th["notes"] = []
    pals = th.get("palettes") or {}
    want = s.get("appearance") if s.get("appearance") in ("light", "dark") else th.get("appearance", "dark")
    if want not in pals:
        th["notes"].append(f"the theme has no {want} palette; used its {next(iter(pals))} one")
        want = next(iter(pals))
    th["appearance_used"] = want
    th["colors"] = dict(pals[want])
    th["logo"] = product_logos().get(th.get("product"), {}).get(want) if th.get("chrome", {}).get("logo") else None
    lib = fonts()
    fam = {"display": s.get("font_display") or th["fonts"]["display"], "body": s.get("font_body") or th["fonts"]["body"]}
    th["fonts"] = {**th["fonts"], "display_family": fam["display"], "body_family": fam["body"],
                   "display": font_stack(fam["display"], lib), "body": font_stack(fam["body"], lib)}
    th["font_faces"] = font_faces([fam["display"], fam["body"]], lib)
    if s["brand_accent"] and s["product"]:
        acc = product_accent(s["product"])
        if not acc:
            th["notes"].append(f"no accent colour in context/products/{s['product']}/product.md; kept the theme's")
        elif contrast(acc, th["colors"]["bg"]) < 3:
            th["notes"].append(f"the product accent {acc} is too close to this theme's background to read; kept the theme's")
        else:
            th["colors"]["accent"] = acc
            th["colors"]["on_accent"] = "#ffffff" if contrast(acc, "#ffffff") >= contrast(acc, "#000000") else "#000000"
    return th


def save_theme(t, overwrite=False):
    """Write a custom theme to faceless/themes/<slug>.json. Curated (non-custom) themes are never overwritten."""
    errors, warnings = check_theme(t)
    if errors:
        raise ValueError("; ".join(errors))
    path = LIBRARY / "themes" / f"{t['slug']}.json"
    if (LIBRARY / "retired-themes" / path.name).exists():
        raise ValueError(f"{t['slug']!r} is reserved by a retired theme. Choose a new name.")
    if path.exists():
        cur = read_json(path, {})
        if not cur.get("custom"):
            raise ValueError(f"{t['slug']!r} is a curated theme. Save your version under a new name.")
        if not overwrite:
            raise ValueError(f"A theme called {t['slug']!r} already exists.")
    t = {**t, "custom": True}
    t.pop("notes", None)
    t.pop("retired", None)
    write_json(path, t)
    return warnings


def _chunks(words, max_words, max_chars=999):
    """Group words into display chunks, breaking after sentence punctuation."""
    out, cur = [], []
    for i, w in enumerate(words):
        cur.append(i)
        chars = sum(len(words[k]["w"]) + 1 for k in cur)
        if len(cur) >= max_words or chars >= max_chars or w["w"][-1] in ".!?;:" or (w["w"][-1] == "," and len(cur) >= 2):
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


def _find_word(words, phrase, after):
    """Index of the first narration word (from `after`) that says any meaningful word of the phrase."""
    keys = [norm(x) for p in tokens(phrase) for x in re.split(r"[-/]", p)]
    keys = [k for k in keys if len(k) > 2 and k not in STOP] or [k for k in keys if k]
    if not keys:
        return None
    for i in range(after, len(words)):
        n = norm(words[i]["w"])
        if n and any(n == k or (len(k) > 4 and len(n) > 4 and n[:5] == k[:5]) for k in keys):
            return i
    return None


STOP = set("the and for are but not you your with this that from have has was were will what when how why who its it's they them their our out all can".split())


def _reveals(sc, words, vstart, vend, n, labels):
    """When each of n parts (list items, bars, steps) appears: where the voice says it, else evenly through the voice."""
    times, after = [], 0
    span = max(vend - vstart, 0.6)
    for k in range(n):
        idx = _find_word(words, labels[k], after) if words else None
        if idx is not None:
            times.append(max(vstart, vstart + words[idx]["s"] - 0.12))
            after = idx + 1
        else:
            times.append(None)
    for k in range(n):
        if times[k] is None:
            times[k] = vstart + 0.15 + span * 0.85 * k / max(n, 1)
    for k in range(1, n):  # never out of order, never on top of each other
        times[k] = max(times[k], times[k - 1] + 0.18)
    return [round(t, 3) for t in times]


def build_spec(folder, script, s, timing=None, draft=False, theme=None):
    """The timeline the player draws. timing: {voice_key: {"duration", "words"}} from the voice step (missing = estimated)."""
    timing = timing or {}
    th = resolve_theme(s, theme)
    pr = presets()[s["preset"]]
    v = voices()[0][s["voice"]]
    pace = {"lead": 0.25, "gap": 0.3, "tail": 1.4, **pr.get("pacing", {})}
    rate = v.get("speed", 1.0) * s["speed"]
    w, h = (int(x) for x in s["size"].split("x"))
    cap_words = th.get("captions", {}).get("max_words", 3)
    t, scenes, voiced, sfx = 0.0, [], 0, []
    trans_sfx, item_sfx = th.get("audio", {}).get("transition_sfx"), th.get("audio", {}).get("item_sfx")
    n = len(script["scenes"])
    for i, sc in enumerate(script["scenes"]):
        nar = sc.get("narration") or ""
        start = t
        pre = pace["lead"] if i == 0 else 0.18
        key = voice_key(nar, v, s["speed"]) if nar.strip() else None
        if key and key in timing:
            words, vdur = timing[key]["words"], timing[key]["duration"]
            voiced += 1
        elif key:
            words, vdur = estimate_words(nar, rate)
        else:
            words, vdur = [], 0.0
        vstart = start + pre
        if key:
            end = vstart + vdur + pace["gap"] + (sc.get("hold") or 0)
        else:
            end = start + sc["duration"]
        if i == n - 1:
            end += pace["tail"]
        em = {norm(p) for x in sc.get("emphasis", []) for p in tokens(x)}
        abs_words = [{"w": x["w"], "s": round(vstart + x["s"], 3), "e": round(vstart + x["e"], 3),
                      "em": norm(x["w"]) in em or bool(re.search(r"\d", x["w"]))} for x in words]
        vis = dict(sc["visual"])
        typ = vis["type"]
        rel = [{"w": x["w"], "s": x["s"], "e": x["e"]} for x in words]
        if typ in ("list", "steps"):
            vis["at"] = _reveals(sc, rel, vstart - start, vstart - start + vdur, len(vis["items"]), vis["items"])
        elif typ == "chart":
            vis["at"] = _reveals(sc, rel, vstart - start, vstart - start + vdur, len(vis["bars"]), [b["label"] for b in vis["bars"]])
        elif typ == "compare":
            r = _reveals(sc, rel, vstart - start, vstart - start + vdur, 2, [vis["left"]["label"] + " " + vis["left"]["text"], vis["right"]["label"] + " " + vis["right"]["text"]])
            vis["at"] = [0.15, max(r[1], 0.15 + min(1.6, (end - start) * 0.4))]
        elif typ == "stat":
            idx = next((k for k, x in enumerate(rel) if re.search(r"\d", x["w"])), None)
            vis["at"] = [round(max(0.2, (vstart - start) + (rel[idx]["s"] - 0.3 if idx is not None else 0.1)), 3)]
        scene = {"id": sc["id"], "start": round(start, 3), "end": round(end, 3), "voice_start": round(vstart, 3),
                 "voice_end": round(vstart + vdur, 3), "key": key, "voiced": bool(key and key in timing), "visual": vis, "words": abs_words,
                 "chunks": [[k for k in c] for c in _chunks(abs_words, 4 if typ == "kinetic" else cap_words, 28 if typ == "kinetic" else 999)],
                 "captions": _captions_on(s["captions"], typ)}
        scenes.append(scene)
        if s["sfx"] and i > 0 and trans_sfx:
            sfx.append({"sound": trans_sfx, "at": round(max(start - 0.12, 0), 3), "db": th["audio"].get("sfx_db", -16)})
        if s["sfx"] and item_sfx and typ in ("list", "steps", "chart"):
            for at in vis["at"]:
                sfx.append({"sound": item_sfx, "at": round(start + at, 3), "db": th["audio"].get("sfx_db", -16) - 4})
        t = end
    sfx.sort(key=lambda e: e["at"])
    spaced = []
    for e in sfx:  # two effects within a quarter second sound like one mistake
        if not spaced or e["at"] - spaced[-1]["at"] >= 0.25:
            spaced.append(e)
    total = round(t, 3)
    return {
        "version": 1, "title": script.get("title") or s["topic"] or "", "size": {"w": w, "h": h}, "fps": 24 if draft else 30,
        "duration": total, "theme": th, "settings": {k: s[k] for k in ("preset", "theme", "voice", "captions", "watermark", "size")},
        "voice": {"id": v["id"], "label": v["label"]}, "voiced": voiced, "voice_scenes": sum(1 for x in scenes if x["key"]),
        "scenes": scenes, "sfx": spaced,
    }


def _captions_on(mode, typ):
    return mode == "on" or (mode == "auto" and typ not in SELF_CAPTIONED)


# --- quick split: your own script into scenes, no AI -----------------------------------------------------------------

LIST_RE = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+(.*)$")
CTA_RE = re.compile(r"\b(follow|subscribe|comment|share|save this|link in bio|like and)\b", re.I)
SENT_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'“])")


def split_script(text, title=""):
    """Turn plain script text into scenes, keeping every word as written. Blank lines separate paragraphs; a paragraph is
    split into scenes of one or two sentences; a block of "-" or "1." lines becomes a list (or steps when numbered)."""
    text = str(text or "").replace("\r\n", "\n").strip()
    if not text:
        raise ValueError("The script is empty.")
    paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    scenes = []
    for p in paras:
        lines = [l for l in p.split("\n") if l.strip()]
        items = [LIST_RE.match(l) for l in lines]
        if len(lines) >= 2 and sum(1 for m in items if m) >= 2:
            head = [l.strip() for l, m in zip(lines, items) if not m]
            its = [m.group(1).strip() for m in items if m]
            numbered = all(re.match(r"^\s*\d", l) for l, m in zip(lines, items) if m)
            for k in range(0, len(its), 6):
                part = its[k:k + 6]
                if len(part) < 2:
                    scenes.append(_kinetic(part[0]))
                    continue
                nar = " ".join(head + [_sentence(x) for x in part]) if k == 0 else " ".join(_sentence(x) for x in part)
                scenes.append({"narration": nar[:400], "visual": {"type": "steps" if numbered else "list",
                               **({"title": head[0][:70]} if head and k == 0 and len(head[0]) <= 70 else {}),
                               "items": [_short(x) for x in part]}})
            continue
        sentences = [x.strip() for x in SENT_RE.split(" ".join(l.strip() for l in lines)) if x.strip()]
        buf = []
        for sent in sentences:
            buf.append(sent)
            words = len(tokens(" ".join(buf)))
            if words >= 14 or len(buf) == 2:
                scenes.extend(_scenes_for(" ".join(buf)))
                buf = []
        if buf:
            scenes.extend(_scenes_for(" ".join(buf)))
    if scenes and len(tokens(scenes[0]["narration"])) <= 14 and scenes[0]["visual"]["type"] == "kinetic":
        scenes[0]["visual"] = {"type": "title", "text": _short(scenes[0]["narration"], 70)}
    if scenes and CTA_RE.search(scenes[-1]["narration"]) and scenes[-1]["visual"]["type"] == "kinetic":
        scenes[-1]["visual"] = {"type": "outro", "text": _short(scenes[-1]["narration"], 60)}
    if len(scenes) == 1:
        scenes.append({"narration": "", "duration": 1.5, "visual": {"type": "outro", "text": title[:60] or "Thanks for watching"}})
    for i, sc in enumerate(scenes):
        sc["id"] = f"s{i + 1}"
    return {"version": 1, "title": (title or _short(scenes[0]["narration"], 80))[:120], "scenes": scenes[:30]}


def _scenes_for(text):
    """A long sentence is cut at commas so no scene passes 400 characters."""
    out, cur = [], ""
    for part in re.split(r"(?<=[,;:])\s+", text):
        if cur and len(cur) + len(part) + 1 > 300:
            out.append(_kinetic(cur))
            cur = part
        else:
            cur = f"{cur} {part}".strip()
    if cur:
        out.append(_kinetic(cur[:400]))
    return out


def _kinetic(text):
    return {"narration": text, "visual": {"type": "kinetic"}}


def _sentence(item):
    item = item.strip()
    return item if item[-1:] in ".!?" else item + "."


def _short(text, limit=70):
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text.rstrip(".")
    cut = text[:limit].rsplit(" ", 1)[0]
    return cut.rstrip(",;:") + "…"


# A short script that shows every kind of scene: the theme editor and the theme gallery preview with it.
SAMPLE_SCRIPT = {"version": 1, "title": "Theme preview", "scenes": [
    {"id": "s1", "narration": "Here is how this theme looks.", "visual": {"type": "title", "text": "Your headline here", "kicker": "Preview"}, "emphasis": ["theme"]},
    {"id": "s2", "narration": "Big moving words carry every idea, one beat at a time.", "visual": {"type": "kinetic"}, "emphasis": ["moving", "idea"]},
    {"id": "s3", "narration": "Numbers count up, like eighty four percent.", "visual": {"type": "stat", "value": 84, "suffix": "%", "label": "of viewers decide in three seconds"}},
    {"id": "s4", "narration": "Lists appear as they are said: fonts, colours, and motion.", "visual": {"type": "list", "title": "Make it yours", "items": ["Fonts", "Colours", "Motion"]}},
    {"id": "s5", "narration": "Myths get crossed out, and facts take their place.", "visual": {"type": "compare", "left": {"label": "Myth", "text": "Design takes days"}, "right": {"label": "Fact", "text": "A theme takes minutes"}}},
    {"id": "s6", "narration": "Follow for more.", "visual": {"type": "outro", "text": "Follow for more", "sub": "New video every week"}},
]}
