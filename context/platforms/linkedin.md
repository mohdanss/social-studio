---
label: LinkedIn
slug: linkedin
width: 1200
height: 627
margin: 64
text_limit: 3000
default_format: landscape
formats:
  - landscape | Landscape | 1200x627 | 64 | 1.91:1. Link-preview look, wide diagrams and screenshots. The default.
  - square | Square | 1080x1080 | 72 | 1:1. Takes more room in the feed than landscape; good for one bold statement.
  - portrait | Portrait | 1080x1350 | 72 | 4:5. Biggest footprint on mobile, best for stopping the scroll; stacked layouts and phone-style screens.
---

# LinkedIn

Audience: professionals. Tone is plain and build-in-public. Read `../shared.md` first.

## Image formats
The post's format (chosen in Generate, stored as `format` in `meta.json`) sets the canvas. If none is given, use the default. Export at 1x. Max file size 5 MB (PNG or JPG).

| Format | Canvas | Ratio | Safe margin | Use it for |
|---|---|---|---|---|
| Landscape (default) | 1200 × 627 | 1.91:1 | 64 px | Wide screenshots, diagrams, the usual post |
| Square | 1080 × 1080 | 1:1 | 72 px | One bold statement, one centred graphic |
| Portrait | 1080 × 1350 | 4:5 | 72 px | Mobile-first posts, stacked layouts, phone-style screens |

Layout rules per format (re-lay the design; never stretch one into another):
- **Landscape:** headline left, graphic right, or headline over a wide crop. Headline **44 px or larger**, supporting text **24 px or larger**. Logo top-left, 40 to 56 px tall.
- **Square:** logo top-left, headline in the top half, one graphic below or centred. Headline **56 px or larger**, supporting text **28 px or larger**. Logo 48 to 60 px tall.
- **Portrait:** logo, then headline, then one large graphic filling the lower half. Headline **64 px or larger**, supporting text **32 px or larger**. Logo 56 to 72 px tall. Keep key content out of the top and bottom 100 px.
- Nothing meant to be read below 20 px in any format.

To change a size or add a format, edit the `formats` list at the top of this file (`slug | Label | WxH | margin | hint`). It appears in Generate straight away.

## Text (`post.md`)
- **90 to 150 words.** Only the first two lines show before "see more", so the hook has to carry them.
- Structure: one-line hook, blank line, 2 to 4 short paragraphs or a short `→` list, blank line, one call to action, blank line, 3 to 5 hashtags.
- Paragraphs are 1 to 3 lines. No emoji.
- Links: a plain domain (for example `leafline.example.com`) is fine in the body.
- Call to action: one only, the one the product file names.
