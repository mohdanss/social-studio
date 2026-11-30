import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle, WarningCircle, XCircle, CaretDown } from '@phosphor-icons/react';
import { useStudio } from '../App.jsx';
import { api } from '../api.js';
import { cn } from '../cn.js';
import { PageHeader, Skeleton } from '../ui.jsx';

import { SETUP_GUIDES } from './setupGuides.js';

const STEPS = [
  ['Clone and open the repo root', 'Start ./social.sh from the repo root. The agents in .claude/agents/ and every path they use are relative to it.'],
  ['Install the prerequisites', 'Node 20+, Google Chrome, Python 3 with pip3 install playwright pillow.'],
  ['Sign in to your generation provider', 'Install Claude Code or Codex CLI and sign in with your own account. Choose the provider in Context. Generations use your login and usage.'],
  ['Run the app', './social.sh app. The first run installs and builds. The index rebuilds from content/ on start.'],
  ['Share through git', 'Commit content/ and context/. Pull before generating and push after, so two people do not draft the same topic.'],
];

function Row({ c, os }) {
  const Icon = c.ok ? CheckCircle : c.required ? XCircle : WarningCircle;
  const help = SETUP_GUIDES[c.id];
  return <li><details className="group">
    <summary className="flex cursor-pointer list-none items-start gap-3 rounded py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
      <Icon size={20} weight="fill" aria-hidden className={cn('mt-0.5 shrink-0', c.ok ? 'setup-ready' : c.required ? 'text-danger' : 'text-warn-ink')} />
      <div className="min-w-0 flex-1"><div className="font-semibold">{c.label} <span className="sr-only">{c.ok ? 'ready' : 'needs attention'}</span></div><div className="break-words font-mono text-xs text-gray-400">{c.detail}</div></div>
      <CaretDown size={16} aria-hidden className="mt-1 shrink-0 text-gray-400 group-open:rotate-180" />
    </summary>
    <div className="pb-4 pl-8 text-[13px] text-gray-300">
      {!c.ok && <p className="mb-3 text-warn-ink">{c.fix}</p>}
      {help && <><p>{help.description}</p><p className="mb-2 mt-3 text-xs font-semibold text-gray-400">{os === 'mac' ? 'macOS Terminal' : 'Ubuntu / Debian terminal' + (os === 'windows' ? ' (WSL)' : '')}</p><pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-all setup-code rounded-md p-3 text-xs leading-relaxed"><code>{help[os === 'mac' ? 'mac' : 'linux']}</code></pre>{help.note && <p className="mt-3">{help.note}</p>}{help.url && <a className="mt-3 inline-block text-primary underline underline-offset-4" href={help.url} target="_blank" rel="noreferrer">Official setup guide</a>}</>}
    </div>
  </details></li>;
}

export default function SetupView() {
  const { generationSettings } = useStudio();
  const provider = generationSettings?.generation_provider;
  const [os, setOs] = useState(() => /Win/i.test(navigator.platform) ? 'windows' : /Mac/i.test(navigator.platform) ? 'mac' : 'linux');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => { setData(null); setErr(''); api.get('/api/setup').then(setData).catch((e) => setErr(e.message)); }, []);
  useEffect(load, [load, provider]);
  const bad = data ? data.checks.filter((c) => !c.ok && c.required).length : 0;

  return (
    <>
      <PageHeader title="Setup" sub="What this machine needs to run Social Studio, checked live. Each teammate does this once with their own provider login.">
        <button className="btn" data-tip="Run the checks again" onClick={load}>Re-check</button>
      </PageHeader>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="panel min-w-0 p-6" aria-live="polite">
          <h2 className="text-2xl">This machine</h2>
          {err ? <p className="mt-3 text-danger">{err}</p> : !data ? <div className="mt-4 space-y-3"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div> : (
            <>
              <p className={cn('mt-1.5 text-sm', bad ? 'text-warn-ink' : 'text-gray-400')}>{bad ? `${bad} required item${bad > 1 ? 's' : ''} to fix.` : 'Everything required is in place.'}</p>
              <div className="mt-4">
                <label className="flex flex-wrap items-center gap-3 text-sm text-gray-300">Setup commands for
                  <select className="input !w-auto min-w-[150px] !py-1.5 !text-sm" value={os} onChange={(e) => setOs(e.target.value)}>
                    <option value="windows">Windows (WSL)</option><option value="mac">macOS</option><option value="linux">Linux</option>
                  </select>
                </label>
                <p className="mt-2 text-xs text-gray-400">Expand an item for setup instructions. Run commands from the Social Studio repo root. After changes, restart the app from the same terminal and select Re-check.</p>
                {os === 'windows' && <div className="mt-3 text-[13px] text-gray-300"><p>The app uses Bash and Linux tools. Run this in administrator PowerShell, restart if prompted, and finish Ubuntu’s first-run setup. Then install prerequisites and run the app inside Ubuntu, with your checkout in the WSL filesystem.</p><pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-all setup-code rounded-md p-3 text-xs"><code>wsl --install -d Ubuntu</code></pre></div>}
              </div>
              <ul className="mt-2 divide-y divide-white/10">{data.checks.map((c) => <Row key={c.id} c={c} os={os} />)}</ul>
              <p className="mt-3 break-all font-mono text-[11px] text-gray-500">{data.root}</p>
            </>
          )}
        </section>
        <section className="panel min-w-0 p-6">
          <h2 className="text-2xl">First-time steps</h2>
          <ol className="mt-4 space-y-4">
            {STEPS.map(([t, d], i) => (
              <li key={t} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-bold">{i + 1}</span>
                <div><div className="font-semibold">{t}</div><p className="text-[13px] text-gray-400">{d}</p></div></li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
