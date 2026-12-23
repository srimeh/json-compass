import { useEffect, useState } from 'react';
import { CircleAlert, TriangleAlert } from 'lucide-react';
import type { Severity } from '@shared/validate';
import { cx } from './ui';

export const inputClass =
  'w-full min-w-0 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[13px] placeholder:text-zinc-400 dark:border-zinc-700 dark:bg-zinc-950';
export const buttonClass =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 bg-white px-2.5 font-medium enabled:hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:enabled:hover:bg-zinc-800';
export const mainButtonClass =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-transparent bg-[var(--vscode-button-background)] px-2.5 font-medium text-[var(--vscode-button-foreground)] hover:bg-[var(--vscode-button-hoverBackground)]';
export const cardClass = 'rounded-xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900';

/** Commits on Enter or when leaving the field, so half-typed values never reach the document. Escape reverts. */
export function TextInput({
  value,
  onCommit,
  label,
  multiline,
  className,
  ...rest
}: {
  value: string;
  onCommit(value: string): void;
  label: string;
  multiline?: boolean;
  className?: string;
  placeholder?: string;
  inputMode?: 'numeric' | 'decimal';
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  const shared = {
    value: draft,
    'aria-label': label,
    spellCheck: false,
    onBlur: commit,
    className: cx(inputClass, multiline && 'font-mono text-[12px]', className),
    ...rest,
  };
  if (multiline) return <textarea rows={Math.min(12, draft.split('\n').length + 1)} {...shared} onChange={(e) => setDraft(e.target.value)} />;
  return (
    <input
      {...shared}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        else if (e.key === 'Escape' && draft !== value) (e.stopPropagation(), setDraft(value));
      }}
    />
  );
}

export function Toggle({ on, onChange, label, hint = label, disabled }: { on: boolean; onChange(on: boolean): void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={hint}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cx('relative h-[18px] w-8 shrink-0 rounded-full transition-colors disabled:opacity-40', on ? 'bg-sky-600' : 'bg-zinc-300 dark:bg-zinc-700')}
    >
      <span className={cx('absolute left-0.5 top-0.5 size-3.5 rounded-full bg-white shadow-sm transition-transform', on && 'translate-x-3.5')} />
    </button>
  );
}

const SEVERITY = {
  error: { icon: CircleAlert, tone: 'text-rose-600 dark:text-rose-400', label: 'Error' },
  warning: { icon: TriangleAlert, tone: 'text-amber-600 dark:text-amber-400', label: 'Warning' },
} as const;

export function SeverityIcon({ severity, title }: { severity: Severity; title?: string }) {
  const { icon: Icon, tone, label } = SEVERITY[severity];
  return (
    <span role="img" aria-label={title ?? label} title={title ?? label} className={cx('inline-flex shrink-0', tone)}>
      <Icon size={14} />
    </span>
  );
}
