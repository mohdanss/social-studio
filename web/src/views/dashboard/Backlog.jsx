import React from 'react';
import { Lightbulb, WarningCircle } from '@phosphor-icons/react';
import { ProductDot, RuleLink, productHref } from '../../ui.jsx';
import { Section, Skel, generateHref } from './shared.jsx';

export default function Backlog({ data, products, lowAt }) {
  if (!data) return <Section id="backlog" title="Topic backlog"><Skel className="h-[220px]" /></Section>;
  return (
    <Section id="backlog" title="Topic backlog" sub="Planned topics not yet used in a post.">
      <ul className="space-y-3">
        {data.map((b) => {
          const pr = products.find((p) => p.slug === b.product);
          const pct = b.total ? Math.round((b.used / b.total) * 100) : 0;
          return (
            <li key={b.product} className="rounded-xl border border-white/10 bg-surface-2/50 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-bold"><ProductDot color={pr?.accent} /><span className="truncate">{pr?.name || b.product}</span></span>
                <a href={productHref(b.product, 'topics.md')} data-tip="Open this product's topics.md" className="shrink-0 text-xs font-semibold tabular-nums text-gray-300 hover:text-primary hover:underline">{b.remaining} left · {b.used} of {b.total} used</a>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10" role="img" aria-label={`${b.used} of ${b.total} topics used`}><div className="h-full rounded-full bg-gray-400" style={{ width: `${pct}%` }} /></div>
              {b.next ? <p className="mt-2 line-clamp-2 text-xs text-gray-400"><span className="font-semibold text-gray-300">Next:</span> {b.next.title}</p> : <p className="mt-2 text-xs text-gray-400">{b.total ? 'Every planned topic has been used.' : 'No topics planned yet.'}</p>}
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2">
                {b.next && <a className="btn btn-sm" href={generateHref({ product: b.product, topic: b.next.title, guidance: [b.next.text && `Writing guidance: ${b.next.text}`, b.next.image && `Image guidance: ${b.next.image}`].filter(Boolean).join('\n') })}><Lightbulb size={13} aria-hidden="true" />Use next topic</a>}
                {b.low && <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-warn-ink"><WarningCircle size={14} weight="bold" aria-hidden="true" />{b.remaining === 0 ? 'Out of topics' : `Only ${b.remaining} unused (aim for ${lowAt}+)`}
                  <RuleLink href={productHref(b.product, 'topics.md')} tip="Add topics to this product's backlog">Add topics</RuleLink></span>}
              </div>
            </li>
          );
        })}
        {data.length === 0 && <li className="py-6 text-center text-xs text-gray-500">No products yet.</li>}
      </ul>
    </Section>
  );
}
