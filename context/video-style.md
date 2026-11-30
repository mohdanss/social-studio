# Video editing style

Rules for editing a person's raw footage into a short-form vertical video (Reels, Shorts, TikTok, and LinkedIn video). The `social-editor` agent reads this before every edit plan. Fix a rule here, not in one plan. The bottom section records rules learned from review notes: in the app, **Learn from notes** on the review screen proposes them, and they are added here only when you accept them. Rules that only apply to one product go in `context/products/<product>/video-style.md` instead, which the editor reads as well and which wins for that product.

The editor sees the transcript, not the picture. Everything below is about what the words and timing allow. It cannot judge framing, expression or what is on screen.

## What the output is
- 9:16, 1080 × 1920, 30 fps, unless the brief gives another size.
- 15 to 45 seconds is the target. Under 8 seconds rarely lands; over 60 seconds loses the feed. If the footage has more good material than fits, keep the strongest complete idea and say what was left out.
- Muted autoplay is the default, so captions are always on unless the brief says otherwise.

## Choosing what to keep
1. **Open on the strongest line.** The first second is the hook: start on the sentence that makes someone stay. Skip greetings, "so", "okay so today", and throat-clearing. Reordering runs to put the best line first is allowed when the footage is a list of points, but never reorder a story or an argument: the order is the meaning.
2. **Cut false starts and retakes.** When the speaker restarts a line ("wait, let me start again"), keep only the last complete take and cut the announcement of the restart and everything before it.
3. **Cut filler and dead air.** Drop "um", "uh", "you know" when it is their own word and the sentence still reads. Drop any pause over 0.6 seconds by ending one kept run and starting the next after it. A pause of 0.6 seconds or less is breath: keep it.
4. **Keep whole thoughts.** Every kept run starts at the beginning of a phrase and ends at the end of one. Never cut inside a clause, and never cut so the sentence says something different or the speaker appears to say something they did not ("not" removed, a qualifier dropped, a number separated from its unit).
5. **Do not add words.** The edit only removes and reorders. It never writes new captions, titles or claims. Text on screen comes from the transcript.
6. **End on a landing.** Finish on a conclusion, a call to action or a clean full stop. Never end on a half-sentence or on "so...".
7. Whisper sometimes drops filler words and mishears names. If a cut depends on a word that might be wrong (a brand or a number), keep the safer, longer run and note it in `summary`.

## Zooms
- A zoom is a hard punch-in (no animation) that keeps the picture alive during long stretches and emphasises a point.
- Scale 1.10 to 1.25. Never above 1.3: footage shot at 1080p turns soft.
- At most 6 per 30 seconds. On a long steady stretch, put one roughly every 6 to 10 seconds. Put one on the most important sentence, not on a filler line.
- 1 to 3 seconds each. Do not start a zoom in the first second; the hook needs the clean frame. Zooms must sit inside one kept run.

## Reframing
- `crop` (default) fills the 9:16 frame from the centre of a landscape or square clip: right for one person talking to camera.
- `fit` shows the whole frame over a blurred copy of itself: right for screen recordings, slides and anything with text near the edges.
- `focus_x` is where the subject is across the frame (0 = left edge, 1 = right edge). Use 0.5 unless the brief says where the speaker stands. You cannot see the footage, so say in `summary` that the framing needs a look.
- Footage that is already vertical needs `crop` and nothing else.

## Captions
Burned in, word by word, the word being spoken highlighted. Defaults live in `tools/edit_plan.py` (`CAPTION_DEFAULTS`): bold uppercase, 3 words at a time, white with a black outline, lime highlight, lower third at 66% of the height (the bottom fifth is covered by app buttons and the caption of the post). Only set `captions` fields in the plan when the product's own style needs something different. For example, the product's accent colour as `highlight`, or `words_per_chunk: 2` for slow speech. Use the product's real brand colours from `context/products/<product>/`, never invented ones.

## B-roll
Pictures and clips shown over the speaker while the speech carries on. They come only from the post's own B-roll list (`python3 tools/broll_lib.py list <post folder>`: id, size, what it shows). Never invent an asset, a URL or what a picture contains; if the description is not enough, look at the image. No assets means no B-roll.
- **Show the thing when it is named.** Start a shot about 0.3s before the word that names it, so the viewer sees it as they hear it. A shot that does not match what is being said at that moment is worse than none.
- **Short and sparse.** 2 to 4 seconds each (0.8s minimum, 6s maximum), at most one per 6 seconds, at least 1.5s of the speaker between two shots, and the speaker on screen for at least 60% of the video. Never in the first second (the hook needs the face) and not over the final call to action unless the picture is the call to action.
- **Cutaway or card.** A `cutaway` fills the frame: right for evidence (a screenshot, a post, a chart). A wide screenshot sits whole on a blurred backdrop (`fit: auto`). A `card` is a framed panel (top by default) with the speaker still visible: right when the speaker's reaction matters or the picture is a small supporting detail. Leave `motion: zoom-in` on stills (a slow push keeps them alive) and `none` on clips.
- **Ask for what is missing.** When a visual would clearly help (a number, a name, a product, a page) and there is no asset for it, add it to `broll_wanted` with the moment and a plain description of what to capture ("a screenshot of the pricing page"). Do not fill the gap with something unrelated.

## Sound
Music and effects come only from the sound library (`python3 tools/audio_lib.py list`: id, length, tags, mood). Pick by tags and mood; never name a sound that is not listed. If the library has nothing suitable, use nothing. The brief can say "no music" or "no sound effects": obey it.
- **Music** is optional and quiet: one track as a bed under the whole video, `volume_db` between -16 and -10 (-12 is a good start; -20 is barely there; louder than -8 fights the voice). It ducks about 9 dB under speech by itself (`duck: true`, keep it on). Fade in 0.3s and out 1.0s. Match the mood to the video: a calm or lo-fi bed for explainers, an upbeat one for energetic or promotional talk, a suspense or tense one only for a deliberate hook; use none for serious, sensitive or very short clips.
- **Effects** are seasoning, never wallpaper: at most 6 per 30 seconds and usually fewer. Anchor them to something that happens on screen: a `pop` or `ding` as a zoom starts (`"zoom": N`), a `whoosh` where the topic changes at a cut (`"join": N`), a `thud` on a key number or claim (`"at": seconds`). Never in the first half second, never two effects within 1.5 seconds of each other, and not over a word the viewer needs to hear (nudge it with `offset`).
- Loudness of the finished mix is normalised to -14 LUFS (the plan default). Do not change it.

## Plan file
The plan is `edit/edit.json`. The field list is at the top of `tools/edit_plan.py`. Times are seconds in the source footage, taken from `edit/words.txt`. Aim at the words; `check` snaps every cut to word boundaries.

## Learned from review notes
These come from the person's own review notes and **override any rule above where they conflict**. Edit or delete any line: they are only text.
(No learned rules yet.)
