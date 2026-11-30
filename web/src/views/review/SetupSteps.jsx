import React from 'react';
import { Check } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import Uploader from './Uploader.jsx';

// A post that is not ready to review yet: where it is, and the one thing to do next.
export default function SetupSteps({ edit, onAction, busy, running, postKey, limitMb, onUploaded }) {
  const { stage, source, transcript, plan, path } = edit;
  const order = ['no-footage', 'no-transcript', 'no-plan', 'no-render'];
  const at = order.indexOf(stage);
  const steps = [
    { title: 'Footage', done: !!source, text: source ? `${source.name} (${source.size_mb} MB)` : 'Upload the raw video: someone talking to camera, with sound.', upload: stage === 'no-footage' },
    { title: 'Transcript', done: !!transcript, text: transcript ? `${transcript.words} words, ${transcript.model}` : 'Turns the speech into text with a time on every word, on this machine.', action: stage === 'no-transcript' && ['transcribe', 'Transcribe'] },
    { title: 'Edit plan', done: !!plan, text: plan ? `${plan.runs.length} runs kept, ${plan.zooms.length} zooms, ${plan.duration.toFixed(1)}s` : edit.plan_error || 'The editor reads the transcript and decides what to keep, cut and zoom.', action: stage === 'no-plan' && ['plan', 'Plan the edit'] },
    { title: 'Draft render', done: false, text: 'Renders a quick half-size video so you can watch it and leave notes.', action: stage === 'no-render' && ['render-draft', 'Render a draft'] },
  ];
  return (
    <div className="panel mx-auto max-w-2xl space-y-1 p-6">
      <h2 className="text-2xl">Get this edit ready to review</h2>
      <p className="pb-4 text-gray-400">Each step runs here and takes a minute or two. You can leave and come back; progress shows at the top.</p>
      <ol className="space-y-3">
        {steps.map((s, i) => {
          const current = i === at && !s.done;
          return (
            <li key={s.title} className={cn('flex items-start gap-4 rounded-xl border p-4', current ? 'border-primary bg-primary/10' : 'border-white/10', !current && !s.done && 'opacity-60')}>
              <span className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold', s.done ? 'bg-primary text-on-accent' : 'bg-white/10')}>{s.done ? <Check size={12} weight="bold" /> : i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="font-bold">{s.title}</div>
                <p className="mt-0.5 text-[13px] leading-relaxed text-gray-300">{s.text}</p>
                {s.upload && <div className="mt-3"><Uploader postKey={postKey} limitMb={limitMb} onDone={onUploaded} /></div>}
                {s.upload && <p className="mt-2 font-mono text-[11px] text-gray-500">Or put the file in {path}/source/ yourself.</p>}
              </div>
              {s.action && <button type="button" className="btn btn-primary shrink-0" disabled={busy || running} onClick={() => onAction(s.action[0])}>{busy === s.action[0] ? <Spinner /> : null}{s.action[1]}</button>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
