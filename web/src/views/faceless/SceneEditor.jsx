// Edit a faceless script scene by scene: what the voice says and what is on screen. Saved through the same check the
// writer agent uses (tools/faceless.py check), so whatever is saved will render.
import React from 'react';
import { ArrowDown, ArrowUp, CopySimple, Plus, Trash } from '@phosphor-icons/react';
import { cn } from '../../cn.js';

export const TYPES = [
  ['kinetic', 'Moving words', 'The narration itself, big and in sync'], ['title', 'Title', 'A hook headline'], ['list', 'List', 'Items appear as they are said'],
  ['steps', 'Steps', 'Numbered steps joined by a line'], ['stat', 'Number', 'A number that counts up'], ['compare', 'Compare', 'Myth vs fact, before vs after'],
  ['icon', 'Icon', 'One big emoji and a line'], ['chart', 'Bar chart', 'Bars that grow'], ['quote', 'Quote', 'A real quotation'], ['outro', 'Call to action', 'The ending'],
];
const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

// Something valid to start from when the type changes, built from what the scene already says.
function defaultsFor(type, sc) {
  const short = (sc.narration || '').split(/[.!?]/)[0].split(/\s+/).slice(0, 6).join(' ') || 'Your headline';
  return {
    title: { text: short }, kinetic: {}, list: { items: ['First', 'Second', 'Third'] }, steps: { items: ['Do this', 'Then this', 'Finally this'] },
    stat: { value: Number((sc.narration || '').match(/\d[\d,.]*/)?.[0]?.replace(/,/g, '')) || 10, label: short },
    quote: { text: sc.narration?.slice(0, 150) || 'Quote', by: '' }, compare: { left: { label: 'Myth', text: 'What people think' }, right: { label: 'Fact', text: 'What is true' } },
    icon: { icon: '💡', text: short }, chart: { bars: [{ label: 'A', value: 30 }, { label: 'B', value: 70 }] }, outro: { text: 'Follow for more' },
  }[type];
}

const F = ({ label, children, wide }) => <label className={cn('label !gap-1 !text-[11px]', wide && 'sm:col-span-2')}>{label}{children}</label>;

