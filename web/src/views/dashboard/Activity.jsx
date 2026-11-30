import React from 'react';
import { Check, CalendarCheck, CircleNotch, Lightbulb, PaperPlaneTilt, PencilSimple, Robot, Warning } from '@phosphor-icons/react';
import { PlatformBadge, ProductDot } from '../../ui.jsx';
import { Section, Skel, relTime } from './shared.jsx';

const ICON = { idea: Lightbulb, drafting: CircleNotch, draft: PencilSimple, approved: Check, scheduled: CalendarCheck, posted: PaperPlaneTilt, job_done: Robot, job_failed: Warning, job_cancelled: Warning };

export default function Activity({ data, days, products, platforms, now, openPost, openJob }) {
  if (!data) return <Section id="activity" title="Recent activity"><div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skel key={i} className="h-10" />)}</div></Section>;
  const prod = (s) => products.find((p) => p.slug === s);
  const plat = (s) => platforms.find((p) => p.slug === s)?.label || s;
  return (
    <Section id="activity" title="Recent activity" sub="Each post's latest change, and finished jobs.">
      {data.length === 0 ? <p className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-gray-500">No activity in the last {days} days.</p> : (
        <ul className="divide-y divide-white/10">
          {data.map((e) => {
            const Icon = ICON[e.type] || Check;
            const open = e.job_id ? () => openJob(e.job_id) : () => openPost(e.post_id);
            return (
              <li key={`${e.type}-${e.post_id ?? e.job_id}`}>
                <button onClick={open} data-tip={e.job_id ? 'Open this job log' : 'Open this post'} className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-white/[.04]">
                  <Icon size={16} className="shrink-0 text-gray-400" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">{e.label}{e.job_id ? ` (job #${e.job_id})` : ''}{e.topic ? `: ${e.topic}` : ''}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                      {e.platform && <PlatformBadge slug={e.platform} label={plat(e.platform)} showLabel={false} className="scale-90" />}
                      {e.product && <span className="inline-flex items-center gap-1.5"><ProductDot color={prod(e.product)?.accent} />{prod(e.product)?.name || e.product}</span>}
                    </span>
                  </span>
                  <time dateTime={e.at} className="shrink-0 text-xs tabular-nums text-gray-500">{relTime(e.at, now)}</time>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
