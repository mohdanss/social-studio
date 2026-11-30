import React from 'react';
import { Check } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { PlatformBadge, ProductDot, formatOf } from '../../ui.jsx';
import { STEPS } from './state.js';

// Numbered rail on desktop, one compact bar on mobile. Completed steps are buttons, future ones are not.
export function Rail({ step, maxStep, jump, steps = STEPS }) {
  return (
    <nav aria-label="Progress">
      <div className="sm:hidden">
        <div className="mb-1.5 flex items-baseline justify-between text-xs"><b>Step {step + 1} of {steps.length}</b><span className="text-gray-500">{steps[step].label}</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1}><div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
      </div>
      <ol className="hidden items-center sm:flex">
        {steps.map((st, i) => {
          const cur = i === step; const done = i < step || (i <= maxStep && !cur); const can = done && !cur;
          const dot = <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-bold transition-colors', cur ? 'border-transparent bg-primary text-on-accent' : done ? 'border-primary text-primary' : 'border-white/20 text-gray-500')}>{done && !cur ? <Check size={12} weight="bold" /> : i + 1}</span>;
          const label = <span className={cn('text-[13px] font-semibold', cur ? '' : done ? 'text-gray-300' : 'text-gray-500')}>{st.label}</span>;
          return (
            <li key={st.key} className="flex flex-1 items-center last:flex-none" aria-current={cur ? 'step' : undefined}>
              {can ? <button type="button" className="flex items-center gap-2 rounded-lg" onClick={() => jump(i)} data-tip={`Go back to ${st.label}`}>{dot}{label}</button> : <span className="flex items-center gap-2">{dot}{label}</span>}
              {i < steps.length - 1 && <span className={cn('mx-3 h-px flex-1', i < step ? 'bg-primary' : 'bg-white/15')} />}
            </li>
          );
        })}
      </ol>
      <p className="mt-2 hidden text-xs text-gray-500 sm:block">Step {step + 1} of {steps.length}</p>
    </nav>
  );
}

// "Leafline · Topic · LinkedIn" chips. Click one to edit that step.
export function Recap({ s, meta, step, jump }) {
  const product = meta.products.find((p) => p.slug === s.product);
  const chips = [];
  if (s.product && step > 0) chips.push([0, <><ProductDot color={product?.accent} />{product?.name}</>]);
  if (step > 1) chips.push([1, s.topic || 'Surprise me']);
  if (step > 2 && Object.keys(s.picked).length) chips.push([2, Object.keys(s.picked).map((k) => { const p = meta.platforms.find((x) => x.slug === k); return <PlatformBadge key={k} slug={k} label={p.label} showLabel={false} />; })]);
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-2" aria-label="Your choices so far">
      {chips.map(([i, content]) => <button key={i} type="button" className="chip max-w-full !py-1 hover:bg-white/15" data-tip={`Edit ${STEPS[i].label.toLowerCase()}`} onClick={() => jump(i)}><span className="flex max-w-[16rem] items-center gap-1.5 truncate">{content}</span></button>)}
    </div>
  );
}
