import React, { useEffect, useState } from 'react';
import { CheckCircle, Clock, Minus, WarningCircle } from '@phosphor-icons/react';
import { cn } from '../../cn.js';

export const q = (o) => new URLSearchParams(Object.fromEntries(Object.entries(o).filter(([, v]) => v))).toString();
export const generateHref = (o) => `#/generate?${q(o)}`;
export const pipelineHref = (o = {}) => `#/pipeline${q(o) ? '?' + q(o) : ''}`;

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

// "5 min ago", "in 2 days". Plain words, no seconds beyond the first minute.
export function relTime(iso, now = Date.now()) {
  if (!iso) return '';
  const s = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(s);
  const n = (v, u) => `${v} ${u}${v === 1 ? '' : 's'}`;
  const t = abs < 60 ? 'less than a minute' : abs < 3600 ? `${Math.round(abs / 60)} min` : abs < 86400 ? n(Math.round(abs / 3600), 'hour') : n(Math.round(abs / 86400), 'day');
  if (abs < 60) return s > 0 ? 'in under a minute' : 'just now';
  return s > 0 ? `in ${t}` : `${t} ago`;
}

export const shortDate = (ymd) => (ymd ? new Date(`${ymd}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

export const Skel = ({ className }) => <span aria-hidden="true" className={cn('block animate-pulse rounded-lg bg-white/[.08]', className)} />;

// A dashboard section: panel, labelled heading, optional action on the right.
export function Section({ id, title, sub, action, children, className }) {
  return (
    <section aria-labelledby={`dash-${id}`} className={cn('panel min-w-0 p-5 sm:p-6', className)}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 id={`dash-${id}`} className="text-2xl leading-tight">{title}</h2>
          {sub && <p className="mt-1 text-xs text-gray-500">{sub}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

// Staleness is never colour alone: each state has its own icon and word.
export const FRESHNESS = {
  fresh: { label: 'Fresh', Icon: CheckCircle, tone: 'bg-primary/15 text-primary', ring: 'border-primary/40' },
  ageing: { label: 'Ageing', Icon: Clock, tone: 'bg-warn/15 text-warn-ink', ring: 'border-warn/50' },
  stale: { label: 'Stale', Icon: WarningCircle, tone: 'bg-danger/10 text-danger', ring: 'border-danger/40' },
  none: { label: 'Empty', Icon: Minus, tone: 'bg-white/[.05] text-gray-500', ring: 'border-white/10' },
};
