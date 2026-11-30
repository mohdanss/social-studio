import React, { useEffect, useState } from 'react';
import { EditorSkeleton, LoadError } from '../loading.jsx';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { PageHeader } from '../ui.jsx';
import { MarkdownField } from '../markdown.jsx';

export default function ContextView() {
  const { meta, notify, params, generationSettings, saveGenerationSettings } = useStudio();
  const items = [
    { key: 'shared', label: 'Shared rules', url: '/api/context/shared', group: 'Rules' },
    { key: 'calendar', label: 'Content calendar', url: '/api/context/calendar', group: 'Rules' },
    { key: 'video-style', label: 'Video editing style', url: '/api/context/video-style', group: 'Rules' },
    ...meta.platforms.map((p) => ({ key: `platform/${p.slug}`, label: p.label, url: `/api/context/platform/${p.slug}`, group: 'Platforms' })),
    ...meta.post_types.map((t) => ({ key: `post-type/${t.slug}`, label: t.label + (t.status !== 'active' ? ' · planned' : ''), url: `/api/context/post-type/${t.slug}`, group: 'Post types' })),
  ];
  const [sel, setSel] = useState(items.find((i) => i.key === params.file) || items[0]);
  // Deep links (#/context?file=platform/linkedin&section=image-formats) from CTAs elsewhere in the app.
  useEffect(() => { const t = items.find((i) => i.key === params.file); if (t) setSel(t); }, [params.file, params.section]);
  const [text, setText] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [orig, setOrig] = useState('');
  const [settings, setSettings] = useState(null);
  const [provider, setProvider] = useState('claude');
  const [commands, setCommands] = useState({ claude: '', codex: '' });
  const cmd = commands[provider];

  useEffect(() => { let live = true; setText(null); setLoadError(''); api.get(sel.url).then((r) => { if (live) { setText(r.content); setOrig(r.content); } }).catch((e) => { if (live) setLoadError(e.message); }); return () => { live = false; }; }, [sel.key, loadAttempt]);
  useEffect(() => { if (generationSettings) { const s = generationSettings; setSettings(s); setProvider(s.generation_provider); setCommands({ claude: s.claude_cmd, codex: s.codex_cmd }); } }, [generationSettings]);

  const save = async () => { try { await api.put(sel.url, { content: text }); setOrig(text); notify('Saved'); } catch (e) { notify(e.message); } };
  const saveCmd = async () => { try { const s = await saveGenerationSettings({ generation_provider: provider, claude_cmd: commands.claude, codex_cmd: commands.codex }); setSettings(s); notify('Generation settings saved'); } catch (e) { notify(e.message); } };
  const groups = [...new Set(items.map((i) => i.group))];

  return (
    <>
      <PageHeader title="Context" sub="The markdown files the agents read. Edits take effect on the next job." />
      <div className="grid items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="panel sticky top-6 max-h-[calc(100vh-3rem)] space-y-3 overflow-y-auto p-2 lg:top-10 lg:max-h-[calc(100vh-5rem)]" aria-label="Context files">
          {groups.map((g) => (
            <div key={g}>
              <div className="eyebrow px-3 pb-1.5 pt-2">{g}</div>
              {items.filter((i) => i.group === g).map((i) => (
                <button key={i.key} data-tip={`Edit ${i.label}`} onClick={() => setSel(i)} className={cn('block w-full rounded-lg px-3 py-2 text-left text-[13px] font-semibold transition-colors', sel.key === i.key ? 'bg-white/10' : 'text-gray-300 hover:bg-white/5')}>{i.label}</button>
              ))}
            </div>
          ))}
        </aside>
        <section className="min-w-0 space-y-6">
          <div className="panel space-y-4 p-5">
            {text === null ? (loadError ? <LoadError message={loadError} onRetry={() => setLoadAttempt((n) => n + 1)} /> : <EditorSkeleton />) : (
              <>
                <MarkdownField key={`${sel.key}:${params.section || ''}`} value={text} section={sel.key === params.file ? params.section : undefined}><textarea className="editor" value={text} onChange={(e) => setText(e.target.value)} spellCheck="false" /></MarkdownField>
                <div className="flex items-center gap-3"><button className="btn btn-primary" data-tip="Save this file. Agents read it on the next job" disabled={text === orig} onClick={save}>Save</button>
                  <span className={cn('text-xs', text === orig ? 'text-gray-500' : 'text-warn-ink')}>{text === orig ? 'No changes' : 'Unsaved changes'}</span></div>
              </>
            )}
          </div>
          <div className="panel space-y-4 p-6">
            <div><h2 className="text-2xl">Generation command</h2>
              <p className="mt-1.5 max-w-2xl text-gray-400">Run from the repo root, with the brief sent on stdin. Choose Claude Code or Codex. Each uses your local CLI login. Changes apply to new jobs; customize the command if your CLI flags differ.</p></div>
            <label className="block">Generation provider
              <select className="input mt-2" value={provider} onChange={(e) => setProvider(e.target.value)} disabled={!settings}>
                <option value="claude">Claude Code</option><option value="codex">Codex</option>
              </select>
            </label>
            <input className="input font-mono !text-xs" value={cmd} onChange={(e) => setCommands({ ...commands, [provider]: e.target.value })} aria-label="Generation command" data-tip="Shell command that runs the agents. The brief is sent on stdin" />
            <button className="btn" data-tip="Save the command used to run the agents" disabled={!settings || (provider === settings.generation_provider && commands.claude === settings.claude_cmd && commands.codex === settings.codex_cmd)} onClick={saveCmd}>Save generation settings</button>
          </div>
        </section>
      </div>
    </>
  );
}
