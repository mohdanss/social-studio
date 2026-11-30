import React from 'react';
import { PencilSimple } from '@phosphor-icons/react';
import { PlatformBadge, ProductDot, RuleLink, formatOf, productHref } from '../../ui.jsx';
import { GuidanceChips } from './StepTopic.jsx';
import { PRODUCE, wantsImage } from './state.js';

const Row = ({ label, step, jump, children }) => (
  <div className="flex items-start gap-3 border-t border-white/10 px-5 py-3.5 first:border-t-0">
    <span className="w-24 shrink-0 pt-0.5 text-xs font-bold uppercase tracking-wider text-gray-500">{label}</span>
    <div className="min-w-0 flex-1 text-[14px]">{children}</div>
    <button type="button" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-gray-300 underline decoration-white/25 underline-offset-2 hover:text-primary" onClick={() => jump(step)} aria-label={`Edit ${label.toLowerCase()}`}><PencilSimple size={11} />Edit</button>
  </div>
);

export default function StepReview({ s, set, ctx, jump }) {
  const { meta } = ctx;
  const product = meta.products.find((p) => p.slug === s.product);
  const image = wantsImage(s, meta);
  const n = Object.keys(s.picked).length;
  const today = new Date().toLocaleDateString('en-CA');
  return (
    <div className="space-y-4">
      <div className="panel overflow-hidden">
        <Row label="Product" step={0} jump={jump}><span className="flex items-center gap-2 font-bold"><ProductDot color={product?.accent} className="!h-3 !w-3" />{product?.name}</span></Row>
        <Row label="Topic" step={1} jump={jump}>
          {s.topic ? <span className="font-bold">{s.topic}</span> : <span className="text-gray-400">Surprise me. The agent picks an unused one and tells you which.</span>}
          <div className="mt-2"><GuidanceChips s={s} set={set} /></div>
        </Row>
        <Row label={n === 1 ? 'Platform' : 'Platforms'} step={2} jump={jump}>
          <ul className="space-y-2">
            {Object.keys(s.picked).map((slug) => { const p = meta.platforms.find((x) => x.slug === slug); const f = formatOf(p, s.picked[slug]); return (
              <li key={slug} className="flex flex-wrap items-center gap-x-3 gap-y-1"><PlatformBadge slug={slug} label={p.label} />
                {image ? <span className="text-gray-400">{f.label} · {f.width} × {f.height} px</span> : <span className="text-gray-400">text only</span>}</li>); })}
          </ul>
        </Row>
        <Row label="Produce" step={3} jump={jump}>{PRODUCE.find((x) => x.value === s.what)?.label}{s.type !== 'image' && ` · ${meta.post_types.find((t) => t.slug === s.type)?.label}`}</Row>
        <Row label="Date" step={3} jump={jump}>{s.date === today ? `Today (${s.date})` : s.date}</Row>
        {(s.shot || s.notes) && <Row label="Extras" step={3} jump={jump}>{s.shot && <div className="truncate">Screenshot: {s.shot}</div>}{s.notes && <div className="line-clamp-2 text-gray-400">{s.notes}</div>}</Row>}
      </div>
      <p className="text-[14px] text-gray-300">This will create <b>{n} draft{n === 1 ? '' : 's'}</b> and run the agents, usually a few minutes. You can leave this page while it runs.</p>
      <RuleLink href={productHref(s.product)} tip="Audience, voice, fonts, logo, colours and what the agent may claim">Edit {product?.name} rules</RuleLink>
    </div>
  );
}
