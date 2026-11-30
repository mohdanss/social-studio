<p align="center"><img src="web/public/logo.svg" width="88" alt=""></p>

<h1 align="center">Social Studio</h1>

<p align="center">A local, AI-assisted studio for social media: posts, images and short videos for every product you run.<br>
Markdown tells the agents how to write. A React app runs the pipeline. Everything stays on your machine.</p>

<p align="center">
  <a href="https://github.com/mohdanss/social-studio/actions/workflows/ci.yml"><img src="https://github.com/mohdanss/social-studio/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/mohdanss/social-studio" alt="MIT licence"></a>
</p>

<p align="center"><a href="#quick-start">Quick start</a> · <a href="#screenshots">Screenshots</a> · <a href="CONTRIBUTING.md">Contributing</a> · <a href="LICENSE">MIT licence</a></p>

---

Social Studio turns a short brief ("a LinkedIn post about our new reminder feature") into a finished draft: the text, written to each platform's rules, and an image rendered at the exact size the platform wants. It also makes **faceless videos** (narrated, animated shorts with no one on camera) from a topic or from your own script, and **edits your own talking-head footage** into short vertical clips. Nothing is ever published for you: every post lands on a board as a draft for a person to review, approve and post.

<p align="center"><img src="docs/screenshots/faceless-frames.png" alt="Six frames from the demo faceless video: a myth headline, a myth versus fact card, an icon, a list, moving words and a call to action"></p>

