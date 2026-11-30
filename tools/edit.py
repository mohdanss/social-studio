#!/usr/bin/env python3
"""Phase 4 of the video editor: render edit/edit.json to a finished short-form video with ffmpeg.

  python3 tools/edit.py content/instagram/leafline/2026-12-01            # final: <post folder>/post.mp4
  python3 tools/edit.py content/instagram/leafline/2026-12-01 --draft    # half size, fast: edit/draft.mp4 (for checking cuts)

What it does, from the plan: cuts the kept runs and joins them (with a 30 ms audio fade at each join so nothing clicks),
reframes to the output size (centre-crop around a focus point, or fit on a blurred copy of itself), applies punch-in
zooms, burns in word-by-word captions, normalises loudness, and encodes H.264 + AAC. The first/old post.mp4 is kept in
<post folder>/.history/ before it is replaced.

Captions are drawn with Pillow as transparent images and overlaid, because this machine's ffmpeg has no subtitle or
drawtext filter. Needs ffmpeg and Pillow (see tools/_venv.py).
"""
import argparse, math, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path

import _venv
_venv.ensure("PIL")
from PIL import Image, ImageDraw, ImageFont

import edit_plan as ep
from ingest import probe, summarise

FADE = 0.03


def even(n):
    n = int(math.ceil(n))
    return n + (n % 2)


def f(x):
    return f"{x:.4f}".rstrip("0").rstrip(".") or "0"


# --- video and audio graph -------------------------------------------------------------------------------------------

def video_chain(i, p, W, H, fps, mode, fx, fy, sw, sh):
    """Filter for one piece: trim, reframe, zoom. Returns a list of filter-graph lines ending in label [v{i}]."""
    z = p["zoom"]
    trim = f"[0:v]trim=start={f(p['src_start'])}:end={f(p['src_end'])},setpts=PTS-STARTPTS"
    if mode == "crop":
        cw, ch = even(W * z), even(H * z)
        return [f"{trim},scale=w={cw}:h={ch}:force_original_aspect_ratio=increase:flags=lanczos,"
                f"crop={W}:{H}:(iw-{W})*{f(fx)}:(ih-{H})*{f(fy)},setsar=1,fps={f(fps)}[v{i}]"]
    fgw = W * z                                # fit: the whole frame, full width, over a blurred fill of itself
    fgh = fgw * sh / sw
    cropw, croph = even(min(fgw, W)), even(min(fgh, H))
    return [f"{trim},split[b{i}][g{i}]",
            f"[b{i}]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=30,eq=brightness=-0.12[bg{i}]",
            f"[g{i}]scale=w={even(fgw)}:h=-2:flags=lanczos,crop={cropw}:{croph}[fg{i}]",
            f"[bg{i}][fg{i}]overlay=x=(main_w-overlay_w)/2:y=(main_h-overlay_h)/2,setsar=1,fps={f(fps)}[v{i}]"]


def audio_chain(i, p):
    dur = p["src_end"] - p["src_start"]
    fades = ""
    if p["run_first"]:
        fades += f",afade=t=in:st=0:d={FADE}"
    if p["run_last"]:
        fades += f",afade=t=out:st={f(max(dur - FADE, 0))}:d={FADE}"
    return f"[0:a]atrim=start={f(p['src_start'])}:end={f(p['src_end'])},asetpts=PTS-STARTPTS{fades}[a{i}]"


# --- captions --------------------------------------------------------------------------------------------------------

def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


