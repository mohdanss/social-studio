"""Voiceover for faceless videos: text to speech on this machine, then word times for the captions.

Engines
  kokoro   neural voices (Kokoro 82M, Apache-2.0), CPU, about 1.4 s of compute per second of speech on an Intel Mac.
           One-time setup (about 120 MB):
             ~/.local/whisper-venv/bin/pip install kokoro-onnx soundfile
             mkdir -p ~/.local/share/social-voices && cd ~/.local/share/social-voices
             curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
             curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
           SOCIAL_VOICES_DIR points at a different folder.
  say      macOS built-in voices. Always there on a Mac, more robotic. Every Kokoro preset names a `say` fallback, used
           when Kokoro is not installed.

Word times come from faster-whisper (small.en, already used by the footage editor) listening to the clip, matched back onto
the script's own words. When it is missing or the language is not English, times are spread by word length instead.
"""
import os, re, shutil, subprocess, tempfile, wave
from pathlib import Path

import faceless_lib as fl

VOICES_DIR = Path(os.environ.get("SOCIAL_VOICES_DIR") or Path.home() / ".local/share/social-voices")
KOKORO_MODEL, KOKORO_VOICES = "kokoro-v1.0.int8.onnx", "voices-v1.0.bin"
SR = 24000
_kokoro = None
_whisper = None


def engines():
    """What can speak on this machine, and why not when it cannot."""
    out = {}
    try:
        import kokoro_onnx  # noqa: F401
        import soundfile  # noqa: F401
        missing = [f for f in (KOKORO_MODEL, KOKORO_VOICES) if not (VOICES_DIR / f).exists()]
        out["kokoro"] = {"ok": not missing, "why": f"model files missing in {VOICES_DIR}: {', '.join(missing)}" if missing else ""}
    except ImportError:
        out["kokoro"] = {"ok": False, "why": "kokoro-onnx is not installed in the video venv (see tools/faceless_voice.py)"}
    out["say"] = {"ok": bool(shutil.which("say")), "why": "" if shutil.which("say") else "macOS `say` is not available on this machine"}
    if out["say"]["ok"]:
        result = subprocess.run(["say", "-v", "?"], capture_output=True, text=True)
        if result.returncode == 0:
            out["say"]["voices"] = re.findall(r"^(.+?)\s+\w{2,3}_\w+\s+#", result.stdout, re.MULTILINE)
    try:
        import faster_whisper  # noqa: F401
        out["align"] = {"ok": True, "why": ""}
    except ImportError:
        out["align"] = {"ok": False, "why": "faster-whisper is not installed: word times are estimated"}
    return out


def installed_say_voice(name, installed):
    """Resolve a catalog voice to the name macOS accepts."""
    if installed is None or name in installed:
        return name
    for quality in ("Premium", "Enhanced"):
        variant = f"{name} ({quality})"
        if variant in installed:
            return variant
    return None


def pick(voice, avail=None):
    """The engine settings to use for a voice preset: its own, or its fallback when its engine is not available."""
    avail = avail or engines()
    if avail.get(voice["engine"], {}).get("ok"):
        installed = avail["say"].get("voices") if voice["engine"] == "say" else None
        name = installed_say_voice(voice["voice"], installed)
        if name is None:
            raise SystemExit(f"Install the Mac voice {voice['voice']!r} in Accessibility → Spoken Content (Read & Speak on newer macOS).")
        return {**{k: voice.get(k) for k in ("engine", "lang", "speed", "rate")}, "voice": name}
    fb = voice.get("fallback")
    if fb and avail.get(fb["engine"], {}).get("ok"):
        return {"engine": fb["engine"], "voice": fb["voice"], "lang": voice.get("lang"), "speed": voice.get("speed", 1.0), "rate": fb.get("rate"), "fallback": True}
    raise SystemExit(f"No engine can speak voice {voice['id']!r}: {avail.get(voice['engine'], {}).get('why') or 'unknown engine'}")


def _write_wav(path, samples):
    import numpy as np
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def read_wav(path):
    import numpy as np
    with wave.open(str(path), "rb") as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2 or w.getframerate() != SR:
            raise ValueError(f"{path} is not 24 kHz mono 16-bit")
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype("float32") / 32767


def trim(samples, pad=0.04):
    """Drop the silence a voice leaves at either end, keeping a few milliseconds so a word is never clipped."""
    import numpy as np
    loud = np.flatnonzero(np.abs(samples) > 0.01)
    if not len(loud):
        return samples
    a, b = max(loud[0] - int(pad * SR), 0), min(loud[-1] + int(pad * SR), len(samples))
    return samples[a:b]


