import React, { useCallback } from 'react';
import { RuleLink, ProductDot, productHref } from '../../ui.jsx';
import { Kbd, Tick, onArrowNav, optionClass, useNumberKeys } from './kit.jsx';

export default function StepProduct({ s, set, ctx, next }) {
  const { meta, counts } = ctx;
  const choose = useCallback((p) => { set({ product: p.slug, ...(p.slug !== s.product ? { topic: '', writing: '', image: '', topicMode: 'backlog' } : {}) }); next(); }, [s.product, set, next]);
  useNumberKeys(meta.products.length, (i) => choose(meta.products[i]));
  const sel = meta.products.find((p) => p.slug === s.product);
  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label="Product" onKeyDown={onArrowNav} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {meta.products.map((p, i) => {
          const on = p.slug === s.product;
          return (
            <button key={p.slug} type="button" role="radio" aria-checked={on} tabIndex={on || (!s.product && i === 0) ? 0 : -1} onClick={() => choose(p)} className={optionClass(on) + ' flex flex-col gap-3 p-4'}>
              <span className="flex items-center gap-3">
                <ProductDot color={p.accent} className="!h-3.5 !w-3.5" />
                <span className="font-display text-xl leading-tight">{p.name}</span>
                <span className="flex-1" />{on ? <Tick /> : <Kbd>{i + 1}</Kbd>}
              </span>
              <span className="line-clamp-2 min-h-[2.5em] text-[13px] leading-snug text-gray-400">{p.audience || 'No audience set yet'}</span>
              <span className="flex flex-wrap items-center gap-1.5"><span className="chip capitalize">{p.status}</span><span className="chip">{counts[p.slug] == null ? '…' : `${counts[p.slug]} post${counts[p.slug] === 1 ? '' : 's'}`}</span></span>
            </button>
          );
        })}
      </div>
      {sel && <RuleLink href={productHref(sel.slug)} tip="Audience, voice, fonts, logo, colours and what the agent may claim">Edit {sel.name} rules</RuleLink>}
    </div>
  );
}
