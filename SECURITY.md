# Security policy

## How Social Studio is meant to run

Social Studio is a single-user tool for one machine. Its server:

- binds to `127.0.0.1` only (set by `HOST` in `server/index.js`), and has **no login**;
- starts an AI agent CLI (Claude Code or Codex) **with file and shell access** inside the repository folder, and runs local tools (Python, ffmpeg, Chrome) on files you give it.

So treat the app like a terminal window: **never expose port 4400 (or 5173) to a network**, a tunnel or a reverse proxy. Anyone who can reach it can make the agent run commands as you.

Other things to know:

- Agent prompts include the content of your context files, your briefs and your scripts. Only put in them what you are happy to send to your AI provider.
- Pages captured with `tools/shot.py` and B-roll screenshots are loaded in a real Chrome. Capture only sites you trust; only `http` and `https` URLs are accepted.
- Uploaded media is checked with `ffprobe` and size limits, but it is still processed by ffmpeg and Pillow. Keep them up to date.

## Supported versions

Only the latest commit on the default branch is supported. Please update before reporting.

## Reporting a vulnerability

Please report security issues **privately**, not in a public issue: use the repository's **Security > Report a vulnerability** form on GitHub. Include the steps to reproduce, what an attacker could do, and the commit you tested.

You can expect an acknowledgement within a week. We will agree on a fix and a disclosure date with you, and credit you in the release notes unless you prefer otherwise.
