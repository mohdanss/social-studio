import React from 'react';
import { ChartLineUp } from '@phosphor-icons/react';
import { RuleLink, contextHref } from '../../ui.jsx';

export default function Sources({ platforms }) {
  return (
    <footer aria-label="Sources" className="space-y-3 border-t border-white/10 pt-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="eyebrow">Where this comes from</span>
        <RuleLink href={contextHref('shared')} tip="Fonts, logos, honesty rules and the final checklist">Edit shared rules</RuleLink>
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1"><span className="text-xs text-gray-500">Platform rules:</span>
          {platforms.map((p) => <RuleLink key={p.slug} href={contextHref(`platform/${p.slug}`)} tip={`Sizes, text limits and format for ${p.label}`}>{p.label}</RuleLink>)}</span>
        <RuleLink href={contextHref('calendar')} tip="The 12-week plan">Content calendar</RuleLink>
        <RuleLink href="#/context" tip="The command that launches Claude is at the bottom of Context">Generation command</RuleLink>
      </div>
      <p className="flex items-center gap-2 text-xs text-gray-500"><ChartLineUp size={14} aria-hidden="true" />Analytics are not connected yet, so this page shows what the pipeline knows: posts, dates and jobs. It has no reach or engagement figures.</p>
    </footer>
  );
}