class CaptionPainter:
    MIN_SHRINK = 0.7  # a chunk may shrink to 70% of the nominal size to stay on one line; past that it wraps

    def __init__(self, cfg, W):
        self.cfg, self.W = cfg, W
        self.nominal = max(12, round(W * cfg["font_size_pct"] / 100))
        self.stroke = max(1, round(W * cfg["outline_pct"] / 100))
        self.max_w = W * (1 - 2 * cfg["margin_pct"] / 100)
        self.band_h = even(self.nominal * 3.4)
        self._fonts = {}

    def font(self, size):
        if size not in self._fonts:
            self._fonts[size] = ImageFont.truetype(self.cfg["font"], size)
        return self._fonts[size]

    def blank(self):
        return Image.new("RGBA", (self.W, self.band_h), (0, 0, 0, 0))

    def fit(self, words):
        """Largest size (nominal down to MIN_SHRINK of it) at which the whole chunk fits on one line."""
        size = self.nominal
        floor = max(12, round(self.nominal * self.MIN_SHRINK))
        while size > floor:
            font = self.font(size)
            if sum(font.getlength(w["text"]) for w in words) + font.getlength(" ") * (len(words) - 1) <= self.max_w:
                break
            size -= 2
        return size

    def lines(self, words, font):
        """Greedy wrap into lines of (word index, width)."""
        space = font.getlength(" ")
        lines, cur, cur_w = [], [], 0.0
        for k, w in enumerate(words):
            ww = font.getlength(w["text"])
            add = ww + (space if cur else 0)
            if cur and cur_w + add > self.max_w:
                lines.append((cur, cur_w))
                cur, cur_w, add = [], 0.0, ww
            cur.append((k, ww))
            cur_w += add
        if cur:
            lines.append((cur, cur_w))
        return lines

    def paint(self, words, active, size):
        cfg = self.cfg
        font = self.font(size)
        space = font.getlength(" ")
        img = self.blank()
        d = ImageDraw.Draw(img)
        lines = self.lines(words, font)
        line_h = size * 1.18
        y = (self.band_h - line_h * len(lines)) / 2
        base, hi, outline = hex_rgb(cfg["color"]), (hex_rgb(cfg["highlight"]) if cfg["highlight"] else None), hex_rgb(cfg["outline"])
        for line, lw in lines:
            x = (self.W - lw) / 2
            for k, ww in line:
                colour = hi if (hi and k == active) else base
                d.text((x, y), words[k]["text"], font=font, fill=colour, stroke_width=self.stroke, stroke_fill=outline)
                x += ww + space
            y += line_h
        return img


def build_captions(folder, plan, total, W, H, workdir):
    """Write caption PNGs and an ffconcat list. Returns (list path, y offset, count) or None."""
    cfg = plan["captions"]
    if not cfg["enabled"]:
        return None
    chunks = ep.caption_chunks(ep.output_words(folder, plan), cfg)
    if not chunks:
        return None
    painter = CaptionPainter(cfg, W)
    blank = workdir / "blank.png"
    painter.blank().save(blank)
    entries, t = [], 0.0

    def add(path, until):
        nonlocal t
        if until - t > 1e-3:
            entries.append((path, until - t))
            t = until

    for ci, chunk in enumerate(chunks):
        add(blank, chunk[0]["start"])
        nxt_start = chunks[ci + 1][0]["start"] if ci + 1 < len(chunks) else total
        size = painter.fit(chunk)
        for k, w in enumerate(chunk):
            png = workdir / f"c{ci}_{k}.png"
            painter.paint(chunk, k, size).save(png)
            end = chunk[k + 1]["start"] if k + 1 < len(chunk) else min(w["end"] + 0.12, nxt_start, total)
            add(png, max(end, t))
    add(blank, total)
    lst = workdir / "captions.ffconcat"
    body = ["ffconcat version 1.0"]
    for path, dur in entries:
        body += [f"file '{path}'", f"duration {dur:.4f}"]
    body.append(f"file '{entries[-1][0]}'")  # the concat demuxer ignores the last duration unless the file repeats
    lst.write_text("\n".join(body) + "\n")
    y = round(H * cfg["y_pct"] / 100 - painter.band_h / 2)
    return lst, max(0, min(y, H - painter.band_h)), len(chunks)


# --- B-roll: pictures and clips over the speaker, while the speech carries on ----------------------------------------------

FADE_B = 0.15           # seconds of cross-dissolve at each end of a shot
PUSH = 0.06             # a still drifts in by this much over its length ("zoom-in" motion)
CARD_BOX = {"top": (0.90, 0.30, 0.20), "bottom": (0.90, 0.20, 0.81)}   # width and height as a share of the frame, and the centre's height


