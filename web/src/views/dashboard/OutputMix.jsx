import React from 'react';
import { FormatShape } from '../../ui.jsx';
import { PlatformBadge } from '../../ui.jsx';
import { Section, Skel, pipelineHref } from './shared.jsx';

// Bars are one neutral hue, labelled directly with their value. No legend, no chart library.
function Bars({ rows, max, label }) {
  return (
    <ul className="space-y-2" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,7.5rem)_1fr_2rem] items-center gap-3 text-xs">
          <span className="truncate font-semibold text-gray-300">{r.node}</span>
          <span className="h-3 overflow-hidden rounded-none bg-white/10" aria-hidden="true"><span className="block h-full rounded-none bg-gray-400" style={{ width: `${r.count ? Math.max(4, (r.count / max) * 100) : 0}%` }} /></span>
          <span className="text-right font-bold tabular-nums">{r.href ? <a className="hover:text-primary hover:underline" href={r.href} data-tip="Open these in the pipeline">{r.count}</a> : r.count}</span>
        </li>
      ))}
    </ul>
  );
}

export default function OutputMix({ data, product, platforms }) {
  if (!data) return <Section id="mix" title="Output mix"><Skel className="h-[200px]" /></Section>;
  const max = Math.max(1, ...data.by_platform.map((r) => r.count), ...data.by_format.map((r) => r.count));
  const fmtSample = (slug) => { for (const p of platforms) { const f = p.formats.find((x) => x.slug === slug); if (f) return f; } return null; };
  return (
    <Section id="mix" title="Output mix" sub={`Posts made in the last ${data.days} days: ${data.total}.`}>
      {data.total === 0 ? <p className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-gray-500">No posts in the last {data.days} days.</p> : (
        <div className="space-y-5">
          <div><h3 className="eyebrow mb-2.5 !font-sans">By platform</h3>
            <Bars label="Posts by platform" max={max} rows={data.by_platform.map((r) => ({ key: r.slug, count: r.count, href: r.count ? pipelineHref({ platform: r.slug, product }) : null, node: <PlatformBadge slug={r.slug} label={r.label} /> }))} /></div>
          <div><h3 className="eyebrow mb-2.5 !font-sans">By image format</h3>
            {data.by_format.length ? <Bars label="Posts by image format" max={max} rows={data.by_format.map((r) => { const f = fmtSample(r.slug); return { key: r.slug, count: r.count, node: <span className="inline-flex items-center gap-2">{f && <FormatShape width={f.width} height={f.height} className="text-gray-400" />}{r.label}</span> }; })} /> : <p className="text-xs text-gray-500">No posts with an image yet.</p>}</div>
        </div>
      )}
    </Section>
  );
}
