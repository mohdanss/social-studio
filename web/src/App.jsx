import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { BookOpenText, CalendarBlank, CalendarCheck, FilmReel, FilmStrip, House, Desktop, ListChecks, MusicNotes, Moon, Wrench, Package, SidebarSimple, Sparkle, SquaresFour, Sun } from '@phosphor-icons/react';
import { AppSkeleton } from './loading.jsx';
import { api } from './api.js';
import { cn } from './cn.js';
import { Logo, Tooltips } from './ui.jsx';
import { useDialogs } from './dialogs.jsx';
import { ACCENTS, applyAccent, getAccent } from './themes.js';
import Dashboard from './views/Dashboard.jsx';
import Pipeline from './views/Pipeline.jsx';
import Generate from './views/Generate.jsx';
import Plan from './views/Plan.jsx';
import Schedule from './views/Schedule.jsx';
import Products from './views/Products.jsx';
import ContextView from './views/ContextView.jsx';
import Jobs from './views/Jobs.jsx';
import SetupView from './views/SetupView.jsx';
import Review from './views/Review.jsx';
import NewEditDialog from './views/NewEditDialog.jsx';
import Sounds from './views/Sounds.jsx';
import Faceless from './views/Faceless.jsx';

const Ctx = createContext(null);
export const useStudio = () => useContext(Ctx);

const VIEWS = [
  ['dashboard', 'Dashboard', House, Dashboard],
  ['pipeline', 'Pipeline', SquaresFour, Pipeline],
  ['generate', 'Generate', Sparkle, Generate],
  ['plan', 'Plan', CalendarCheck, Plan],
  ['schedule', 'Schedule', CalendarBlank, Schedule],
  ['products', 'Products', Package, Products],
  ['faceless', 'Faceless', FilmReel, Faceless],
  ['sounds', 'Sounds', MusicNotes, Sounds],
  ['context', 'Context', BookOpenText, ContextView],
  ['jobs', 'Jobs', ListChecks, Jobs],
  ['setup', 'Setup', Wrench, SetupView],
  ['review', 'Review', FilmStrip, Review, true], // opened from a post (#/review?post=<id>), so it has no sidebar entry
];
const NAV = VIEWS.filter((v) => !v[4]);

function parseHash() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { view: path.split('/')[0] || 'dashboard', params: Object.fromEntries(new URLSearchParams(query)) };
}

const THEMES = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['auto', 'Auto', Desktop]];

const THEME_ORDER = ['light', 'dark', 'auto'];

function AccentPicker({ collapsed }) {
  const [k, setK] = useState(getAccent);
  useEffect(() => { applyAccent(k); }, [k]);
  if (collapsed) {
    const next = ACCENTS[(ACCENTS.findIndex((x) => x.key === k) + 1) % ACCENTS.length];
    return (
      <button onClick={() => setK(next.key)} data-tip={`Colour: ${ACCENTS.find((x) => x.key === k).label}. Click for ${next.label}`} aria-label={`Colour theme: ${k}. Switch to ${next.label}`}
        className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-chrome-fg/15"><span data-accent={k} className="h-4 w-4 rounded-full bg-primary" /></button>
    );
  }
  return (
    <div className="flex items-center justify-between rounded-lg border border-chrome-fg/15 px-3 py-2" role="group" aria-label="Colour theme">
      {ACCENTS.map(({ key, label }) => (
        <button key={key} data-accent={key} onClick={() => setK(key)} aria-pressed={k === key} aria-label={`${label} theme`} data-tip={`${label} theme`}
          className={cn('h-5 w-5 rounded-full bg-primary ring-offset-2 ring-offset-chrome transition-transform hover:scale-110', k === key && 'ring-2 ring-chrome-fg')} />
      ))}
    </div>
  );
}

