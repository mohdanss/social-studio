import React, { useEffect, useState } from 'react';
import { CalendarCheck, Plus } from '@phosphor-icons/react';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { Empty, PageHeader, ProductDot, Skeleton, Spinner } from '../ui.jsx';
import Board from './plan/Board.jsx';
import Wizard from './plan/Wizard.jsx';
import { niceRange, spanLabel } from './plan/state.js';

const STATUS = {
  generating: ['Planning', 'bg-warn/25 text-warn-ink'], review: ['To review', 'bg-white/10 text-gray-300'],
  confirmed: ['Confirmed', 'bg-primary text-on-accent'], failed: ['Failed', 'bg-danger/20 text-danger'],
};

function PlanList() {
  const { meta, go } = useStudio();
  const [plans, setPlans] = useState(null);
  useEffect(() => { const load = () => api.get('/api/plans').then(setPlans).catch(() => setPlans([])); load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, []);
  const prod = (s) => meta.products.find((p) => p.slug === s);
  return (
    <>
      <PageHeader title="Plan" sub="Plan weeks of posts at once. The planner proposes a topic for every posting day, you adjust, then confirm.">
        <button className="btn btn-primary" onClick={() => go('plan', { new: 1 })}><Plus size={15} weight="bold" />New plan</button>
      </PageHeader>
      {plans === null ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true"><Skeleton className="h-28" /><Skeleton className="h-28" /></div>
        : plans.length === 0 ? <div className="mx-auto max-w-xl"><Empty><CalendarCheck size={26} className="mx-auto mb-3 text-gray-500" /><p className="mb-1 text-sm font-semibold text-gray-300">No plans yet</p><p className="mb-4">Answer a few quick questions and get a month or more of topics, ready to review.</p><button className="btn btn-primary" onClick={() => go('plan', { new: 1 })}>Start a plan</button></Empty></div>
          : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {plans.map((p) => {
                const [label, cls] = STATUS[p.status] || STATUS.review;
                return (
                  <li key={p.id}>
                    <a href={`#/plan?id=${p.id}`} className="pick block space-y-2 p-4">
                      <span className="flex items-center gap-2"><ProductDot color={prod(p.product)?.accent} /><span className="font-display text-xl">{prod(p.product)?.name || p.product}</span><span className="flex-1" />
                        <span className={cn('flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold', cls)}>{p.busy && <Spinner size={10} />}{label}</span></span>
                      <span className="block text-[13px] text-gray-300">{niceRange(p.start, p.end)} · {spanLabel(p.start, p.end)}</span>
                      <span className="block text-xs text-gray-500">{p.entries} of {p.slots} topics</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          )}
    </>
  );
}

export default function Plan() {
  const { params } = useStudio();
  if (params.id) return <Board key={params.id} id={params.id} />;
  if (params.new) return <><PageHeader title="New plan" sub="A few taps, then the planner proposes a topic for every posting day." /><Wizard key={params.product || 'new'} /></>;
  return <PlanList />;
}
