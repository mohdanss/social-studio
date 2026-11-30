---
label: Facebook
slug: facebook
width: 1200
height: 630
margin: 64
text_limit: 63206
default_format: landscape
formats:
  - landscape | Landscape | 1200x630 | 64 | 1.91:1. The classic feed and link-preview size. The default.
  - square | Square | 1080x1080 | 72 | 1:1. Works in the feed and in multi-image posts.
  - portrait | Portrait | 1080x1350 | 72 | 4:5. Largest on mobile; the feed can crop the top and bottom.
---

# Facebook

Audience: page followers, local builders, school parents and owners. Warmer and more conversational than LinkedIn. Read `../shared.md` first.

## Image formats
The post's format (chosen in Generate, stored as `format` in `meta.json`) sets the canvas. If none is given, use the default. Export at 1x.

| Format | Canvas | Ratio | Safe margin | Use it for |
|---|---|---|---|---|
| Landscape (default) | 1200 × 630 | 1.91:1 | 64 px | Link previews, wide screenshots |
| Square | 1080 × 1080 | 1:1 | 72 px | One bold statement, one centred graphic |
| Portrait | 1080 × 1350 | 4:5 | 72 px | Mobile-first posts, stacked layouts |

Layout rules per format:
- **Landscape:** headline **44 px or larger**, supporting text **24 px or larger**. Logo top-left, 40 to 56 px tall.
- **Square:** headline **56 px or larger**, supporting text **28 px or larger**. Logo 48 to 60 px tall.
- **Portrait:** logo, headline, one large graphic in the lower half. Headline **64 px or larger**, supporting text **32 px or larger**. Keep key content out of the top and bottom 100 px.

To change a size or add a format, edit the `formats` list at the top of this file (`slug | Label | WxH | margin | hint`).

## Text (`post.md`)
- **40 to 100 words.** Short and friendly, with one idea.
- Open with a question or the problem. A short `→` list is fine.
- End with one call to action. Put the link on its own line so Facebook can show a preview (for example `https://leafline.example.com`). Use a real URL only for a product that is live (its `url` in the product file); with no public site, the call to action is "message us".
- 0 to 3 hashtags at the end. At most one emoji.
