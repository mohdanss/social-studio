#!/usr/bin/env bash
# Social Studio launcher.
#
#   ./social.sh app         start the web app (installs and builds on first run), then open it
#   ./social.sh             ask what to make in the terminal, then open Claude Code with the brief
#   ./social.sh --dry-run   ask the questions and print the brief, without starting Claude
#   ./social.sh --codex    use Codex (default: Claude; --claude selects Claude explicitly)
#   ./social.sh --print     run the selected provider non-interactively and exit when done
#
# The app lives in this repo (React + Express + SQLite). Platforms, products and post types are
# read from context/, so a new folder or file there shows up here and in the app.
# Needs: node 20+, the selected `claude` or `codex` CLI on PATH (for generation), python3 with playwright and
# Google Chrome (for images).

set -euo pipefail
cd "$(dirname "$0")"

MODE="ask"
DRY_RUN=0
PRINT_MODE=0
PROVIDER="${SOCIAL_PROVIDER:-claude}"
for arg in "$@"; do
  case "$arg" in
    app) MODE="app" ;;
    --dry-run) DRY_RUN=1 ;;
    --print) PRINT_MODE=1 ;;
    --codex) PROVIDER="codex" ;;
    --claude) PROVIDER="claude" ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (try --help)" >&2; exit 1 ;;
  esac
done

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
die() { echo "Error: $1" >&2; exit 1; }

# --- app mode --------------------------------------------------------------
if [ "$MODE" = "app" ]; then
  command -v node >/dev/null 2>&1 || die "node not found. Install Node 20 or newer."
  if [ ! -d node_modules ]; then bold "Installing dependencies (first run)"; npm install; fi
  if [ ! -f web/dist/index.html ] || [ -n "$(find web/src web/index.html -newer web/dist/index.html -print -quit 2>/dev/null)" ]; then
    bold "Building the web app"; npm run build
  fi
  PORT="${PORT:-4400}"
  bold "Starting Social Studio on http://127.0.0.1:${PORT}"
  ( sleep 2; { command -v open >/dev/null 2>&1 && open "http://127.0.0.1:${PORT}"; } || true ) &
  exec env PORT="$PORT" node server/index.js
fi

case "$PROVIDER" in claude|codex) ;; *) die "SOCIAL_PROVIDER must be claude or codex" ;; esac

# --- terminal mode: preflight ---------------------------------------------
if [ "$DRY_RUN" -eq 0 ]; then
  command -v "$PROVIDER" >/dev/null 2>&1 || die "the $PROVIDER CLI is not on PATH. Install it and sign in, or use --dry-run."
fi
command -v python3 >/dev/null 2>&1 || die "python3 not found."
if ! python3 -c "import playwright" >/dev/null 2>&1; then
  echo "Warning: python3 'playwright' is missing, so images can't be rendered. Install with: pip3 install playwright" >&2
fi
if [ ! -d "/Applications/Google Chrome.app" ] && ! command -v google-chrome >/dev/null 2>&1; then
  echo "Warning: Google Chrome not found, so images can't be rendered." >&2
fi
[ -f context/shared.md ] || die "context/shared.md is missing. Run this from the repo root (the folder that holds social.sh)."