def synth(text, eng, speed, out):
    """Speak `text` into a 24 kHz mono wav at `out`. Returns its duration in seconds."""
    import numpy as np
    global _kokoro
    if eng["engine"] == "kokoro":
        if _kokoro is None:
            from kokoro_onnx import Kokoro
            _kokoro = Kokoro(str(VOICES_DIR / KOKORO_MODEL), str(VOICES_DIR / KOKORO_VOICES))
        samples, sr = _kokoro.create(text, voice=eng["voice"], speed=max(0.5, min(2.0, (eng.get("speed") or 1.0) * speed)), lang=eng.get("lang") or "en-us")
        if sr != SR:
            raise SystemExit(f"Kokoro returned {sr} Hz audio, expected {SR}")
        samples = np.asarray(samples, dtype="float32")
    elif eng["engine"] == "say":
        with tempfile.TemporaryDirectory() as tmp:
            aiff, wav = Path(tmp) / "v.aiff", Path(tmp) / "v.wav"
            rate = str(int((eng.get("rate") or 180) * speed))
            r = subprocess.run(["say", "-v", eng["voice"], "-r", rate, "-o", str(aiff), "--", text], capture_output=True, text=True)
            if r.returncode != 0 or not aiff.exists():
                raise SystemExit(f"`say` failed for voice {eng['voice']!r}: {r.stderr.strip()} (is that voice installed? `say -v '?'`)")
            r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(aiff), "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", str(wav)], capture_output=True, text=True)
            if r.returncode != 0:
                raise SystemExit("ffmpeg could not convert the `say` audio: " + r.stderr[-400:])
            samples = read_wav(wav)
    else:
        raise SystemExit(f"Unknown voice engine {eng['engine']!r}")
    samples = trim(samples)
    _write_wav(out, samples)
    return len(samples) / SR


def heard_words(wav, lang):
    """What a recogniser hears in the clip, with times. None when it cannot run (then times are estimated)."""
    global _whisper
    if not str(lang or "en").startswith("en"):
        return None
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return None
    if _whisper is None:
        _whisper = WhisperModel(os.environ.get("SOCIAL_ALIGN_MODEL", "small.en"), device="cpu", compute_type="int8")
    segs, _ = _whisper.transcribe(str(wav), language="en", word_timestamps=True, beam_size=1, vad_filter=False, condition_on_previous_text=False)
    return [{"w": w.word.strip(), "s": float(w.start), "e": float(w.end)} for seg in segs for w in (seg.words or [])]


def voice_scene(narration, voice, speed, vdir, avail=None, align=True):
    """Make (or reuse) one scene's clip. Returns its timing entry {"duration", "words", "engine", ...}."""
    key = fl.voice_key(narration, voice, speed)
    wav, meta = vdir / f"{key}.wav", vdir / f"{key}.json"
    cached = fl.read_json(meta)
    if cached and wav.exists():
        return key, cached
    vdir.mkdir(parents=True, exist_ok=True)
    eng = pick(voice, avail)
    text = " ".join(fl.tokens(narration))
    dur = synth(text, eng, speed, wav)
    heard = heard_words(wav, eng.get("lang")) if align else None
    words = fl.align_words(text, heard, dur) if heard else fl.estimate_words(text)[0]
    if not heard:  # stretch the estimate onto the real clip length
        est = words[-1]["e"] if words else 1
        f = dur / est if est else 1
        words = [{"w": x["w"], "s": round(x["s"] * f, 3), "e": round(x["e"] * f, 3)} for x in words]
    entry = {"duration": round(dur, 3), "words": words, "engine": eng["engine"], "engine_voice": eng["voice"],
             "fallback": bool(eng.get("fallback")), "aligned": bool(heard)}
    fl.write_json(meta, entry)
    return key, entry


def load_timing(vdir):
    out = {}
    for f in Path(vdir).glob("*.json"):
        d = fl.read_json(f)
        if d and (Path(vdir) / f"{f.stem}.wav").exists():
            out[f.stem] = d
    return out


def narration_track(spec, vdir, out):
    """One wav with every scene's clip placed where the spec says it starts (the preview plays this; the render mixes it)."""
    import numpy as np
    track = np.zeros(int(spec["duration"] * SR) + SR // 10, dtype="float32")
    for sc in spec["scenes"]:
        if not sc["voiced"]:
            continue
        clip = read_wav(Path(vdir) / f"{sc['key']}.wav")
        a = int(sc["voice_start"] * SR)
        b = min(a + len(clip), len(track))
        track[a:b] += clip[:b - a]
    _write_wav(out, track)
