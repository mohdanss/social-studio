---
label: Instagram
slug: instagram
width: 1080
height: 1350
margin: 72
text_limit: 2200
default_format: portrait
formats:
  - portrait | Portrait | 1080x1350 | 72 | 4:5. The default: the most screen space in the feed.
  - square | Square | 1080x1080 | 72 | 1:1. Safe for the profile grid and for carousels.
  - landscape | Landscape | 1080x566 | 64 | 1.91:1. The shortest. Use only for wide screenshots that would be cramped in portrait.
---

# Instagram

Audience: owners, buyers and teachers who respond to something they can see. The image does most of the work. Read `../shared.md` first.

## Image formats
The post's format (chosen in Generate, stored as `format` in `meta.json`) sets the canvas. If none is given, use the default. Export at 1x.

| Format | Canvas | Ratio | Safe margin | Use it for |
|---|---|---|---|---|
| Portrait (default) | 1080 × 1350 | 4:5 | 72 px | Most posts: logo, headline, one large graphic |
| Square | 1080 × 1080 | 1:1 | 72 px | One bold statement, grid-friendly |
| Landscape | 1080 × 566 | 1.91:1 | 64 px | Wide screenshots only |

Layout rules per format:
- **Portrait:** logo, headline, then one large graphic or screenshot filling the lower half. Headline **72 px or larger**, supporting text **36 px or larger**. Logo top-left, 64 to 80 px tall. Keep key content out of the top and bottom 120 px, which the feed and profile grid crop.
- **Square:** headline **64 px or larger**, supporting text **32 px or larger**. Logo 56 to 72 px tall. Keep key content in the centre, because the grid crops the edges.
- **Landscape:** headline **44 px or larger**, supporting text **24 px or larger**. Logo 36 to 48 px tall. It is small in the feed, so use only one short headline and one wide crop.
- Don't squeeze a landscape layout into portrait or the reverse: re-lay it out.

To change a size or add a format, edit the `formats` list at the top of this file (`slug | Label | WxH | margin | hint`).

## Text (`post.md`)
- The caption's first **125 characters** show before "more", so the hook goes there.
- **60 to 150 words**, short lines, blank lines between paragraphs. A `→` list is fine.
- **No clickable links in captions.** End with "Link in bio" plus the domain written out (for example `leafline.example.com`), or ask people to message us.
- 5 to 8 relevant hashtags, in a block at the end after a blank line. No generic tags like #love or #instagood.
- At most one emoji, and only if it adds something. Never use emoji in place of words.
- Put alt text for the image in the file under a final line starting `Alt text:`. One or two plain sentences describing what the image shows.
