# Faceless video style

Rules for faceless animated videos: a narrator's voice over animated text, numbers, lists and icons, no person on camera. The `faceless-writer` agent follows this file. Format presets (`faceless/presets/`) add the structure for each kind of video; this file is what every one of them shares. Fix a rule here, not in one script.

## The hook
- The first scene is the hook, and it is said in under 3 seconds (about 8 words). It is a question, a surprising claim, or a promise with a number in it.
- Never open with a greeting, the channel name or "In this video".
- The hook's on-screen text is shorter than its narration: 2 to 5 words.

## Narration
- Written to be heard: short sentences, everyday words, contractions. Read it aloud in your head.
- One beat per scene, 6 to 25 words. A new scene every 2 to 6 seconds keeps the picture moving.
- Numbers the way a person says them: "twenty six percent" is fine, so is "26%"; never "26.0".
- No stage directions, emoji or hashtags in the narration: the voice reads every character.
- The end is a single short call to action (follow, save, comment) that fits the preset. Not "smash that like button".

## On screen
- On-screen text is a headline, not a transcript: titles 2 to 6 words, list items under 5 words each, labels under 6 words.
- Pick the visual that shows the beat: `stat` for one number, `chart` for a comparison of numbers, `compare` for two sides, `steps` for an order, `list` for a set, `icon` for a single thing, `quote` only for a real quotation, `kinetic` for everything else.
- Items in `list`, `steps` and `chart` appear when the voice says them, so say them in the same order, with the same key word, as they appear on screen.
- `emphasis`: one to three words per scene that carry the point, spelled as in the narration. Numbers are highlighted automatically.
- Use a `kicker` for a short label: "Myth", "Step 2", "#3", a year.

## Honesty
- Every fact is true, and well known or taken from a named source in the product files. When unsure, leave it out.
- Quotes are real and attributed correctly. No invented dialogue, studies, statistics, customers or results.
- For our products: only what the product file says the product does today (`context/products/<product>/`).

## Learned from review
<!-- Rules added after reviewing real videos go here. They override the general rules above. -->
