#!/usr/bin/env python3
"""Phase 2 of the video editor: transcribe footage locally with per-word timestamps.

  python3 tools/transcribe.py content/instagram/leafline/2026-12-01
  python3 tools/transcribe.py content/instagram/leafline/2026-12-01 --model base.en     # faster, rougher
  python3 tools/transcribe.py content/instagram/leafline/2026-12-01 --file raw-take.mov  # pick a clip in source/

Reads footage from <post folder>/source/ and writes, in <post folder>/edit/:
  transcript.json   segments and words with start/end seconds (what the edit planner reads)
  transcript.txt    the same as readable "[m:ss.s] text" lines (what you read)

Runs entirely on this machine with faster-whisper (CPU, int8). It re-runs itself under ~/.local/whisper-venv; see
tools/_venv.py for the one-time setup. The first run of a model downloads it (about 500 MB for small.en).
"""
import argparse, json, sys
from pathlib import Path

import _venv

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}

def stamp(t):
    m, s = divmod(t, 60)
    return f"{int(m)}:{s:04.1f}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", help="post folder, e.g. content/instagram/leafline/2026-12-01")
    ap.add_argument("--file", help="clip name inside source/ (default: the only clip there)")
    ap.add_argument("--model", default="small.en", help="whisper model: tiny.en, base.en, small.en (default), medium.en, or multilingual names")
    ap.add_argument("--language", help="language code (default: en for *.en models, otherwise auto-detect)")
    ap.add_argument("--no-vad", action="store_true", help="do not skip silence before transcribing")
    a = ap.parse_args()

    folder = Path(a.folder).expanduser().resolve()
    source = folder / "source"
    if not source.is_dir():
        sys.exit(f"No source/ folder in {folder}. Run tools/ingest.py first.")
    clips = sorted(p for p in source.iterdir() if p.suffix.lower() in VIDEO_EXT)
    if a.file:
        clips = [p for p in clips if p.name == a.file]
        if not clips:
            sys.exit(f"{a.file} is not in {source}.")
    if not clips:
        sys.exit(f"No footage in {source}. Run tools/ingest.py --file <video> first.")
    if len(clips) > 1:
        sys.exit("More than one clip in source/. Pick one with --file: " + ", ".join(p.name for p in clips))
    clip = clips[0]

    _venv.ensure("faster_whisper")
    from faster_whisper import WhisperModel

    language = a.language or ("en" if a.model.endswith(".en") else None)
    print(f"loading {a.model} (first run downloads it)...", flush=True)
    model = WhisperModel(a.model, device="cpu", compute_type="int8")
    print(f"transcribing {clip.name}...", flush=True)
    seg_iter, info = model.transcribe(str(clip), language=language, word_timestamps=True,
                                      vad_filter=not a.no_vad, beam_size=5, condition_on_previous_text=False)
    duration = info.duration or 0
    segments, last_pct = [], -1
    for i, seg in enumerate(seg_iter):
        words = [{"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3), "probability": round(w.probability, 3)}
                 for w in (seg.words or [])]
        segments.append({"id": i, "start": round(seg.start, 3), "end": round(seg.end, 3), "text": seg.text.strip(), "words": words})
        pct = int(100 * seg.end / duration) if duration else 0
        if pct // 10 != last_pct // 10:
            print(f"  {min(pct, 100)}%", flush=True)
            last_pct = pct

    if not segments:
        sys.exit("No speech was detected. Check the clip has audible speech (or try --no-vad).")

    edit = folder / "edit"
    edit.mkdir(exist_ok=True)
    result = {"source": f"source/{clip.name}", "model": a.model, "language": info.language,
              "language_probability": round(info.language_probability, 3), "duration": round(duration, 3), "segments": segments}
    (edit / "transcript.json").write_text(json.dumps(result, indent=2) + "\n")
    (edit / "transcript.txt").write_text("\n".join(f"[{stamp(s['start'])}] {s['text']}" for s in segments) + "\n")
    n_words = sum(len(s["words"]) for s in segments)
    print(f"done: {len(segments)} segments, {n_words} words, {stamp(duration)} of audio, language {info.language}")
    print(f"wrote {edit / 'transcript.json'} and {edit / 'transcript.txt'}")


if __name__ == "__main__":
    main()
