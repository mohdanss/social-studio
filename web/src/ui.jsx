import React from 'react';
import { MARK } from './themes.js';
import { ArrowUpRight, CircleNotch } from '@phosphor-icons/react';
import { cn } from './cn.js';

export const STATUS = {
  idea: { label: 'Idea', dot: 'bg-gray-500', hint: 'Planned, not written' },
  drafting: { label: 'Drafting', dot: 'bg-warn animate-pulse', hint: 'An agent is writing it' },
  draft: { label: 'Draft', dot: 'bg-gray-300', hint: 'Ready for your review' },
  approved: { label: 'Approved', dot: 'bg-primary', hint: 'Good to schedule' },
  scheduled: { label: 'Scheduled', dot: 'bg-warn', hint: 'Has a date and time' },
  posted: { label: 'Posted', dot: 'bg-primary ring-2 ring-primary/30', hint: 'Published' },
  archived: { label: 'Archived', dot: 'bg-gray-500/50', hint: 'Hidden from the board' },
};

export const StatusDot = ({ status, className }) => <span className={cn('inline-block h-2 w-2 rounded-full', STATUS[status]?.dot, className)} />;

export const PageHeader = ({ title, children, sub }) => (
  <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
    <div>
      <h1 className="text-4xl leading-tight tracking-tight">{title}</h1>
      {sub && <p className="mt-1.5 max-w-2xl text-gray-400">{sub}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);

export const ProductDot = ({ color, className }) => <i style={{ background: color }} className={cn('inline-block h-2 w-2 shrink-0 rounded-full', className)} />;

// Platform logos are white glyphs (public/platforms/<slug>.svg) on each platform's brand colour.
const PLATFORM_BRAND = { linkedin: 'var(--brand-linkedin)', x: 'var(--brand-x)', instagram: 'var(--brand-instagram)', facebook: 'var(--brand-facebook)' };

export const PlatformBadge = ({ slug, label, size = 'sm', showLabel = true, className }) => {
  const brand = PLATFORM_BRAND[slug];
  const box = size === 'lg' ? 'h-8 w-8 rounded-lg' : 'h-6 w-6 rounded-md';
  const img = size === 'lg' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <span className={cn('inline-flex items-center gap-2', className)} data-tip={label}>
      <span className={cn('grid shrink-0 place-items-center text-[11px] font-extrabold text-chrome-fg', box)} style={{ background: brand || 'rgb(var(--c-ink))' }}>
        {brand ? <img src={`/platforms/${slug}.svg`} alt="" className={img} /> : (label || slug).slice(0, 1).toUpperCase()}
      </span>
      {showLabel && <span className="text-xs font-bold">{label}</span>}
    </span>
  );
};

export const Empty = ({ children }) => <div className="rounded-xl border border-dashed border-white/10 px-4 py-8 text-center text-xs text-gray-500">{children}</div>;

// One global tooltip layer. Any element with data-tip="..." (or, as a fallback, an aria-label on a
// button/link/control) gets a tooltip on hover and on keyboard focus. It is position: fixed, so no
// drawer or sidebar can clip it. Mounted once in App.
const tipTarget = (el) => {
  const host = el?.closest?.('[data-tip], button[aria-label], a[aria-label], [role="tab"][aria-label]');
  if (!host) return null;
  const text = host.getAttribute('data-tip') || host.getAttribute('aria-label');
  return text ? { host, text } : null;
};