def broll_graph(events, base, idx, W, H, fps):
    """Filters that lay each B-roll shot over `base` for its moment. `idx` is the next free ffmpeg input number.
    Returns (filter lines, extra input arguments, label of the result, next free input number)."""
    lines, inputs = [], []
    label = base
    for k, e in enumerate(events):
        t0, t1 = e["out_start"], e["out_end"]
        dur = t1 - t0
        if e["kind"] == "image":
            inputs += ["-loop", "1", "-framerate", f(fps), "-t", f(dur + 0.3), "-i", e["path"]]
        else:
            inputs += ["-ss", f(e["from"]), "-t", f(dur + 0.3), "-i", e["path"]]
        aw, ah = e.get("width") or W, e.get("height") or H
        fades = f"format=yuva420p,fade=t=in:st={f(t0)}:d={FADE_B}:alpha=1,fade=t=out:st={f(max(t1 - FADE_B, t0))}:d={FADE_B}:alpha=1"
        shift = f"setpts=PTS-STARTPTS+{f(t0)}/TB"
        src = f"[{idx}:v]"
        if e["mode"] == "card":
            bw, bh, cy = CARD_BOX[e.get("position", "top")]
            lines.append(f"{src}setpts=PTS-STARTPTS,fps={f(fps)},scale=w={even(W * bw - 12)}:h={even(H * bh - 12)}:force_original_aspect_ratio=decrease:flags=lanczos,"
                         f"pad=w=iw+12:h=ih+12:x=6:y=6:color=white,setsar=1,{shift},{fades}[b{k}]")
            pos = f"x=(main_w-overlay_w)/2:y={f(H * cy)}-overlay_h/2"
        else:
            fit = e["fit"] if e["fit"] != "auto" else ("cover" if aw / ah <= 0.8 else "contain")   # portrait-ish pictures fill the frame; wide ones keep all their content
            if fit == "cover":
                lines.append(f"{src}setpts=PTS-STARTPTS,fps={f(fps)},scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H}[pic{k}]")
            else:
                lines += [f"{src}setpts=PTS-STARTPTS,fps={f(fps)},split[bb{k}][bf{k}]",
                          f"[bb{k}]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},gblur=sigma=30,eq=brightness=-0.15[bg{k}]",
                          f"[bf{k}]scale=w={W}:h={H}:force_original_aspect_ratio=decrease:flags=lanczos[fg{k}]",
                          f"[bg{k}][fg{k}]overlay=x=(main_w-overlay_w)/2:y=(main_h-overlay_h)/2[pic{k}]"]
            push = (f"scale=w='trunc({W}*(1+{PUSH}*t/{f(dur)})/2)*2':h='trunc({H}*(1+{PUSH}*t/{f(dur)})/2)*2':eval=frame,crop={W}:{H},"
                    if e["motion"] == "zoom-in" and e["kind"] == "image" else "")
            lines.append(f"[pic{k}]{push}setsar=1,{shift},{fades}[b{k}]")
            pos = "x=0:y=0"
        lines.append(f"[{label}][b{k}]overlay={pos}:format=auto:eof_action=pass:enable='between(t,{f(t0)},{f(t1)})'[vb{k}]")
        label = f"vb{k}"
        idx += 1
    return lines, inputs, label, idx


# --- sound: music bed and effects -------------------------------------------------------------------------------------

# sidechaincompress compares the MEAN SQUARE of the speech to the threshold, so the numbers look small. The detector is fed a copy
# of the speech levelled to SPEECH_LUFS, so a quietly recorded voice ducks the music as much as a loud one. Measured on real speech
# this puts the music about 9 dB lower while someone is talking than in the pauses, without pumping (slow release).
DUCK = "threshold=0.03:ratio=6:attack=15:release=500:makeup=1"
SPEECH_LUFS = -16  # speech is levelled to this before mixing, so "music at -14 dB" means the same thing for a quiet or a loud recording