function VisualFields({ v, set }) {
  const put = (k, val) => set({ ...v, [k]: val === '' ? undefined : val });
  const side = (k, f, val) => set({ ...v, [k]: { ...v[k], [f]: val } });
  switch (v.type) {
    case 'title': case 'outro':
      return <>
        <F label={v.type === 'title' ? 'Headline' : 'Call to action'} wide><input className="input" value={v.text || ''} maxLength={160} onChange={(e) => put('text', e.target.value)} /></F>
        {v.type === 'outro' && <F label="Smaller line (optional)" wide><input className="input" value={v.sub || ''} maxLength={90} onChange={(e) => put('sub', e.target.value)} /></F>}
      </>;
    case 'kinetic':
      return <>
        <F label="Fixed words instead (optional)" wide><input className="input" value={v.text || ''} maxLength={160} onChange={(e) => put('text', e.target.value)} placeholder="Empty: the narration itself appears, word by word" /></F>
        <F label="Emoji above (optional)"><input className="input" value={v.icon || ''} maxLength={12} onChange={(e) => put('icon', e.target.value)} /></F>
      </>;
    case 'list': case 'steps':
      return <>
        <F label="Heading (optional)" wide><input className="input" value={v.title || ''} maxLength={70} onChange={(e) => put('title', e.target.value)} /></F>
        <F label="Items, one per line (2 to 6)" wide><textarea className="input min-h-[84px]" value={(v.items || []).join('\n')} onChange={(e) => set({ ...v, items: e.target.value.split('\n').map((x) => x.slice(0, 70)) })} onBlur={(e) => set({ ...v, items: lines(e.target.value) })} /></F>
      </>;
    case 'stat':
      return <>
        <F label="Number"><input type="number" className="input" value={v.value ?? ''} onChange={(e) => set({ ...v, value: e.target.value === '' ? '' : Number(e.target.value) })} /></F>
        <F label="Decimals"><select className="input" value={v.decimals || 0} onChange={(e) => put('decimals', Number(e.target.value) || undefined)}>{[0, 1, 2].map((n) => <option key={n} value={n}>{n}</option>)}</select></F>
        <F label="Before it (e.g. $)"><input className="input" value={v.prefix || ''} maxLength={6} onChange={(e) => put('prefix', e.target.value)} /></F>
        <F label="After it (e.g. %, M)"><input className="input" value={v.suffix || ''} maxLength={12} onChange={(e) => put('suffix', e.target.value)} /></F>
        <F label="What it means" wide><input className="input" value={v.label || ''} maxLength={160} onChange={(e) => put('label', e.target.value)} /></F>
      </>;
    case 'quote':
      return <>
        <F label="Quotation" wide><textarea className="input min-h-[60px]" value={v.text || ''} maxLength={160} onChange={(e) => put('text', e.target.value)} /></F>
        <F label="Who said it" wide><input className="input" value={v.by || ''} maxLength={60} onChange={(e) => put('by', e.target.value)} /></F>
      </>;
    case 'compare':
      return ['left', 'right'].map((k) => (
        <React.Fragment key={k}>
          <F label={`${k === 'left' ? 'First' : 'Second'} side label`}><input className="input" value={v[k]?.label || ''} maxLength={24} onChange={(e) => side(k, 'label', e.target.value)} /></F>
          <F label="Text"><input className="input" value={v[k]?.text || ''} maxLength={110} onChange={(e) => side(k, 'text', e.target.value)} /></F>
        </React.Fragment>
      ));
    case 'icon':
      return <>
        <F label="Emoji"><input className="input !text-xl" value={v.icon || ''} maxLength={12} onChange={(e) => put('icon', e.target.value)} /></F>
        <F label="Line under it"><input className="input" value={v.text || ''} maxLength={160} onChange={(e) => put('text', e.target.value)} /></F>
      </>;
    case 'chart':
      return <>
        <F label="Heading (optional)"><input className="input" value={v.title || ''} maxLength={70} onChange={(e) => put('title', e.target.value)} /></F>
        <F label="Unit (optional, e.g. %)"><input className="input" value={v.unit || ''} maxLength={12} onChange={(e) => put('unit', e.target.value)} /></F>
        <F label="Bars, one per line as label: value" wide>
          <textarea className="input min-h-[84px] font-mono !text-xs" defaultValue={(v.bars || []).map((b) => `${b.label}: ${b.value}`).join('\n')}
            onBlur={(e) => set({ ...v, bars: lines(e.target.value).map((l) => { const m = l.match(/^(.*?):\s*(-?[\d.]+)\s*$/); return m ? { label: m[1].trim().slice(0, 30), value: Number(m[2]) } : { label: l.slice(0, 30), value: 0 }; }) })} />
        </F>
      </>;
    default: return null;
  }
}

