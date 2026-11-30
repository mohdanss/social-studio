import React, { useEffect } from 'react';
import { Check } from '@phosphor-icons/react';
import { cn } from '../../cn.js';

// Arrow keys move focus between the options of a radiogroup / checkbox group (roving focus).
export const onArrowNav = (e) => {
  const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (!keys[e.key]) return;
  const items = [...e.currentTarget.querySelectorAll('[role="radio"],[role="checkbox"]')];
  const i = items.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  items[(i + keys[e.key] + items.length) % items.length].focus();
};

// Number keys 1-9 pick the nth option. Ignored while typing.
export function useNumberKeys(count, onPick, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const h = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= Math.min(9, count)) { e.preventDefault(); onPick(n - 1); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [count, onPick, enabled]);
}

// Selection badge. Mounts on selection, so the pop animation plays exactly then.
export const Tick = () => <span className="grid h-5 w-5 shrink-0 animate-pop place-items-center rounded-full bg-primary text-on-accent"><Check size={12} weight="bold" /></span>;

export const Kbd = ({ children }) => <kbd className="hidden rounded border border-white/20 px-1 font-mono text-[10px] text-gray-500 sm:inline">{children}</kbd>;

export const optionClass = (on) => cn('pick text-left', on && 'pick-on');

// A product-coloured canvas outline so Landscape / Square / Portrait read as real shapes.
export const CanvasPreview = ({ width, height, color, className }) => {
  const k = 44 / Math.max(width, height);
  return <span aria-hidden className={cn('inline-block shrink-0 rounded-none border border-white/20 shadow-card', className)} style={{ width: Math.round(width * k), height: Math.round(height * k), background: `linear-gradient(135deg, ${color || 'rgb(var(--c-muted))'}, rgb(var(--c-surface-2)))` }} />;
};
