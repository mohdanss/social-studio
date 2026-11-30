import React, { useRef, useState } from 'react';
import { Check, MagnifyingGlass } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { FONT_CATEGORIES, fontCss } from './shared.jsx';

const ROLES = {
  display: { label: 'Headlines', sample: 'A clear idea' },
  body: { label: 'Body & captions', sample: 'Every word should be easy to read.' },
};
const WEIGHT_NAMES = { 100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' };
const weightsOf = (font) => [...new Set(font?.weights.map((w) => w.weight) || [])].sort((a, b) => a - b);

function FontBrowser({ fonts, family, role, onChoose, onClose }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const matches = fonts.filter((font) => (!category || font.category === category)
    && font.family.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="space-y-3 rounded-xl border border-white/10 bg-surface-1 p-3" onKeyDown={(e) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
    }}>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <label className="relative block">
          <MagnifyingGlass size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input autoFocus type="search" className="input !pl-9" aria-label="Search fonts" placeholder="Search fonts" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select className="input" aria-label="Font category" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {FONT_CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2" role="group" aria-label={`${ROLES[role].label} font options`}>
        {matches.map((font) => (
          <button key={font.family} type="button" aria-pressed={family === font.family} onClick={() => onChoose(font)}
            className={cn('pick min-w-0 space-y-1 px-3 py-2 text-left', family === font.family && 'pick-on')}>
            <span className="flex items-center justify-between gap-2 text-[11px] font-semibold text-gray-300">
              {font.family}{family === font.family && <Check size={14} className="shrink-0 text-primary" />}
            </span>
            <span className="block truncate text-lg leading-tight" style={{ fontFamily: fontCss(font.family, fonts), fontWeight: weightsOf(font)[0] }}>{ROLES[role].sample}</span>
          </button>
        ))}
      </div>
      {!matches.length && <p role="status" className="text-sm text-gray-400">No fonts match. Try another name or category.</p>}
    </div>
  );
}

export default function Typography({ fonts, value, onChange, onReset, overrides }) {
  const [open, setOpen] = useState('');
  const triggers = useRef({});
  const choose = (role, font) => {
    const weightKey = `${role}_weight`;
    const current = value[weightKey] || 400;
    const weights = weightsOf(font);
    const nearest = weights.reduce((best, candidate) => Math.abs(candidate - current) < Math.abs(best - current) ? candidate : best);
    if (value[role] !== font.family) onChange({ [role]: font.family, [weightKey]: nearest });
  };
  return (
    <div className="space-y-3">
      {Object.entries(ROLES).map(([role, { label, sample }]) => {
        const family = value[role];
        const key = `${role}_weight`;
        const weight = value[key] || 400;
        const weights = weightsOf(fonts.find((font) => font.family === family));
        const options = [...new Set([...weights, weight])].sort((a, b) => a - b);
        return (
          <div key={role} className="space-y-2">
            <div className="rounded-xl border border-white/10 bg-white/[.025] p-3 sm:p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold">{label}</h3>
                  <p className="text-xs text-gray-400">{family}{overrides && !overrides[role] ? ' · Theme default' : ''}</p>
                </div>
                <button ref={(node) => { triggers.current[role] = node; }} type="button" className="btn btn-sm" aria-expanded={open === role} aria-label={`Choose font for ${label.toLowerCase()}`}
                  onClick={() => setOpen(open === role ? '' : role)}>
                  {open === role ? 'Close fonts' : 'Choose font'}
                </button>
              </div>
              <p className={cn('my-3 break-words leading-tight', role === 'display' ? 'text-3xl' : 'text-lg')}
                style={{ fontFamily: fontCss(family, fonts), fontWeight: weight, letterSpacing: role === 'display' ? value.tracking : undefined,
                  textTransform: role === 'display' && value.case === 'upper' ? 'uppercase' : undefined }}>{sample}</p>
              <div className="flex flex-wrap items-end gap-2">
                <label className="label min-w-[9rem] flex-1 sm:flex-none">Weight
                  <select className="input" aria-label={`${label} weight`} value={weight} disabled={options.length === 1}
                    onChange={(e) => onChange({ [key]: Number(e.target.value) })}>
                    {options.map((w) => <option key={w} value={w}>{WEIGHT_NAMES[w] ? `${WEIGHT_NAMES[w]} (${w})` : w}{!weights.includes(w) && ' · current'}</option>)}
                  </select>
                </label>
                {overrides?.[role] && <button type="button" className="btn btn-sm" onClick={() => onReset(role)} aria-label={`Reset ${label.toLowerCase()} to theme`}>Use theme type</button>}
              </div>
            </div>
            {open === role && <FontBrowser fonts={fonts} family={family} role={role}
              onChoose={(font) => choose(role, font)} onClose={() => { setOpen(''); triggers.current[role]?.focus(); }} />}
          </div>
        );
      })}
    </div>
  );
}