def mix_graph(sound, idx, total, level_speech=True):
    """Filters that put music and effects under/around the speech. `idx` is the next free ffmpeg input number.
    Returns (filter lines, extra input arguments, the label of the finished mix)."""
    lines, inputs = [], []
    m = sound["music"]
    duck = bool(m and m["duck"])
    leveller = f"loudnorm=I={SPEECH_LUFS}:TP=-2:LRA=11"
    if duck:
        lines.append("[ac]aresample=48000,aformat=channel_layouts=stereo,asplit=2[sp0][sc0]")
        lines.append(f"[sp0]{leveller}[sp]" if level_speech else "[sp0]anull[sp]")
        lines.append(f"[sc0]{leveller}[sc]")
    else:
        lines.append("[ac]aresample=48000,aformat=channel_layouts=stereo," + (leveller + "," if level_speech else "") + "anull[sp]")
    mix = ["[sp]"]
    if m:
        inputs += ["-stream_loop", "-1", "-i", m["path"]]            # the track repeats for as long as the video needs it
        fi, fo = min(m["fade_in"], total), min(m["fade_out"], total)
        chain = f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=duration={f(total)},asetpts=PTS-STARTPTS"
        if fi:
            chain += f",afade=t=in:st=0:d={f(fi)}"
        if fo:
            chain += f",afade=t=out:st={f(max(total - fo, 0))}:d={f(fo)}"
        lines.append(chain + f",volume={f(m['volume_db'])}dB[mus]")
        if duck:
            lines.append(f"[mus][sc]sidechaincompress={DUCK}[md]")  # the speech is the sidechain: it pushes the music down
            mix.append("[md]")
        else:
            mix.append("[mus]")
        idx += 1
    for k, e in enumerate(sound["sfx"]):
        inputs += ["-i", e["path"]]
        lines.append(f"[{idx}:a]aresample=48000,aformat=channel_layouts=stereo,volume={f(e['volume_db'])}dB,adelay=delays={int(round(e['out'] * 1000))}:all=1[fx{k}]")
        mix.append(f"[fx{k}]")
        idx += 1
    lines.append("".join(mix) + f"amix=inputs={len(mix)}:normalize=0:duration=first:dropout_transition=0,alimiter=limit=0.97:level=disabled[mix]")
    return lines, inputs, "[mix]"


# --- run -------------------------------------------------------------------------------------------------------------

