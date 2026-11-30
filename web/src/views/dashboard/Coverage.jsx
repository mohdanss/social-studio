import React from 'react';
import { Sparkle } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { PlatformBadge, ProductDot } from '../../ui.jsx';
import { FRESHNESS, Section, Skel, generateHref, pipelineHref, shortDate } from './shared.jsx';

export default function Coverage({ data, products, platforms }) {
  if (!data) return <Section id="coverage" title="Coverage"><Skel className="h-[220px]" /></Section>;
  const t = data.thresholds;
  const prod = (s) => products.find((p) => p.slug === s);
  const plat = (s) => platforms.find((p) => p.slug === s)?.label || s;
  const quiet = data.quiet.filter((q) => q.state === 'stale' || q.state === 'ageing');
  const never = data.quiet.filter((q) => q.state === 'none');
  return (
    <Section id="coverage" title="Coverage" sub="When each product last posted on each platform. Pick a cell to generate for it.">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <table className="w-full min-w-[600px] table-fixed border-separate border-spacing-1.5 text-left">
          <caption className="sr-only">Last posted date and posts in the pipeline, by product and platform</caption>
          <thead>
            <tr>
              <th scope="col" className="w-28"><span className="sr-only">Product</span></th>
              {platforms.map((p) => <th key={p.slug} scope="col" className="pb-1 pl-1 text-left font-normal"><PlatformBadge slug={p.slug} label={p.label} /></th>)}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.product}>
                <th scope="row" className="pr-2 text-left align-middle">
                  <a href={pipelineHref({ product: r.product })} data-tip={`Open ${prod(r.product)?.name} in the pipeline`} className="flex items-center gap-2 text-[13px] font-bold hover:underline"><ProductDot color={prod(r.product)?.accent} />{prod(r.product)?.name || r.product}</a>
                </th>
                {r.cells.map((c) => {
                  const f = FRESHNESS[c.state];
                  const ago = c.days_since === 0 ? 'today' : `${c.days_since} day${c.days_since === 1 ? '' : 's'} ago`;
                  const when = c.last_posted ? `Last posted ${shortDate(c.last_posted)}, ${ago}` : 'Never posted';
                  const extra = c.posted_in_range ? `${c.posted_in_range} posted in the last ${data.days} days` : `none posted in the last ${data.days} days`;
                  return (
                    <td key={c.platform} className="p-0 align-top">
                      <a href={generateHref({ product: r.product, platform: c.platform })} aria-label={`${prod(r.product)?.name}, ${plat(c.platform)}: ${f.label}. ${when}. ${c.pipeline} in the pipeline. Generate a post.`}
                        data-tip={`${when}; ${extra}. Generate a ${plat(c.platform)} post for ${prod(r.product)?.name}`}
                        className={cn('flex h-[84px] flex-col justify-between rounded-lg border p-2.5 transition-colors hover:brightness-95 focus-visible:brightness-95', f.tone, f.ring)}>
                        <span className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-bold"><f.Icon size={13} weight="bold" aria-hidden="true" className="shrink-0" />{f.label}</span>
                        <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-gray-300">{c.last_posted ? `${shortDate(c.last_posted)} · ${c.days_since}d ago` : 'Never posted'}</span>
                        <span className="whitespace-nowrap text-[11px] tabular-nums text-gray-500">{c.pipeline} in pipeline</span>
                      </a>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.rows.length === 0 && <p className="py-6 text-center text-xs text-gray-500">No products yet. Add one under Products.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-gray-500">
        {['fresh', 'ageing', 'stale', 'none'].map((k) => { const f = FRESHNESS[k]; return <span key={k} className="inline-flex items-center gap-1.5"><f.Icon size={13} weight="bold" aria-hidden="true" />{f.label}: {k === 'fresh' ? `up to ${t.fresh} days` : k === 'ageing' ? `up to ${t.ageing} days` : k === 'stale' ? `over ${t.ageing} days` : 'nothing posted yet'}</span>; })}
      </div>
      {(quiet.length > 0 || never.length > 0) && (
        <ul className="mt-3 space-y-1 border-t border-white/10 pt-3 text-[13px] text-gray-300">
          {quiet.map((q) => <li key={q.platform}><a className="underline decoration-white/25 underline-offset-2 hover:text-primary" href={generateHref({ platform: q.platform })}>{q.label} has been quiet for {q.days_since} days.</a></li>)}
          {never.length > 0 && <li>Nothing posted yet on {never.map((q) => q.label).join(', ')}. <a className="inline-flex items-center gap-1 font-semibold underline decoration-white/25 underline-offset-2 hover:text-primary" href={generateHref({ platform: never[0].platform })}><Sparkle size={12} aria-hidden="true" />Start with {never[0].label}</a></li>}
        </ul>
      )}
    </Section>
  );
}
