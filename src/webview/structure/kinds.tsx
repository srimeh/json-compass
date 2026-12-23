import { Braces, Brackets, CircleSlash, Hash, ToggleLeft, Type, type LucideIcon } from 'lucide-react';
import { cx } from '../components/ui';
import type { Kind } from './rows';

export const KINDS: Record<Kind, { label: string; icon: LucideIcon; tone: string; text: string }> = {
  object: { label: 'Object', icon: Braces, tone: 'bg-violet-500/15 text-violet-700 dark:text-violet-300', text: '' },
  array: { label: 'List', icon: Brackets, tone: 'bg-sky-500/15 text-blue-700 dark:text-blue-300', text: '' },
  string: { label: 'Text', icon: Type, tone: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', text: 'text-emerald-800 dark:text-emerald-300' },
  number: { label: 'Number', icon: Hash, tone: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', text: 'text-amber-800 dark:text-amber-300' },
  boolean: { label: 'True / false', icon: ToggleLeft, tone: 'bg-rose-500/15 text-rose-700 dark:text-rose-300', text: 'text-rose-700 dark:text-rose-300' },
  null: { label: 'Null', icon: CircleSlash, tone: 'bg-zinc-500/15 text-zinc-500', text: 'italic text-zinc-500' },
};

export function KindIcon({ kind }: { kind: Kind }) {
  const { icon: Icon, tone, label } = KINDS[kind];
  return (
    <span role="img" aria-label={label} title={label} className={cx('inline-flex size-5 shrink-0 items-center justify-center rounded', tone)}>
      <Icon size={12} />
    </span>
  );
}
