import React, { useState } from 'react';
import { CaretDown } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { RuleLink, contextHref, productHref } from '../../ui.jsx';
import { GuidanceChips } from './StepTopic.jsx';
import { onArrowNav, optionClass } from './kit.jsx';
import { PRODUCE } from './state.js';

function Row({ id, title, value, open, onToggle, children }) {
  return (
    <div className="border-t border-white/10 first:border-t-0">
      <button type="button" aria-expanded={open} aria-controls={`d-${id}`} onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <span className="w-28 shrink-0 text-[13px] font-bold">{title}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-gray-500">{value}</span>
        <CaretDown size={14} className={cn('shrink-0 text-gray-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && <div id={`d-${id}`} className="space-y-3 px-4 pb-4">{children}</div>}
    </div>
  );
}

export default function StepDetails({ s, set, ctx }) {
  const { meta } = ctx;
  const [open, setOpen] = useState('');
  const t = (k) => () => setOpen((o) => (o === k ? '' : k));
  const typeInfo = meta.post_types.find((x) => x.slug === s.type);
  const produce = PRODUCE.find((x) => x.value === s.what);
  const product = meta.products.find((p) => p.slug === s.product);
  const today = new Date().toLocaleDateString('en-CA');
  const noImage = typeInfo?.has_image === false;
  return (
    <div className="space-y-4">
      <div className="panel overflow-hidden">
        <Row id="produce" title="Produce" value={produce?.label} open={open === 'produce'} onToggle={t('produce')}>
          <div role="radiogroup" aria-label="Produce" onKeyDown={onArrowNav} className="grid gap-2 sm:grid-cols-3">
            {PRODUCE.map((x) => { const on = x.value === s.what; return (
              <button key={x.label} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => set({ what: x.value })} className={optionClass(on) + ' p-3'}>
                <span className="block text-[13px] font-bold">{x.label}</span><span className="mt-0.5 block text-xs text-gray-500">{x.hint}</span></button>); })}
          </div>
        </Row>
        <Row id="type" title="Post type" value={`${typeInfo?.label || s.type}${noImage ? ' (no image)' : ''}`} open={open === 'type'} onToggle={t('type')}>
          <div role="radiogroup" aria-label="Post type" onKeyDown={onArrowNav} className="grid gap-2 sm:grid-cols-2">
            {meta.post_types.map((x) => { const on = x.slug === s.type; const off = x.status !== 'active'; return (
              <button key={x.slug} type="button" role="radio" aria-checked={on} aria-disabled={off} disabled={off} tabIndex={on ? 0 : -1} onClick={() => set({ type: x.slug })} className={cn(optionClass(on), 'p-3', off && 'pointer-events-none opacity-50')}>
                <span className="flex items-center gap-2 text-[13px] font-bold">{x.label}{off && <span className="chip">coming soon</span>}</span></button>); })}
          </div>
          <RuleLink href={contextHref(`post-type/${s.type}`)} tip="What this post type means and which files it produces">About {typeInfo?.label || 'this type'}</RuleLink>
        </Row>
        <Row id="date" title="Post date" value={s.date === today ? 'Today' : s.date} open={open === 'date'} onToggle={t('date')}>
          <label className="label max-w-xs">Date (used for the folder name)<input type="date" className="input" value={s.date} onChange={(e) => set({ date: e.target.value })} /></label>
        </Row>
        <Row id="shot" title="Live page" value={s.shot || 'Agent picks a public page'} open={open === 'shot'} onToggle={t('shot')}>
          <label className="label">Page to screenshot<input className="input" value={s.shot} onChange={(e) => set({ shot: e.target.value })} placeholder="https://…" /></label>
          <p className="text-xs text-gray-500">Blank means the agent picks one. <RuleLink href={productHref(s.product, 'product.md', 'screenshots')} tip="Which pages show real product UI, and what needs a login">Screenshot sources</RuleLink></p>
        </Row>
        <Row id="notes" title="Notes" value={s.notes || (s.writing || s.image ? 'Guidance from the backlog' : 'None')} open={open === 'notes'} onToggle={t('notes')}>
          <GuidanceChips s={s} set={set} />
          <label className="label">Notes for the agent<textarea className="input min-h-[88px] resize-y font-normal" value={s.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Tone, angle, things to avoid" /></label>
        </Row>
      </div>
      <p className="text-xs text-gray-500">Defaults are fine for most posts. <RuleLink href={productHref(s.product)} tip="Voice, audience and claims">Edit {product?.name} rules</RuleLink></p>
    </div>
  );
}
