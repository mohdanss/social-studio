# Social Studio

Local, AI-assisted pipeline for social posts and short videos. See README.md for the layout and setup.

- Run Claude Code from this directory. The agents in `.claude/agents/` (social-manager, social-writer, social-designer) and all their paths are relative to it.
- Guidance lives in `context/` (shared rules, platform files, post types, per-product folders). Posts live in `content/<platform>/<product>/<YYYY-MM-DD>/`. Fix rules at the source in `context/`, not in individual posts.
- Register every post with `node server/cli.js register ...`; check history with `node server/cli.js tracker --product <slug>`.
- Never publish anything. Posts are saved as drafts for a human to review.
- Keep working files (HTML, raw screenshots) in the scratchpad, not in the repo.
- Faceless videos (README "Faceless videos"): when someone hands you a script, register a `faceless-video` post, save the script with `python3 tools/faceless.py init <folder> --preset <p> --script-file <file>`, lay it out as the faceless-writer agent in ADAPT mode (their words unchanged), pass `python3 tools/faceless.py check`, then render a draft. Never change their wording without saying so.
