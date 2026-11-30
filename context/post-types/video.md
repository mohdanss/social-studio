---
label: Video post
slug: video
has_image: true
status: active
---

# Video post

A short animated video plus text. The video is built from an animated HTML scene recorded by `tools/video.py`.

- Files: `post.md` and `post.mp4` (or `post.webm` when ffmpeg is not installed on this machine).
- Length 6 to 20 seconds, no audio. The first second must show the hook, because feeds autoplay muted.
- Canvas size, safe margin and fonts come from the platform's chosen format, same as an image post. Use the product's real fonts, logo and colours.
- Build one HTML file in the scratchpad: CSS or JS animations that start on load, a clear beat per 2 to 4 seconds, and end on a held logo or call to action frame. Set `window.__videoDone = true` when the last frame has been held for a second.
- Record with: `python3 tools/video.py --html <scene.html> --out content/<platform>/<product>/<date>/post --size <WxH> --duration <seconds>`.
- Check the result: it must exist, and for a quick look render a still of the final frame with `tools/render.py` from the same HTML with animations finished.
