#!/usr/bin/env python3
"""Create the starter sound library: four music beds and nine sound effects, synthesised here, so they are royalty-free by construction.

  python3 tools/make_sounds.py              # add any starter sound that is missing
  python3 tools/make_sounds.py --force      # regenerate them all
  python3 tools/make_sounds.py --only pop,ding

They are simple, clean and usable under speech, not studio recordings. Add your own tracks in the app (Sounds) for anything richer.
Music is level-matched to ordinary speech (RMS about -20 dBFS) and loops without a click; effects peak at -3 dBFS.
"""
import argparse, json, sys, time, wave
from pathlib import Path

import _venv
_venv.ensure("numpy")
import numpy as np

import audio_lib as lib

SR = 44100
rng = np.random.default_rng(7)  # fixed seed: the same sounds every time


def t_of(seconds):
    return np.arange(int(seconds * SR)) / SR


def env_ad(n, attack, decay, curve=3.0):
    t = np.arange(n) / SR
    a = np.clip(t / max(attack, 1e-4), 0, 1)
    d = np.exp(-curve * np.clip(t - attack, 0, None) / max(decay, 1e-4))
    return a * d


def sine(freq, t, phase=0.0):
    return np.sin(2 * np.pi * freq * t + phase)


def saw(freq, t):
    return 2 * ((freq * t) % 1.0) - 1


def fft_filter(x, lo=None, hi=None):
    """Brick-wall-ish band filter via FFT with a soft edge (good enough for noise shaping)."""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    m = np.ones_like(f)
    if lo:
        m *= 1 / (1 + (lo / np.maximum(f, 1e-3)) ** 6)
    if hi:
        m *= 1 / (1 + (f / hi) ** 6)
    return np.fft.irfft(X * m, len(x))


def noise(n):
    return rng.standard_normal(n)


def peak_norm(x, peak=0.7):
    return x * (peak / max(np.max(np.abs(x)), 1e-9))


def rms_norm(x, db=-20.0):
    target = 10 ** (db / 20)
    y = x * (target / max(np.sqrt(np.mean(x ** 2)), 1e-9))
    return 0.8 * np.tanh(y / 0.8) if np.max(np.abs(y)) > 0.8 else y  # soft ceiling near -2 dBFS; quiet parts are barely touched


def add_circular(buf, start, sig):
    """Add sig into buf at `start`, wrapping past the end, so a loop's tails land at its beginning: no seam."""
    n = len(buf)
    idx = (start + np.arange(len(sig))) % n
    np.add.at(buf, idx, sig)


def fade_edges(x, ms=4):
    k = int(SR * ms / 1000)
    x = x.copy(); x[:k] *= np.linspace(0, 1, k); x[-k:] *= np.linspace(1, 0, k)
    return x


# --- effects ---------------------------------------------------------------------------------------------------------

def fx_pop():
    t = t_of(0.18); f = 180 + 520 * np.exp(-t * 45)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env_ad(len(t), 0.002, 0.05, 5) + 0.15 * noise(len(t)) * env_ad(len(t), 0.0005, 0.006, 6)

def fx_click():
    t = t_of(0.07)
    return 0.6 * sine(1800, t) * env_ad(len(t), 0.0005, 0.012, 6) + 0.5 * fft_filter(noise(len(t)), 1500, 6000) * env_ad(len(t), 0.0003, 0.008, 6)

def fx_tick():
    t = t_of(0.05)
    return sine(2600, t) * env_ad(len(t), 0.0004, 0.01, 6)

def fx_whoosh():
    n = int(0.7 * SR); t = np.arange(n) / SR; x = noise(n)
    out = np.zeros(n)
    for lo, hi, peak in [(200, 900, 0.22), (600, 2500, 0.32), (1800, 7000, 0.42)]:  # higher bands peak later: reads as a sweep
        band = fft_filter(x, lo, hi) * np.exp(-((t - peak) ** 2) / (2 * 0.09 ** 2))
        out += band
    return out

