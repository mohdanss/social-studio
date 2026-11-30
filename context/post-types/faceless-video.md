---
label: Faceless video
slug: faceless-video
has_image: false
status: planned
---

# Faceless video

A short animated video with a narrator's voice and no person on camera: animated headlines, numbers, lists, comparisons and icons, synced word by word to the voice, with captions, a music bed and sound effects. Made in the app's **Faceless** screen, or from the command line.

- Files in the post folder: `post.md` (caption), `post.mp4` (the video), and `faceless/` (settings, script, voice clips, draft).
- Settings: a format preset (`faceless/presets/`), a theme (`faceless/themes/`), a voice preset (`faceless/voices.json`) and a size (9:16 by default).
- Script: the `faceless-writer` agent writes `faceless/script.json` from a topic, or turns your own script into scenes keeping your words. Rules: `context/faceless-style.md`. Format: top of `tools/faceless_lib.py`.
- Render: `python3 tools/faceless.py render <post folder> --draft`, then without `--draft` for `post.mp4`.

Marked `planned` so the Generate screen does not offer it: the Faceless screen creates these posts.
