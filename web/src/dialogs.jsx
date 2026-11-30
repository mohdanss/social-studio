import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from './cn.js';

// Promise-based replacements for window.prompt / confirm, rendered as an in-app modal.
//   const ok   = await confirm({ title, body, confirmLabel, danger });
//   const name = await prompt({ title, body, label, placeholder, confirmLabel, validate });  // null when cancelled
// `validate(value)` returns an error string (keeps the dialog open) or a falsy value.
export function useDialogs() {
  const [dlg, setDlg] = useState(null);
  const open = useCallback((cfg) => new Promise((resolve) => setDlg({ ...cfg, resolve })), []);
  const confirm = useCallback((o) => open({ kind: 'confirm', ...o }), [open]);
  const prompt = useCallback((o) => open({ kind: 'prompt', ...o }), [open]);
  const close = (value) => { dlg.resolve(value); setDlg(null); };
  return { confirm, prompt, element: dlg ? <Dialog key={dlg.title} dlg={dlg} close={close} /> : null };
}

function Dialog({ dlg, close }) {
  const isPrompt = dlg.kind === 'prompt';
  const [value, setValue] = useState(dlg.defaultValue || '');
  const [error, setError] = useState('');
  const inputRef = useRef(null);
  const okRef = useRef(null);
  const cancel = () => close(isPrompt ? null : false);

  useEffect(() => {
    const prev = document.activeElement;
    (isPrompt ? inputRef : okRef).current?.focus();
    return () => prev?.focus?.();
  }, [isPrompt]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const submit = (e) => {
    e.preventDefault();
    if (!isPrompt) return close(true);
    const v = value.trim();
    if (!v) return setError('Enter a value.');
    const msg = dlg.validate?.(v);
    if (msg) return setError(msg);
    close(v);
  };

  return (
    <div className="fixed inset-0 z-[60] grid animate-fadein place-items-center bg-chrome/60 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <form role={isPrompt ? 'dialog' : 'alertdialog'} aria-modal="true" aria-labelledby="dlg-title" onSubmit={submit}
        className="panel w-full max-w-md animate-dialog space-y-4 !bg-dark p-6 shadow-pop">
        <div>
          <h2 id="dlg-title" className="text-2xl">{dlg.title}</h2>
          {dlg.body && <p className="mt-1.5 text-gray-400">{dlg.body}</p>}
        </div>
        {isPrompt && (
          <label className="label">{dlg.label}
            <input ref={inputRef} className={cn('input', error && '!border-danger')} value={value} placeholder={dlg.placeholder} spellCheck="false" autoComplete="off"
              aria-invalid={!!error} aria-describedby={error ? 'dlg-err' : undefined}
              onChange={(e) => { setValue(e.target.value); setError(''); }} />
            {error && <span id="dlg-err" className="text-xs font-medium text-danger">{error}</span>}
          </label>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={cancel}>{dlg.cancelLabel || 'Cancel'}</button>
          <button ref={okRef} className={cn('btn', dlg.danger ? 'btn-danger !border-danger/40' : 'btn-primary')}>{dlg.confirmLabel || (isPrompt ? 'Create' : 'OK')}</button>
        </div>
      </form>
    </div>
  );
}
