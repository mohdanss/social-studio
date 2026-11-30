import React from 'react';
import { ArrowRight, Plus } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { PlatformBadge, ProductDot } from '../../ui.jsx';
import { Section, Skel, generateHref } from './shared.jsx';

const time = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const long = (d) => new Date(`${d.date}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export default function Upcoming({ data, products, openPost }) {
  const link = <a href="#/schedule" className="btn btn-sm">Open schedule<ArrowRight size={12} aria-hidden="true" /></a>;
  if (!data) return <Section id="upcoming" title="Next 14 days" action={link}><Skel className="h-[200px]" /></Section>;
  const prod = (s) => products.find((p) => p.slug === s);
  const n = data.days.length;
  const worst = [...data.rows].sort((a, b) => b.longest_gap - a.longest_gap)[0];
  const summary = data.total === 0 ? 'Nothing is scheduled in the next 14 days.'
    : `${data.total} post${data.total === 1 ? '' : 's'} scheduled. ${worst && worst.longest_gap >= 4 ? `${worst.label} has a gap of ${worst.longest_gap} days.` : 'No long gaps.'}`;
  return (
    <Section id="upcoming" title="Next 14 days" sub={`${summary} Empty days are links: pick one to plan a post for it.`} action={link}>
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div role="table" aria-label="Scheduled posts by platform and day" className="grid min-w-[760px] gap-1" style={{ gridTemplateColumns: `112px repeat(${n}, minmax(40px, 1fr))` }}>
          <div role="row" className="contents">
            <div role="columnheader"><span className="sr-only">Platform</span></div>
            {data.days.map((d) => (
              <div role="columnheader" key={d.date} aria-label={long(d)} className={cn('flex flex-col items-center rounded-md py-1 text-center', d.today && 'bg-primary/15', d.weekend && !d.today && 'text-gray-500')}>
                <span className="text-[10px] font-bold uppercase tracking-wider">{d.weekday}</span>
                <span className="font-display text-base leading-none tabular-nums">{d.day}</span>
                {d.today && <span className="text-[9px] font-bold uppercase text-primary">Today</span>}
              </div>
            ))}
          </div>
          {data.rows.map((r) => (
            <div role="row" className="contents" key={r.platform}>
              <div role="rowheader" className="flex items-center"><PlatformBadge slug={r.platform} label={r.label} /></div>
              {r.cells.map((c, i) => {
                const d = data.days[i];
                return (
                  <div role="cell" key={c.date} className={cn('flex min-h-[44px] flex-col gap-1', d.today && 'rounded-md bg-primary/[.06]')}>
                    {c.posts.length ? c.posts.map((p) => (
                      <button key={p.id} onClick={() => openPost(p.id)} aria-label={`${r.label}, ${long(d)}, ${time(p.at)}: ${prod(p.product)?.name || p.product}, ${p.topic}`} data-tip={`${prod(p.product)?.name || p.product} · ${time(p.at)} · ${p.topic}`}
                        className="flex min-h-[44px] flex-1 flex-col items-center justify-center gap-1 rounded-md border border-white/15 bg-surface-2 text-[10px] font-bold tabular-nums transition-colors hover:border-primary">
                        <ProductDot color={prod(p.product)?.accent} className="h-2.5 w-2.5" />{time(p.at)}</button>
                    )) : (
                      <a href={generateHref({ platform: r.platform, date: c.date })} aria-label={`Nothing planned on ${r.label} for ${long(d)}. Generate a post for this day.`} data-tip={`No ${r.label} post on ${long(d)}. Generate one`}
                        className={cn('group flex min-h-[44px] flex-1 items-center justify-center rounded-md border border-dashed text-gray-500 transition-colors hover:border-primary hover:bg-primary/10 hover:text-primary', d.weekend ? 'border-white/[.07]' : 'border-white/20')}>
                        <Plus size={12} weight="bold" aria-hidden="true" /></a>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </Section>
  );
}
