# Shared rules for every post

How to produce a social post (text plus one image) for one of your products. These rules apply to every platform. Platform-specific size, length and format rules live in `platforms/`.

Before writing anything:
1. Read this file, `platforms/<platform>.md`, `post-types/<type>.md` and the product's folder `products/<product>/` (every `.md` in it).
2. Run `node server/cli.js tracker --product <product>` to see every post made so far. Don't repeat a topic or angle on the same platform.
3. When you finish, register each post (section 7, step 6).

## 1. Folder layout

```
context/                         guidance (markdown), the source of truth for how to write
  shared.md                             this file
  platforms/<platform>.md               size, text rules, limits per platform
  post-types/<type>.md                  what each kind of post means (image, text, thread, carousel...)
  products/<product>/product.md         audience, voice, fonts, logo, colours, repo, screenshot sources
  products/<product>/topics.md          topic backlog
  products/<product>/*.md               any extra context for that product
content/<platform>/<product>/<YYYY-MM-DD>/
  post.md                               the post text
  post.png                              the image (when the post type has one)
  meta.json                             type, format, topic, angle, status, schedule (written by the CLI and the app)
```

- Platforms, products and post types are discovered from `context/`. A new folder or file there adds one. The app and the agents read the same files.
- The date is the day the post goes out. If two posts for one product and platform share a day, add a suffix (`2026-11-02-b`).
- Only these files go in a post folder, plus a screenshot the image uses (`screenshot.png`).
- `content/linkedin/<product>/banner.png` is the LinkedIn page banner, not a post. Leave it alone.
- Posts dated `2026-10-20` are the launch posts. They predate these rules. Leave them alone.
- Keep working files (HTML, raw screenshots) in the scratchpad, not in `content/` or `context/`.

## 2. Image: size and rendering

Each platform offers one or more **image formats** (for example landscape, square, portrait), and each format has its own canvas, safe margin and minimum text sizes. They are listed in the `formats` front matter and the "Image formats" section of `platforms/<platform>.md`. A post records its format as `format` in `meta.json`; if none is set, the platform's `default_format` applies. To change a size or add a format, edit that platform file: the app picks it up straight away. The rules that hold everywhere:

- Export at **exactly the chosen format's pixel size, at 1x**. Don't export at 2x: platforms recompress large files and soften text.
- One idea per image. Use a headline of 10 words or fewer, plus at most one supporting graphic or line.
- Write one self-contained HTML file whose `body` is exactly the canvas size, then render it with the tool:

```
python3 tools/render.py --html <file.html> --out <post.png> --size 1200x627 \
  --font "400 40px 'Bricolage Grotesque'" --font "400 20px Outfit"
```

  The tool loads the page, waits for fonts, fails if any `--font` didn't load, and checks the PNG has the right size. For live screenshots use `tools/shot.py` (see the file's `--help`).
- Scale layouts for the canvas. A design made for landscape doesn't fit square or portrait by stretching: re-lay it out using that format's layout rules.

## 3. Image: fonts

Use the fonts the product's own repo ships, not a lookalike and not a system font. If a font isn't installed on the machine, load the file from the repo (`@font-face` with a `file://` URL) or from the Google Fonts URL the repo uses. Never let the render fall back to Helvetica, Arial or San Francisco.

Pass every font you use to `tools/render.py --font`, which checks it loaded and refuses to render if it didn't.

Each product's fonts, with where the files are, are in `products/<product>/product.md` under **Fonts**. Read it before designing. If the repo's `DESIGN.md` or `design.md` disagrees with the product file, the repo wins and the product file needs updating.

Rule of thumb: headlines use the heading or display font, everything else the body font.

**Heading weight: 400 at most.** Every heading and headline in an image (and any heading you draw inside a screenshot or diagram) uses `font-weight` 400, or a lighter weight such as 300 if the product ships one. Never 500, 600, 700, 800 or "bold", and never faux bold from `<b>`, `<strong>` or `<h1>`-`<h6>` defaults: set `font-weight: 400` on those elements explicitly, because browsers default headings to bold. Get emphasis from size, colour, spacing and the accent colour instead. Pass the heading's weight to `tools/render.py --font` (for example `"400 40px 'Bricolage Grotesque'"`) so the check confirms that exact weight loaded. If the product's own site uses heavier headings, this rule still wins; say so in your reply so the product file can be reviewed.

