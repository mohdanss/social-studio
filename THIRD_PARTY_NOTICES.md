# Third-party notices

Social Studio's own code is under the [MIT licence](LICENSE). It bundles, downloads or relies on the following, each under its own licence.

## Bundled in this repository

### Fonts (SIL Open Font License 1.1)

The font files in `faceless/fonts/` and `web/public/fonts/Fraunces.woff2` come from [Google Fonts](https://fonts.google.com). Each is licensed under the SIL Open Font License, Version 1.1, by its respective authors (the copyright holders named in each family's Google Fonts listing). The licence text is in [`faceless/fonts/OFL.txt`](faceless/fonts/OFL.txt). The files are unmodified latin subsets as served by Google Fonts.

| Family | Category | Weights |
|---|---|---|
| Inter | sans | 400, 600, 800 |
| Poppins | sans | 400, 600, 800 |
| Montserrat | sans | 400, 600, 800 |
| DM Sans | sans | 400, 600, 800 |
| Manrope | sans | 400, 600, 800 |
| Plus Jakarta Sans | sans | 400, 600, 800 |
| Space Grotesk | sans | 400, 600, 700 |
| Outfit | sans | 400, 600, 800 |
| Playfair Display | serif | 400, 700, 900 |
| DM Serif Display | serif | 400 |
| Fraunces | serif | 400, 700, 900 |
| Lora | serif | 400, 700 |
| Libre Baskerville | serif | 400, 700 |
| Cormorant Garamond | serif | 500, 700 |
| Bebas Neue | condensed | 400 |
| Anton | condensed | 400 |
| Oswald | condensed | 400, 600, 700 |
| Archivo Black | display | 400 |
| Bricolage Grotesque | display | 400, 700, 800 |
| Syne | display | 400, 700, 800 |
| Abril Fatface | display | 400 |
| Nunito | rounded | 400, 700, 900 |
| Quicksand | rounded | 400, 700 |
| Fredoka | rounded | 400, 600, 700 |
| Caveat | handwriting | 400, 700 |
| Patrick Hand | handwriting | 400 |
| Permanent Marker | handwriting | 400 |
| Kalam | handwriting | 400, 700 |
| JetBrains Mono | mono | 400, 700, 800 |
| Space Mono | mono | 400, 700 |

The app's interface font, Manrope, is installed from npm (`@fontsource-variable/manrope`, SIL Open Font License 1.1).

### Platform marks

`web/public/platforms/*.svg` are simplified marks of LinkedIn, X, Instagram and Facebook, used only to label which platform a post is for. These names and marks are trademarks of their owners; Social Studio is not affiliated with or endorsed by them.

### Demo content

Leafline, its logo, posts and video in `content/` and `context/products/leafline/` are fictional and made for this project. They are under the same MIT licence as the code. The demo video's music and effects were synthesised by `tools/make_sounds.py`; its narration was generated with the Kokoro voice model (below).

## Downloaded or installed separately (not in this repository)

| Component | Used for | Licence |
|---|---|---|
| [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) model files via [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx) | neural voices | Apache 2.0 (model), MIT (kokoro-onnx) |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper) and the Whisper `small.en` model | transcription and word timing | MIT |
| [Playwright](https://playwright.dev) | driving Chrome for rendering | Apache 2.0 |
| [Pillow](https://python-pillow.org), [NumPy](https://numpy.org) | captions, audio | MIT-CMU / HPND, BSD-3-Clause |
| [FFmpeg](https://ffmpeg.org) | video and audio | LGPL 2.1+ or GPL, depending on your build |
| npm dependencies (React, Express, better-sqlite3, Vite, Tailwind CSS, Phosphor Icons, Lucide and others) | the app | see each package in `node_modules/` after install; all permissive (MIT, ISC or similar) |

Music, effects, B-roll and screenshots that **you** add are under whatever terms their owners set. The Sounds screen asks for a licence note on every upload; checking it is your responsibility.
