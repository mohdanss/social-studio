import React, { useCallback } from 'react';
import { cn } from '../../cn.js';
import { PlatformBadge, RuleLink, contextHref, formatOf } from '../../ui.jsx';
import { Kbd, CanvasPreview, Tick, onArrowNav, optionClass, useNumberKeys } from './kit.jsx';
import { wantsImage } from './state.js';

export default function StepPlatforms({ s, set, ctx }) {
  const { meta } = ctx;
  const plat = (slug) => meta.platforms.find((p) => p.slug === slug);
  const accent = meta.products.find((p) => p.slug === s.product)?.accent;
  const chosen = Object.keys(s.picked);
  const image = wantsImage(s, meta);
  const toggle = useCallback((slug) => set((o) => { const { [slug]: gone, ...rest } = o.picked; return { picked: gone ? rest : { ...o.picked, [slug]: plat(slug).default_format } }; }), [set, meta]);
  useNumberKeys(meta.platforms.length, (i) => toggle(meta.platforms[i].slug));
  const setFormat = (slug, f) => set((o) => ({ picked: { ...o.picked, [slug]: f } }));
  const common = [...new Set(chosen.flatMap((k) => plat(k).formats.map((f) => f.slug)))].filter((f) => chosen.every((k) => plat(k).formats.some((x) => x.slug === f)));
  const everywhere = (f) => set((o) => ({ picked: Object.fromEntries(Object.keys(o.picked).map((k) => [k, plat(k).formats.some((x) => x.slug === f) ? f : o.picked[k]])) }));

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Platforms" onKeyDown={onArrowNav} className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
        {meta.platforms.map((p, i) => {
          const on = chosen.includes(p.slug);
          return (
            <button key={p.slug} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(p.slug)} className={optionClass(on) + ' flex items-center gap-3 p-3.5'}>
              <PlatformBadge slug={p.slug} label={p.label} size="lg" showLabel={false} />
              <span className="flex min-w-0 flex-1 flex-col leading-tight"><span className="text-[13.5px] font-bold">{p.label}</span><span className="text-[11px] text-gray-500">{p.formats.length} image size{p.formats.length === 1 ? '' : 's'}</span></span>
              {on ? <Tick /> : <Kbd>{i + 1}</Kbd>}
            </button>
          );
        })}
      </div>

      {chosen.length > 1 && image && common.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">Set all to
          {common.map((f) => <button type="button" key={f} className="btn btn-sm capitalize" data-tip={`Use ${f} on every selected platform`} onClick={() => everywhere(f)}>{f}</button>)}</div>
      )}

      {image && chosen.map((slug) => {
        const p = plat(slug); const cur = formatOf(p, s.picked[slug]);
        return (
          <section key={slug} aria-label={`${p.label} image size`} className="space-y-2.5 rounded-xl border border-white/10 bg-surface-2/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><PlatformBadge slug={slug} label={p.label} />
              <RuleLink href={contextHref(`platform/${slug}`, 'image-formats')} tip={`Change sizes or add a format in ${p.label}'s rules`}>Edit {p.label} sizes</RuleLink></div>
            <div role="radiogroup" aria-label={`${p.label} image size`} onKeyDown={onArrowNav} className="grid gap-2 min-[420px]:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
              {p.formats.map((f) => {
                const on = f.slug === cur?.slug;
                return (
                  <button type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} key={f.slug} onClick={() => setFormat(slug, f.slug)} className={optionClass(on) + ' flex items-center gap-3 p-3'}>
                    <span className="grid h-12 w-12 shrink-0 place-items-center"><CanvasPreview width={f.width} height={f.height} color={accent} /></span>
                    <span className="min-w-0 flex-1"><span className="flex items-center gap-2 text-[13px] font-bold">{f.label}{on && <Tick />}</span>
                      <span className="block text-[11px] text-gray-500">{f.width} × {f.height}</span>
                      {f.hint && <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-gray-500">{f.hint}</span>}</span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      {!image && chosen.length > 0 && <p className="text-xs text-gray-500">No image this time, so there are no sizes to choose.</p>}
    </div>
  );
}