def fx_swoosh_up():
    n = int(0.9 * SR); t = np.arange(n) / SR; x = noise(n)
    out = np.zeros(n)
    for lo, hi, peak in [(150, 600, 0.35), (500, 2000, 0.55), (1500, 6000, 0.75), (3500, 10000, 0.85)]:
        out += fft_filter(x, lo, hi) * np.exp(-((t - peak) ** 2) / (2 * 0.12 ** 2))
    return out * np.minimum(1, t / 0.05)

def fx_ding():
    t = t_of(1.6)
    return sum(a * sine(880 * r, t) * np.exp(-t * d) for a, r, d in [(1, 1, 2.2), (0.5, 2.76, 3.5), (0.3, 5.4, 5), (0.15, 8.9, 8)]) * np.minimum(1, t / 0.003)

def fx_thud():
    t = t_of(0.6); f = 40 + 90 * np.exp(-t * 18)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env_ad(len(t), 0.003, 0.18, 4) + 0.3 * fft_filter(noise(len(t)), None, 400) * env_ad(len(t), 0.001, 0.05, 5)

def fx_sparkle():
    n = int(1.0 * SR); out = np.zeros(n)
    for k in range(14):
        start = int(rng.uniform(0, 0.45) * SR); f = rng.choice([2093, 2637, 3136, 3951, 4699])
        tt = t_of(0.35); add = sine(f, tt) * env_ad(len(tt), 0.001, 0.09, 4) * rng.uniform(0.3, 1)
        out[start:start + len(add)] += add[: n - start]
    return out

def fx_riser():
    n = int(2.0 * SR); t = np.arange(n) / SR; f = 180 * (1 + 7 * (t / 2.0) ** 2)
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.5
    nz = fft_filter(noise(n), 500, 9000) * (t / 2.0) ** 1.5
    return (tone * (t / 2.0) ** 1.2 + nz) * np.minimum(1, (2.0 - t) / 0.03 + 0.0)


# --- music beds (seamless loops, exact bars) -------------------------------------------------------------------------

def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)

def music_suspense(seconds=30.0):
    n = int(seconds * SR); t = np.arange(n) / SR
    whole = lambda f: round(f * seconds) / seconds                                 # whole cycles over the loop, so the end meets the start
    drone = sum(saw(whole(f * (1 + d)), t) for f, d in [(55, 0), (55, 0.004), (82.41, -0.003), (110, 0.002)]) * 0.18
    drone = fft_filter(drone, None, 700) * (0.75 + 0.25 * sine(0.2, t))          # 0.2 Hz x 30 s = whole cycles: the loop is seamless
    buf = np.array(drone)
    for beat in range(int(seconds)):                                              # a soft pulse once a second
        tt = t_of(0.5); k = np.sin(2 * np.pi * np.cumsum(50 + 60 * np.exp(-tt * 30)) / SR) * env_ad(len(tt), 0.004, 0.12, 4) * 0.6
        add_circular(buf, int(beat * SR), k)
    hiss = fft_filter(noise(n), 2500, 8000) * 0.015 * (0.5 + 0.5 * sine(0.1, t))
    return buf + hiss

def keys(freqs, seconds, vel=1.0):
    t = t_of(seconds); out = np.zeros(len(t))
    for i, f in enumerate(freqs):                                                  # a gentle strum: each note a few ms later
        d = int(i * 0.012 * SR); tt = t[: len(t) - d]
        note = (sine(f, tt) + 0.35 * sine(2 * f, tt) + 0.12 * sine(3 * f, tt)) * env_ad(len(tt), 0.006, 1.1, 3)
        out[d:] += note
    return out * vel