export function Tooltips() {
  const [tip, setTip] = React.useState(null); // { text, x, top, bottom }
  const [pos, setPos] = React.useState(null);
  const ref = React.useRef(null);
  const timer = React.useRef(0);

  React.useEffect(() => {
    const show = (e, delay) => {
      const t = tipTarget(e.target);
      clearTimeout(timer.current);
      if (!t) { setTip(null); setPos(null); return; }
      timer.current = setTimeout(() => {
        const r = t.host.getBoundingClientRect();
        setPos(null);
        setTip({ text: t.text, host: t.host, x: r.left + r.width / 2, top: r.top, bottom: r.bottom });
      }, delay);
    };
    const hide = () => { clearTimeout(timer.current); setTip(null); setPos(null); };
    const over = (e) => show(e, 350);
    const focus = (e) => { if (e.target.matches?.(':focus-visible')) show(e, 0); };
    const out = (e) => { if (!e.relatedTarget || !tipTarget(e.relatedTarget) || tipTarget(e.relatedTarget).host !== tipTarget(e.target)?.host) hide(); };
    document.addEventListener('mouseover', over);
    document.addEventListener('mouseout', out);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', hide);
    document.addEventListener('mousedown', hide);
    document.addEventListener('keydown', (e) => e.key === 'Escape' && hide());
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('mouseover', over); document.removeEventListener('mouseout', out);
      document.removeEventListener('focusin', focus); document.removeEventListener('focusout', hide);
      document.removeEventListener('mousedown', hide);
      window.removeEventListener('scroll', hide, true); window.removeEventListener('resize', hide);
    };
  }, []);

  // Measure, then place above the element (below if there is no room), clamped to the viewport.
  React.useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    const above = tip.top - height - 8 >= 8;
    setPos({
      left: Math.min(Math.max(8, tip.x - width / 2), window.innerWidth - width - 8),
      top: above ? tip.top - height - 8 : tip.bottom + 8,
    });
  }, [tip]);

  if (!tip) return null;
  return (
    <div ref={ref} role="tooltip" style={{ position: 'fixed', left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      className="pointer-events-none z-[100] max-w-[260px] rounded-md bg-chrome px-2.5 py-1.5 text-xs font-semibold leading-snug text-chrome-fg shadow-card ring-1 ring-chrome-fg/15">
      {tip.text}
    </div>
  );
}

// --- CTAs that point at the file (and section) behind something on screen -------------------------
// Context files: "shared", "calendar", "platform/<slug>", "post-type/<slug>". Product files go to Products.
export const contextHref = (file, section) => `#/context?${new URLSearchParams({ file, ...(section ? { section } : {}) })}`;
export const productHref = (slug, file = 'product.md', section) => `#/products?${new URLSearchParams({ slug, file, ...(section ? { section } : {}) })}`;

export const RuleLink = ({ href, children, tip, className }) => (
  <a href={href} data-tip={tip} className={cn('inline-flex items-center gap-1 text-xs font-semibold text-gray-300 underline decoration-white/25 underline-offset-2 transition-colors hover:text-primary hover:decoration-primary', className)}>
    {children}<ArrowUpRight size={11} weight="bold" />
  </a>
);

// The format a post uses on its platform, falling back to the platform's default.
export const formatOf = (platform, slug) => platform?.formats?.find((f) => f.slug === slug) || platform?.formats?.find((f) => f.slug === platform.default_format) || platform?.formats?.[0] || null;

// A small outline of the canvas shape, so Landscape / Square / Portrait read at a glance.
export const FormatShape = ({ width, height, className }) => {
  const k = 16 / Math.max(width, height);
  return <span className={cn('inline-block shrink-0 rounded-none border-[1.5px] border-current', className)} style={{ width: Math.round(width * k) + 2, height: Math.round(height * k) + 2 }} />;
};

// Loading states: a pulsing block for content that is on its way, and a spinner for work in progress.
export const Skeleton = ({ className }) => <div aria-hidden className={cn('animate-pulse rounded-lg bg-white/[.08] motion-reduce:animate-none', className)} />;
export const Spinner = ({ size = 14, className }) => <CircleNotch size={size} aria-hidden className={cn('animate-spin motion-reduce:animate-none', className)} />;

/** The Social Studio mark, filled from the accent theme. */
export const Logo = ({ className, label = '', ...rest }) => (
  <svg viewBox="0 0 64 64" role="img" aria-label={label || undefined} aria-hidden={label ? undefined : true} className={className} {...rest}>
    <path d={MARK.tile} fill="rgb(var(--c-chrome))" />
    <path d={MARK.S} fill="rgb(var(--c-accent))" />
  </svg>
);
