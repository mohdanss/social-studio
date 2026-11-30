"""Tests for the faceless video framework (tools/faceless_lib.py and tools/faceless.py).

  ~/.local/whisper-venv/bin/python -m unittest tests/test_faceless.py -v

No AI account and no voice model: timing is estimated or made by hand. The render test draws a short draft with Chrome and
ffmpeg and is skipped when Playwright is missing.
"""
import json, shutil, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import faceless_lib as fl  # noqa: E402

SCRIPT = {"version": 1, "title": "Octopus facts", "scenes": [
    {"narration": "Octopuses might be the closest thing to aliens on Earth.", "visual": {"type": "title", "text": "Aliens on Earth?", "kicker": "Did you know"}, "emphasis": ["aliens"]},
    {"narration": "An octopus has three hearts.", "visual": {"type": "stat", "value": 3, "label": "hearts"}},
    {"narration": "Three things set them apart. Nine brains. Arms that taste. And skin that changes colour.",
     "visual": {"type": "list", "items": ["Nine brains", "Arms that taste", "Colour-changing skin"]}},
    {"narration": "People think they are simple. In fact, they solve puzzles.", "visual": {"type": "compare", "left": {"label": "Myth", "text": "Simple"}, "right": {"label": "Fact", "text": "Puzzle solvers"}}},
    {"narration": "Follow for more.", "visual": {"type": "outro", "text": "Follow for more"}},
]}


def settings(**kw):
    base = {"preset": "explainer", "theme": "cobalt-ice", "voice": "warm-narrator", "size": "1080x1920", "captions": "auto", "music": "none",
            "music_db": None, "sfx": True, "speed": 1.0, "brand_accent": False, "watermark": "", "mode": "generate", "topic": "", "notes": "",
            "product": "", "appearance": "theme", "font_display": "", "font_body": "", "theme_overrides": {}}
    return {**base, **kw}


def copy(o):
    return json.loads(json.dumps(o))


class Library(unittest.TestCase):
    def test_every_curated_theme_is_valid_and_has_both_palettes(self):
        ts = fl.themes()
        self.assertGreaterEqual(len(ts), 5)
        for slug, t in ts.items():
            errors, warnings = fl.check_theme(t)
            self.assertEqual(errors, [], slug)
            self.assertEqual(set(t["palettes"]), {"light", "dark"}, slug)
            for name, pal in t["palettes"].items():
                self.assertGreaterEqual(fl.contrast(pal["text"], pal["bg"]), 4.5, f"{slug} {name}")

    def test_theme_fonts_are_in_the_library_and_the_files_exist(self):
        lib = fl.fonts()
        self.assertGreaterEqual(len(lib), 25)
        self.assertGreaterEqual(len({f["category"] for f in lib.values()}), 6)
        for f in lib.values():
            for w in f["weights"]:
                self.assertTrue((fl.LIBRARY / "fonts" / w["file"]).exists(), w["file"])
        for slug, t in fl.themes().items():
            self.assertIn(t["fonts"]["display"], lib, slug)
            self.assertIn(t["fonts"]["body"], lib, slug)

    def test_presets_name_real_themes_and_voices(self):
        ts, vs = fl.themes(), fl.voices()[0]
        for slug, p in fl.presets().items():
            self.assertIn(p["theme"], ts, slug)
            self.assertIn(p["voice"], vs, slug)
            self.assertEqual(len(p["seconds"]), 2)

    def test_product_themes_resolve_local_logos_for_both_palettes(self):
        logos = fl.product_logos()
        branded = {t["product"]: slug for slug, t in fl.themes().items() if t.get("product")}
        self.assertEqual(set(branded), set(logos))
        for product, slug in branded.items():
            for appearance in ("light", "dark"):
                theme = fl.resolve_theme(settings(theme=slug, appearance=appearance))
                self.assertEqual(theme["logo"], logos[product][appearance])
                self.assertTrue((fl.LIBRARY / "logos" / theme["logo"]["file"]).is_file())
            hidden = fl.resolve_theme(settings(theme=slug, theme_overrides={"chrome": {"logo": False}}))
            self.assertIsNone(hidden["logo"])

    def test_every_kokoro_voice_has_a_say_fallback(self):
        for v in fl.voices()[0].values():
            if v["engine"] == "kokoro":
                self.assertEqual(v["fallback"]["engine"], "say", v["id"])