def music_lofi(bpm=80, bars=8):
    beat = 60 / bpm; seconds = bars * 4 * beat; n = int(round(seconds * SR)); buf = np.zeros(n)
    chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 64]]   # Am7, Fmaj7, Cmaj7, G6
    for c in range(4):
        start = int(c * 8 * beat * SR); add_circular(buf, start, keys([midi(m) for m in chords[c]], 6 * beat, 0.5))
        add_circular(buf, start, 0.4 * sine(midi(chords[c][0] - 12), t_of(8 * beat)) * env_ad(int(8 * beat * SR), 0.01, 1.8, 3))
    for bar in range(bars):
        for b in range(4):
            at = int((bar * 4 + b) * beat * SR)
            if b in (0, 2):
                tt = t_of(0.3); add_circular(buf, at, np.sin(2 * np.pi * np.cumsum(45 + 75 * np.exp(-tt * 28)) / SR) * env_ad(len(tt), 0.003, 0.1, 4) * 0.9)
            if b in (1, 3):
                add_circular(buf, at, fft_filter(noise(int(0.2 * SR)), 1200, 7000) * env_ad(int(0.2 * SR), 0.002, 0.07, 4) * 0.35)
            for h in (0, 0.5):
                add_circular(buf, int(at + h * beat * SR * (1.15 if h else 1)), fft_filter(noise(int(0.06 * SR)), 6000, None) * env_ad(int(0.06 * SR), 0.001, 0.012, 5) * 0.12)
    buf = fft_filter(buf, 60, 5200)
    return buf + fft_filter(noise(n), 3000, 9000) * 0.006                            # a little vinyl hiss

def music_calm(seconds=32.0):
    n = int(seconds * SR); buf = np.zeros(n)
    for c, chord in enumerate([[48, 55, 64, 67], [45, 52, 60, 64], [41, 48, 57, 65], [43, 50, 59, 67]]):  # C, Am, F, G (open voicings)
        dur = seconds / 4; tt = t_of(dur + 2.0)
        pad = sum(sine(midi(m), tt) + 0.5 * sine(midi(m) * 1.003, tt) for m in chord)
        shape = np.minimum(1, tt / 2.2) * np.where(tt < dur, 1, np.clip(1 - (tt - dur) / 2.0, 0, 1))
        add_circular(buf, int(c * dur * SR), pad * shape * 0.1)
    return fft_filter(buf, 80, 4000)