## 4. Image: logo

Use the real logo file from the product's repo. Inline SVG logos that contain text as markup rather than `<img>`, because an SVG loaded through `<img>` can't load web fonts and will fall back. Never type the product name as text in place of the logo, and never redraw or approximate the logo.

Each product's logo file, variant per background and any file that must not be used are in `products/<product>/product.md` under **Logo**.

Placement: top-left, inside the safe margin, about 40 to 56 px tall on a 1200-wide canvas (scale up proportionally on larger canvases). Leave clear space around it equal to at least half its height. Don't stretch, recolour or add effects.

## 5. Image: look and content

### Image style: floating glass card

Every post image uses this look: a brand-coloured field, one floating card, a tilted glass panel behind it, a faint pattern and big front-facing type. Canvas size, safe margin and minimum text sizes come from `platforms/<platform>.md`; fonts, logo file, brand colours and the product's own style notes come from `products/<product>/product.md` (**Image style** section). Where this section and the bullets after it disagree about look and layout, this section wins. Honesty, privacy and the heading-weight rule still apply.

**Background**
- Build a gradient from a light and a dark shade of the product's brand colours (the hex values in its Colours section). No colours outside that palette.
- Match the brand's own appearance: a dark-led brand gets a deep gradient with white type, a light-led brand a light gradient with dark type. The product file says which.
- Any glow, tint or pool of light uses the same palette, never a new hue.
- Add one faint detail layer where it suits the subject: a low-contrast grid, a pattern of rounded tiles, or a soft pool of light. It must never compete with the copy.

**The floating card**
- The main content (the product screenshot, or a drawn card when there is no screenshot) sits on **one floating card**: rounded corners (about 28 to 40 px at 1080 wide), a 1 to 2 px subtle edge highlight (light inner border), and a soft, wide, low-opacity shadow.
- Behind it, **one offset translucent glass panel**: same shape family, shifted down and sideways, tilted a few degrees, with a thin lighter rim and a frosted semi-transparent fill. It shows around the edges of the card and never covers the card or any text.
- Perspective is for the backing layers and decorative surfaces only (the glass panel, a tile pattern). The card face and all text stay flat and front-facing.
- When a real screenshot exists, it **is** the card face: keep its labels, values and structure, crop only to what matters, round its corners to match the card. Never redraw or edit what it shows. With no screenshot, build a clean card from real rules or data and label made-up values "Example".
- A checklist, comparison or explainer gets a front-facing card with clear rows. Content that naturally breaks into standalone items gets individual floating cards.

**Composition**
- One visual dominates. Portrait and square: copy stacked above the card, the card filling the lower half. Landscape: copy on the left, card on the right.
- Large high-contrast headline readable at phone size. Hierarchy: logo, headline, optional one supporting line, card, optional CTA. Generous spacing, everything inside the safe margin.
- A dense post gets simpler decoration and more canvas for content, never less content.

**Content on the image**
- The post's hook as the headline, at most one supporting line, and a CTA only if the post supplies one. Use the supplied wording exactly, punctuation included. Resize to fit; do not reword.
- Nothing that was not supplied: no extra taglines, claims, badges, ratings, icons or branding, and no empty placeholder fields.
- The logo is the real file in its own proportions and colours (section 4), in the variant that suits the background.

Before saving, look at the PNG: headline, logo, card and every supplied line complete and legible at phone size; glass panel and pattern clear of the copy; gradient and glow in brand colours only.


- **Colours** come from the repo's design tokens (`DESIGN.md`, `design.md`, `src/index.css`), not from guesses. Use the product's brand colour once or twice (headline accent, a key shape) on a clean background.
  - Each product's colours are in `products/<product>/product.md` under **Colours**.