class Scripts(unittest.TestCase):
    def test_valid_script_passes_and_ids_are_filled(self):
        s = copy(SCRIPT)
        errors, _ = fl.check_script(s, settings())
        self.assertEqual(errors, [])
        self.assertEqual([x["id"] for x in s["scenes"]], ["s1", "s2", "s3", "s4", "s5"])

    def test_bad_visuals_are_rejected_with_the_scene_named(self):
        s = copy(SCRIPT)
        s["scenes"][1]["visual"] = {"type": "stat", "label": "x"}
        s["scenes"][2]["visual"]["items"] = ["only one"]
        s["scenes"][3]["visual"] = {"type": "hologram"}
        errors, _ = fl.check_script(s)
        self.assertTrue(any(e.startswith("scene 2") and "value" in e for e in errors), errors)
        self.assertTrue(any(e.startswith("scene 3") and "items" in e for e in errors), errors)
        self.assertTrue(any(e.startswith("scene 4") and "visual.type" in e for e in errors), errors)

    def test_silent_scene_needs_a_duration(self):
        s = copy(SCRIPT)
        s["scenes"][4] = {"narration": "", "visual": {"type": "outro", "text": "Bye"}}
        self.assertTrue(any("duration" in e for e in fl.check_script(s)[0]))
        s["scenes"][4]["duration"] = 2
        self.assertEqual(fl.check_script(s)[0], [])

    def test_emphasis_not_in_the_narration_is_a_warning(self):
        s = copy(SCRIPT)
        s["scenes"][0]["emphasis"] = ["unicorns"]
        errors, warnings = fl.check_script(s)
        self.assertEqual(errors, [])
        self.assertTrue(any("unicorns" in w for w in warnings))

    def test_split_keeps_every_word_in_order(self):
        text = ("Did you know the Eiffel Tower grows in summer?\n\nHeat makes the iron expand. It can grow fifteen centimetres. That is a lot.\n\n"
                "Three things change:\n- The height\n- The tilt\n- The paint\n\nFollow for more facts.")
        script = fl.split_script(text, "Eiffel")
        self.assertEqual(fl.check_script(script)[0], [])
        said = " ".join(sc["narration"] for sc in script["scenes"])
        words = lambda t: [w for w in (fl.norm(x) for x in fl.tokens(t)) if w]  # noqa: E731 (punctuation may change, words may not)
        self.assertEqual(words(said), words(text.replace("- ", "")))
        types = [sc["visual"]["type"] for sc in script["scenes"]]
        self.assertEqual(types[0], "title")
        self.assertIn("list", types)
        self.assertEqual(types[-1], "outro")

    def test_numbered_lines_become_steps(self):
        script = fl.split_script("How to start.\n\n1. Pick a place\n2. Walk a route\n3. Leave items")
        self.assertEqual(script["scenes"][1]["visual"]["type"], "steps")

    def test_split_of_an_empty_script_fails(self):
        with self.assertRaises(ValueError):
            fl.split_script("   ")