# Platforms, products and post types come from the context folders.
PLATFORMS=(); while IFS= read -r f; do PLATFORMS+=("$(basename "$f" .md)"); done < <(ls context/platforms/*.md 2>/dev/null)
PRODUCTS=();  while IFS= read -r d; do n="$(basename "$d")"; case "$n" in _*) ;; *) PRODUCTS+=("$n") ;; esac; done < <(ls -d context/products/*/ 2>/dev/null)
TYPES=();     while IFS= read -r f; do TYPES+=("$(basename "$f" .md)"); done < <(ls context/post-types/*.md 2>/dev/null)
[ "${#PLATFORMS[@]}" -gt 0 ] || die "no platforms found in context/platforms/"
[ "${#PRODUCTS[@]}" -gt 0 ] || die "no products found in context/products/"

# --- platforms -------------------------------------------------------------
bold "Platforms"
i=1; for p in "${PLATFORMS[@]}"; do echo "  $i) $p"; i=$((i+1)); done
echo "  a) all"
read -r -p "Choose one or more (e.g. 1,3 or a) [1]: " pl_in
pl_in="${pl_in:-1}"
SEL_PLATFORMS=()
if [ "$pl_in" = "a" ] || [ "$pl_in" = "all" ]; then
  SEL_PLATFORMS=("${PLATFORMS[@]}")
else
  IFS=', ' read -r -a nums <<< "$pl_in"
  for n in "${nums[@]}"; do
    [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le "${#PLATFORMS[@]}" ] || die "bad platform choice: $n"
    SEL_PLATFORMS+=("${PLATFORMS[$((n-1))]}")
  done
fi

# --- product ---------------------------------------------------------------
echo
bold "Product"
i=1; for p in "${PRODUCTS[@]}"; do echo "  $i) $p"; i=$((i+1)); done
read -r -p "Choose one [1]: " pr_in
pr_in="${pr_in:-1}"
[[ "$pr_in" =~ ^[0-9]+$ ]] && [ "$pr_in" -ge 1 ] && [ "$pr_in" -le "${#PRODUCTS[@]}" ] || die "bad product choice: $pr_in"
PRODUCT="${PRODUCTS[$((pr_in-1))]}"

# --- post type -------------------------------------------------------------
echo
bold "Post type"
ACTIVE=()
for t in "${TYPES[@]}"; do
  if grep -q '^status: active' "context/post-types/$t.md"; then ACTIVE+=("$t"); fi
done
[ "${#ACTIVE[@]}" -gt 0 ] || ACTIVE=(image)
i=1; for t in "${ACTIVE[@]}"; do echo "  $i) $t"; i=$((i+1)); done
read -r -p "Choose one [1]: " ty_in
ty_in="${ty_in:-1}"
[[ "$ty_in" =~ ^[0-9]+$ ]] && [ "$ty_in" -ge 1 ] && [ "$ty_in" -le "${#ACTIVE[@]}" ] || die "bad type choice: $ty_in"
POST_TYPE="${ACTIVE[$((ty_in-1))]}"

# --- topic, date, extras ---------------------------------------------------
echo
bold "Topic"
echo "Describe the feature or angle. Leave blank and the agent will suggest one from context/products/$PRODUCT/topics.md that has not been used yet."
read -r -p "> " TOPIC

TODAY="$(date +%Y-%m-%d)"
echo
read -r -p "Post date [$TODAY]: " POST_DATE
POST_DATE="${POST_DATE:-$TODAY}"
[[ "$POST_DATE" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || die "date must look like 2026-11-05"

echo
read -r -p "Live page to screenshot, if any (URL, blank to let the agent choose): " SHOT_URL

echo
read -r -p "What to produce: 1) text + image  2) text only  3) image only [1]: " WHAT_IN
case "${WHAT_IN:-1}" in
  1) WHAT="text and image" ;;
  2) WHAT="text only (no image)" ;;
  3) WHAT="image only (post.md already exists and the image must match it)" ;;
  *) die "bad choice: $WHAT_IN" ;;
esac

echo
read -r -p "Anything else the agent should know (tone, angle, things to avoid): " NOTES

# --- build the brief -------------------------------------------------------
PLATFORM_LIST=""
for p in "${SEL_PLATFORMS[@]}"; do PLATFORM_LIST="${PLATFORM_LIST:+$PLATFORM_LIST, }$p"; done
FOLDERS=""
for p in "${SEL_PLATFORMS[@]}"; do FOLDERS="${FOLDERS}- content/${p}/${PRODUCT}/${POST_DATE}/ (add a -b, -c suffix if that folder already holds a post)
"; done

BRIEF="Use the social-manager agent for this job. Follow context/shared.md, the matching file in context/platforms/, context/post-types/${POST_TYPE}.md and everything in context/products/${PRODUCT}/. Run \`node server/cli.js tracker --product ${PRODUCT}\` first.

Brief
- Platforms: ${PLATFORM_LIST}
- Product: ${PRODUCT}
- Post type: ${POST_TYPE}
- Topic: ${TOPIC:-<none given: suggest one from context/products/${PRODUCT}/topics.md that this product has not used on these platforms, and tell me which you picked>}
- Produce: ${WHAT}
- Live page to screenshot: ${SHOT_URL:-<none given: choose the best public page from the product file, or draw a diagram if a login is needed>}
- Notes: ${NOTES:-<none>}

Post folders:
${FOLDERS}
Write post.md and post.png into those folders, then register each one with \`node server/cli.js register ... --status draft\`. Reply with the folders, the hook for each platform, and anything I need to check or provide (for example a login for a live screenshot)."

if [ "$PROVIDER" = "codex" ]; then
  BRIEF="Read AGENTS.md and follow its sequential post generation workflow. ${BRIEF}"
fi

echo
bold "Brief"
echo "------------------------------------------------------------"
echo "$BRIEF"
echo "------------------------------------------------------------"

if [ "$DRY_RUN" -eq 1 ]; then
  echo "(dry run: not starting generation provider)"
  exit 0
fi

read -r -p "Start now? [Y/n]: " GO
case "${GO:-Y}" in
  n|N) echo "Cancelled."; exit 0 ;;
esac

if [ "$PROVIDER" = "codex" ]; then
  if [ "$PRINT_MODE" -eq 1 ]; then
    printf '%s\n' "$BRIEF" | codex exec --sandbox workspace-write -
    exit $?
  fi
  exec codex --sandbox workspace-write "$BRIEF"
fi
if [ "$PRINT_MODE" -eq 1 ]; then
  exec claude -p "$BRIEF"
else
  exec claude "$BRIEF"
fi
