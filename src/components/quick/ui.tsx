import React, { useEffect, useRef, useState } from 'react';

const FOCUS =
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 dark:focus-visible:outline-emerald-400';

const KINDS = {
  primary:
    'bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-600 dark:hover:bg-emerald-600 dark:disabled:bg-slate-700 dark:disabled:text-slate-300',
  secondary:
    'border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700',
  quiet:
    'text-slate-700 hover:bg-slate-200/70 disabled:opacity-40 dark:text-slate-200 dark:hover:bg-slate-800',
  danger: 'text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/50',
};

interface BigButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: keyof typeof KINDS;
  large?: boolean;
  icon?: React.ReactNode;
}

export const BigButton: React.FC<BigButtonProps> = ({
  kind = 'secondary',
  large = false,
  icon,
  className = '',
  children,
  ...rest
}) => (
  <button
    type="button"
    {...rest}
    className={`inline-flex items-center justify-center gap-2.5 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed ${FOCUS} ${KINDS[kind]} ${
      large ? 'min-h-14 px-7 text-lg' : 'min-h-12 px-4 text-base'
    } ${className}`}
  >
    {icon}
    {children}
  </button>
);

export const fieldClass = (marked = false) =>
  `w-full rounded-lg border bg-white px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700/25 focus:outline-none dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400 ${
    marked ? 'border-amber-500 dark:border-amber-400' : 'border-slate-300 dark:border-slate-600'
  }`;

export const cardClass =
  'rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900';

/** Keeps typing local and fast; saves when the person pauses or leaves the field. */
export function useDelayedCommit(value: string, onCommit: (next: string) => void, delay = 700) {
  const [text, setText] = useState(value);
  const latest = useRef({ text: value, saved: value, onCommit });
  latest.current.onCommit = onCommit;
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    // Ignore the echo of our own save so it never overwrites newer typing
    if (value === latest.current.saved) return;
    window.clearTimeout(timer.current);
    latest.current.saved = value;
    latest.current.text = value;
    setText(value);
  }, [value]);

  const commit = () => {
    window.clearTimeout(timer.current);
    const now = latest.current;
    if (now.text === now.saved) return;
    now.saved = now.text;
    now.onCommit(now.text);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => () => commitRef.current(), []);

  return {
    text,
    change: (next: string) => {
      latest.current.text = next;
      setText(next);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => commitRef.current(), delay);
    },
    commit,
  };
}

/** A text box that grows with its content. */
export const GrowingText: React.FC<
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }
> = ({ className = '', ...rest }) => (
  <textarea
    rows={1}
    {...rest}
    style={{ fieldSizing: 'content' } as React.CSSProperties}
    ref={(el) => {
      // Browsers without `field-sizing` get the same result by measuring
      if (!el || CSS.supports('field-sizing', 'content')) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + 2}px`;
    }}
    className={`block resize-none ${className}`}
  />
);