- **Show the product, explain the idea.** A good image makes the post's point on its own: a diagram, a real UI crop, or a labelled before/after. A headline floating on a plain background is not enough.
- **Prefer real screenshots** of the live product (production site, current version). Playwright with `channel="chrome"` works for this. The product file lists which public pages show real product UI and how to capture them. Don't reuse old screenshots from repos. If the screen needs a login, or the product has no public deployment, ask the user for access or a test account. Until then, build the image from a drawn diagram of real rules or data rather than inventing UI. Crop to the part that matters and keep it legible at feed size.
- **Data safety** comes from the product file: never show real staff, student or customer data, and use made-up examples, labelled "Example" or "Sample data".
- If you draw a mock-up instead of a screenshot, label made-up values as "Example" so the image can't be read as real data.
- Add one short caption or label on each diagram part so a stranger can follow it without reading the post.
- Check the render before saving: no clipped text, no overlap, nothing inside the safe margin, the logo is the real file, and the headline font is the right one.

## 6. Post text (`post.md`)

The text is what builds trust, so write it carefully and let the post show what the product does. Each platform file (`platforms/<platform>.md`) sets length, structure, hashtags and links. The rules below apply everywhere.

- **Pick one feature.** The post is about a single thing the product really does today. Check it in the repo (`PRODUCT.md`, `README.md`, the code) and on the live site. If you can't point to where the product does it, don't write it.
- **Open with the problem the reader already has**, in one short line. No greeting, no "We're excited to announce".
- **Explain how the feature works in plain words**, with one concrete detail or example that only someone who knows the product would give. Then say why it matters to the reader.
- **Voice:** plain, specific and calm, like an engineer explaining their own work. No hype words (revolutionary, game-changing, unlock, supercharge, seamless, powerful, cutting-edge). No exclamation marks. Emoji only where the platform file allows it.
- **Honesty:** no invented numbers, customers, testimonials, benchmarks or "saves X hours". Never claim a feature that isn't live. Examples are fine if they're clearly examples.
- **Check it reads clean:** no filler, no repeated points, no sentence that could be about any product. Read it as the target reader and ask "so what?" of every line.
- The text and the image should say the same thing. The image headline is the hook, the post is the explanation.
- **One post per platform.** Don't paste the same text everywhere. Rewrite it for the platform's audience and format, but keep the facts identical.

### Per-product rules

Audience, voice, claims to avoid and data never to show are in `products/<product>/product.md`. Read the whole product folder (`product.md`, `topics.md` and any other `.md` files in it) before writing. Those rules override anything generic here.

## 7. Process, step by step

1. Run the tracker command (see the top of this file) and read the product folder. Choose a topic not already covered for that product on that platform, preferably one from `products/<product>/topics.md`. The same topic can be used on several platforms, but register each platform separately.
2. Confirm the feature in the repo and on the live site.
3. Write `post.md` following section 6 and the platform file.
4. Build the image following sections 2 to 5 and the platform file, render it, and look at the PNG.
5. Save both files in `content/<platform>/<product>/<YYYY-MM-DD>/`.
6. Register the post, once per platform:

```
node server/cli.js register --platform linkedin --product leafline --date 2026-11-02 --format landscape \
  --topic "Why watering every Sunday kills plants" --angle "Schedules that follow the plant" \
  --status draft --notes "Image is a drawn schedule card labelled Example"
```

   This writes `meta.json` and updates the app's database. Use `--status draft` for finished work awaiting review.

## 8. Final checklist

If an item can't be ticked because a file is out of date, say which file and section to fix: platform sizes and text rules in `platforms/<platform>.md`, fonts, logos and claims in `products/<product>/product.md`, general rules here.

- [ ] Folder is `content/<platform>/<product>/<date>/` with `post.md` and `post.png`
- [ ] PNG is exactly the chosen format's size, with that format's safe margin, and the post is registered with `--format`
- [ ] Fonts are the product's fonts and `render.py` confirmed they loaded
- [ ] The logo is the real file from the repo, not text
- [ ] Image shows or explains the feature, with example values labelled
- [ ] Text follows the platform file's length and format, with one feature and no invented claims
- [ ] Topic is new for that platform, and the post is registered
