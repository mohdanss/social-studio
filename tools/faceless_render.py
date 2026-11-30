"""Render a faceless spec to video: Chrome draws each frame from faceless/player/, ffmpeg encodes and mixes the sound.

Frames are captured by several Chrome processes in parallel (each takes a slice of the timeline into its own segment),
then the segments are joined without re-encoding and the audio is mixed in one pass:
narration (levelled), a music bed ducked under the voice, and the theme's transition and item effects.
"""
import json, multiprocessing as mp, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

import faceless_lib as fl

PLAYER = fl.LIBRARY / "player" / "player.html"
SPEECH_LUFS, OUT_LUFS = -16, -14
DUCK = "threshold=0.02:ratio=8:attack=15:release=350:makeup=1"


def f(x):
    return f"{x:.3f}"


def _capture(args):
    """One worker: frames [a, b) of the spec into seg.mp4. Runs in its own process with its own Chrome."""
    spec_path, a, b, fps, scale, out, idx = args
    from playwright.sync_api import sync_playwright
    spec = json.loads(Path(spec_path).read_text())
    w, h = spec["size"]["w"], spec["size"]["h"]
    ow, oh = int(round(w * scale / 2) * 2), int(round(h * scale / 2) * 2)
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", str(fps), "-c:v", "mjpeg", "-i", "-",
                           "-vf", f"scale={ow}:{oh}:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast" if scale < 1 else "medium",
                           "-crf", "23" if scale < 1 else "18", "-r", str(fps), "-video_track_timescale", "90000", out], stdin=subprocess.PIPE)
    with sync_playwright() as p:
        br = p.chromium.launch(channel="chrome")
        pg = br.new_page(viewport={"width": w, "height": h}, device_scale_factor=scale)
        pg.add_init_script("window.__capture = true")
        pg.goto(PLAYER.as_uri(), wait_until="load")
        pg.evaluate("s => window.__load(s)", spec)
        last = time.monotonic()
        for i in range(a, b):
            pg.evaluate("t => window.__render(t)", i / fps)
            ff.stdin.write(pg.screenshot(type="jpeg", quality=92 if scale >= 1 else 85))
            if idx == 0 and time.monotonic() - last > 4:  # the first worker reports progress for everyone
                print(f"  frames {int(100 * (i - a) / max(b - a, 1))}%", flush=True)
                last = time.monotonic()
        br.close()
    ff.stdin.close()
    if ff.wait() != 0:
        raise RuntimeError(f"ffmpeg failed encoding frames {a}-{b}")
    return out


def still(spec, t, out, scale=0.5):
    """One frame as a PNG (for posters and checks)."""
    from playwright.sync_api import sync_playwright
    w, h = spec["size"]["w"], spec["size"]["h"]
    with sync_playwright() as p:
        br = p.chromium.launch(channel="chrome")
        pg = br.new_page(viewport={"width": w, "height": h}, device_scale_factor=scale)
        pg.add_init_script("window.__capture = true")
        pg.goto(PLAYER.as_uri(), wait_until="load")
        pg.evaluate("s => window.__load(s)", spec)
        pg.evaluate("t => window.__render(t)", t)
        pg.screenshot(path=str(out))
        br.close()