def run_ffmpeg(cmd, total):
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    last = -1
    for line in proc.stdout:
        if line.startswith("out_time_us="):
            try:
                pct = int(100 * int(line.split("=")[1]) / 1_000_000 / total)
            except ValueError:
                continue
            if pct // 10 > last // 10 and 0 <= pct <= 100:
                print(f"  {pct}%", flush=True)
                last = pct
    err = proc.stderr.read()
    if proc.wait() != 0:
        sys.exit(f"ffmpeg failed:\n{err[-2000:]}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", help="post folder with edit/edit.json")
    ap.add_argument("--draft", action="store_true", help="half-size fast render to edit/draft.mp4, leaves post.mp4 alone")
    ap.add_argument("--no-captions", action="store_true", help="skip captions for this render")
    a = ap.parse_args()

    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg not found. Install ffmpeg (https://ffmpeg.org).")
    folder = Path(a.folder).expanduser().resolve()
    try:
        plan, warnings = ep.load_plan(folder)
    except ep.PlanError as e:
        sys.exit(f"edit.json is not valid:\n{e}\nFix it (python3 tools/edit_plan.py check {a.folder}).")
    if a.no_captions:
        plan["captions"]["enabled"] = False
    for w in warnings:
        print(f"warning: {w}")

    src = folder / plan["source"]
    info = summarise(src, probe(src))
    if not info["audio_tracks"]:
        sys.exit("The source has no audio track.")
    sw, sh = info["width"], info["height"]
    out = plan["output"]
    W, H, fps = out["width"], out["height"], out["fps"]
    if a.draft:
        W, H = ep.even_half(W), ep.even_half(H)
    pcs, total = ep.pieces(plan)
    mode, fx, fy = plan["reframe"]["mode"], plan["reframe"]["focus_x"], plan["reframe"]["focus_y"]
    upscale = max(W / sw, H / sh) * max(p["zoom"] for p in pcs) if mode == "crop" else 1.0
    print(f"{src.name}: {sw}x{sh} -> {W}x{H}, {len(plan['keep'])} runs, {len(plan['zooms'])} zooms, {total:.1f}s output"
          f"{' (draft)' if a.draft else ''}")
    if not a.draft and upscale > 1.3:
        print(f"note: the {mode} reframe enlarges the footage up to {upscale:.1f}x, so it will look soft. Filming vertically avoids this.")

    work = Path(tempfile.mkdtemp(prefix="social-edit-"))
    try:
        graph = []
        for i, p in enumerate(pcs):
            graph += video_chain(i, p, W, H, fps, mode, fx, fy, sw, sh)
            graph.append(audio_chain(i, p))
        graph.append("".join(f"[v{i}][a{i}]" for i in range(len(pcs))) + f"concat=n={len(pcs)}:v=1:a=1[vc][ac]")
        inputs = ["-i", str(src)]
        caps = build_captions(folder, plan, total, W, H, work)
        next_idx = 1
        if caps:
            lst, y, n = caps
            inputs += ["-f", "concat", "-safe", "0", "-i", str(lst)]
            next_idx = 2
            print(f"captions: {n} chunks")
        base = "vc"
        shots = ep.broll_events(folder, plan)
        if shots:
            blines, binputs, base, next_idx = broll_graph(shots, "vc", next_idx, W, H, fps)   # under the captions, which stay readable over a shot
            graph += blines
            inputs += binputs
            print(f"b-roll: {len(shots)} shot{'s' if len(shots) != 1 else ''}, {sum(x['out_end'] - x['out_start'] for x in shots):.1f}s")
        graph.append(f"[{base}][1:v]overlay=x=0:y={y}:eof_action=pass:format=auto[vo]" if caps else f"[{base}]null[vo]")
        au = plan["audio"]
        sound = ep.sound_events(plan)
        speech = "[ac]"
        if sound["music"] or sound["sfx"]:
            mlines, minputs, speech = mix_graph(sound, next_idx, total, level_speech=au["loudnorm"])
            graph += mlines
            inputs += minputs
            print(f"sound: {sound['music']['name'] + ' at ' + f(sound['music']['volume_db']) + ' dB' if sound['music'] else 'no music'}, {len(sound['sfx'])} effects")
        graph.append(f"{speech}loudnorm=I={au['lufs']}:TP=-1.5:LRA=11[ao]" if au["loudnorm"] else f"{speech}anull[ao]")

        dest = (folder / "edit" / "draft.mp4") if a.draft else (folder / "post.mp4")
        tmp = work / "out.mp4"
        enc = ["-preset", "ultrafast", "-crf", "28"] if a.draft else ["-preset", "medium", "-crf", "18"]
        cmd = ["ffmpeg", "-y", "-v", "error", "-nostats", "-progress", "pipe:1", *inputs,
               "-filter_complex", ";".join(graph), "-map", "[vo]", "-map", "[ao]",
               "-c:v", "libx264", *enc, "-pix_fmt", "yuv420p", "-r", f(fps),
               "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", "-t", f(total), str(tmp)]
        print("rendering...", flush=True)
        run_ffmpeg(cmd, total)

        if dest.exists() and not a.draft:
            hist = folder / ".history" / time.strftime("render-%Y%m%d-%H%M%S")
            hist.mkdir(parents=True)
            shutil.move(str(dest), hist / dest.name)
            print(f"previous render kept in {hist.relative_to(folder)}/")
        dest.parent.mkdir(exist_ok=True)
        shutil.move(str(tmp), dest)
    finally:
        shutil.rmtree(work, ignore_errors=True)

    res = summarise(dest, probe(dest))
    print(f"done: {dest} ({res['duration']:.1f}s, {res['width']}x{res['height']}, {res['size_mb']} MB)")


if __name__ == "__main__":
    main()
