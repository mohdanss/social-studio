---
label: X
slug: x
width: 1600
height: 900
margin: 80
text_limit: 280
default_format: landscape
formats:
  - landscape | Landscape | 1600x900 | 80 | 16:9. The default. X crops previews in the timeline, so keep key content in the centre 80%.
  - square | Square | 1080x1080 | 72 | 1:1. Fills more of the timeline than 16:9 and suits one big idea.
  - portrait | Portrait | 1080x1350 | 72 | 4:5. The tallest the mobile timeline shows without cropping.
---

# X (Twitter)

Audience: developers, founders and builders. Short, specific, a little dry. Read `../shared.md` first.

## Image formats
The post's format (chosen in Generate, stored as `format` in `meta.json`) sets the canvas. If none is given, use the default. Export at 1x. Max 5 MB (PNG or JPG). X publishes a ratio range, not one official pixel size, so these sizes are the common community picks.

| Format | Canvas | Ratio | Safe margin | Use it for |
|---|---|---|---|---|
| Landscape (default) | 1600 × 900 | 16:9 | 80 px | One big crop of the product, a single big idea |
| Square | 1080 × 1080 | 1:1 | 72 px | One bold statement, centred graphic |
| Portrait | 1080 × 1350 | 4:5 | 72 px | Phone-style screens, stacked layouts |

Layout rules per format:
- **Landscape:** keep key content in the centre 80% of the frame. Headline **64 px or larger**, supporting text **32 px or larger**. Logo top-left, 56 to 72 px tall.
- **Square:** headline **64 px or larger**, supporting text **32 px or larger**, one graphic. Logo 56 to 64 px tall.
- **Portrait:** logo, headline, one large graphic in the lower half. Headline **72 px or larger**, supporting text **36 px or larger**. Keep key content out of the top and bottom 100 px.
- The image is shown small in the feed. Prefer one big idea or one big crop of the product. Dense diagrams don't survive the timeline.

To change a size or add a format, edit the `formats` list at the top of this file (`slug | Label | WxH | margin | hint`).

## Text (`post.md`)
- **One post, 280 characters or fewer, links included** (a link counts as 23 characters). Count before you save.
- Optionally add a short thread after the main post, separated by `---`, with each part also 280 characters or fewer. Use a thread only when the feature really needs steps. Part 1 must stand alone.
- Hook first. No filler opening, no "thread 🧵".
- 0 to 2 hashtags, at the end. No emoji.
- One link at most, at the end of the last part.
