// Translate the shared job brief into the selected CLI's workflow.
export function prepareBrief(provider, brief) {
  if (provider === 'claude') return brief;
  if (provider !== 'codex') throw new Error(`Unknown generation provider: ${provider}`);
  return `Read AGENTS.md before starting. For a post generation or regeneration job, follow the social-manager workflow described there. For a planning job, follow the JSON-only output contract in the brief instead.\n\n${brief}`;
}
