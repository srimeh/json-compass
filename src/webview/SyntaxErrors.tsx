import { Code, Wand2 } from 'lucide-react';
import type { Fix, SyntaxProblem } from '@shared/json';
import { cx } from './components/ui';
import { SeverityIcon, buttonClass, cardClass, mainButtonClass } from './components/controls';

const AROUND = 2;
/** Minified JSON is one long line: show the part around the problem. */
const WIDTH = 90;

/** Every syntax error with the lines around it. */
export function SyntaxErrors({
  text,
  problems,
  inside,
  onOpen,
  onFix,
  onFixAll,
}: {
  text: string;
  problems: SyntaxProblem[];
  /** The text is a value in the file, so its lines are not those of the file. */
  inside: boolean;
  onOpen(offset: number): void;
  onFix(fix: Fix): void;
  onFixAll(): void;
}) {
  const lines = text.split('\n');
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
          <h1 className="text-base font-semibold">
            {problems.length === 1 ? `The JSON${inside ? ' in this text' : ''} has a syntax error` : `The JSON${inside ? ' in this text' : ''} has ${problems.length === 100 ? 'at least 100' : problems.length} syntax errors`}
          </h1>
          {problems.length > 1 && <p className="mt-1 text-zinc-500">Start with the first one: it may cause the others.</p>}
          </div>
          {/* It stops at the first error it can't fix, apart from comments. */}
          {problems.length > 1 && problems.find((p) => !p.fix?.loses)?.fix && (
            <button type="button" className={mainButtonClass} title="Fix every error with a clear solution. Undo brings the text back." onClick={onFixAll}>
              <Wand2 size={14} /> Fix all
            </button>
          )}
        </header>
        {problems.slice(0, 20).map((p, n) => (
          <section key={p.offset} aria-label={`Line ${p.line}`} className={cx(cardClass, 'overflow-hidden', n > 0 && 'opacity-80')}>
            <div className="flex flex-wrap items-start gap-2 px-4 py-3">
              <span className="pt-0.5">
                <SeverityIcon severity="error" />
              </span>
              <p className="selectable min-w-48 flex-1">
                <strong className="font-semibold">Line {p.line}</strong> <span className="text-zinc-500">column {p.column}</span>
                <span className="block">{p.message}</span>
              </p>
              {p.fix && (
                <button type="button" className={n === 0 && problems.length === 1 ? mainButtonClass : buttonClass} title={`Repair this error in line ${p.line}. Undo brings the text back.`} onClick={() => onFix(p.fix!)}>
                  <Wand2 size={14} /> Fix: {p.fix.title}
                </button>
              )}
              <button type="button" className={buttonClass} title="Open the text next to this editor, at this error" onClick={() => onOpen(p.offset)}>
                <Code size={14} /> {inside ? 'Show in the text' : `Go to line ${p.line}`}
              </button>
            </div>
            <Excerpt lines={lines} problem={p} />
          </section>
        ))}
        {problems.length > 20 && <p className="text-zinc-500">{problems.length - 20} more are not shown.</p>}
      </div>
    </div>
  );
}

function Excerpt({ lines, problem }: { lines: string[]; problem: SyntaxProblem }) {
  const first = Math.max(1, problem.line - AROUND);
  const last = Math.min(lines.length, problem.line + AROUND);
  const column = problem.column - 1;
  const long = lines.slice(first - 1, last).some((l) => l.length > WIDTH * 2);
  const from = long ? Math.max(0, column - WIDTH / 2) : 0;
  const cut = (s: string) => (long ? `${from > 0 ? '…' : ''}${s.slice(from, from + WIDTH)}${s.length > from + WIDTH ? '…' : ''}` : s);
  return (
    <pre className="selectable overflow-x-auto border-t border-zinc-200 py-2 font-mono text-[12px] leading-5 [tab-size:2] dark:border-zinc-800">
      {lines.slice(first - 1, last).map((raw, i) => {
        const number = first + i;
        const content = raw.replace(/\r$/, '');
        const here = number === problem.line;
        const end = Math.min(column + problem.length, long ? from + WIDTH : Infinity);
        return (
          <div key={number} className={cx('flex w-max min-w-full', here && 'bg-rose-500/15')}>
            <span className={cx('w-14 shrink-0 select-none pr-4 text-right tabular-nums', here ? 'font-semibold text-rose-600 dark:text-rose-400' : 'text-zinc-500')}>{number}</span>
            <code className="bg-transparent! p-0! pr-4! text-inherit!">
              {here ? (
                <>
                  {from > 0 && '…'}
                  {content.slice(from, column)}
                  <span data-error className="rounded-sm bg-rose-500/25 underline decoration-rose-500 decoration-wavy underline-offset-4">
                    {content.slice(column, end) || ' '}
                  </span>
                  {content.slice(end, long ? from + WIDTH : undefined)}
                  {long && content.length > from + WIDTH && '…'}
                </>
              ) : (
                cut(content)
              )}
            </code>
          </div>
        );
      })}
    </pre>
  );
}
