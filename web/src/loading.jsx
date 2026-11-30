import React from 'react';
import { PageHeader, Skeleton } from './ui.jsx';

export function EditorSkeleton({ label = 'Loading document' }) {
  return <div role="status" aria-label={label} aria-busy="true" className="space-y-4 p-5">
    <Skeleton className="h-7 w-2/3" />
    <Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" />
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" />
    <span className="sr-only">{label}</span>
  </div>;
}

export function LoadingPage({ title, layout = 'list' }) {
  return <><PageHeader title={title} sub={`Loading ${title.toLowerCase()}…`} />
    <div role="status" aria-label={`Loading ${title.toLowerCase()}`} aria-busy="true">
      {layout === 'calendar' ? <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-7">{Array.from({ length: 14 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
        : <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]"><div className="panel space-y-3 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div><Skeleton className="h-80" /></div>}
      <span className="sr-only">Loading {title.toLowerCase()}…</span>
    </div>
  </>;
}

export function LoadError({ message, onRetry }) {
  return <div role="alert" className="panel space-y-3 p-5"><p className="text-danger">{message}</p><button className="btn" onClick={onRetry}>Try again</button></div>;
}

export function AppSkeleton() {
  return <div role="status" aria-label="Loading Social Studio" aria-busy="true" className="min-h-screen">
    <aside aria-hidden className="fixed inset-y-0 hidden w-64 space-y-6 bg-chrome p-6 lg:block"><div className="h-10 w-36 animate-pulse bg-chrome-fg/10 motion-reduce:animate-none" />{Array.from({ length: 8 }, (_, i) => <div key={i} className="h-8 animate-pulse bg-chrome-fg/10 motion-reduce:animate-none" />)}</aside>
    <div className="px-5 py-8 sm:px-8 lg:ml-64 lg:px-12"><Skeleton className="mb-8 h-8 w-full" /><Skeleton className="mb-3 h-10 w-48" /><Skeleton className="mb-8 h-4 w-2/3" /><div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div></div>
    <span className="sr-only">Loading Social Studio…</span>
  </div>;
}
