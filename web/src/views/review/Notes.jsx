import React, { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { ArrowCounterClockwise, Check, GraduationCap, PencilSimple, Play, Sparkle, Trash, X } from '@phosphor-icons/react';
import { cn } from '../../cn.js';
import { Spinner } from '../../ui.jsx';
import { fmtTime, openNotes, sortNotes } from './timeline.js';

const OUTCOME = {
  applied: { label: 'Changed', tone: 'text-primary' },
  not_possible: { label: "Can't do from the plan", tone: 'text-warn-ink' },
  needs_human: { label: 'Needs your call', tone: 'text-warn-ink' },
  no_change: { label: 'No change made', tone: 'text-warn-ink' },
};

// Write a note about the moment the playhead is at (or about the whole video).
const Composer = forwardRef(function Composer({ time, onAdd, onFocus, disabled }, ref) {
  const [text, setText] = useState('');
  const [whole, setWhole] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus() }));
  const submit = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    try { await onAdd(whole ? null : time, t); setText(''); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 rounded-xl border border-white/10 p-3.5">
      <div className="flex items-center gap-2">
        <span className="eyebrow">New note</span>
        <span className="flex-1" />
        <button type="button" onClick={() => setWhole((w) => !w)} aria-pressed={whole} className={cn('chip transition-colors hover:bg-white/[.12]', whole && 'bg-primary text-on-accent')}
          data-tip={whole ? 'Switch back to a note at the current moment' : 'Make this a note about the whole video'}>{whole ? 'Whole video' : `At ${fmtTime(time)}`}</button>
      </div>
      <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} rows={2}
        onFocus={onFocus}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } e.stopPropagation(); }}
        placeholder={whole ? 'What should change about the video as a whole?' : 'What should change at this moment? e.g. “Cut the pause before this”'}
        className="input min-h-[56px] resize-none font-normal leading-relaxed" aria-label="Note text" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-gray-500">Enter to add · Shift+Enter for a new line</span>
        <button type="button" className="btn btn-sm btn-primary" onClick={submit} disabled={disabled || busy || !text.trim()}>{busy ? <Spinner size={12} /> : null}Add note</button>
      </div>
    </div>
  );
});

function NoteCard({ note, selected, onSeek, onUpdate, onDelete, locked }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note.text);
  useEffect(() => setDraft(note.text), [note.text]);
  const save = async () => { const t = draft.trim(); if (t && t !== note.text) await onUpdate(note, { text: t }); setEditing(false); };
  const reply = note.reply;
  const out = reply && OUTCOME[reply.outcome];
  return (
    <li id={`note-${note.id}`} className={cn('space-y-2 rounded-xl border p-3 transition-colors', selected ? 'border-primary bg-primary/10' : 'border-white/10', note.status === 'done' && 'opacity-60')}>
      <div className="flex items-start gap-2.5">
        <button type="button" onClick={() => onSeek(note)} className="chip shrink-0 transition-colors hover:bg-primary hover:text-on-accent" data-tip={note.t === null ? 'A note about the whole video' : 'Jump to this moment'} disabled={note.t === null}>
          {note.t !== null && <Play size={9} weight="fill" />}{fmtTime(note.t)}
        </button>
        {editing ? (
          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} className="input min-w-0 flex-1 resize-none font-normal leading-relaxed" aria-label="Edit note"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === 'Escape') { e.stopPropagation(); setDraft(note.text); setEditing(false); } e.stopPropagation(); }} onBlur={save} />
        ) : <p className={cn('min-w-0 flex-1 whitespace-pre-wrap break-words text-[13.5px] leading-relaxed', note.status === 'done' && 'line-through')}>{note.text}</p>}
      </div>
      {reply && (reply.text || out) && (
        <div className="rounded-lg bg-white/[.05] px-3 py-2 text-xs leading-relaxed text-gray-300">
          <span className={cn('mr-1.5 font-bold', out?.tone)}>{out?.label || 'Editor'}</span>{reply.text}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {note.status === 'open' && <button type="button" className="btn btn-sm" onClick={() => onUpdate(note, { status: 'done' })} data-tip="Mark this note as sorted"><Check size={12} />Resolve</button>}
        {note.status === 'applied' && <>
          <button type="button" className="btn btn-sm" onClick={() => onUpdate(note, { status: 'done' })} data-tip="The new render fixed it"><Check size={12} />Looks good</button>
          <button type="button" className="btn btn-sm" onClick={() => onUpdate(note, { status: 'open' })} data-tip="It still needs work: it goes back to the open notes"><ArrowCounterClockwise size={12} />Not fixed</button>
        </>}
        {note.status === 'done' && <button type="button" className="btn btn-sm" onClick={() => onUpdate(note, { status: 'open' })}><ArrowCounterClockwise size={12} />Reopen</button>}
        <span className="flex-1" />
        {!editing && <button type="button" className="btn btn-sm btn-icon !w-7" onClick={() => setEditing(true)} aria-label="Edit note" data-tip="Edit the wording" disabled={locked}><PencilSimple size={12} /></button>}
        {editing && <button type="button" className="btn btn-sm btn-icon !w-7" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDraft(note.text); setEditing(false); }} aria-label="Cancel editing"><X size={12} /></button>}
        <button type="button" className="btn btn-sm btn-icon btn-danger !w-7" onClick={() => onDelete(note)} aria-label="Delete note" data-tip="Delete this note"><Trash size={12} /></button>
      </div>
    </li>
  );
}