function ThemeToggle({ collapsed }) {
  const [t, setT] = useState(() => { try { return localStorage.getItem('ss-theme') || 'light'; } catch { return 'light'; } });
  useEffect(() => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('ss-theme', t); } catch { /* private mode */ }
  }, [t]);
  if (collapsed) {
    const [, label, Icon] = THEMES.find(([k]) => k === t);
    const next = THEME_ORDER[(THEME_ORDER.indexOf(t) + 1) % THEME_ORDER.length];
    return (
      <button onClick={() => setT(next)} data-tip={`Theme: ${label}. Click for ${next}`} aria-label={`Theme: ${label}. Switch to ${next}`}
        className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-chrome-fg/15 text-chrome-fg/70 hover:text-chrome-fg"><Icon size={15} /></button>
    );
  }
  return (
    <div className="flex rounded-lg border border-chrome-fg/15 p-0.5" role="group" aria-label="Theme">
      {THEMES.map(([k, label, Icon]) => (
        <button key={k} onClick={() => setT(k)} aria-pressed={t === k} data-tip={`${label} theme`} aria-label={`${label} theme`}
          className={cn('flex h-7 flex-1 items-center justify-center rounded-md text-chrome-fg/60 transition-colors hover:text-chrome-fg', t === k && 'bg-chrome-fg/15 text-chrome-fg')}>
          <Icon size={14} />
        </button>
      ))}
    </div>
  );
}

