"""Tests for the video editor tools (tools/edit_plan.py, tools/edit.py).

  ~/.local/whisper-venv/bin/python -m unittest tests/test_video_tools.py -v

No AI account, no speech and no model download: the transcript is made by hand and the clip comes from ffmpeg's test sources.
"""
import json, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

TOOLS = Path(__file__).resolve().parent.parent / "tools"
sys.path.insert(0, str(TOOLS))
import edit_plan as ep  # noqa: E402

# 12 words over ~8 s: two sentences with a false start ("Uh no wait") in between.
WORDS = [("Hello", 0.0, 0.4), ("there,", 0.4, 0.8), ("friends.", 0.9, 1.4),
         ("Uh", 2.2, 2.4), ("no", 2.4, 2.6), ("wait.", 2.6, 3.0),
         ("This", 3.8, 4.1), ("is", 4.1, 4.3), ("the", 4.3, 4.5), ("real", 4.5, 4.9), ("take", 4.9, 5.4), ("now.", 5.4, 5.9)]
DURATION = 6.4


def make_post(root, with_clip=True):
    folder = Path(root) / "post"
    (folder / "edit").mkdir(parents=True)
    (folder / "source").mkdir()
    segs = []
    for sid, (a, b) in enumerate([(0, 3), (3, 6), (6, 12)]):
        ws = [{"word": w, "start": s, "end": e, "probability": 0.9} for w, s, e in WORDS[a:b]]
        segs.append({"id": sid, "start": ws[0]["start"], "end": ws[-1]["end"], "text": " ".join(w["word"] for w in ws), "words": ws})
    (folder / "edit" / "transcript.json").write_text(json.dumps(
        {"source": "source/clip.mp4", "model": "test", "language": "en", "duration": DURATION, "segments": segs}))
    if with_clip:
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=1280x720:r=30:d={DURATION}",
                        "-f", "lavfi", "-i", f"sine=f=330:d={DURATION}", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                        str(folder / "source" / "clip.mp4")], check=True)
    return folder


def write_plan(folder, plan):
    (folder / "edit" / "edit.json").write_text(json.dumps(plan))


class PlanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.folder = make_post(self.tmp, with_clip=False)
        (self.folder / "source" / "clip.mp4").write_bytes(b"")  # only its name matters here
        self.words = ep.transcript_words(ep.load_transcript(self.folder))

    def norm(self, plan):
        return ep.normalise(self.folder, plan)

    def test_snap_never_clips_or_borrows_neighbour_words(self):
        # Ask for 3.0-6.0, which starts in the middle of the gap before "This" and runs past the end.
        s, e, first, last = ep.snap_keep(self.words, 3.0, 6.0)
        self.assertEqual(self.words[first]["word"], "This")
        self.assertEqual(self.words[last]["word"], "now.")
        self.assertLessEqual(s, 3.8)                      # includes the whole first word
        self.assertGreater(s, 3.0)                        # but not the previous word ("wait." ends at 3.0)
        self.assertGreaterEqual(e, 5.9)

    def test_snap_padding_stops_halfway_into_a_tight_gap(self):
        # "friends." ends 1.4; "Uh" starts 2.2. Keeping only the first sentence may not run into "Uh".
        s, e, _, _ = ep.snap_keep(self.words, 0.0, 1.5)
        self.assertLessEqual(e, 1.4 + ep.PAD_OUT + 1e-9)
        self.assertLess(e, 2.2)

    def test_valid_plan_is_normalised_and_idempotent(self):
        plan, _ = self.norm({"keep": [{"start": 3.7, "end": 6.0}]})
        again, _ = self.norm(plan)
        self.assertEqual(plan["keep"], again["keep"])
        self.assertEqual(plan["output"], {"width": 1080, "height": 1920, "fps": 30})

    def test_errors_are_collected_together(self):
        with self.assertRaises(ep.PlanError) as cm:
            self.norm({"keep": [{"start": 0, "end": 1.5}, {"start": 1.0, "end": 2.0}, {"start": 2.01, "end": 2.1}, {"start": 9, "end": 10}],
                       "reframe": {"mode": "stretch"}})
        msg = str(cm.exception)
        self.assertIn("stretch", msg)
        self.assertIn("outside the footage", msg)

    def test_overlapping_runs_that_repeat_a_word_are_rejected(self):
        with self.assertRaises(ep.PlanError) as cm:
            self.norm({"keep": [{"start": 0, "end": 1.0}, {"start": 0.3, "end": 1.5}]})
        self.assertIn("must not overlap", str(cm.exception))

    def test_silence_only_run_is_rejected(self):
        with self.assertRaises(ep.PlanError) as cm:
            self.norm({"keep": [{"start": 1.5, "end": 2.1}]})
        self.assertIn("no spoken words", str(cm.exception))

    def test_zoom_outside_kept_footage_is_dropped_and_scale_clamped(self):
        plan, warnings = self.norm({"keep": [{"start": 3.7, "end": 6.0}],
                                    "zooms": [{"start": 0.0, "end": 1.0, "scale": 1.2}, {"start": 4.0, "end": 5.0, "scale": 3.0}]})
        self.assertEqual(len(plan["zooms"]), 1)
        self.assertEqual(plan["zooms"][0]["scale"], ep.ZOOM_MAX)
        self.assertTrue(any("not inside kept footage" in w for w in warnings))
        self.assertTrue(any("clamped" in w for w in warnings))

    def test_overlapping_zooms_are_rejected(self):
        with self.assertRaises(ep.PlanError):
            self.norm({"keep": [{"start": 3.7, "end": 6.0}],
                       "zooms": [{"start": 4.0, "end": 5.0}, {"start": 4.5, "end": 5.5}]})

    def test_pieces_split_at_zoom_edges_and_fade_only_at_run_edges(self):
        plan, _ = self.norm({"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}],
                             "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.2}]})
        pcs, total = ep.pieces(plan)
        self.assertEqual([p["zoom"] for p in pcs], [1.0, 1.0, 1.2, 1.0])
        self.assertEqual([(p["run_first"], p["run_last"]) for p in pcs], [(True, True), (True, False), (False, False), (False, True)])
        self.assertAlmostEqual(total, sum(k["end"] - k["start"] for k in plan["keep"]), places=6)
        for a, b in zip(pcs, pcs[1:]):                     # the output timeline is contiguous
            self.assertAlmostEqual(a["out_start"] + a["src_end"] - a["src_start"], b["out_start"], places=6)

    def test_output_words_drop_cut_words_and_shift_to_output_time(self):
        plan, _ = self.norm({"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}]})
        ow = ep.output_words(self.folder, plan)
        self.assertNotIn("Uh", [w["word"] for w in ow])
        self.assertEqual(len(ow), 9)
        first_of_second_run = next(w for w in ow if w["word"] == "This")
        self.assertAlmostEqual(first_of_second_run["start"], plan["keep"][0]["end"] - plan["keep"][0]["start"] + (3.8 - plan["keep"][1]["start"]), places=3)
        self.assertEqual(ow, sorted(ow, key=lambda w: w["start"]))

    def test_caption_chunks_break_on_size_sentence_end_and_silence(self):
        cfg = {**ep.CAPTION_DEFAULTS}
        words = [{"word": w, "start": s, "end": e} for w, s, e in WORDS[:6]]
        chunks = ep.caption_chunks(words, cfg)
        texts = [[w["text"] for w in c] for c in chunks]
        self.assertEqual(texts, [["HELLO", "THERE", "FRIENDS"], ["UH", "NO", "WAIT"]])   # punctuation stripped, uppercased
        cfg["words_per_chunk"] = 2
        self.assertEqual([len(c) for c in ep.caption_chunks(words, cfg)], [2, 1, 2, 1])   # 2 + 1 at the sentence end, then again
        cfg.update(words_per_chunk=6, uppercase=False, strip_punctuation=False)
        self.assertEqual([[w["text"] for w in c] for c in ep.caption_chunks(words[:2] + [dict(words[2], start=5.0, end=5.4)], cfg)],
                         [["Hello", "there,"], ["friends."]])                                # a 3.2 s silence starts a new chunk

    def write_plan_file(self, plan):
        (self.folder / "edit" / "edit.json").write_text(json.dumps(plan))

    def test_timeline_puts_runs_cuts_and_zooms_on_the_output_clock(self):
        self.write_plan_file({"keep": [{"start": 0.0, "end": 1.5, "note": "hook"}, {"start": 3.7, "end": 6.0, "note": "take"}],
                              "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.2, "note": "emphasis"}]})
        tl = ep.timeline(self.folder)
        r1, r2 = tl["runs"]
        self.assertEqual((r1["n"], r1["out_start"], r1["note"]), (1, 0.0, "hook"))
        self.assertAlmostEqual(r2["out_start"], r1["out_end"], places=6)            # runs follow each other with no gap
        self.assertAlmostEqual(tl["duration"], r2["out_end"], places=2)
        self.assertEqual(r2["text"], "This is the real take now.")
        join = next(c for c in tl["cuts"] if c["kind"] == "join")
        self.assertEqual(join["text"], "Uh no wait.")                                  # the words removed between the runs
        self.assertAlmostEqual(join["at"], r2["out_start"], places=6)
        self.assertEqual([c["kind"] for c in tl["cuts"]], ["join"], "nothing before the first or after the last word")
        z = tl["zooms"][0]                                                             # source 4.2 is 0.5s into run 2
        self.assertAlmostEqual(z["start"], r2["out_start"] + (4.2 - r2["src_start"]), places=2)
        self.assertEqual(z["scale"], 1.2)
        self.assertEqual(tl["captions"]["words_per_chunk"], 3)

    def test_timeline_reports_words_cut_from_the_start_and_end(self):
        self.write_plan_file({"keep": [{"start": 3.7, "end": 5.5}]})
        kinds = {c["kind"]: c["text"] for c in ep.timeline(self.folder)["cuts"]}
        self.assertEqual(kinds["start"], "Hello there, friends. Uh no wait.")
        self.assertEqual(kinds["end"], "now.")

    def test_locate_maps_output_time_back_to_source_words(self):
        self.write_plan_file({"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}],
                              "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.2}]})
        tl = ep.timeline(self.folder)
        at_hook = ep.locate(self.folder, [0.5])[0]
        self.assertEqual((at_hook["run"], at_hook["source_time"], at_hook["zoom"]), (1, 0.5, None))
        self.assertIn("Hello", at_hook["words_around"])
        into_run2 = 4.6 - tl["runs"][1]["src_start"] + tl["runs"][1]["out_start"]       # output time of source 4.6s
        w = ep.locate(self.folder, [into_run2])[0]
        self.assertEqual(w["run"], 2)
        self.assertAlmostEqual(w["source_time"], 4.6, places=1)
        self.assertEqual(w["word_at"], "real")
        self.assertEqual(w["zoom"], 1.2)
        self.assertIn("[real]", w["words_around"])
        self.assertNotIn("Uh", w["words_around"], "words from a cut run are not shown as context")
        past = ep.locate(self.folder, [999])[0]                                         # past the end clamps to the last word
        self.assertEqual(past["run"], 2)

    def test_words_file_marks_gaps(self):
        ep.write_words(self.folder)
        text = (self.folder / "edit" / "words.txt").read_text()
        self.assertIn("<gap 0.8s>", text)                  # friends. (1.4) to Uh (2.2)
        self.assertIn("Hello@0.00", text)


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg not installed")
class RenderTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.folder = make_post(self.tmp)

    def render(self, *flags):
        r = subprocess.run([sys.executable, str(TOOLS / "edit.py"), str(self.folder), *flags], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return r.stdout

    def probe(self, path):
        info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
                                         capture_output=True, text=True).stdout)
        v = next(s for s in info["streams"] if s["codec_type"] == "video")
        a = [s for s in info["streams"] if s["codec_type"] == "audio"]
        return v, a, float(info["format"]["duration"])

    def test_final_render_has_the_planned_length_size_and_audio(self):
        write_plan(self.folder, {"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}],
                                 "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.2}]})
        plan, _ = ep.load_plan(self.folder)
        expected = sum(k["end"] - k["start"] for k in plan["keep"])
        self.render()
        v, a, dur = self.probe(self.folder / "post.mp4")
        self.assertEqual((v["width"], v["height"]), (1080, 1920))
        self.assertEqual(len(a), 1)
        self.assertAlmostEqual(dur, expected, delta=0.15)

    def test_draft_is_half_size_and_leaves_post_mp4_alone(self):
        write_plan(self.folder, {"keep": [{"start": 3.7, "end": 6.0}]})
        self.render("--draft")
        v, _, _ = self.probe(self.folder / "edit" / "draft.mp4")
        self.assertEqual((v["width"], v["height"]), (540, 960))
        self.assertFalse((self.folder / "post.mp4").exists())

    def test_fit_mode_no_captions_and_other_sizes(self):
        write_plan(self.folder, {"keep": [{"start": 3.7, "end": 6.0}], "reframe": {"mode": "fit"},
                                 "output": {"width": 1080, "height": 1350}, "captions": {"enabled": False}})
        self.render()
        v, _, _ = self.probe(self.folder / "post.mp4")
        self.assertEqual((v["width"], v["height"]), (1080, 1350))

    def test_second_render_keeps_the_first_in_history(self):
        write_plan(self.folder, {"keep": [{"start": 3.7, "end": 6.0}]})
        self.render()
        self.render()
        self.assertEqual(len(list((self.folder / ".history").glob("render-*/post.mp4"))), 1)

    def test_invalid_plan_refuses_to_render(self):
        write_plan(self.folder, {"keep": [{"start": 20, "end": 30}]})
        r = subprocess.run([sys.executable, str(TOOLS / "edit.py"), str(self.folder)], capture_output=True, text=True)
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("outside the footage", r.stderr)
        self.assertFalse((self.folder / "post.mp4").exists())


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg not installed")
class QATests(unittest.TestCase):
    """tools/qa.py must pass a good render and catch each way a render can be wrong."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.folder = make_post(cls.tmp)
        write_plan(cls.folder, {"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}],
                                "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.2}]})
        r = subprocess.run([sys.executable, str(TOOLS / "edit.py"), str(cls.folder)], capture_output=True, text=True)
        assert r.returncode == 0, r.stdout + r.stderr
        cls.good = cls.folder / "post.mp4"
        cls.good_bytes = cls.good.read_bytes()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.good.write_bytes(self.good_bytes)         # every test starts from the good render

    def qa(self, *flags):
        r = subprocess.run([sys.executable, str(TOOLS / "qa.py"), str(self.folder), *flags], capture_output=True, text=True)
        return r.returncode, r.stdout + r.stderr

    def break_video(self, *args):
        """Re-encode the good render with extra ffmpeg arguments, replacing post.mp4."""
        bad = self.folder / "bad.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(self.good_bytes_path()), *args, str(bad)], check=True)
        bad.replace(self.good)

    def good_bytes_path(self):
        p = self.folder / "edit" / "good-copy.mp4"
        p.write_bytes(self.good_bytes)
        return p

    def test_good_render_passes_and_makes_pictures(self):
        code, out = self.qa()
        self.assertEqual(code, 0, out)
        self.assertIn("->  PASS", out)
        qa = self.folder / "edit" / "qa"
        self.assertTrue((qa / "sheet.png").is_file())
        self.assertTrue((qa / "source-framing.png").is_file())
        data = json.loads((qa / "qa.json").read_text())
        self.assertEqual(data["status"], "PASS")
        self.assertEqual([f["label"] for f in data["frames"]][0], "hook")
        self.assertEqual(data["frames"][-1]["label"], "last frame")
        self.assertTrue(any("zoom" in f["label"] for f in data["frames"]))
        self.assertTrue(any(f["label"] == "after cut 1" for f in data["frames"]))

    def test_black_opening_fails(self):
        self.break_video("-vf", "drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill:enable='lt(t,1)'", "-c:a", "copy")
        code, out = self.qa()
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"FAIL\s+black-start")

    def test_dead_air_in_the_middle_warns(self):
        self.break_video("-af", "volume=enable='between(t,2,3.4)':volume=0", "-c:v", "copy")
        code, out = self.qa()
        self.assertEqual(code, 0, out)
        self.assertRegex(out, r"WARN\s+dead-air")

    def test_silent_start_warns(self):
        self.break_video("-af", "volume=enable='lt(t,0.9)':volume=0", "-c:v", "copy")
        code, out = self.qa()
        self.assertRegex(out, r"WARN\s+silence-start")

    def test_audio_out_of_sync_fails(self):
        bad = self.folder / "bad.mp4"
        src = self.good_bytes_path()
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-itsoffset", "0.6", "-i", str(src),
                        "-map", "0:v", "-map", "1:a", "-c", "copy", str(bad)], check=True)
        bad.replace(self.good)
        code, out = self.qa()
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"FAIL\s+sync")

    def test_wrong_length_fails(self):
        self.break_video("-t", "3", "-c", "copy")
        code, out = self.qa()
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"FAIL\s+length")

    def test_wrong_size_fails(self):
        self.break_video("-vf", "scale=720:1280", "-c:a", "copy")
        code, out = self.qa()
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"FAIL\s+size")

    def test_missing_audio_fails(self):
        self.break_video("-an", "-c:v", "copy")
        code, out = self.qa()
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"FAIL\s+audio")

    def test_frozen_picture_warns(self):
        self.break_video("-vf", "loop=loop=100:size=1:start=5", "-c:a", "copy")
        code, out = self.qa()
        self.assertRegex(out, r"WARN\s+frozen")

    def test_clipping_warns(self):
        self.break_video("-af", "volume=14dB,alimiter=limit=1:level=disabled", "-c:v", "copy")
        code, out = self.qa()
        self.assertRegex(out, r"WARN\s+(clipping|loudness)")

    def test_stale_render_warns(self):
        import os, time
        plan = self.folder / "edit" / "edit.json"
        old = plan.stat().st_mtime
        try:
            os.utime(plan, (time.time() + 60, time.time() + 60))
            code, out = self.qa()
            self.assertRegex(out, r"WARN\s+stale")
        finally:
            os.utime(plan, (old, old))

    def test_missing_render_is_reported_not_crashed(self):
        self.good.unlink()
        (self.folder / "edit" / "draft.mp4").unlink(missing_ok=True)   # qa falls back to a draft when there is no post.mp4
        code, out = self.qa()
        self.assertNotEqual(code, 0)
        self.assertIn("Nothing to check", out)

    def test_draft_is_checked_against_half_size(self):
        r = subprocess.run([sys.executable, str(TOOLS / "edit.py"), str(self.folder), "--draft"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        code, out = self.qa("--file", "edit/draft.mp4")
        self.assertEqual(code, 0, out)
        self.assertIn("540x960", out)


class FrameTimeTests(unittest.TestCase):
    def test_frames_cover_hook_cuts_zooms_and_end_without_duplicates_or_excess(self):
        import qa  # noqa: F401  (imports Pillow; the venv Python has it)
        plan = {"keep": [{"start": i * 4.0, "end": i * 4.0 + 3.0} for i in range(8)],
                "zooms": [{"start": i * 4.0 + 0.5, "end": i * 4.0 + 2.5, "scale": 1.2, "note": ""} for i in range(8)]}
        times = qa.frame_times(plan, 24.0)
        self.assertLessEqual(len(times), qa.MAX_FRAMES)
        self.assertEqual(times[0][1], "hook")
        self.assertEqual(times[-1][1], "last frame")
        ts = [t for t, _ in times]
        self.assertEqual(ts, sorted(ts))
        self.assertTrue(all(b - a >= 0.4 for a, b in zip(ts, ts[1:])))


# --- sound: library, plan validation, mixing -------------------------------------------------------------------------

import os, wave  # noqa: E402
import audio_lib  # noqa: E402

try:
    import numpy as np  # noqa: E402
except ImportError:  # the tools' own Python has it; the system Python may not
    np = None


def decode(path, rate=48000):
    """Mono float samples of a media file's audio."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(rate), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f4")


def band_rms_db(x, lo=None, hi=None, rate=48000):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / rate)
    X[(f < (lo or 0)) | (f > (hi or rate))] = 0
    y = np.fft.irfft(X, len(x))
    return 20 * np.log10(np.sqrt(np.mean(y ** 2)) + 1e-12)


def write_tone_library(root, items):
    """items: {id: (kind, hz, seconds, amp)}: a library of pure tones, so a mix can be measured by frequency."""
    root = Path(root); lib = {"version": 1, "items": []}
    for sid, (kind, hz, secs, amp) in items.items():
        t = np.arange(int(48000 * secs)) / 48000
        (root / kind).mkdir(parents=True, exist_ok=True)
        with wave.open(str(root / kind / f"{sid}.wav"), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
            w.writeframes((np.sin(2 * np.pi * hz * t) * amp * 32767).astype("<i2").tobytes())
        lib["items"].append({"id": sid, "kind": kind, "file": f"{kind}/{sid}.wav", "name": sid.title(), "tags": [kind], "mood": "", "duration": secs,
                             "bpm": None, "loop": kind == "music", "license": "test", "source": "generated", "added": "2026-01-01"})
    (root / "library.json").write_text(json.dumps(lib))


class SoundLibraryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        cls.audio = Path(cls.tmp) / "audio"
        cls.env = {**os.environ, "SOCIAL_AUDIO_DIR": str(cls.audio)}
        r = subprocess.run([sys.executable, str(TOOLS / "make_sounds.py")], capture_output=True, text=True, env=cls.env)
        assert r.returncode == 0, r.stdout + r.stderr
        cls.made = json.loads(r.stdout)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def items(self):
        os.environ["SOCIAL_AUDIO_DIR"] = str(self.audio)
        return {i["id"]: i for i in audio_lib.load()["items"]}

    def samples(self, item):
        w = wave.open(str(self.audio / item["file"]))
        return np.frombuffer(w.readframes(w.getnframes()), dtype="<i2") / 32768.0

    def test_starter_library_has_music_and_effects_with_tags_and_a_licence(self):
        items = self.items()
        self.assertEqual(len(self.made["made"]), 13)
        self.assertEqual(sum(i["kind"] == "music" for i in items.values()), 4)
        self.assertEqual(sum(i["kind"] == "sfx" for i in items.values()), 9)
        for i in items.values():
            self.assertTrue(i["tags"] and i["license"] and i["duration"] > 0, i["id"])
            self.assertEqual(i["source"], "generated")
            self.assertTrue((self.audio / i["file"]).is_file(), i["id"])

    def test_every_sound_is_audible_finite_and_not_clipping(self):
        for sid, i in self.items().items():
            x = self.samples(i)
            self.assertTrue(np.isfinite(x).all(), sid)
            peak = 20 * np.log10(np.abs(x).max())
            rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)))
            self.assertLess(peak, -1.5, f"{sid} peaks at {peak:.1f} dBFS")
            self.assertGreater(rms, -30, f"{sid} is too quiet ({rms:.1f} dBFS RMS)")
            self.assertLess(abs(x.mean()), 0.01, f"{sid} has a DC offset")
            if i["kind"] == "music":
                self.assertAlmostEqual(rms, -20, delta=2.5, msg=f"{sid} should sit near ordinary speech level")

    def test_music_loops_without_a_click(self):
        for sid, i in self.items().items():
            if not i["loop"]:
                continue
            x = self.samples(i); r = np.roll(x, len(x) // 2); c = len(r) // 2     # put the loop seam in the middle
            d = np.abs(np.diff(r))
            self.assertLess(d[c - 3:c + 3].max(), 1.5 * np.percentile(d[c - 2000:c + 2000], 99), f"{sid} clicks where it loops")

    def test_generation_is_repeatable_and_does_not_overwrite_uploads(self):
        r = subprocess.run([sys.executable, str(TOOLS / "make_sounds.py")], capture_output=True, text=True, env=self.env)
        self.assertEqual(json.loads(r.stdout)["made"], [], "nothing is regenerated when it already exists")
        lib = audio_lib.load()
        os.environ["SOCIAL_AUDIO_DIR"] = str(self.audio)
        lib = audio_lib.load()
        lib["items"] = [dict(i, source="uploaded") if i["id"] == "pop" else i for i in lib["items"]]
        audio_lib.save(lib)
        try:
            r = subprocess.run([sys.executable, str(TOOLS / "make_sounds.py"), "--force", "--only", "pop"], capture_output=True, text=True, env=self.env)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("your own uploads", r.stderr)
        finally:
            lib["items"] = [dict(i, source="generated") if i["id"] == "pop" else i for i in lib["items"]]
            audio_lib.save(lib)

    def test_catalog_listing_is_what_the_agent_reads(self):
        r = subprocess.run([sys.executable, str(TOOLS / "audio_lib.py"), "list", "--kind", "music"], capture_output=True, text=True, env=self.env)
        self.assertIn("lofi-bounce | music | 24.0s | 80bpm | tags:", r.stdout)
        self.assertNotIn("pop |", r.stdout)
        empty = subprocess.run([sys.executable, str(TOOLS / "audio_lib.py"), "list"], capture_output=True, text=True, env={**os.environ, "SOCIAL_AUDIO_DIR": str(Path(self.tmp) / "nothing")})
        self.assertIn("library is empty", empty.stdout)


class SoundPlanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        write_tone_library(Path(self.tmp) / "audio", {"bed": ("music", 220, 4, 0.2), "bed2": ("music", 330, 4, 0.2), "beep": ("sfx", 3000, 0.1, 0.5), "boop": ("sfx", 1500, 0.1, 0.5)})
        os.environ["SOCIAL_AUDIO_DIR"] = str(Path(self.tmp) / "audio")
        self.addCleanup(os.environ.pop, "SOCIAL_AUDIO_DIR", None)
        self.folder = make_post(self.tmp, with_clip=False)
        (self.folder / "source" / "clip.mp4").write_bytes(b"")

    def norm(self, audio, **plan):
        return ep.normalise(self.folder, {"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}], "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.1}],
                                          "audio": audio, **plan})

    def test_music_and_effects_are_accepted_with_defaults_filled_in(self):
        plan, warnings = self.norm({"music": "bed", "sfx": [{"sound": "beep", "zoom": 1}, {"sound": "boop", "join": 1, "volume_db": -12}, {"sound": "beep", "at": 4.5, "offset": 0.1}]})
        self.assertEqual(plan["audio"]["music"], {"track": "bed", "volume_db": -12, "fade_in": 0.3, "fade_out": 1.0, "duck": True})
        self.assertEqual(plan["audio"]["sfx"][0]["volume_db"], ep.SFX_DEFAULT_DB)
        again, _ = ep.normalise(self.folder, plan)
        self.assertEqual(again["audio"], plan["audio"], "normalising twice changes nothing")
        self.assertFalse(any("sound" in w for w in warnings))

    def test_no_audio_section_means_no_sound(self):
        plan, _ = self.norm({})
        self.assertNotIn("music", plan["audio"])
        self.assertEqual(plan["audio"]["sfx"], [])
        ev = ep.sound_events(plan)
        self.assertEqual((ev["music"], ev["sfx"]), (None, []))

    def test_bad_sound_choices_are_refused_with_what_is_available(self):
        for audio, expect in [({"music": "nope"}, r"not a music track.*Available: bed, bed2"),
                              ({"music": "beep"}, r"not a music track"),
                              ({"music": {"track": "bed", "volume_db": -2}}, r"volume_db must be a number from -36 to -6"),
                              ({"music": {"track": "bed", "volume_db": "loud"}}, r"volume_db"),
                              ({"music": {"track": "bed", "fade_out": 9}}, r"fade_out"),
                              ({"music": {"track": "bed", "duck": "yes"}}, r"duck must be true or false"),
                              ({"sfx": [{"sound": "bed", "zoom": 1}]}, r"not a sound effect.*Available: beep, boop"),
                              ({"sfx": [{"sound": "beep"}]}, r"exactly one of"),
                              ({"sfx": [{"sound": "beep", "at": 1, "zoom": 1}]}, r"exactly one of"),
                              ({"sfx": [{"sound": "beep", "zoom": 1, "volume_db": 6}]}, r"volume_db must be a number from -30 to 0"),
                              ({"sfx": [{"sound": "beep", "zoom": 1, "offset": 3}]}, r"offset"),
                              ({"sfx": "pop"}, r"audio.sfx must be a list")]:
            with self.assertRaises(ep.PlanError, msg=str(audio)) as cm:
                self.norm(audio)
            self.assertRegex(str(cm.exception), expect, str(audio))

    def test_effects_that_cannot_be_placed_are_dropped_with_a_warning(self):
        plan, warnings = self.norm({"sfx": [{"sound": "beep", "at": 2.5}, {"sound": "beep", "join": 5}, {"sound": "beep", "zoom": 4}, {"sound": "beep", "zoom": 1}]})
        self.assertEqual(len(plan["audio"]["sfx"]), 1)
        self.assertEqual(sum("dropped" in w for w in warnings), 3)

    def test_an_empty_library_says_so(self):
        os.environ["SOCIAL_AUDIO_DIR"] = str(Path(self.tmp) / "empty")
        with self.assertRaises(ep.PlanError) as cm:
            self.norm({"music": "bed"})
        self.assertIn("the library has no music", str(cm.exception))

    def test_too_many_effects_is_an_error_and_a_busy_mix_is_a_warning(self):
        many = [{"sound": "beep", "at": 4.0 + i * 0.05} for i in range(ep.MAX_SFX + 1)]
        with self.assertRaises(ep.PlanError):
            self.norm({"sfx": many})
        _, warnings = self.norm({"sfx": [{"sound": "beep", "at": 4.0 + i * 0.2} for i in range(8)]})
        self.assertTrue(any("busy" in w for w in warnings))

    def test_effects_are_placed_on_the_output_clock(self):
        plan, _ = self.norm({"sfx": [{"sound": "beep", "join": 1}, {"sound": "boop", "zoom": 1}, {"sound": "beep", "at": 4.6, "offset": -0.05}, {"sound": "boop", "at": 0.5}]})
        tl = ep.timeline(self.folder) if False else None
        ev = ep.sound_events(plan)
        r1, r2 = plan["keep"]
        run1 = r1["end"] - r1["start"]
        got = {(e["sound"], round(e["out"], 2)) for e in ev["sfx"]}
        self.assertIn(("beep", round(run1, 2)), got, "join 1 is where run 2 begins")
        self.assertIn(("boop", round(run1 + 4.2 - r2["start"], 2)), got, "zoom 1 starts at its source time, shifted to the output clock")
        self.assertIn(("beep", round(run1 + 4.6 - r2["start"] - 0.05, 2)), got, "an offset nudges it")
        self.assertIn(("boop", 0.5), got)
        self.assertEqual([e["out"] for e in ev["sfx"]], sorted(e["out"] for e in ev["sfx"]))

    def test_the_timeline_and_report_describe_the_sound(self):
        (self.folder / "edit" / "edit.json").write_text(json.dumps({"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}], "zooms": [{"start": 4.2, "end": 5.0, "scale": 1.1}],
                                                                  "audio": {"music": {"track": "bed", "volume_db": -18}, "sfx": [{"sound": "beep", "zoom": 1, "note": "on the zoom"}]}}))
        tl = ep.timeline(self.folder)
        self.assertEqual(tl["sound"]["music"]["name"], "Bed")
        self.assertEqual(tl["sound"]["music"]["volume_db"], -18)
        self.assertNotIn("path", tl["sound"]["music"], "file paths stay on the server")
        self.assertEqual([(e["sound"], e["note"]) for e in tl["sound"]["sfx"]], [("beep", "on the zoom")])
        plan, w = ep.load_plan(self.folder)
        self.assertIn("music: Bed (bed) at -18 dB, ducked under speech", ep.report(self.folder, plan, w))


@unittest.skipUnless(shutil.which("ffmpeg") and np is not None, "needs ffmpeg and numpy")
class SoundMixTests(unittest.TestCase):
    """Render a clip whose speech is a 2 kHz tone (on for 0-2s and 4-6s) with a 220 Hz music bed and a 3 kHz effect, then measure."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        write_tone_library(Path(cls.tmp) / "audio", {"bed": ("music", 220, 2, 0.2), "beep": ("sfx", 3000, 0.15, 0.6)})
        os.environ["SOCIAL_AUDIO_DIR"] = str(Path(cls.tmp) / "audio")
        f = Path(cls.tmp) / "post"
        (f / "edit").mkdir(parents=True); (f / "source").mkdir()
        words = [(w, 0.4 * i, 0.4 * i + 0.3) for i, w in enumerate(["one", "two", "three", "four", "five"])] + [(w, 4 + 0.4 * i, 4.3 + 0.4 * i) for i, w in enumerate(["six", "seven", "eight", "nine", "ten"])]
        segs = [{"id": n, "start": a[0][1], "end": a[-1][2], "text": " ".join(x[0] for x in a),
                 "words": [{"word": w, "start": s, "end": e, "probability": 0.9} for w, s, e in a]} for n, a in enumerate([words[:5], words[5:]])]
        (f / "edit" / "transcript.json").write_text(json.dumps({"source": "source/clip.mp4", "model": "t", "language": "en", "duration": 6.4, "segments": segs}))
        speech = "sine=f=2000:d=6.4,volume=enable='between(t,2.05,3.95)':volume=0"   # lavfi sine peaks at 0.125: about -21 dBFS RMS, like ordinary speech
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x240:r=15:d=6.4", "-f", "lavfi", "-i", speech,
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(f / "source" / "clip.mp4")], check=True)
        cls.folder = f

    @classmethod
    def tearDownClass(cls):
        os.environ.pop("SOCIAL_AUDIO_DIR", None)
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def render(self, audio, name):
        (self.folder / "edit" / "edit.json").write_text(json.dumps({"keep": [{"start": 0.0, "end": 6.2}], "captions": {"enabled": False}, "audio": {"loudnorm": False, **audio}}))
        r = subprocess.run([sys.executable, str(TOOLS / "edit.py"), str(self.folder), "--draft"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return decode(self.folder / "edit" / "draft.mp4"), r.stdout

    def window(self, x, a, b):
        return x[int(a * 48000):int(b * 48000)]

    def test_music_is_ducked_under_speech_and_returns_in_the_gaps(self):
        x, out = self.render({"music": {"track": "bed", "volume_db": -10, "fade_in": 0, "fade_out": 0}}, "duck")
        self.assertIn("sound: Bed at -10 dB, 0 effects", out)
        speaking = band_rms_db(self.window(x, 0.8, 1.8), None, 500)      # the music's own frequency band, while the tone speaks
        silent = band_rms_db(self.window(x, 3.0, 3.8), None, 500)        # and in the gap
        self.assertGreater(silent - speaking, 5.0, f"music should be at least 5 dB quieter under speech (gap {silent:.1f} dB, speaking {speaking:.1f} dB)")
        self.assertGreater(band_rms_db(self.window(x, 0.8, 1.8), 1500, 2500), -25, "the speech itself is untouched")

    def test_without_ducking_the_music_stays_level(self):
        x, _ = self.render({"music": {"track": "bed", "volume_db": -10, "duck": False, "fade_in": 0, "fade_out": 0}}, "noduck")
        self.assertLess(abs(band_rms_db(self.window(x, 3.0, 3.8), None, 500) - band_rms_db(self.window(x, 0.8, 1.8), None, 500)), 1.0)

    def test_music_volume_is_relative_and_the_bed_fades_in_and_out(self):
        loud, _ = self.render({"music": {"track": "bed", "volume_db": -8, "duck": False, "fade_in": 0, "fade_out": 0}}, "loud")
        soft, _ = self.render({"music": {"track": "bed", "volume_db": -20, "duck": False, "fade_in": 0, "fade_out": 0}}, "soft")
        diff = band_rms_db(self.window(loud, 3.0, 3.8), None, 500) - band_rms_db(self.window(soft, 3.0, 3.8), None, 500)
        self.assertAlmostEqual(diff, 12.0, delta=0.6, msg="12 dB apart in the plan is 12 dB apart in the render")
        faded, _ = self.render({"music": {"track": "bed", "volume_db": -8, "duck": False, "fade_in": 1.0, "fade_out": 1.0}}, "fade")
        self.assertLess(band_rms_db(self.window(faded, 0.0, 0.3), None, 500), band_rms_db(self.window(faded, 3.0, 3.8), None, 500) - 6, "starts quiet")
        self.assertLess(band_rms_db(self.window(faded, 5.9, 6.15), None, 500), band_rms_db(self.window(faded, 3.0, 3.8), None, 500) - 6, "ends quiet")

    def test_an_effect_lands_at_its_moment_and_nowhere_else(self):
        x, out = self.render({"sfx": [{"sound": "beep", "at": 3.0, "volume_db": 0}]}, "sfx")
        self.assertIn("no music, 1 effects", out)
        burst = band_rms_db(self.window(x, 2.98, 3.2), 2800, 3200)
        before = band_rms_db(self.window(x, 2.5, 2.9), 2800, 3200)
        after = band_rms_db(self.window(x, 3.4, 3.9), 2800, 3200)
        self.assertGreater(burst - before, 25, f"the effect is clearly there at 3.0s ({burst:.1f} vs {before:.1f} dB before it)")
        self.assertGreater(burst - after, 25, "and gone afterwards")

    def test_music_sits_at_the_same_level_under_quiet_and_loud_speech(self):
        """With loudness on, the speech is levelled before mixing, so a quiet recording does not get buried by the same music setting."""
        def ratio(speech_filter):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x240:r=15:d=6.4", "-f", "lavfi", "-i", speech_filter,
                            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(self.folder / "source" / "clip.mp4")], check=True)
            x, _ = self.render({"loudnorm": True, "music": {"track": "bed", "volume_db": -14, "duck": False, "fade_in": 0, "fade_out": 0}}, "lvl")
            return band_rms_db(self.window(x, 0.8, 1.8), 1500, 2500) - band_rms_db(self.window(x, 3.0, 3.8), None, 500)   # speech over music
        gate = "volume=enable='between(t,2.05,3.95)':volume=0"
        quiet, loud = ratio(f"sine=f=2000:d=6.4,volume=0.02,{gate}"), ratio(f"sine=f=2000:d=6.4,volume=0.4,{gate}")
        self.assertLess(abs(quiet - loud), 3.0, f"speech-to-music ratio differs between a quiet ({quiet:.1f} dB) and a loud ({loud:.1f} dB) recording")
        self.assertGreater(quiet, 8, "and the speech stays clearly above the music")

    def test_the_mix_matches_the_plan_length_and_never_clips(self):
        x, _ = self.render({"loudnorm": True, "music": {"track": "bed", "volume_db": -6}, "sfx": [{"sound": "beep", "at": 1.0, "volume_db": 0}, {"sound": "beep", "at": 1.02, "volume_db": 0}]}, "clip")  # two loud effects overlap
        self.assertAlmostEqual(len(x) / 48000, 6.05, delta=0.1)   # the run ends at the last word (5.9s) plus its padding
        self.assertLess(np.abs(x).max(), 1.0)


# --- B-roll ------------------------------------------------------------------------------------------------------------

import broll_lib  # noqa: E402
try:
    from PIL import Image  # noqa: E402
except ImportError:
    Image = None


def make_broll(folder, assets):
    """assets: {id: ("image"|"video", (r, g, b), (w, h), seconds)}; writes real files and the catalog."""
    lib = {"version": 1, "assets": []}
    d = Path(folder) / "broll"; d.mkdir(exist_ok=True)
    for aid, (kind, rgb, (w, h), secs) in assets.items():
        if kind == "image":
            Image.new("RGB", (w, h), rgb).save(d / f"{aid}.png"); f = f"broll/{aid}.png"
        else:
            hexcol = "0x%02x%02x%02x" % rgb
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={hexcol}:s={w}x{h}:r=30:d={secs}", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(d / f"{aid}.mp4")], check=True)
            f = f"broll/{aid}.mp4"
        lib["assets"].append({"id": aid, "kind": kind, "file": f, "name": aid.title(), "description": f"a {kind} for tests", "source": "upload", "url": "", "width": w, "height": h,
                              "duration": float(secs) if kind == "video" else None, "added": "2026-01-01"})
    broll_lib.save(folder, lib)


class BrollPlanTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.folder = make_post(self.tmp, with_clip=False)
        (self.folder / "source" / "clip.mp4").write_bytes(b"")
        make_broll(self.folder, {"page": ("image", (255, 0, 0), (1280, 800), 0), "tall": ("image", (0, 255, 0), (600, 1000), 0), "clip": ("video", (0, 0, 255), (640, 360), 3)})

    def norm(self, broll, **plan):
        return ep.normalise(self.folder, {"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}], "zooms": [], "broll": broll, **plan})

    def test_valid_broll_gets_defaults_and_is_idempotent(self):
        plan, warnings = self.norm([{"asset": "page", "start": 3.8, "duration": 1.0}, {"asset": "clip", "start": 5.0, "duration": 0.9, "mode": "card", "position": "bottom"}])
        a, b = plan["broll"]
        self.assertEqual((a["mode"], a["fit"], a["motion"], a["position"], a["from"]), ("cutaway", "auto", "zoom-in", "top", 0))
        self.assertEqual((b["mode"], b["motion"], b["position"]), ("card", "none", "bottom"), "a clip does not drift; the card goes where asked")
        again, _ = ep.normalise(self.folder, plan)
        self.assertEqual(again["broll"], plan["broll"])

    def test_no_broll_means_none(self):
        plan, _ = self.norm([])
        self.assertEqual((plan["broll"], plan["broll_wanted"]), ([], []))
        self.assertEqual(ep.broll_events(self.folder, plan), [])

    def test_bad_choices_are_refused_with_what_is_available(self):
        for broll, expect in [([{"asset": "nope", "start": 4.2}], r"not in this post's B-roll. Available: page, tall, clip"),
                              ([{"asset": "page", "start": "soon"}], r"start must be a number"),
                              ([{"asset": "page", "start": 4.2, "mode": "wipe"}], r"mode must be one of: cutaway, card"),
                              ([{"asset": "page", "start": 4.2, "fit": "stretch"}], r"fit must be one of"),
                              ([{"asset": "page", "start": 4.2, "motion": "spin"}], r"motion must be one of"),
                              ([{"asset": "page", "start": 4.2, "position": "left"}], r"position must be one of"),
                              ([{"asset": "page", "start": 4.2, "from": -1}], r"from must be"),
                              ([{"asset": "page", "start": 0.3, "duration": 1}], r"first 1s on the speaker"),
                              ([{"asset": "page", "start": 4.2, "duration": 2}, {"asset": "tall", "start": 5.0, "duration": 1}], r"overlap"),
                              ("lots", r"must be a list"), (["x"], r"must be an object")]:
            with self.assertRaises(ep.PlanError, msg=str(broll)) as cm:
                self.norm(broll)
            self.assertRegex(str(cm.exception), expect, str(broll))

    def test_a_post_without_broll_says_so(self):
        shutil.rmtree(self.folder / "broll")
        with self.assertRaises(ep.PlanError) as cm:
            self.norm([{"asset": "page", "start": 4.2}])
        self.assertIn("this post has no B-roll", str(cm.exception))

    def test_durations_are_fitted_not_trusted(self):
        # the second kept run ends at 6.05s (the last word plus padding), so a shot asked to last 5s from 5.0s is cut to what is left
        plan, warnings = self.norm([{"asset": "page", "start": 5.0, "duration": 5}])
        self.assertAlmostEqual(plan["broll"][0]["duration"], 6.05 - 5.0, delta=0.05)
        self.assertTrue(any("shortened" in w for w in warnings))
        # nothing may exceed the maximum, however long the kept footage (this fixture is short, so lower the cap to see it work)
        import unittest.mock
        with unittest.mock.patch.object(ep, "BROLL_MAX", 2.0):
            plan, warnings = ep.normalise(self.folder, {"keep": [{"start": 0.0, "end": 6.0}], "broll": [{"asset": "page", "start": 1.2, "duration": 99}]})
        self.assertEqual(plan["broll"][0]["duration"], 2.0)
        self.assertTrue(any("maximum" in w for w in warnings))
        # a clip only lasts as long as it has left: 3s long, starting 2s in, leaves 1s
        plan, warnings = self.norm([{"asset": "clip", "start": 4.2, "duration": 2.5, "from": 2.0}])
        self.assertAlmostEqual(plan["broll"][0]["duration"], 1.0)
        # and a shot that would be too short to read is dropped, with the reason
        plan, warnings = self.norm([{"asset": "clip", "start": 4.2, "duration": 2.0, "from": 2.8}])
        self.assertEqual(plan["broll"], [])
        self.assertTrue(any("minimum" in w and "dropped" in w for w in warnings))

    def test_shots_that_cannot_be_placed_are_dropped_with_a_warning(self):
        plan, warnings = self.norm([{"asset": "page", "start": 2.5, "duration": 1}, {"asset": "page", "start": 4.2, "duration": 1}])
        self.assertEqual(len(plan["broll"]), 1)
        self.assertTrue(any("not inside kept footage" in w for w in warnings))

    def test_too_much_broll_is_warned_about(self):
        _, warnings = self.norm([{"asset": "page", "start": 4.0, "duration": 2}])
        self.assertTrue(any("covers" in w for w in warnings), "2s of a 3.8s video is more than half")

    def test_what_would_help_is_kept_tidy(self):
        plan, _ = self.norm([], broll_wanted=[{"at": 4.4, "what": "a screenshot of the pricing page"}, {"what": "x"}, "junk", {"at": "late", "what": "the founder's tweet"}] + [{"what": f"thing number {i}"} for i in range(9)])
        self.assertEqual(plan["broll_wanted"][0], {"at": 4.4, "what": "a screenshot of the pricing page"})
        self.assertEqual(plan["broll_wanted"][1], {"at": None, "what": "the founder's tweet"})
        self.assertEqual(len(plan["broll_wanted"]), ep.MAX_WANTED)

    def test_shots_land_on_the_output_clock(self):
        plan, _ = self.norm([{"asset": "page", "start": 5.0, "duration": 0.9, "note": "evidence"}, {"asset": "tall", "start": 3.9, "duration": 0.9}])
        ev = ep.broll_events(self.folder, plan)
        self.assertEqual([e["asset"] for e in ev], ["tall", "page"], "in playing order, whatever order they were written in")
        run1 = plan["keep"][0]["end"] - plan["keep"][0]["start"]
        self.assertAlmostEqual(ev[0]["out_start"], run1 + 3.9 - plan["keep"][1]["start"], places=2, msg="a later run is shifted by the cut")
        self.assertAlmostEqual(ev[1]["out_start"], run1 + 5.0 - plan["keep"][1]["start"], places=2)
        self.assertAlmostEqual(ev[1]["out_end"] - ev[1]["out_start"], 0.9, places=2)
        self.assertEqual((ev[1]["note"], ev[1]["kind"], ev[1]["width"]), ("evidence", "image", 1280))

    def test_the_timeline_and_report_describe_the_broll(self):
        (self.folder / "edit" / "edit.json").write_text(json.dumps({"keep": [{"start": 0.0, "end": 1.5}, {"start": 3.7, "end": 6.0}],
                                                                  "broll": [{"asset": "page", "start": 4.5, "duration": 1.0, "note": "the page"}], "broll_wanted": [{"at": 5.0, "what": "the pricing page"}]}))
        tl = ep.timeline(self.folder)
        self.assertEqual([(b["name"], b["mode"]) for b in tl["broll"]], [("Page", "cutaway")])
        self.assertNotIn("path", tl["broll"][0], "file paths stay on the server")
        self.assertEqual(tl["broll_wanted"][0]["what"], "the pricing page")
        plan, w = ep.load_plan(self.folder)
        rep = ep.report(self.folder, plan, w)
        self.assertIn("B-ROLL", rep)
        self.assertIn("Page (cutaway, image)", rep)
        self.assertIn("wanted at 0:05.0: the pricing page", rep)
        hit = ep.locate(self.folder, [ep.broll_events(self.folder, plan)[0]["out_start"] + 0.2])[0]
        self.assertEqual(hit["broll"], "Page")

    def test_the_catalog_listing_is_what_the_agent_reads(self):
        r = subprocess.run([sys.executable, str(TOOLS / "broll_lib.py"), "list", str(self.folder)], capture_output=True, text=True)
        self.assertIn("page | image | 1280x800 |", r.stdout)
        self.assertIn("clip | video | 640x360 | 3.0s", r.stdout)
        empty = subprocess.run([sys.executable, str(TOOLS / "broll_lib.py"), "list", str(Path(self.tmp) / "nowhere")], capture_output=True, text=True)
        self.assertIn("has no B-roll", empty.stdout)


@unittest.skipUnless(shutil.which("ffmpeg") and np is not None and Image is not None, "needs ffmpeg, numpy and Pillow")
class BrollRenderTests(unittest.TestCase):
    """A plain grey clip with solid-colour B-roll over it, so 'is the shot on screen?' is a question about pixel colour."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        f = Path(cls.tmp) / "post"
        (f / "edit").mkdir(parents=True); (f / "source").mkdir()
        words = [(w, 0.5 * i, 0.5 * i + 0.4) for i, w in enumerate(["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"])]
        segs = [{"id": 0, "start": 0.0, "end": 5.9, "text": " ".join(w[0] for w in words),
                 "words": [{"word": w, "start": s, "end": e, "probability": 0.9} for w, s, e in words]}]
        (f / "edit" / "transcript.json").write_text(json.dumps({"source": "source/clip.mp4", "model": "t", "language": "en", "duration": 6.4, "segments": segs}))
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x808080:s=640x360:r=30:d=6.4", "-f", "lavfi", "-i", "sine=f=500:d=6.4",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(f / "source" / "clip.mp4")], check=True)
        make_broll(f, {"red": ("image", (255, 0, 0), (1280, 720), 0), "blue": ("video", (0, 0, 255), (640, 360), 3)})
        cls.folder = f

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def render(self, plan, draft=True):
        (self.folder / "edit" / "edit.json").write_text(json.dumps({"keep": [{"start": 0.0, "end": 6.2}], "captions": {"enabled": False}, **plan}))
        r = subprocess.run([sys.executable, str(TOOLS / "edit.py"), str(self.folder), *(["--draft"] if draft else [])], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        return self.folder / "edit" / "draft.mp4", r.stdout

    def px(self, video, t, x, y):
        """RGB of the pixel at (x, y) given as fractions of the frame, at time t."""
        out = Path(self.tmp) / f"f_{t}.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", str(video), "-frames:v", "1", str(out)], check=True)
        im = Image.open(out).convert("RGB")
        return im.getpixel((int(x * (im.width - 1)), int(y * (im.height - 1))))

    def is_red(self, c):
        return c[0] > 200 and c[1] < 60 and c[2] < 60

    def is_grey(self, c):
        return all(100 < v < 160 for v in c) and max(c) - min(c) < 25

    def test_a_cutaway_covers_the_frame_only_while_it_lasts(self):
        v, out = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 2.0, "motion": "none"}]})
        self.assertIn("b-roll: 1 shot, 2.0s", out)
        self.assertTrue(self.is_grey(self.px(v, 1.0, 0.5, 0.5)), "before: the speaker")
        self.assertTrue(self.is_red(self.px(v, 3.0, 0.5, 0.5)), "during: the picture, in the middle")
        self.assertTrue(self.is_red(self.px(v, 3.0, 0.5, 0.05)) or not self.is_grey(self.px(v, 3.0, 0.5, 0.05)), "and no speaker showing through at the top (blurred backdrop)")
        self.assertTrue(self.is_grey(self.px(v, 5.0, 0.5, 0.5)), "after: the speaker again")

    def test_the_shot_dissolves_in_and_out_instead_of_cutting(self):
        v, _ = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 2.0, "motion": "none"}]})
        early = self.px(v, 2.04, 0.5, 0.5)
        self.assertTrue(not self.is_red(early) and not self.is_grey(early), f"just after the start it is part way ({early})")
        self.assertTrue(self.is_red(self.px(v, 2.4, 0.5, 0.5)), "fully in after the dissolve")

    def test_a_card_sits_above_the_speaker_who_stays_visible(self):
        v, _ = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 2.0, "mode": "card", "position": "top"}]})
        self.assertTrue(self.is_red(self.px(v, 3.0, 0.5, 0.20)), "the card, near the top")
        self.assertTrue(self.is_grey(self.px(v, 3.0, 0.5, 0.60)), "the speaker below it")
        self.assertTrue(self.is_grey(self.px(v, 3.0, 0.5, 0.92)))
        v, _ = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 2.0, "mode": "card", "position": "bottom"}]})
        self.assertTrue(self.is_red(self.px(v, 3.0, 0.5, 0.81)), "a bottom card")
        self.assertTrue(self.is_grey(self.px(v, 3.0, 0.5, 0.20)), "and nothing at the top this time")

    def test_a_clip_plays_in_its_slot(self):
        v, _ = self.render({"broll": [{"asset": "blue", "start": 2.0, "duration": 1.5, "from": 0.5}]})
        c = self.px(v, 2.8, 0.5, 0.5)
        self.assertTrue(c[2] > 200 and c[0] < 60 and c[1] < 60, f"the blue clip is on screen ({c})")
        self.assertTrue(self.is_grey(self.px(v, 4.5, 0.5, 0.5)))

    def test_captions_stay_on_top_of_a_shot(self):
        v, _ = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 2.5, "motion": "none"}], "captions": {"enabled": True}})
        out = Path(self.tmp) / "cap.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "3.0", "-i", str(v), "-frames:v", "1", str(out)], check=True)
        a = np.array(Image.open(out).convert("RGB")).astype(int)
        band = a[int(a.shape[0] * 0.55):int(a.shape[0] * 0.77)]
        whites = ((band[..., 0] > 220) & (band[..., 1] > 220) & (band[..., 2] > 220)).sum()
        self.assertGreater(whites, 200, "white caption text is drawn over the red picture")

    def test_the_speech_is_untouched(self):
        plain, _ = self.render({})
        a = decode(plain)
        shot, _ = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 2.0}, {"asset": "blue", "start": 4.5, "duration": 1.0}]})
        b = decode(shot)
        self.assertEqual(len(a), len(b), "same length")
        self.assertAlmostEqual(band_rms_db(a, 400, 600), band_rms_db(b, 400, 600), delta=0.3)
        self.assertAlmostEqual(band_rms_db(self.window(a, 2.2, 3.8), 400, 600), band_rms_db(self.window(b, 2.2, 3.8), 400, 600), delta=0.3, msg="and no change while a shot is up")

    def window(self, x, a, b):
        return x[int(a * 48000):int(b * 48000)]

    def test_everything_together_still_renders_with_the_right_inputs(self):
        write_tone_library(Path(self.tmp) / "audio", {"bed": ("music", 220, 2, 0.2), "beep": ("sfx", 3000, 0.15, 0.6)})
        os.environ["SOCIAL_AUDIO_DIR"] = str(Path(self.tmp) / "audio")
        try:
            v, out = self.render({"broll": [{"asset": "red", "start": 2.0, "duration": 1.5, "motion": "none"}, {"asset": "blue", "start": 4.0, "duration": 1.0}], "captions": {"enabled": True},
                                  "audio": {"loudnorm": False, "music": {"track": "bed", "volume_db": -10, "duck": False, "fade_in": 0, "fade_out": 0}, "sfx": [{"sound": "beep", "at": 3.0, "volume_db": 0}]}})
        finally:
            os.environ.pop("SOCIAL_AUDIO_DIR", None)
        self.assertIn("captions:", out); self.assertIn("b-roll: 2 shots", out); self.assertIn("sound: Bed", out)
        self.assertTrue(self.is_red(self.px(v, 2.8, 0.5, 0.3)), "the picture is red, not a different input")
        x = decode(v)
        self.assertGreater(band_rms_db(self.window(x, 3.4, 3.9), None, 500), -40, "the music is there")
        self.assertGreater(band_rms_db(self.window(x, 2.98, 3.2), 2800, 3200) - band_rms_db(self.window(x, 2.2, 2.9), 2800, 3200), 20, "and so is the effect")


if __name__ == "__main__":
    unittest.main()