// Turn handled notes into rules. When suggestions are waiting for an answer it sits at the top of the list; otherwise it waits at the bottom.
function LearnCard({ learn, onLearn, onReview, learning, locked, lockReason }) {
  return (
    <section className="space-y-2.5 rounded-xl border border-primary/50 bg-primary/10 p-3.5" aria-label="Teach the editor">
      <h3 className="flex items-center gap-2 text-[13px] font-bold"><GraduationCap size={16} />Teach the editor</h3>
      {learn.proposal ? (
        <>
          <p className="text-xs leading-relaxed text-gray-300">The editor suggests {learn.proposal.rules.length} rule{learn.proposal.rules.length === 1 ? '' : 's'} from your notes. Check them before they are saved.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={onReview}>Review suggestions</button>
        </>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-gray-300">{learn.eligible} handled note{learn.eligible === 1 ? '' : 's'} can become rules the editor follows on every future video, so you do not have to say it twice. You approve each rule first.</p>
          <button type="button" className="btn btn-sm" disabled={locked || learning} onClick={onLearn} data-tip={locked ? lockReason : 'The editor reads the notes you resolved or confirmed and suggests general rules. Nothing is saved yet.'}>{learning ? <Spinner size={12} /> : <GraduationCap size={13} />}Learn from {learn.eligible} note{learn.eligible === 1 ? '' : 's'}</button>
        </>
      )}
    </section>
  );
}

const Group = ({ title, hint, children }) => (
  <section className="space-y-2">
    <div className="flex items-baseline gap-2"><h3 className="eyebrow">{title}</h3>{hint && <span className="text-[11px] text-gray-500">{hint}</span>}</div>
    <ul className="space-y-2">{children}</ul>
  </section>
);

const Notes = forwardRef(function Notes({ notes, time, selectedId, onAdd, onUpdate, onDelete, onSeek, onComposerFocus, onApply, applying, locked, lockReason, learn, onLearn, onReviewLearn, learning }, ref) {
  const sorted = sortNotes(notes);
  const open = sorted.filter((n) => n.status === 'open');
  const applied = sorted.filter((n) => n.status === 'applied');
  const done = sorted.filter((n) => n.status === 'done');
  const [showDone, setShowDone] = useState(false);
  const card = (n) => <NoteCard key={n.id} note={n} selected={selectedId === n.id} onSeek={onSeek} onUpdate={onUpdate} onDelete={onDelete} locked={locked} />;
  const count = openNotes(notes).length;

  return (
    <div className="space-y-5">
      <Composer ref={ref} time={time} onAdd={onAdd} onFocus={onComposerFocus} />
      {learn?.proposal && <LearnCard learn={learn} onLearn={onLearn} onReview={onReviewLearn} learning={learning} locked={locked} lockReason={lockReason} />}
      {!notes.length && <p className="rounded-xl border border-dashed border-white/15 px-4 py-6 text-center text-xs leading-relaxed text-gray-500">No notes yet. Watch the video, and press <kbd className="rounded bg-white/10 px-1 font-mono">N</kbd> wherever something should change.</p>}
      {open.length > 0 && <Group title={`Open · ${open.length}`}>{open.map(card)}</Group>}
      {applied.length > 0 && <Group title={`Applied · ${applied.length}`} hint="Check these in the new render">{applied.map(card)}</Group>}
      {done.length > 0 && (
        <section className="space-y-2">
          <button type="button" className="eyebrow flex items-center gap-1.5 hover:text-primary" onClick={() => setShowDone((s) => !s)} aria-expanded={showDone}>{showDone ? 'Hide' : 'Show'} resolved · {done.length}</button>
          {showDone && <ul className="space-y-2">{done.map(card)}</ul>}
        </section>
      )}
      {learn && !learn.proposal && learn.eligible > 0 && <LearnCard learn={learn} onLearn={onLearn} onReview={onReviewLearn} learning={learning} locked={locked} lockReason={lockReason} />}
      <div className="sticky bottom-4 z-10 space-y-2 rounded-xl border border-white/10 bg-surface-1 p-3.5 shadow-pop">
        <button type="button" className="btn btn-primary w-full" disabled={!count || locked || applying} onClick={onApply} data-tip={locked ? lockReason : count ? 'The editor changes the plan to address each open note, then a new draft is rendered' : 'Add a note first'}>
          {applying ? <Spinner /> : <Sparkle size={14} weight="fill" />}{applying ? 'Starting…' : count ? `Apply ${count} open note${count === 1 ? '' : 's'}` : 'No open notes to apply'}
        </button>
        <p className="text-[11px] leading-relaxed text-gray-500">The editor changes the cuts, zooms, captions or framing, then renders a new draft to check. Nothing is posted.</p>
      </div>
    </div>
  );
});

export default Notes;