export default function App() {
  const [meta, setMeta] = useState(null);
  const [generationSettings, setGenerationSettings] = useState(null);
  const [switchingProvider, setSwitchingProvider] = useState(false);
  const [providerError, setProviderError] = useState('');
  const saveGenerationSettings = async (changes) => {
    const settings = await api.put('/api/settings', changes);
    setGenerationSettings(settings);
    return settings;
  };
  const reloadGenerationSettings = useCallback(() => api.get('/api/settings').then((settings) => {
    setGenerationSettings(settings); setProviderError('');
  }).catch((e) => setProviderError(e.message)), []);
  useEffect(() => { reloadGenerationSettings(); }, [reloadGenerationSettings]);
  const switchProvider = async () => {
    setSwitchingProvider(true); setProviderError('');
    try {
      await saveGenerationSettings({ generation_provider: generationSettings.generation_provider === 'codex' ? 'claude' : 'codex' });
    } catch (e) { setProviderError(e.message); }
    finally { setSwitchingProvider(false); }
  };
  const [route, setRoute] = useState(parseHash());
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [newEdit, setNewEdit] = useState(false); // the New edited video dialog, openable from any screen
  const dialogs = useDialogs();
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('ss-collapsed') === '1'; } catch { return false; } });
  const toggleCollapsed = () => setCollapsed((c) => { try { localStorage.setItem('ss-collapsed', c ? '0' : '1'); } catch { /* private mode */ } return !c; });

  const reloadMeta = useCallback(() => api.get('/api/meta').then(setMeta).catch((e) => setError(e.message)), []);
  useEffect(() => { reloadMeta(); }, [reloadMeta]);
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const go = (view, params) => { location.hash = `/${view}${params ? '?' + new URLSearchParams(params) : ''}`; };
  const notify = (m) => { setToast(m); clearTimeout(notify.t); notify.t = setTimeout(() => setToast(''), 2600); };

  if (error) return (
    <div className="mx-auto mt-[18vh] max-w-lg px-6">
      <h1 className="text-3xl">Can't reach the server</h1>
      <p className="mt-3 text-gray-400">{error}</p>
      <p className="mt-2 text-gray-400">Start it with <code className="rounded bg-white/10 px-1.5 py-0.5">npm start</code> in <code className="rounded bg-white/10 px-1.5 py-0.5">social/</code>.</p>
    </div>
  );
  if (!meta) return <AppSkeleton />;

  const current = VIEWS.find(([k]) => k === route.view) || VIEWS[0];
  const View = current[3];
  return (
    <Ctx.Provider value={{ meta, reloadMeta, go, notify, newEditVideo: () => setNewEdit(true), generationSettings, saveGenerationSettings, params: route.params, confirm: dialogs.confirm, prompt: dialogs.prompt }}>
      <Tooltips />
      {/* sidebar: always dark, accent on active. Collapses to an icon rail. */}
      <aside className={cn('fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-chrome-fg/10 bg-chrome text-chrome-fg transition-[width] duration-300 lg:flex', collapsed ? 'w-[72px]' : 'w-64')}>
        <div className={cn('relative', collapsed ? 'px-3 pb-4 pt-6' : 'px-6 pb-6 pt-7')}>
          {collapsed ? (
            <Logo label="Social Studio" className="mx-auto h-11 w-11" data-tip="Social Studio" />
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Logo className="h-11 w-11 shrink-0" />
                <div>
                  <div className="font-display text-xl leading-none">Social Studio</div>
                  <div className="mt-1.5 text-xs leading-none text-chrome-fg/50">Open source · runs locally</div>
                </div>
              </div>
              <div className="mt-4 text-xs text-chrome-fg/50">Posts for every product, in one place</div>
            </>
          )}
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3" aria-label="Main">
          {NAV.map(([k, label, Icon]) => {
            const on = current[0] === k;
            return (
              <a key={k} href={`#/${k}`} aria-current={on ? 'page' : undefined} data-tip={collapsed ? label : `Go to ${label}`} aria-label={collapsed ? label : undefined}
                className={cn('group relative flex items-center rounded-lg py-2.5 text-[13px] font-semibold transition-colors', collapsed ? 'justify-center px-0' : 'gap-3 px-3',
                  on ? 'bg-lime/10 text-lime' : 'text-chrome-fg/65 hover:bg-chrome-fg/5 hover:text-chrome-fg')}>
                {on && <span className="absolute -left-3 top-2 h-[calc(100%-1rem)] w-1 rounded-r bg-lime" />}
                <Icon size={collapsed ? 19 : 17} weight={on ? 'fill' : 'regular'} />{!collapsed && label}
              </a>
            );
          })}
        </nav>
        <div className="space-y-3 border-t border-chrome-fg/10 p-3">
          <AccentPicker collapsed={collapsed} />
          <ThemeToggle collapsed={collapsed} />
          {!collapsed && <div className="flex items-center gap-2 px-1 text-xs text-chrome-fg/50"><span className="h-1.5 w-1.5 rounded-full bg-lime" />Running locally on 127.0.0.1</div>}
          <button onClick={toggleCollapsed} aria-expanded={!collapsed} data-tip={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={cn('flex h-9 items-center rounded-lg text-chrome-fg/60 transition-colors hover:bg-chrome-fg/5 hover:text-chrome-fg', collapsed ? 'w-full justify-center' : 'w-full gap-3 px-3 text-[13px] font-semibold')}>
            {collapsed ? <SidebarSimple size={18} /> : <><SidebarSimple size={17} />Collapse</>}
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex items-center gap-3 overflow-x-auto border-b border-chrome-fg/10 bg-chrome px-4 py-2.5 text-chrome-fg lg:hidden">
        <Logo label="Social Studio" className="h-7 w-7" />
        <nav className="flex gap-1" aria-label="Main">
          {NAV.map(([k, label, Icon]) => (
            <a key={k} href={`#/${k}`} data-tip={`Go to ${label}`} className={cn('flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-semibold', current[0] === k ? 'bg-lime/10 text-lime' : 'text-chrome-fg/65')}><Icon size={14} />{label}</a>
          ))}
        </nav>
      </header>

      <main className={cn('min-h-screen transition-[margin] duration-300', collapsed ? 'lg:ml-[72px]' : 'lg:ml-64')}>
        <div className="border-b border-chrome-fg/10 bg-chrome text-chrome-fg px-5 sm:px-8 lg:px-12" aria-label="Generation provider">
          <div className="mx-auto flex min-h-8 max-w-[1560px] flex-wrap items-center justify-end gap-x-3 gap-y-1 py-1 text-[11px]">
            {generationSettings ? <>
              <span className="text-chrome-fg/70" role="status">New jobs use <strong className="font-semibold text-chrome-fg">{generationSettings.generation_provider === 'codex' ? 'Codex' : 'Claude Code'}</strong></span>
              <button className="font-semibold text-lime underline underline-offset-4 hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-wait disabled:opacity-50" disabled={switchingProvider} onClick={switchProvider}>{switchingProvider ? 'Switching…' : `Switch to ${generationSettings.generation_provider === 'codex' ? 'Claude Code' : 'Codex'}`}</button>
              <a className="text-chrome-fg/70 underline underline-offset-4 hover:text-lime" href="#/context">Provider settings</a>
            </> : <span className="text-chrome-fg/70">{providerError ? 'Provider unavailable' : 'Loading provider…'}</span>}
            {providerError && <span role="alert" className="text-danger">{providerError} <button className="underline underline-offset-4" onClick={reloadGenerationSettings}>Retry</button></span>}
          </div>
        </div>
        <div className="px-5 py-6 sm:px-8 lg:px-12 lg:py-8">
          <div className="mx-auto max-w-[1560px]"><View key={current[0]} /></div>
        </div>
      </main>
      {dialogs.element}
      {newEdit && <NewEditDialog onClose={() => setNewEdit(false)} />}
      {toast && <div role="status" className="fixed bottom-6 left-1/2 z-50 animate-rise rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-accent shadow-pop">{toast}</div>}
    </Ctx.Provider>
  );
}
