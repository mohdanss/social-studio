import React from 'react';
import { CheckCircle, Warning, XCircle } from '@phosphor-icons/react';
import { cn } from '../../cn.js';

const LEVEL = {
  FAIL: { icon: XCircle, tone: 'text-danger', label: 'Failed' },
  WARN: { icon: Warning, tone: 'text-warn-ink', label: 'Check' },
  PASS: { icon: CheckCircle, tone: 'text-primary', label: 'Passed' },
};
const NAME = { size: 'Size', length: 'Length', sync: 'Audio sync', audio: 'Audio', black: 'Black frames', 'black-start': 'Opens on black', 'black-end': 'Ends on black', frozen: 'Frozen picture',
  silence: 'Dead air', 'silence-start': 'Silent start', 'silence-end': 'Silent end', 'dead-air': 'Dead air', loudness: 'Loudness', clipping: 'Clipping', sound: 'Sound', broll: 'B-roll', stale: 'Render out of date' };

const Pill = ({ level }) => { const { icon: I, tone, label } = LEVEL[level]; return <span className={cn('inline-flex items-center gap-1 text-xs font-bold', tone)}><I size={14} weight="fill" />{label}</span>; };

// The automatic checks, and the pictures a person (or the editor agent) should look at: what a script cannot judge.
export default function QaPanel({ qa, postKey }) {
  if (!qa) return <p className="rounded-xl border border-dashed border-white/15 px-4 py-8 text-center text-xs leading-relaxed text-gray-500">No quality check yet. It runs after every render.</p>;
  const img = (name) => `/api/posts/${postKey}/edit/qa/${name}?v=${qa.version}`;
  const order = ['FAIL', 'WARN', 'PASS'];
  const checks = [...qa.checks].sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3"><Pill level={qa.status} /><span className="text-xs text-gray-500">checked {qa.file}</span></div>
      {qa.out_of_date && <p role="alert" className="rounded-xl border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-xs text-warn-ink">There is a newer render than this check. Render again to refresh it.</p>}
      <ul className="divide-y divide-white/10 rounded-xl border border-white/10">
        {checks.map((c, i) => (
          <li key={i} className="flex items-start gap-3 px-3.5 py-2.5 text-[13px]">
            <span className="w-24 shrink-0"><Pill level={c.level} /></span>
            <span className="min-w-0"><b>{NAME[c.id] || c.id}</b><span className="text-gray-300"> · {c.message}</span></span>
          </li>
        ))}
      </ul>
      {qa.has_sheet && (
        <section className="space-y-2">
          <h3 className="eyebrow">Frames from the video</h3>
          <a href={img('sheet.png')} target="_blank" rel="noreferrer" data-tip="Open full size"><img src={img('sheet.png')} alt="Frames from the hook, after each cut, mid-zoom and the end" className="w-full rounded-xl border border-white/10" /></a>
          <p className="text-[11px] leading-relaxed text-gray-500">{qa.frames.map((f) => f.label).join(' · ')}</p>
        </section>
      )}
      {qa.has_framing && (
        <section className="space-y-2">
          <h3 className="eyebrow">Where the crop sits on the original</h3>
          <a href={img('source-framing.png')} target="_blank" rel="noreferrer" data-tip="Open full size"><img src={img('source-framing.png')} alt="The original frame with the cropped area outlined" className="w-full rounded-xl border border-white/10" /></a>
          {qa.framing && <p className="text-[11px] leading-relaxed text-gray-500">{qa.framing}</p>}
        </section>
      )}
      <p className="text-[11px] leading-relaxed text-gray-500">A check can pass while the speaker is cropped out, so look at the pictures. To have the editor look too, run <code className="rounded bg-white/10 px-1">node server/cli.js review-edit {'<post folder>'}</code>.</p>
    </div>
  );
}