The writing and image work is done by an AI coding agent you already use, [Claude Code](https://docs.anthropic.com/claude-code) or [Codex](https://github.com/openai/codex), running with your own login. Social Studio gives it the rules, the folders, the renderers and a review workflow.

## Features

- **Posts for LinkedIn, X, Instagram and Facebook.** Text written to each platform's length, link and hashtag rules; images rendered from HTML at exact sizes (landscape, square, portrait), with the product's real fonts, logo and colours.
- **Pipeline board.** Idea → Drafting → Draft → Approved → Scheduled → Posted. Edit text with a live character count, regenerate the text or image with a specific instruction (the old version is kept and restored if the run fails), schedule, copy, mark as posted.
- **Content plans.** Give a date range, a goal and a mix of post types; the planner proposes one grounded topic per slot, avoiding what you already posted.
- **Faceless videos.** Seven formats (explainer, top-5 list, did you know, myth vs fact, mini documentary, how-to, product spotlight), curated and custom themes with light and dark palettes, a library of 30 open-licence fonts, 13 neural voice presets, captions synced word by word, a live in-browser preview, and a theme editor.
- **Footage editor.** Upload a raw take; it is transcribed locally, an agent plans the cuts, zooms, captions, music and B-roll, ffmpeg renders, and you leave timestamped notes that the agent applies. Notes can become lasting style rules.
- **Sound library.** Royalty-free starter music and effects synthesised on your machine, plus your own uploads with a licence note.
- **Markdown is the source of truth.** Shared rules, platform rules, post types and one folder per product. Fix a rule once and every future post follows it. The app links every rule it applies back to its file.
- **Local and private.** Express + SQLite + React on `127.0.0.1`. Posts are plain files you can commit. Speech, voices and rendering all run offline.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/dashboard.png" alt="Dashboard showing what needs review and the pipeline at a glance"><br><b>Dashboard</b>: what needs you today, pipeline health, the next two weeks.</td>
    <td width="50%"><img src="docs/screenshots/pipeline.png" alt="Pipeline board with posts by status"><br><b>Pipeline</b>: every post from idea to posted, across platforms and products.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/post.png" alt="A LinkedIn post open in the drawer with its image and text"><br><b>Review a post</b>: the rendered image, the text with its character limit, approve, schedule or regenerate.</td>
    <td><img src="docs/screenshots/generate.png" alt="Generate screen"><br><b>Generate</b>: pick platforms, sizes, product, post type and topic; an agent writes and renders.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/faceless-studio.png" alt="Faceless video studio with a live preview and the scene editor"><br><b>Faceless studio</b>: a live preview of the real video, and the script scene by scene.</td>
    <td><img src="docs/screenshots/faceless-look.png" alt="The Look tab of the faceless studio"><br><b>Look</b>: theme, light or dark, fonts, colours, motion and captions for one video.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/faceless-new.png" alt="New faceless video form"><br><b>New faceless video</b>: from a topic or your own script, with a format, theme and voice.</td>
    <td><img src="docs/screenshots/theme-editor.png" alt="Theme editor with typography settings and a live preview"><br><b>Theme editor</b>: build your own themes from 30 open-licence fonts, with a live preview.</td>
  </tr>
</table>

## Quick start

```sh
git clone https://github.com/mohdanss/social-studio.git
cd social-studio
./social.sh app        # installs, builds and opens http://127.0.0.1:4400
```

The app opens with a fictional demo product, **Leafline** (a plant-care app), and a few posts in different states, including a finished faceless video, so you can look around before connecting anything. The **Setup** screen checks what is installed and tells you what is missing.

To generate, install and sign in to an agent CLI (`claude` or `codex`), then press **Generate**.

## Requirements

| What | Needed for | Notes |
|---|---|---|
| Node.js 20+ | everything | `npm install` runs on first start |
| An agent CLI: `claude` (Claude Code) or `codex` | writing posts, scripts and edit plans | signed in with your own account; pick it in Context > Generation command |
| Google Chrome | rendering images and video frames | driven through Playwright |
| Python 3 with `playwright` and `pillow` | images | `pip3 install playwright pillow` |
| ffmpeg 7 or newer | all video | `brew install ffmpeg`, or a [static build](https://ffmpeg.org/download.html) on Linux: older packaged versions (for example Ubuntu 24.04's 6.1) duck music under speech much less |
| Python 3.11 venv with `faster-whisper`, `numpy`, `pillow`, `playwright` | transcription, captions, faceless videos | see [Video setup](#video-setup) |
| Kokoro voice model (optional, ~120 MB) | neural voices for faceless videos | without it, voices fall back to macOS system voices |

macOS is the main development platform. Linux should work for posts and rendering; the system-voice fallback (`say`) is macOS only, so on Linux install the Kokoro voices.

### Video setup

The video tools run under their own Python 3.11 virtual environment, because some dependencies do not ship wheels for newer Python yet. They find it at `~/.local/whisper-venv` (or set `SOCIAL_WHISPER_PYTHON`).

```sh
python3.11 -m venv ~/.local/whisper-venv
~/.local/whisper-venv/bin/pip install faster-whisper pillow playwright numpy kokoro-onnx soundfile
mkdir -p ~/.local/share/social-voices && cd ~/.local/share/social-voices
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
```

The first transcription downloads the Whisper model (`small.en`, about 500 MB).

## Make it yours

1. **Add your product.** Products > Add product (or `node server/cli.js new-product --name "Name" --slug name`), then fill in `context/products/<slug>/product.md`: what it does today, audience, voice, claims it must never make, fonts, logo, colours, and where screenshots come from. Add a backlog in `topics.md`.
2. **Read the shared rules** in `context/shared.md` and the platform files in `context/platforms/`. They are opinionated defaults (a "floating glass card" image style, headings at weight 400, strict honesty rules). Change them to your taste: the agents follow whatever the files say.
3. **Remove the demo** when you are ready: delete `context/products/leafline/`, `content/*/leafline/`, `faceless/themes/leafline-brand.json` and the `leafline` entry in `faceless/logos/index.json`.
4. **Commit `content/` and `context/`** so your team shares posts and rules. Pull before generating and push after.


In **Context > Generation command**, choose **Claude Code** or **Codex**, then save generation settings. Claude remains the default and existing custom Claude commands are preserved. Each provider has its own editable command. The choice applies to new generation, regeneration, and planning jobs.

Codex defaults to `codex exec --sandbox workspace-write -`, reading the brief from stdin. `AGENTS.md` adapts the shared role instructions in `.claude/agents/` into sequential manager, writer, and designer stages. Planning jobs retain their JSON-only output contract. Both providers use the same context, renderer, posts, and registration CLI.

Terminal usage:

```sh
./social.sh --codex             # interactive Codex
./social.sh --codex --print     # automated Codex
./social.sh --claude            # Claude (default)
./social.sh --codex --dry-run   # inspect the brief
```

`SOCIAL_PROVIDER=codex` also selects Codex for terminal runs. The web app uses its saved provider setting instead. Codex runs with workspace-write permissions; if screenshot capture or rendering is blocked by the local sandbox, inspect the job log and configure permissions for your environment. The app does not bypass the sandbox.

Validation: `node --test tests/providers.test.js` tests brief delivery, provider selection, command preservation, and failed jobs in an isolated temporary app without using an AI account.

## What the app does

| Screen | Purpose |
|---|---|
| Pipeline | Board of every post by status: Idea, Drafting, Draft, Approved, Scheduled, Posted. Open a post to preview the image, edit the text (with a character count against the platform limit), approve, schedule, copy, mark posted. **Regenerate** redoes the text, the image or both, but only after you choose which and write what should change (an empty or vague instruction is rejected). The old files are copied to `<post folder>/.history/job-<id>/` first and put back if the run fails or is cancelled; the post returns to Draft for re-approval when it succeeds. Not available for posted or archived posts. |
| Generate | Pick platforms, an image size for each (landscape, square or portrait, as the platform allows), product, post type, topic (from the product's backlog or free text), date, live page and notes. Starts a job that runs the `social-manager` agent and streams its log. Each platform gets its own post. |
| Schedule | Two-week calendar, a "due now" list, and approved posts waiting for a time. Nothing is posted automatically: you publish, then mark it posted. |
| Products | Add a product. Edit its `product.md`, `topics.md` and any extra markdown files. Jump to Generate with a topic prefilled. |
| Context | Edit the shared rules, platform files and post-type files that the agents read. Set the generation command. |
| Jobs | History and logs of generation jobs. |

The sidebar also has **Dashboard** (what needs attention), **Plan** (content plans), **Faceless** and **Sounds** (below) and **Setup** (an install checklist).

## Faceless videos


<p align="center"><img src="docs/screenshots/faceless-themes.png" width="900" alt="Faceless videos: the theme gallery"></p>

Narrated, animated shorts with no one on camera: a voice reads the script while animated headlines, numbers, lists, comparisons, charts and icons fill the screen, synced word by word, with captions, a ducked music bed and sound effects. Everything runs on this machine. Open **Faceless** in the sidebar.

- **Videos**: every faceless video, with its poster and any job in progress.
- **New video**: write from a topic (the `faceless-writer` agent drafts the script and picks the visuals) or paste your own script (your words are kept exactly; the writer only splits them into scenes, or **Instant split** does it with no AI). Then pick a format, a theme (light or dark), a voice, a size (9:16, 4:5, 1:1 or 16:9) and where it goes.
- **Studio** (open a video): a live preview that draws the real video in the browser (silent with estimated timing until the voice is recorded, then in sync with it), the Draft and Final renders, and tabs for the **Script** (scene by scene: narration, what is on screen, highlights; or ask the writer to revise it), the **Look** (theme, typography, colours, motion and captions for this video only, or saved as a new theme), **Voice & sound** (voice, speed, music, effects) and the **Caption** (`post.md`).
- **Themes**: curated themes plus one per product, and an editor for your own: light and dark palettes, headline and body fonts from the font library, background, motion, captions, branding and sound, with a live preview. Curated themes are never overwritten; changes are saved as a new theme.
- **Voices**: hear every voice preset and see which engines are ready. **Formats**: what each format preset asks the writer for.

**Library** (shared through git): `faceless/presets/` (format presets: structure, target length, default theme and voice), `faceless/themes/`, `faceless/voices.json` (voice presets with an engine, voice, speed and a fallback), `faceless/fonts/` (Google Fonts under the SIL Open Font License, with `fonts.json`, so renders never depend on the network or on installed fonts), `faceless/player/` (the page that draws every frame). Writing rules are in `context/faceless-style.md`; the script format is at the top of `tools/faceless_lib.py`.

**Voices**: Kokoro neural voices, offline. One-time setup:

```
~/.local/whisper-venv/bin/pip install kokoro-onnx soundfile
mkdir -p ~/.local/share/social-voices && cd ~/.local/share/social-voices
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx
curl -LO https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin
```

Without it, each voice falls back to a macOS system voice. Word timing comes from faster-whisper (`small.en`, the same model as the footage editor), so captions and list items land on the spoken word.

**Command line**, for a post folder (`content/<platform>/<product>/<date>/`):

```
node server/cli.js register --platform instagram --product leafline --date 2026-12-01 --type faceless-video --topic "..."
python3 tools/faceless.py init <folder> --preset explainer [--theme t] [--voice v] [--script-file my-script.txt]
node server/cli.js faceless-script <folder>          # the writer: WRITE from the topic, or ADAPT your script (--mode revise --instruction "...")
python3 tools/faceless.py split <folder>             # or: your script into scenes, no AI
python3 tools/faceless.py render <folder> --draft    # faceless/draft.mp4, half size
python3 tools/faceless.py render <folder>            # post.mp4
```

`python3 tools/faceless.py` with no arguments lists the rest (check, voice, spec, still, sample, theme-check/save/delete, preview). Voice clips are cached by their words, voice and speed, so changing one scene re-records only that scene. Render time on a 2019 Intel MacBook Pro: about 1.5 minutes for a 30 second draft and 2.5 minutes for a 45 second final, most of it the first voice recording. Voice clips, drafts and frame scratch are git-ignored; `settings.json`, `script.json`, `post.md` and `post.mp4` are kept.

Tests: `~/.local/whisper-venv/bin/python -m unittest tests/test_faceless.py` and `node --test tests/faceless.test.js`.

## Edit video from raw footage


Short-form vertical clips edited from your own footage, all on this machine: transcript in, plan out, ffmpeg renders. Every step works from the command line, and the **review screen** in the app covers watching, notes and re-rendering (below). The `edited-video` post type is marked `planned`, so it does not appear in Generate: create the post with `register`, then follow the steps below.

**Start from the app:** press **New edited video** on the Dashboard, Generate or Pipeline screen. Choose or drop the footage, pick a platform, product, topic and date, and it creates the post, uploads the file (with progress), starts the transcript and opens the review screen. The file must be a video with speech (MP4, MOV, M4V, MKV, WEBM or AVI, up to 4 GB); it is checked after upload, and a bad file is refused with the reason and nothing is kept. If an upload fails, the post stays and you can retry or add the footage later from its review screen. **Replace footage…** on the review screen starts an edit over with a different video; the old footage, plan, notes and renders are moved to the post's `.history/` folder, and only after the new upload has been checked.

**Or from the command line:** `node server/cli.js register --platform instagram --product leafline --date 2026-12-01 --type edited-video --topic "..."`, then put the file in `<folder>/source/`.

One-time setup (Python 3.11, because some dependencies have no wheels for newer Python; the tools re-run themselves under it):

```
python3.11 -m venv ~/.local/whisper-venv
~/.local/whisper-venv/bin/pip install faster-whisper pillow playwright
```

For a post folder (`content/<platform>/<product>/<date>/`, created by `register` or the app):

```
python3 tools/ingest.py     <folder> --file ~/Movies/raw-take.mov     # 1. copy into source/, probe it
python3 tools/transcribe.py <folder>                                  # 2. edit/transcript.json + transcript.txt
node server/cli.js plan-edit <folder> --notes "speaker is on the left" # 3. the social-editor agent writes edit/edit.json
python3 tools/edit.py       <folder> --draft                          # 4. quick half-size check: edit/draft.mp4
node server/cli.js review-edit <folder>                               # 5. QA the render, then the agent looks at it and fixes framing
python3 tools/edit.py       <folder>                                  #    final: post.mp4 (re-run qa.py on it if you like)
```

- Raw footage lives in `<folder>/source/` and is git-ignored. Everything generated goes in `<folder>/edit/`.
- **The plan** (`edit/edit.json`) lists the runs of footage to keep, zooms, caption style, reframe mode and output size. `edit/edit.report.txt` shows what was kept and, in quotes, every spoken word that was cut. Read it before rendering. You can edit `edit.json` by hand and run `python3 tools/edit_plan.py check <folder>`, which snaps cuts to word boundaries and refuses a plan that clips a word, repeats one, or puts a zoom on cut footage. The editing rules the agent follows are in `context/video-style.md`; fix a rule there, not in a plan.
- **The render** cuts and joins the runs (30 ms audio fades at joins), reframes to 1080 × 1920 (`crop` around a focus point, or `fit` over a blurred copy), applies zooms, burns in word-by-word captions, normalises to -14 LUFS and encodes H.264 + AAC. An existing `post.mp4` moves to `.history/render-<time>/` first. Captions are drawn with Pillow because this machine's ffmpeg has no subtitle or drawtext filter.
- The agent sees the transcript, not the picture, so it cannot judge framing. Landscape footage is enlarged about 1.8x to fill a vertical frame, which looks soft; filming vertically avoids it.
- Whisper may drop filler words ("um") or mishear names. `small.en` is the default model (`--model base.en` is faster). The first run downloads it.
- `SOCIAL_WHISPER_PYTHON` points the tools at a different Python. Tests: `~/.local/whisper-venv/bin/python -m unittest tests/test_video_tools.py -v` for the tools and `node --test tests/*.test.js` for the app side (neither needs an AI account or a model).
- **QA** (`python3 tools/qa.py <folder>`, also run by `review-edit`) checks a render for the right size and length, audio present and in sync, black or frozen frames, dead air at the start, middle and end, loudness and clipping, and a render older than the plan. It writes `edit/qa.txt`, a contact sheet (`edit/qa/sheet.png`: hook, after each cut, mid-zoom, last frame) and `edit/qa/source-framing.png` (a full source frame with the crop window drawn on it). Exit code 1 on any FAIL.
- **Review** is the part a script cannot do: `review-edit` runs QA, then the `social-editor` agent opens those pictures, checks the speaker is inside the frame and the captions are not covering a face, fixes `focus_x`/`focus_y`, zooms, caption position or dead air in `edit.json`, and confirms with one draft render. It never renders the final `post.mp4`; it tells you when to. A render can pass every automatic check and still have the speaker cropped out, so do not skip this step on footage where the speaker is not centred.
### The review screen

Open the post in **Pipeline** and press **Review edit** (or go to `#/review?post=<id>`). It shows the newest render in a player with a timeline: yellow ticks are cuts (hover to see the words that were removed), bars are zooms, dots are your notes. A post that is not ready yet shows the next step instead (transcribe, plan, render a draft) as a button.

- **Notes.** Press `N` (or **Note here**) to pause and write a note at that exact moment; click a note's time to jump back to it. Notes are saved to `<folder>/edit/notes.json`. A note can also be about the whole video. Keys: Space plays and pauses, ← → jump 1 s (Shift: 0.1 s), `,` `.` step a frame.
- **Apply open notes** sends them to the editor agent (the `social-editor` agent in REVISE mode). Each note arrives with the source time, the words spoken there and any zoom on screen. The agent changes the cuts, zooms, captions or framing, then a draft renders automatically. Each note gets a reply: applied, or why not (for example "make the speaker smile" cannot be done from the plan). Applied notes wait for you to confirm them in the new render (**Looks good** or **Not fixed**). If the run fails or writes an invalid plan, the previous plan is put back and no note changes.
- **Learn from notes.** Once you have resolved notes (or applied notes and pressed **Looks good**), a **Teach the editor** card offers to turn them into rules for future videos. The editor agent (LEARN mode) reads those notes, what was on screen when you wrote them and whether the fix was confirmed, and *proposes* general rules: pacing, pauses, zoom size, caption choices. It ignores things that were only about that clip and things a plan cannot do, and "no rules" is a valid answer. You then keep, reword or throw away each one and choose **All videos** or **one product only**. Nothing is saved until you accept: accepted rules are appended, with the date and the post, to the "Learned from review notes" section of `context/video-style.md` (or `context/products/<product>/video-style.md`), which every later plan and revise reads. Learned rules override a general rule they disagree with. Edit or delete them any time under **Context > Video editing style**. Notes already learned from are not offered again.
- **Sound.** The editor can add a quiet **music bed** (ducked about 9 dB while someone speaks, so the voice stays clear) and a few **sound effects** (a pop as a zoom starts, a whoosh at a cut). It chooses from the **Sounds** screen's library by tag and mood, following the "Sound" rules in `context/video-style.md` (low music, effects sparingly, none in the first half second, no music on very short or serious clips). Ask for changes in a note ("music is too loud", "no music", "something calmer") or use the **Sound** section of the Plan tab: pick another track, set its level, dip-under-speech on or off, remove an effect, then **Render draft to hear it**. Effects show as diamonds on the timeline.
- **B-roll.** Pictures and clips shown over the speaker while they keep talking (the audio never changes): the thing being named, when it is named. Each post has its own B-roll library, in the **B-roll** section of the Plan tab: **Add file** (PNG, JPG, WEBP, GIF; MP4, MOV, M4V, WEBM up to 2 minutes) or **Capture page**, which screenshots a web address you paste (http and https only, with your installed Chrome; pick one element with a CSS selector if you want just part of the page), then check the picture for cookie banners. Every asset needs a one-line "what it shows": the editor decides where to use it from that, and looks at the picture if it needs to. The editor only ever uses what is in the library: it never fetches or invents anything, and with no B-roll it adds none. It places shots following the "B-roll" rules in `context/video-style.md` (short, sparse, never in the first second, the speaker visible most of the time) as either a **full-frame** cutaway (a wide screenshot sits whole on a blurred backdrop, with a slow push) or a **card** (a framed panel at the top or bottom, the speaker still visible), with a soft dissolve at each end and the captions staying on top. When a picture would help and none exists it lists it under **The editor would like**, with **Upload** and **Capture** buttons to supply it. You can also place a shot yourself ("Show at the playhead"), change how long it stays or how it is shown, or remove it, and notes work too ("show the page earlier", "that shot is too long"). Shots show as bars on the timeline's top lane. B-roll files are git-ignored: screenshots and clips are often someone else's material.
- **Plan** shows what was kept, the quoted words that were cut, the zooms and the settings. **Checks** shows the QA result, the frame sheet and where the crop sits on the original frame.
- **Render draft / Render final** run `tools/edit.py` (and QA) as jobs, one per post at a time; they appear in Jobs with their logs. **Approve** is offered once a final render exists and is newer than the last draft. Nothing is ever posted from here.
- Not built yet: animated title cards and lower-thirds.

### Sounds

**Sounds** (sidebar) is the library of music and effects. It starts empty: **Add starter sounds** makes four music beds (suspense drone, lo-fi bounce, calm pad, upbeat pulse) and nine effects (pop, click, tick, whoosh, rising swoosh, ding, soft thud, sparkle, tension riser) on this machine in a few seconds, so they are royalty-free by construction. They are simple and clean, not studio recordings: add your own tracks for anything richer. **Add a sound** takes WAV, MP3, M4A, AAC, OGG, OPUS or FLAC (music 3 s to 20 min, effects up to 15 s), checks it is real audio, and asks for tags (the editor chooses by them), an optional mood, and a **licence note, which is required**: you are responsible for what you add and publish. Preview any sound with its play button. Deleting a sound that a plan uses is refused until it is taken out of that plan.

Files and the catalog live in `audio/` (git-ignored: licences differ per track). `python3 tools/audio_lib.py list` shows what the editor sees; `python3 tools/make_sounds.py` makes the starter set from the command line; `SOCIAL_AUDIO_DIR` points the tools at another folder.

## Layout


```
social.sh                         launcher
.claude/agents/                 social-manager, -writer, -designer, -planner, -editor, faceless-writer
context/                        markdown the agents and the app read (source of truth for guidance)
  shared.md                     rules for every post: folders, fonts, logos, honesty
  calendar.md                   an example hand-written calendar
  platforms/<platform>.md       canvas size, safe margin, text limit and format
  post-types/<type>.md          image, text (active); thread, carousel (planned)
  products/<product>/
    product.md                  audience, voice, repo, fonts, logo, colours, screenshot sources
    topics.md                   topic backlog
    *.md                        any extra context
  products/_template/           copied when you add a product
content/<platform>/<product>/<YYYY-MM-DD>/
  post.md  post.png  meta.json  the post, its image, and its status and schedule
db/studio.db                    SQLite index plus jobs and settings (git-ignored, rebuildable)
server/                         Express API, CLI, job runner
web/                            React app (Vite)
tools/                          render.py, shot.py (images); ingest, transcribe, edit_plan, edit, qa (footage editor);
                                faceless*.py (faceless videos); audio_lib, make_sounds (sound library)
faceless/                       presets, themes, voices.json, fonts, logos, the player page
audio/                          your music and effects library (git-ignored)
```

## How the pieces fit


- **Files are the truth.** `post.md`, `post.png` and `meta.json` hold each post. The database indexes them for the app. Delete `db/studio.db` and the next start rebuilds it from `content/`. Jobs and settings live only in the database.
- **Agents** do the work. `social-manager` reads the brief and the tracker, asks `social-writer` for the text and `social-designer` for the image (one platform at a time), reviews, and registers each post with `node server/cli.js register ...`.
- **CLI** (`node server/cli.js`): `tracker`, `register`, `sync`, `products`, `platforms`, `new-product`. The agents use it, and so can you.
- **API** (`/api/...`): meta, posts (`POST /api/posts/:id/regenerate` with `{ scope: ["text"|"image"], change }`), products and their files, context files, generate, jobs (with a live stream), settings, sync.
- **Local only.** The server binds to `127.0.0.1` because it can launch Claude with file and shell access. Don't expose it.

## Extend it


**Add a product.** Use Products > Add product, or `node server/cli.js new-product --name "Name" --slug name`. Then fill in `product.md` (fonts, logo path, colours, rules) and `topics.md`. The product appears everywhere, and the agents read every `.md` in its folder.

**Add or change an image size.** Edit the `formats` list in the platform's front matter, one line per format: `slug | Label | WxH | safe margin | when to use it`, plus `default_format`. Add the layout rules for it under "Image formats" in the same file. It shows up in Generate, the post drawer and the agents' briefs straight away. Each post stores its choice as `format` in `meta.json`; older posts without one use the default.

**Add a platform.** Copy `context/platforms/linkedin.md`, change the front matter (`label`, `slug`, `text_limit`, `default_format`, `formats`) and the rules. It appears in Generate and on the board.

**Add a post type.** Add `context/post-types/<type>.md` with `label`, `slug`, `has_image` and `status` (`active` or `planned`). Planned types show as disabled in Generate. To make one active you also need support in the agents and, if it has new files (for example carousel slides), in `server/lib/posts.js` and the post drawer.

**Add scheduling and publishing.** Scheduling already stores `scheduled_at` per post and lists what is due. To publish automatically later, add a `server/lib/publishers/<platform>.js` that sends a post, and a timer in `server/index.js` that calls it for due posts, with credentials in `.env`. Keep "mark posted" as the manual fallback.

**Add statuses.** Edit `STATUSES` in `server/lib/posts.js` and the columns in `web/src/views/Pipeline.jsx`.

## Links to the source


Wherever the app shows something that comes from a markdown file, it links to that file and section (`#/context?file=platform/linkedin&section=image-formats`, `#/products?slug=leafline&file=product.md&section=screenshots`): size rules in Generate and the post drawer, text rules next to the character count, product rules, topic backlog, the review checklist. The agents do the same in their reports ("Fix it at the source"), so a stale rule is one click from being fixed.

## Tests

```sh
node --test tests/*.test.js                                   # server and app logic, no AI account needed
~/.local/whisper-venv/bin/python -m unittest discover tests   # video tools and faceless framework (needs ffmpeg; one test draws frames with Chrome)
```

## Safety

- **Nothing is published automatically.** Posts are drafts until a person posts them and marks them posted.
- **The server is local only.** It binds to `127.0.0.1` because it launches an agent with file and shell access in this folder. Do not expose it to a network. See [SECURITY.md](SECURITY.md).
- **Honesty rules are part of the context.** The agents are told never to invent customers, numbers, quotes or features, and to label made-up values "Example". Keep those rules when you edit `context/shared.md`.
- **Licences for what you add are yours to check**: music, B-roll and screenshots of other people's sites. The sound library asks for a licence note on every upload.

## Not done yet


- No auto-publishing. Nothing leaves this machine.
- Thread and carousel types are documented but not rendered or previewed.
- Generation depends on the selected CLI and its local login. Launch and failure handling are tested with a fake CLI; real account generation and sandboxed image rendering still need verification on each machine. Customize CLI flags in Context > Generation command if needed.
- The app has no login. It is for one person on one machine (share work through git).

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Licence

[MIT](LICENSE). Bundled fonts are under the SIL Open Font License; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
