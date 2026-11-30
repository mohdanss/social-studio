# Social Studio

Run commands from this directory. Shared guidance lives in `context/`; finished posts live in `content/`. Save posts as drafts for human review. Never publish.

## Post generation and regeneration

Read `.claude/agents/social-manager.md` as the workflow reference, `.claude/agents/social-writer.md` for writing, and `.claude/agents/social-designer.md` for images. These files are the shared source of workflow rules; their Claude front matter is not Codex configuration.

Perform the manager, writer, and designer stages sequentially yourself. References to invoking named agents mean follow that role's instructions. References to the Read tool for PNGs mean use your image-viewing tool. Use a temporary directory under `/tmp` as the scratchpad for HTML and screenshots.

Follow the brief's exact folders, image dimensions, and regeneration scope. Check the tracker, verify product facts, write text, render images with `tools/render.py`, inspect each PNG, and register finished posts through `node server/cli.js register ... --status draft`. Report missing access or rendering failures instead of claiming completion.

## Content planning

When the brief requests a JSON plan, read its specified context and write only the requested output file. The post generation workflow above applies only when creating or regenerating posts.

## Video edit planning

When the brief says to use the social-editor agent, read `.claude/agents/social-editor.md` and `context/video-style.md` and follow them yourself. In PLAN mode it is planning only: write `<post folder>/edit/edit.json`, validate it with `python3 tools/edit_plan.py check <post folder>`, and never render or publish. In REVIEW mode, follow the "REVIEW mode" section of the agent file: look at the QA pictures with your image-viewing tool, fix framing in `edit.json`, confirm with one draft render, and never render the final `post.mp4`. The post generation workflow above does not apply.

## Faceless video scripts

When the brief says to use the faceless-writer agent, read `.claude/agents/faceless-writer.md`, `context/faceless-style.md` and the top of `tools/faceless_lib.py`, and follow them yourself. Write only `<post folder>/faceless/script.json` (and `post.md` when the mode asks for it), validate with `python3 tools/faceless.py check <post folder>`, and never render, register or publish. The post generation workflow above does not apply.