def music_upbeat(bpm=120, bars=12):
    beat = 60 / bpm; seconds = bars * 4 * beat; n = int(round(seconds * SR)); buf = np.zeros(n)
    roots = [45, 41, 48, 43]; arp = [[0, 4, 7, 12], [0, 3, 7, 12], [0, 4, 7, 12], [0, 4, 7, 11]]
    for bar in range(bars):
        r = roots[(bar // 3) % 4]; tonic = r + 12
        for b in range(8):
            at = int((bar * 4 + b * 0.5) * beat * SR)
            bass = sine(midi(r), t_of(0.4)) * env_ad(int(0.4 * SR), 0.004, 0.14, 3) * 0.45
            add_circular(buf, at, bass)
            note = tonic + arp[(bar // 3) % 4][b % 4]
            tt = t_of(0.3); pl = (saw(midi(note), tt) * 0.5 + sine(midi(note), tt)) * env_ad(len(tt), 0.003, 0.09, 4) * 0.22
            add_circular(buf, at, fft_filter(pl, None, 3500))
        for b in range(4):
            at = int((bar * 4 + b) * beat * SR)
            if b in (0, 2):
                tt = t_of(0.25); add_circular(buf, at, np.sin(2 * np.pi * np.cumsum(50 + 90 * np.exp(-tt * 35)) / SR) * env_ad(len(tt), 0.002, 0.08, 4) * 0.8)
            if b in (1, 3):
                add_circular(buf, at, fft_filter(noise(int(0.22 * SR)), 1000, 8000) * env_ad(int(0.22 * SR), 0.002, 0.08, 4) * 0.4)
    return buf


STARTERS = [
    # id, kind, name, tags, mood, builder, bpm, loop
    ("pop", "sfx", "Pop", ["pop", "emphasis", "ui", "short", "highlight"], "light", fx_pop, None, False),
    ("click", "sfx", "Click", ["click", "ui", "short", "tap", "button"], "neutral", fx_click, None, False),
    ("tick", "sfx", "Tick", ["tick", "ui", "tiny", "counter", "short"], "neutral", fx_tick, None, False),
    ("whoosh", "sfx", "Whoosh", ["whoosh", "transition", "cut", "swoosh", "movement"], "neutral", fx_whoosh, None, False),
    ("swoosh-up", "sfx", "Rising swoosh", ["swoosh", "rise", "reveal", "transition", "build"], "energetic", fx_swoosh_up, None, False),
    ("ding", "sfx", "Ding", ["ding", "bell", "success", "notification", "reveal", "highlight"], "bright", fx_ding, None, False),
    ("thud", "sfx", "Soft thud", ["thud", "impact", "hit", "dramatic", "stat"], "dramatic", fx_thud, None, False),
    ("sparkle", "sfx", "Sparkle", ["sparkle", "magic", "highlight", "reveal", "bright"], "bright", fx_sparkle, None, False),
    ("riser", "sfx", "Tension riser", ["riser", "build", "suspense", "hook", "tension"], "tense", fx_riser, None, False),
    ("suspense-drone", "music", "Suspense drone", ["suspense", "hook", "dark", "tense", "drone", "intro"], "tense", music_suspense, None, True),
    ("lofi-bounce", "music", "Lo-fi bounce", ["lofi", "chill", "upbeat-low", "explainer", "background", "warm"], "relaxed", music_lofi, 80, True),
    ("calm-pad", "music", "Calm pad", ["calm", "soft", "pad", "ambient", "neutral", "background"], "calm", music_calm, None, True),
    ("upbeat-pulse", "music", "Upbeat pulse", ["upbeat", "energetic", "bright", "motivational", "tech"], "energetic", music_upbeat, 120, True),
]
LICENSE = "Synthesised by Social Studio (tools/make_sounds.py). Free to use and share, no attribution needed."


def write_wav(path, x):
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="regenerate sounds that already exist")
    ap.add_argument("--only", help="comma-separated ids")
    ap.add_argument("--status", action="store_true", help="print which starter sounds exist, as JSON, and make nothing")
    a = ap.parse_args()
    if a.status:
        have = {i["id"] for i in lib.load()["items"] if (lib.audio_dir() / i["file"]).is_file()}
        print(json.dumps({"starters": [{"id": x[0], "kind": x[1], "name": x[2]} for x in STARTERS], "missing": [x[0] for x in STARTERS if x[0] not in have]}))
        return
    only = set(filter(None, (a.only or "").split(",")))
    unknown = only - {s[0] for s in STARTERS}
    if unknown:
        sys.exit(f"Unknown starter sound(s): {', '.join(sorted(unknown))}")
    library = lib.load()
    made = []
    for sid, kind, name, tags, mood, build, bpm, loop in STARTERS:
        if only and sid not in only:
            continue
        existing = lib.get(library, sid)
        rel = f"{kind}/{sid}.wav"
        if existing and not a.force and (lib.audio_dir() / rel).is_file():
            continue
        if existing and existing.get("source") == "uploaded":
            sys.exit(f"'{sid}' is one of your own uploads; not overwriting it.")
        x = build()
        x = rms_norm(x, -20.0) if kind == "music" else peak_norm(fade_edges(x), 0.7)
        write_wav(lib.audio_dir() / rel, x)
        item = {"id": sid, "kind": kind, "file": rel, "name": name, "tags": tags, "mood": mood, "duration": round(len(x) / SR, 2), "bpm": bpm,
                "loop": loop, "license": LICENSE, "source": "generated", "added": time.strftime("%Y-%m-%d")}
        library["items"] = [i for i in library["items"] if i["id"] != sid] + [item]
        made.append(sid)
    lib.save(library)
    print(json.dumps({"made": made, "total": len(library["items"])}))


if __name__ == "__main__":
    main()
