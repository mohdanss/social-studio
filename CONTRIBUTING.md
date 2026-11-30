# Contributing to Social Studio

Thanks for helping. This guide covers how to set up, what a good change looks like, and how to get it merged.

## Ways to help

- **Report a bug** or **suggest a feature** with the issue templates.
- **Improve the context**: better platform rules, post types, faceless presets or themes are as valuable as code.
- **Fix an issue**: look for `good first issue` and `help wanted`.
- **Share a theme or preset**: a new file in `faceless/themes/` or `faceless/presets/` is a small, self-contained pull request.

For anything large (a new screen, a new platform publisher, a change to the file layout), open an issue first so we can agree on the approach before you write it.

## Set up

1. Fork and clone, then `npm install`.
2. Follow [Requirements](README.md#requirements) and, for video work, [Video setup](README.md#video-setup).
3. `npm run dev` runs the API on :4400 and the app on :5173 with hot reload. `npm run build && npm start` runs the production build on :4400.

You do not need an AI account to work on most of the app: the tests use a fake agent command, and the demo product gives every screen something to show.

## Project shape

- `context/` and `faceless/` are **data**: markdown and JSON the agents and the app read. Keep rules in these files, not hard-coded in prompts or components.
- `server/` is the Express API, the job runner and the CLI the agents call (`node server/cli.js`).
- `tools/` holds Python tools for rendering and video. They are command-line programs first; the server calls them, it never re-implements their logic.
- `web/` is the React app (Vite, Tailwind).
- `.claude/agents/` holds the agent instructions; `.codex/agents/` and `AGENTS.md` adapt them for Codex. Change both when you change an agent.

## Making a change

- **Keep files the source of truth.** Posts live in `content/`, the database is only an index. A change must survive `rm db/studio.db` and a restart.
- **Validate at the edges.** Anything written from the app or an agent goes through the same checks (`tools/faceless.py check`, `tools/edit_plan.py check`, the server's validators). Add to those checks rather than trusting input.
- **Never publish, never bypass review.** Features must leave posts as drafts for a person.
- **Write for the people using it.** Interface text and error messages are plain, specific and say what to do next.
- **Match the style around you.** Small modules, comments that explain *why*, no new dependencies without a reason in the pull request.

## Tests

```sh
node --test tests/*.test.js
~/.local/whisper-venv/bin/python -m unittest discover tests
npm run build
```

Add a test with every bug fix and every new behaviour. Tests must not need an AI account, the network or a GPU; the Node tests copy the app into a temporary folder so they never touch your posts. Please do not add browser end-to-end suites to CI: check UI changes by hand and describe what you checked in the pull request.

## Pull requests

- One topic per pull request, with a description of what changed and why, and screenshots for UI changes.
- Tests and the build pass.
- Docs updated: the README, the relevant `context/` file, or the docstring at the top of the tool you changed.
- No secrets, personal data, real customer content or media you do not have the rights to.
- By contributing, you agree that your contribution is licensed under the [MIT licence](LICENSE).

## Commit messages

Use the imperative mood ("Add a square format for Threads"), keep the first line under about 70 characters, and explain the reason in the body when it is not obvious.