def frames(spec, out, draft=False, workers=None):
    fps = spec["fps"]
    n = max(int(round(spec["duration"] * fps)), 1)
    scale = 0.5 if draft else 1.0
    workers = max(1, min(workers or max(1, (os.cpu_count() or 2) // 3), 4, n // fps or 1))
    tmp = Path(tempfile.mkdtemp(prefix="faceless-"))
    try:
        sp = tmp / "spec.json"
        sp.write_text(json.dumps(spec))
        cuts = [round(n * k / workers) for k in range(workers + 1)]
        jobs = [(str(sp), cuts[k], cuts[k + 1], fps, scale, str(tmp / f"seg{k}.mp4"), k) for k in range(workers)]
        print(f"drawing {n} frames at {fps} fps with {workers} Chrome worker{'s' if workers > 1 else ''}...", flush=True)
        if workers == 1:
            segs = [_capture(jobs[0])]
        else:
            with mp.get_context("spawn").Pool(workers) as pool:
                segs = pool.map(_capture, jobs)
        lst = tmp / "list.txt"
        lst.write_text("".join(f"file '{s}'\n" for s in segs))
        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(out)], capture_output=True, text=True)
        if r.returncode != 0:
            sys.exit("ffmpeg could not join the segments: " + r.stderr[-800:])
        print("  frames 100%", flush=True)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def pick_music(setting, theme):
    """The music bed: an id from the Sounds library, "none", or "auto" (best tag match for the theme)."""
    import audio_lib
    lib = audio_lib.load()
    music = [i for i in lib["items"] if i["kind"] == "music" and audio_lib.path_of(i).exists()]
    if setting == "none" or not music:
        return None
    if setting != "auto":
        item = next((i for i in music if i["id"] == setting), None)
        if not item:
            print(f"note: music {setting!r} is not in the Sounds library; using none", flush=True)
        return item
    want = set(theme.get("audio", {}).get("music_tags", []))
    return max(music, key=lambda i: (len(want & set(i.get("tags", [])) | (want & {i.get("mood")})), -music.index(i)))


def mix(video, narration, spec, s, out):
    """Put the sound on the silent video: narration, ducked music, effects, then loudness-normalise for social."""
    import audio_lib
    lib = audio_lib.load()
    total = spec["duration"]
    th = spec["theme"]
    inputs, lines, mixes = ["-i", str(video)], [], []
    idx = 1
    if narration and Path(narration).exists():
        inputs += ["-i", str(narration)]
        lines.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=duration={f(total)},loudnorm=I={SPEECH_LUFS}:TP=-2:LRA=11,asplit=2[sp][sc]")
        idx += 1
        speech = True
    else:
        lines.append(f"anullsrc=r=48000:cl=stereo,atrim=duration={f(total)}[sp]")
        speech = False
    mixes.append("[sp]")
    m = pick_music(s["music"], th)
    if m:
        db = s["music_db"] if isinstance(s.get("music_db"), (int, float)) else th.get("audio", {}).get("music_db", -20)
        inputs += ["-stream_loop", "-1", "-i", str(audio_lib.path_of(m))]
        chain = (f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration={f(total)},asetpts=PTS-STARTPTS,"
                 f"afade=t=in:st=0:d=0.8,afade=t=out:st={f(max(total - 1.5, 0))}:d=1.5,volume={db}dB")
        if speech:
            lines.append(chain + "[mus0]")
            lines.append(f"[mus0][sc]sidechaincompress={DUCK}[mus]")
        else:
            lines.append(chain + "[mus]")
        mixes.append("[mus]")
        idx += 1
        print(f"music: {m['id']} at {db} dB" + (", ducked under the voice" if speech else ""), flush=True)
    elif speech:
        lines.append("[sc]anullsink")
    used = 0
    for k, e in enumerate(spec["sfx"]):
        item = audio_lib.get(lib, e["sound"])
        if not item or not audio_lib.path_of(item).exists():
            continue
        inputs += ["-i", str(audio_lib.path_of(item))]
        lines.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,volume={e['db']}dB,adelay=delays={int(e['at'] * 1000)}:all=1[fx{k}]")
        mixes.append(f"[fx{k}]")
        idx += 1
        used += 1
    if used:
        print(f"effects: {used}", flush=True)
    lines.append("".join(mixes) + f"amix=inputs={len(mixes)}:normalize=0:duration=first:dropout_transition=0,"
                 f"loudnorm=I={OUT_LUFS}:TP=-1.5:LRA=11,alimiter=limit=0.97:level=disabled[aout]")
    graph = ";".join(lines)
    cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", graph, "-map", "0:v", "-map", "[aout]",
           "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", f(total), "-movflags", "+faststart", str(out)]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("ffmpeg could not mix the sound:\n" + r.stderr[-1500:])