export default function SceneEditor({ script, onChange, errors, playheadScene, onJump }) {
  const scenes = script.scenes;
  const update = (i, patch) => onChange({ ...script, scenes: scenes.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  const move = (i, d) => { const a = [...scenes]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange({ ...script, scenes: a }); };
  const remove = (i) => onChange({ ...script, scenes: scenes.filter((_, k) => k !== i) });
  const nextId = () => { let n = scenes.length + 1; while (scenes.some((s) => s.id === `s${n}`)) n++; return `s${n}`; };
  const insert = (i, sc) => { const a = [...scenes]; a.splice(i + 1, 0, sc); onChange({ ...script, scenes: a }); };
  const errFor = (i, sc) => errors.filter((e) => e.startsWith(`scene ${i + 1} (`) || e.includes(`(${sc.id})`));
  return (
    <div className="space-y-3">
      <label className="label">Title (for you; not shown)<input className="input" value={script.title || ''} maxLength={120} onChange={(e) => onChange({ ...script, title: e.target.value })} /></label>
      <ol className="space-y-3">
        {scenes.map((sc, i) => {
          const v = sc.visual || { type: 'kinetic' };
          const errs = errFor(i, sc);
          return (
            <li key={sc.id || i} className={cn('rounded-xl border p-3.5 transition-colors', playheadScene === sc.id ? 'border-primary/70 bg-primary/5' : 'border-white/10', errs.length && '!border-danger/60')}>
              <div className="mb-2 flex items-center gap-2">
                <button type="button" onClick={() => onJump(sc.id)} className="chip hover:!bg-primary hover:!text-on-accent" data-tip="Jump the preview to this scene">#{i + 1}</button>
                <select className="input !w-auto !py-1 !text-xs font-semibold" value={v.type} onChange={(e) => update(i, { visual: { type: e.target.value, ...(v.kicker ? { kicker: v.kicker } : {}), ...defaultsFor(e.target.value, sc) } })} aria-label="What is on screen">
                  {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                <span className="hidden truncate text-[11px] text-gray-500 sm:inline">{TYPES.find((t) => t[0] === v.type)?.[2]}</span>
                <span className="ml-auto flex gap-1">
                  <button type="button" className="btn btn-sm btn-icon !w-7" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp size={12} /></button>
                  <button type="button" className="btn btn-sm btn-icon !w-7" disabled={i === scenes.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown size={12} /></button>
                  <button type="button" className="btn btn-sm btn-icon !w-7" onClick={() => insert(i, { ...structuredClone(sc), id: nextId() })} aria-label="Duplicate" data-tip="Duplicate"><CopySimple size={12} /></button>
                  <button type="button" className="btn btn-sm btn-icon btn-danger !w-7" disabled={scenes.length <= 2} onClick={() => remove(i)} aria-label="Delete scene" data-tip="Delete scene"><Trash size={12} /></button>
                </span>
              </div>
              <label className="label !gap-1 !text-[11px]">Narration (what the voice says)
                <textarea className="input min-h-[56px] !text-[13px] leading-relaxed" value={sc.narration || ''} maxLength={400} onChange={(e) => update(i, { narration: e.target.value })} placeholder="Empty makes a silent beat (then set its length below)" />
              </label>
              <div className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">
                <VisualFields v={v} set={(nv) => update(i, { visual: nv })} />
                <F label="Kicker (small label, optional)"><input className="input" value={v.kicker || ''} maxLength={40} onChange={(e) => update(i, { visual: { ...v, kicker: e.target.value || undefined } })} placeholder="Myth, Step 2, #3, 1889" /></F>
                <F label="Highlight words (comma separated)"><input className="input" value={(sc.emphasis || []).join(', ')} onChange={(e) => update(i, { emphasis: e.target.value.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 6) })} /></F>
                {sc.narration?.trim()
                  ? <F label="Extra hold after the voice (s)"><input type="number" min={0} max={4} step={0.1} className="input" value={sc.hold ?? ''} onChange={(e) => update(i, { hold: e.target.value === '' ? undefined : Number(e.target.value) })} /></F>
                  : <F label="Length of this silent beat (s)"><input type="number" min={0.8} max={8} step={0.1} className="input" value={sc.duration ?? ''} onChange={(e) => update(i, { duration: e.target.value === '' ? undefined : Number(e.target.value) })} /></F>}
              </div>
              {errs.map((e) => <p key={e} className="mt-2 text-[11px] text-danger">{e.replace(/^scene \d+ \([^)]*\)( \(\w+\))?: /, '')}</p>)}
            </li>
          );
        })}
      </ol>
      <button type="button" className="btn btn-sm w-full border-dashed" disabled={scenes.length >= 30} onClick={() => insert(scenes.length - 2, { id: nextId(), narration: '', visual: { type: 'kinetic' } })}><Plus size={12} />Add a scene before the ending</button>
    </div>
  );
}
