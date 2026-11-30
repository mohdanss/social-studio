import React, { useEffect, useState, useCallback } from 'react';
import { accentHex } from '../themes.js';
import { FilePlus, Plus, Sparkle, Trash } from '@phosphor-icons/react';
import { EditorSkeleton, LoadError } from '../loading.jsx';
import { api } from '../api.js';
import { useStudio } from '../App.jsx';
import { cn } from '../cn.js';
import { PageHeader, ProductDot } from '../ui.jsx';
import { MarkdownField } from '../markdown.jsx';

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function NewProduct({ onCreated, onCancel }) {
  const { notify } = useStudio();
  const [f, setF] = useState({ name: '', slug: '', url: '', accent: accentHex(), status: 'live', audience: '' });
  const [touched, setTouched] = useState(false);
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value, ...(k === 'name' && !touched ? { slug: slugify(e.target.value) } : {}) }));
  const submit = async (e) => {
    e.preventDefault();
    try { const p = await api.post('/api/products', f); notify(`Created ${p.name}`); onCreated(p.slug); } catch (err) { notify(err.message); }
  };
  return (
    <form className="panel space-y-5 p-6" onSubmit={submit}>
      <div>
        <h2 className="text-2xl">Add a product</h2>
        <p className="mt-1.5 text-gray-400">Creates <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">context/products/&lt;slug&gt;/</code> with a <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">product.md</code> and a <code className="rounded bg-white/10 px-1.5 py-0.5 text-xs">topics.md</code> from the template. Fill them in next: the agents read every markdown file in the folder.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="label">Name<input className="input" value={f.name} onChange={set('name')} required /></label>
        <label className="label">Slug<input className="input font-mono" value={f.slug} onChange={(e) => { setTouched(true); setF({ ...f, slug: e.target.value }); }} pattern="[a-z0-9][a-z0-9\-]*" required /></label>
        <label className="label"><span>Live URL <span className="font-medium text-gray-500">(blank if none)</span></span><input className="input" value={f.url} onChange={set('url')} placeholder="https://" /></label>
        <label className="label">Status<select className="input" value={f.status} onChange={set('status')}><option value="live">Live</option><option value="pilot">Pilot</option><option value="internal">Internal</option></select></label>
        <label className="label">Audience (one line)<input className="input" value={f.audience} onChange={set('audience')} /></label>
        <label className="label">Accent colour<input type="color" data-tip="Brand colour used for this product across the app" className="input !h-[38px]" value={f.accent} onChange={set('accent')} /></label>
      </div>
      <div className="flex gap-2 border-t border-white/10 pt-5"><button className="btn btn-primary" data-tip="Create the product folder from the template">Create product</button><button type="button" className="btn" data-tip="Discard and go back" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function Editor({ slug, file, section, onSaved, onDeleted }) {
  const { notify, confirm } = useStudio();
  const [text, setText] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [orig, setOrig] = useState('');
  useEffect(() => { let live = true; setText(null); setLoadError(''); api.get(`/api/products/${slug}/files/${file}`).then((r) => { if (live) { setText(r.content); setOrig(r.content); } }).catch((e) => { if (live) setLoadError(e.message); }); return () => { live = false; }; }, [slug, file, loadAttempt]);
  if (text === null) return loadError ? <LoadError message={loadError} onRetry={() => setLoadAttempt((n) => n + 1)} /> : <EditorSkeleton />;
  const save = async () => { try { await api.put(`/api/products/${slug}/files/${file}`, { content: text }); setOrig(text); notify('Saved'); onSaved(); } catch (e) { notify(e.message); } };
  const del = async () => { if (await confirm({ title: `Delete ${file}?`, body: 'This permanently removes the file from the product folder. The agents will no longer read it.', confirmLabel: 'Delete file', danger: true })) { await api.del(`/api/products/${slug}/files/${file}`); onDeleted(); } };
  return (
    <div className="space-y-4 p-5">
      <MarkdownField value={text} section={section}><textarea className="editor" value={text} onChange={(e) => setText(e.target.value)} spellCheck="false" /></MarkdownField>
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" data-tip={`Save ${file}`} disabled={text === orig} onClick={save}>Save {file}</button>
        {file !== 'product.md' && <button className="btn btn-danger" data-tip={`Permanently delete ${file}`} onClick={del}><Trash size={14} />Delete file</button>}
        <span className={cn('text-xs', text === orig ? 'text-gray-500' : 'text-warn-ink')}>{text === orig ? 'No changes' : 'Unsaved changes'}</span>
      </div>
    </div>
  );
}

export default function Products() {
  const { meta, reloadMeta, go, params, notify, prompt } = useStudio();
  const [sel, setSel] = useState(params.slug || meta.products[0]?.slug || null);
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState(null);
  const [file, setFile] = useState(params.file || 'product.md');

  const [detailError, setDetailError] = useState('');
  const loadDetail = useCallback(() => { if (sel) { setDetailError(''); return api.get(`/api/products/${sel}`).then(setDetail).catch((e) => setDetailError(e.message)); } }, [sel]);
  useEffect(() => { setDetail(null); setFile(params.slug === sel && params.file ? params.file : 'product.md'); loadDetail(); }, [sel, loadDetail]);
  useEffect(() => { if (params.slug) setSel(params.slug); if (params.file) setFile(params.file); }, [params.slug, params.file, params.section]);

  const newFile = async () => {
    const entered = await prompt({
      title: 'New markdown file',
      body: 'The agents read every markdown file in the product folder before they write.',
      label: 'File name', placeholder: 'voice.md or faq.md', confirmLabel: 'Create file',
      validate: (v) => {
        const n = /\.md$/i.test(v) ? v : `${v}.md`;
        if (!/^[a-z0-9][a-z0-9_-]*\.md$/i.test(n)) return 'Use letters, numbers, dashes or underscores only.';
        if (detail?.files.includes(n)) return `${n} already exists.`;
      },
    });
    if (!entered) return;
    const name = /\.md$/i.test(entered) ? entered : `${entered}.md`;
    try { await api.put(`/api/products/${sel}/files/${name}`, { content: `# ${name.replace(/\.md$/, '')}\n\n` }); await reloadMeta(); loadDetail(); setFile(name); } catch (e) { notify(e.message); }
  };

  return (
    <>
      <PageHeader title="Products" sub="Each product is a folder of markdown. The agents read every file in it before they write.">
        <button className="btn btn-primary" data-tip="Add a new product" onClick={() => setAdding(true)}><Plus size={15} weight="bold" />Add product</button>
      </PageHeader>
      <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="panel sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto lg:top-10 lg:max-h-[calc(100vh-5rem)] flex flex-col gap-1 p-2" aria-label="Products">
          {meta.products.map((p) => (
            <button key={p.slug} data-tip={`Open ${p.name}`} onClick={() => { setAdding(false); setSel(p.slug); }}
              className={cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors', sel === p.slug && !adding ? 'bg-white/10' : 'hover:bg-white/5')}>
              <ProductDot color={p.accent} className="!h-3 !w-3" />
              <span className="min-w-0"><span className="block text-[13.5px] font-bold">{p.name}</span>
                <span className="block truncate text-xs text-gray-500">{p.status}{p.url ? ` · ${p.url.replace(/^https?:\/\//, '')}` : ''}</span></span>
            </button>
          ))}
        </aside>

        <section className="min-w-0 space-y-5">
          {adding ? <NewProduct onCancel={() => setAdding(false)} onCreated={async (slug) => { await reloadMeta(); setAdding(false); setSel(slug); }} />
            : detailError ? <LoadError message={detailError} onRetry={loadDetail} /> : !detail ? <div className="panel"><EditorSkeleton label="Loading product" /></div> : (
              <>
                <div className="panel flex flex-wrap items-start justify-between gap-4 p-6">
                  <div className="flex min-w-0 flex-1 items-start gap-4">
                    {detail.logo
                      ? <img src={`/api/products/${detail.slug}/logo?v=${encodeURIComponent(detail.logo)}`} alt={detail.name} className="h-14 w-14 shrink-0" />
                      : <span className="mt-1.5 h-10 w-10 shrink-0 rounded-xl shadow-card" style={{ background: detail.accent }} />}
                    <div><h2 className={cn('text-3xl leading-tight', detail.logo && 'sr-only')}>{detail.name}</h2><p className={cn('max-w-xl text-gray-400', detail.logo ? 'mt-0' : 'mt-1')}>{detail.audience || 'No audience set'}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5">{detail.counts.length ? detail.counts.map((c) => <span key={c.platform} className="chip">{c.platform} · {c.n}</span>) : <span className="text-xs text-gray-500">No posts yet</span>}</div></div>
                  </div>
                  <button className="btn" data-tip="Start a new post for this product" onClick={() => go('generate', { product: detail.slug })}><Sparkle size={14} />Generate a post</button>
                </div>

                <div>
                  <div className="flex flex-wrap items-end gap-1 px-1" role="tablist">
                    {detail.files.map((f) => <button key={f} data-tip={`Edit ${f}`} role="tab" aria-selected={file === f} className={cn('tab font-mono !text-xs', file === f && 'tab-on')} onClick={() => setFile(f)}>{f}</button>)}
                    <button className="tab !text-xs" data-tip="Add another markdown file for the agents to read" onClick={newFile}><FilePlus size={13} className="mr-1 inline" />New file</button>
                  </div>
                  <div className="panel !rounded-tl-none">
                    <Editor key={`${detail.slug}/${file}/${params.section || ''}`} section={params.slug === detail.slug && params.file === file ? params.section : undefined} slug={detail.slug} file={file} onSaved={() => { reloadMeta(); loadDetail(); }} onDeleted={() => { reloadMeta(); loadDetail(); setFile('product.md'); }} />
                  </div>
                </div>

                {file === 'topics.md' && (
                  <div className="panel overflow-hidden">
                    <header className="border-b border-white/10 px-5 py-3.5"><h2 className="font-sans text-[13px] font-bold">Backlog ({detail.topics.length})</h2></header>
                    {detail.topics.map((t) => (
                      <div key={t.title} className="flex items-center gap-3 border-t border-white/10 px-5 py-3 first:border-t-0">
                        <span className="flex-1 text-[13.5px] font-semibold">{t.title}</span>
                        <button className="btn btn-sm" data-tip="Generate a post on this topic" onClick={() => go('generate', { product: detail.slug, topic: t.title, guidance: [t.text && `Writing guidance: ${t.text}`, t.image && `Image guidance: ${t.image}`].filter(Boolean).join('\n') })}>Use<Sparkle size={12} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
        </section>
      </div>
    </>
  );
}