class Timing(unittest.TestCase):
    def test_alignment_keeps_script_words_and_fills_gaps(self):
        heard = [{"w": "Most", "s": 0.0, "e": 0.2}, {"w": "people", "s": 0.2, "e": 0.5}, {"w": "thing", "s": 0.5, "e": 0.8}, {"w": "space.", "s": 1.5, "e": 1.9}]
        out = fl.align_words("Most people think it is visible from space.", heard, 2.0)
        self.assertEqual([w["w"] for w in out], fl.tokens("Most people think it is visible from space."))
        starts = [w["s"] for w in out]
        self.assertEqual(starts, sorted(starts))
        self.assertAlmostEqual(out[-1]["s"], 1.5)
        self.assertTrue(0.5 <= out[3]["s"] < 1.5)  # "it", between the heard neighbours

    def test_spec_scenes_are_back_to_back_and_reveals_follow_the_voice(self):
        s = copy(SCRIPT)
        fl.check_script(s)
        spec = fl.build_spec(None, s, settings())
        scenes = spec["scenes"]
        self.assertEqual(scenes[0]["start"], 0)
        for a, b in zip(scenes, scenes[1:]):
            self.assertAlmostEqual(a["end"], b["start"])
        self.assertAlmostEqual(spec["duration"], scenes[-1]["end"])
        at = scenes[2]["visual"]["at"]
        self.assertEqual(at, sorted(at))
        rel = {w["w"].strip(".").lower(): w["s"] - scenes[2]["start"] for w in scenes[2]["words"]}
        self.assertAlmostEqual(at[2], rel["skin"] - 0.12, places=2)  # "Colour-changing skin" appears when "skin" is said
        self.assertFalse(scenes[0]["captions"])  # titles show their own words
        self.assertTrue(scenes[2]["captions"])
        self.assertEqual(spec["voiced"], 0)

    def test_recorded_timing_replaces_the_estimate(self):
        s = copy(SCRIPT)
        fl.check_script(s)
        st = settings()
        v = fl.voices()[0][st["voice"]]
        key = fl.voice_key(s["scenes"][1]["narration"], v, 1.0)
        timing = {key: {"duration": 5.0, "words": fl.estimate_words(s["scenes"][1]["narration"])[0]}}
        spec = fl.build_spec(None, s, st, timing)
        sc = spec["scenes"][1]
        self.assertTrue(sc["voiced"])
        self.assertAlmostEqual(sc["voice_end"] - sc["voice_start"], 5.0)
        self.assertEqual(spec["voiced"], 1)

    def test_voice_key_changes_with_words_voice_and_speed(self):
        v = fl.voices()[0]["warm-narrator"]
        k = fl.voice_key("Hello there.", v, 1.0)
        self.assertEqual(k, fl.voice_key("  Hello   there. ", v, 1.0))
        self.assertNotEqual(k, fl.voice_key("Hello there!", v, 1.0))
        self.assertNotEqual(k, fl.voice_key("Hello there.", v, 1.1))
        self.assertNotEqual(k, fl.voice_key("Hello there.", fl.voices()[0]["documentary-uk"], 1.0))

    def test_transition_effects_are_spaced(self):
        s = copy(SCRIPT)
        fl.check_script(s)
        spec = fl.build_spec(None, s, settings(theme="citrus-press"))
        ats = [e["at"] for e in spec["sfx"]]
        self.assertTrue(all(b - a >= 0.25 for a, b in zip(ats, ats[1:])))
        self.assertEqual(fl.build_spec(None, s, settings(sfx=False))["sfx"], [])


class Themes(unittest.TestCase):
    def test_appearance_picks_the_palette(self):
        self.assertNotIn("paper-editorial", fl.themes())
        t = fl.themes()["leafline-brand"]
        self.assertEqual(fl.resolve_theme(settings(theme="leafline-brand"))["colors"]["bg"], t["palettes"][t["appearance"]]["bg"])
        self.assertEqual(fl.resolve_theme(settings(theme="leafline-brand", appearance="dark"))["colors"]["bg"], t["palettes"]["dark"]["bg"])

    def test_fonts_and_overrides_apply_per_video(self):
        th = fl.resolve_theme(settings(appearance="dark", font_display="Bebas Neue", theme_overrides={"palettes": {"dark": {"accent": "#ff0000"}}, "motion": {"transition": "cut"}}))
        self.assertTrue(th["fonts"]["display"].startswith("'Bebas Neue'"))
        self.assertEqual(th["colors"]["accent"], "#ff0000")
        self.assertEqual(th["motion"]["transition"], "cut")
        self.assertEqual(th["motion"]["enter"], fl.themes()["cobalt-ice"]["motion"]["enter"])
        self.assertIn("Bebas Neue", [f["family"] for f in th["font_faces"]])

    def test_brand_accent_is_skipped_when_unreadable(self):
        th = fl.resolve_theme(settings(theme="cobalt-ice", appearance="dark", brand_accent=True, product="leafline"))  # forest green on navy
        self.assertEqual(th["colors"]["accent"], fl.themes()["cobalt-ice"]["palettes"]["dark"]["accent"])
        self.assertTrue(th["notes"])

    def test_check_theme_catches_bad_values(self):
        t = copy(fl.themes()["citrus-press"])
        t["palettes"]["dark"]["accent"] = "orange"
        t["motion"]["enter"] = "teleport"
        t["background"]["grain"] = 3
        errors, _ = fl.check_theme(t)
        self.assertEqual(len(errors), 3, errors)
        self.assertEqual(fl.check_theme({"motion": {"speed": 1.2}}, partial=True), ([], []))

    def test_save_theme_never_overwrites_a_curated_one(self):
        tmp = Path(tempfile.mkdtemp())
        try:
            shutil.copytree(fl.LIBRARY, tmp / "faceless")
            orig = fl.LIBRARY
            fl.LIBRARY = tmp / "faceless"
            try:
                t = copy(fl.themes()["citrus-press"])
                with self.assertRaises(ValueError):
                    fl.save_theme(t, overwrite=True)
                t["slug"], t["label"] = "my-sunset", "My sunset"
                fl.save_theme(t)
                self.assertTrue(fl.themes()["my-sunset"]["custom"])
                with self.assertRaises(ValueError):
                    fl.save_theme(t)  # exists, and overwrite not asked
                fl.save_theme(t, overwrite=True)
            finally:
                fl.LIBRARY = orig
        finally:
            shutil.rmtree(tmp)


