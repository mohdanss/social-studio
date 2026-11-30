---
label: Edited video
slug: edited-video
has_image: false
status: planned
---

# Edited video (planned)

A short-form vertical video cut from a person's own raw footage: dead air, false starts and filler removed, punch-in zooms, burned-in captions, an optional quiet music bed and a few sound effects from the Sounds library, B-roll pictures and clips you supply (uploads or web-page screenshots), normalised loudness. Not the same as the `video` type, which records an animated HTML scene.

Built so far (command line, plus a review screen in the app):
- `tools/ingest.py` brings the footage into `<post folder>/source/`; `tools/transcribe.py` writes `edit/transcript.json`.
- The `social-editor` agent plans the edit into `edit/edit.json` using `context/video-style.md` (`node server/cli.js plan-edit <post folder>`).
- `tools/edit.py` renders it to `post.mp4` (or `--draft` for a quick half-size check).

The app's review screen (Pipeline > open the post > Review edit) plays the render, takes timestamped notes and has the editor apply them. Marked `planned` so the Generate screen does not offer it until the app can also take the footage. See the README section "Edit video from raw footage".
