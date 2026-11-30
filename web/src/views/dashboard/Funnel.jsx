import React from 'react';
import { CaretRight, Info } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { STATUS, StatusDot } from '../../ui.jsx';
import { Section, Skel, pipelineHref } from './shared.jsx';

export default function Funnel({ data, product }) {
  if (!data) return <Section id="funnel" title="Pipeline health"><Skel className="h-[112px]" /></Section>;
  const max = Math.max(1, ...data.stages.map((s) => s.count));
  return (
    <Section id="funnel" title="Pipeline health" sub={`Open work is counted in full. Posted covers the last ${data.days} days.`}>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {data.stages.map((s, i) => {
          const slow = data.bottleneck === s.status;
          return (
            <li key={s.status} className="relative">
              <a href={pipelineHref({ status: s.status, product })} data-tip={`Open ${STATUS[s.status].label.toLowerCase()} posts in the pipeline`}
                className={cn('flex h-full flex-col gap-2 rounded-xl border bg-surface-2/50 p-3.5 transition-colors hover:border-primary', slow ? 'border-warn/60' : 'border-white/10')}>
                <span className="flex items-center gap-2 text-xs font-semibold text-gray-300"><StatusDot status={s.status} />{STATUS[s.status].label}</span>
                <span className="font-display text-4xl leading-none tabular-nums">{s.count}</span>
                <span className="h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true"><span className="block h-full rounded-full bg-gray-400" style={{ width: `${(s.count / max) * 100}%` }} /></span>
                {slow && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-warn-ink"><Info size={12} weight="bold" aria-hidden="true" />Slowest step</span>}
              </a>
              {i < data.stages.length - 1 && <CaretRight size={12} aria-hidden="true" className="absolute -right-2.5 top-1/2 hidden -translate-y-1/2 text-gray-500 lg:block" />}
            </li>
          );
        })}
      </ol>
      {data.notes.length > 0 && (
        <ul className="mt-4 space-y-1.5">
          {data.notes.map((n) => (
            <li key={n.text} className="flex items-start gap-2 text-[13px] text-gray-300"><Info size={15} className="mt-px shrink-0 text-warn-ink" aria-hidden="true" />
              {n.status ? <a className="underline decoration-white/25 underline-offset-2 hover:text-primary" href={pipelineHref({ status: n.status, product })}>{n.text}</a> : n.text}</li>
          ))}
        </ul>
      )}
    </Section>
  );
}