class Cli(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.post = self.tmp / "post"
        (self.post / "faceless").mkdir(parents=True)

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def run_cli(self, *args, stdin=None):
        return subprocess.run([sys.executable, str(ROOT / "tools/faceless.py"), *args], capture_output=True, text=True, input=stdin, cwd=ROOT)

    def test_init_split_check_spec(self):
        script = self.tmp / "s.txt"
        script.write_text("Did you know honey never spoils?\n\nArchaeologists found pots of it in Egyptian tombs. It was still good to eat.\n\nFollow for more.")
        r = self.run_cli("init", str(self.post), "--preset", "did-you-know", "--script-file", str(script))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads((self.post / "faceless/settings.json").read_text())["mode"], "script")
        self.assertEqual(self.run_cli("split", str(self.post)).returncode, 0)
        self.assertNotEqual(self.run_cli("split", str(self.post)).returncode, 0)  # will not replace without --force
        r = self.run_cli("check", str(self.post))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        spec = json.loads(self.run_cli("spec", str(self.post)).stdout)
        self.assertEqual(spec["size"], {"w": 1080, "h": 1920})
        self.assertFalse(spec["narration_fresh"])

    def test_preview_and_theme_check(self):
        spec = json.loads(self.run_cli("preview", stdin=json.dumps({"settings": {"theme": "chalkboard", "appearance": "light"}, "size": "1920x1080"})).stdout)
        self.assertEqual(spec["theme"]["appearance_used"], "light")
        self.assertEqual(spec["size"]["w"], 1920)
        r = self.run_cli("theme-check", stdin=json.dumps({"slug": "x", "label": "X"}))
        self.assertEqual(r.returncode, 1)
        self.assertTrue(json.loads(r.stdout)["errors"])

    @unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
    def test_draft_render_makes_a_video_with_sound(self):
        try:
            import playwright  # noqa: F401
        except ImportError:
            self.skipTest("needs playwright")
        s = copy(SCRIPT)
        s["scenes"] = [{"narration": "", "duration": 1.2, "visual": {"type": "title", "text": "Silent hook"}},
                       {"narration": "", "duration": 1.0, "visual": {"type": "outro", "text": "Bye"}}]
        (self.post / "faceless/script.json").write_text(json.dumps(s))
        (self.post / "faceless/settings.json").write_text(json.dumps({"preset": "did-you-know", "music": "none"}))
        r = self.run_cli("render", str(self.post), "--draft", "--workers", "1")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        out = self.post / "faceless/draft.mp4"
        probe = json.loads(subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(out)], capture_output=True, text=True).stdout)
        kinds = {x["codec_type"] for x in probe["streams"]}
        self.assertEqual(kinds, {"video", "audio"})
        v = next(x for x in probe["streams"] if x["codec_type"] == "video")
        self.assertEqual((v["width"], v["height"]), (540, 960))
        self.assertAlmostEqual(float(probe["format"]["duration"]), 1.2 + 1.0 + fl.presets()["did-you-know"]["pacing"]["tail"], delta=0.15)


if __name__ == "__main__":
    unittest.main()
