import { Check } from 'lucide-react';
import type { Parsed } from '@shared/json';
import type { Issue } from '@shared/validate';
import { Dialog } from './Dialog';
import { SeverityIcon } from './controls';

/** Counts per severity; opens the list. */
export function IssuesButton({ parsed, issues, onClick }: { parsed: Parsed; issues: Issue[]; onClick(): void }) {
  return (
    <button type="button" title={!parsed.ok ? 'Show the first syntax error in the text' : issues.length ? 'Show the problems that were found' : 'No problems were found'} onClick={onClick} className="flex items-center gap-2 rounded-full border border-zinc-200 px-2.5 py-1 text-[12px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
      {!parsed.ok ? (
        <>
          <SeverityIcon severity="error" /> Syntax error in line {parsed.problems[0].line}
        </>
      ) : issues.length ? (
        (['error', 'warning'] as const).map((s) => {
          const count = issues.filter((i) => i.severity === s).length;
          return (
            count > 0 && (
              <span key={s} className="flex items-center gap-1 tabular-nums">
                <SeverityIcon severity={s} /> {count}
              </span>
            )
          );
        })
      ) : (
        <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
          <Check size={14} /> Valid
        </span>
      )}
    </button>
  );
}

export function IssuesDialog({ issues, lineOf, onPick, onClose }: { issues: Issue[]; lineOf(issue: Issue): number; onPick(issue: Issue): void; onClose(): void }) {
  return (
    <Dialog title={issues.length ? `Checks (${issues.length})` : 'Checks'} onClose={onClose}>
      {!issues.length && <p>Nothing to report. The JSON is valid.</p>}
      <ul className="-mx-2">
        {issues.map((i, n) => (
          <li key={n}>
            <button type="button" title="Go to this entry" onClick={() => onPick(i)} className="flex w-full gap-2 rounded-md px-2 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <span className="pt-0.5">
                <SeverityIcon severity={i.severity} />
              </span>
              <span className="min-w-0">
                <span className="block">{i.message}</span>
                <span className="block truncate font-mono text-[11px] text-zinc-500">Line {lineOf(i)}{i.path.length > 0 && ` · ${i.path.join(' › ')}`}{i.schema && ' · from the schema'}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
