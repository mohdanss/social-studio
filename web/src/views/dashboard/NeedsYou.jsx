import React from 'react';
import { ArrowRight, CalendarPlus, CheckCircle, FrameCorners, Hourglass, PaperPlaneTilt, PencilSimple, Sparkle, XCircle } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { PlatformBadge, ProductDot } from '../../ui.jsx';
import { Section, Skel, generateHref, pipelineHref, relTime } from './shared.jsx';

const KIND = {
  due: { label: 'Due to post', Icon: PaperPlaneTilt, edge: 'border-l-warn', chip: 'bg-warn/15 text-warn-ink' },
  stuck: { label: 'Stuck drafting', Icon: Hourglass, edge: 'border-l-danger', chip: 'bg-danger/10 text-danger' },
  failed: { label: 'Generation stopped', Icon: XCircle, edge: 'border-l-danger', chip: 'bg-danger/10 text-danger' },
  draft: { label: 'Needs review', Icon: PencilSimple, edge: 'border-l-gray-500', chip: 'bg-white/[.07] text-gray-300' },
  mismatch: { label: 'Wrong image size', Icon: FrameCorners, edge: 'border-l-warn', chip: 'bg-warn/15 text-warn-ink' },
  approved: { label: 'Needs a date', Icon: CalendarPlus, edge: 'border-l-gray-500', chip: 'bg-white/[.07] text-gray-300' },
};
const MORE = { due: ['scheduled', 'due posts'], draft: ['draft', 'drafts'], approved: ['approved', 'approved posts'], stuck: [null, 'stuck posts'], failed: [null, 'stopped jobs'], mismatch: [null, 'image size problems'] };

function detail(it, now) {
  switch (it.kind) {
    case 'due': return `Was due ${relTime(it.since, now)}`;
    case 'stuck': return `No progress for ${relTime(it.since, now).replace(' ago', '')}`;
    case 'failed': return `Job #${it.job_id} ${it.job_status} ${relTime(it.since, now)}${it.posts > 1 ? `, ${it.posts} posts unfinished` : ''}`;
    case 'draft': return `Waiting ${relTime(it.since, now).replace(' ago', '')}`;
    case 'mismatch': return `Image is ${it.actual}, ${it.expected} expected`;
    default: return 'Approved, no date set';
  }
}

export default function NeedsYou({ data, products, platforms, now, openPost, openJob, onGenerate }) {
  if (!data) return <Section id="needs" title="Needs you now"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skel key={i} className="h-[132px]" />)}</div></Section>;
  const prod = (s) => products.find((p) => p.slug === s);
  const plat = (s) => platforms.find((p) => p.slug === s)?.label || s;
  const shownBy = data.items.reduce((m, it) => ({ ...m, [it.kind]: (m[it.kind] || 0) + 1 }), {});
  const more = Object.keys(KIND).map((k) => [k, (data.counts[k] || 0) - (shownBy[k] || 0)]).filter(([, n]) => n > 0);
  return (
    <Section id="needs" title="Needs you now" sub={data.total ? `${data.total} item${data.total === 1 ? '' : 's'}, most urgent first.` : undefined}>
      {data.total === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/10 px-4 py-10 text-center">
          <CheckCircle size={28} className="text-primary" aria-hidden="true" />
          <p className="font-display text-xl">Nothing needs you right now</p>
          <p className="max-w-sm text-xs text-gray-500">No posts are due, no drafts are waiting and no jobs have stopped. A good moment to line up the next post.</p>
          <button className="btn btn-primary" onClick={onGenerate}><Sparkle size={14} />Generate a post</button>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((it) => {
            const k = KIND[it.kind];
            const key = `${it.kind}-${it.post_id ?? ''}-${it.job_id ?? ''}`;
            const retry = generateHref({ product: it.product, platform: it.platform, topic: it.topic === 'Untitled post' ? '' : it.topic });
            return (
              <li key={key} className={cn('flex flex-col gap-3 rounded-xl border border-l-4 border-white/10 bg-surface-2/50 p-4', k.edge)}>
                <div className="flex items-center justify-between gap-2">
                  <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold', k.chip)}><k.Icon size={13} weight="bold" aria-hidden="true" />{k.label}</span>
                  <PlatformBadge slug={it.platform} label={plat(it.platform)} showLabel={false} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-[13.5px] font-semibold leading-snug">{it.topic}</p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500"><span className="inline-flex items-center gap-1.5"><ProductDot color={prod(it.product)?.accent} />{prod(it.product)?.name || it.product}</span><span>{detail(it, now)}</span></p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {it.kind === 'due' && <button className="btn btn-sm btn-primary" onClick={() => openPost(it.post_id)}>Open and mark posted</button>}
                  {it.kind === 'draft' && <button className="btn btn-sm btn-primary" onClick={() => openPost(it.post_id)}>Review</button>}
                  {it.kind === 'approved' && <button className="btn btn-sm btn-primary" onClick={() => openPost(it.post_id)}>Schedule</button>}
                  {it.kind === 'mismatch' && <button className="btn btn-sm btn-primary" onClick={() => openPost(it.post_id)}>Fix</button>}
                  {(it.kind === 'stuck' || it.kind === 'failed') && (
                    <>
                      {it.job_id ? <button className="btn btn-sm" onClick={() => openJob(it.job_id)}>See log</button> : <a className="btn btn-sm" href="#/jobs">See jobs</a>}
                      <a className="btn btn-sm btn-primary" href={retry}>Retry</a>
                    </>
                  )}
                </div>
              </li>
            );
          })}
          {more.map(([k, n]) => (
            <li key={`more-${k}`} className="flex">
              <a href={MORE[k][0] ? pipelineHref({ status: MORE[k][0] }) : '#/jobs'} className="flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-white/15 px-4 py-4 text-[13px] font-semibold text-gray-300 transition-colors hover:border-primary hover:text-primary">
                <span><span className="tabular-nums">{n}</span> more {MORE[k][1]}</span><ArrowRight size={14} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
