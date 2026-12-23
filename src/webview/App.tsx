import { useEffect, useMemo, useRef, useState } from 'react';
import { AlignLeft, ArrowDownAZ, Check, Code, Copy, GitCompareArrows, type LucideIcon } from 'lucide-react';
import { applyFix, fixAll, lineIndex, spanOf, type JSONPath } from '@shared/json';
import { formatJson, sortKeys } from '@shared/layout';
import type { ToWebview } from '@shared/messages';
import type { Issue } from '@shared/validate';
import { SyntaxErrors } from './SyntaxErrors';
import { IssuesButton, IssuesDialog } from './components/Issues';
import { useNotice } from './components/Notice';
import { buttonClass } from './components/controls';
import { Structure, type Memory } from './structure/Structure';
import { useDocument } from './useDocument';
import { vscode } from './vscode';

export function App() {
  const { text, comments, parsed, issues, edit } = useDocument();
  const { flash, element: notice } = useNotice();
  const [showIssues, setShowIssues] = useState(false);
  const [goTo, setGoTo] = useState<{ path: JSONPath } | null>(null);
  // Survives a syntax error, during which the structure isn't shown.
  const memory = useRef<Memory>(null);
  const position = useMemo(() => lineIndex(text ?? ''), [text]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMessage = ({ data: m }: MessageEvent<ToWebview>) => {
      if (m.type !== 'copied') return;
      flash(`Minified JSON copied (${(m.bytes / 1024).toFixed(1)} KB)`);
      setCopied(true);
      clearTimeout(timer);
      timer = setTimeout(() => setCopied(false), 2500);
    };
    window.addEventListener('message', onMessage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
  }, [flash]);
  if (text === null) return null;

  const openText = (offset?: number) => vscode.postMessage({ type: 'openText', offset });
  const offsetOf = (issue: Issue) => issue.span?.offset ?? (parsed.ok ? spanOf(parsed.tree, issue.path).offset : 0);
  const openSelected = () => {
    const path = memory.current?.selected;
    openText(parsed.ok && path?.length ? spanOf(parsed.tree, path).offset : undefined);
  };

  const rewrite = (change: (text: string) => string, done: string, already: string) => {
    if (change(text) === text) return flash(already);
    edit(change);
    flash(done);
  };
  const repairAll = () => {
    const { text: repaired, fixed, left } = fixAll(text, { comments });
    // Only for the text it was worked out for.
    edit((t) => (t === text ? repaired : t));
    flash(`${fixed} error${fixed === 1 ? '' : 's'} fixed${left.length ? `; line ${left[0].line} needs your attention` : ''}`);
  };

  return (
    <div className="relative flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <IssuesButton parsed={parsed} issues={issues} onClick={() => (parsed.ok ? setShowIssues(true) : openText())} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Tool icon={AlignLeft} label="Format" title="Put one entry on each line" disabled={!parsed.ok} onClick={() => rewrite((t) => formatJson(t), 'Formatted', 'Already formatted')} />
          <Tool icon={ArrowDownAZ} label="Sort keys" title="Sort the names in every object" disabled={!parsed.ok} onClick={() => rewrite(sortKeys, 'Keys sorted', 'The keys are already sorted')} />
          <Tool icon={GitCompareArrows} label="Compare" title="Compare with another JSON file" onClick={() => vscode.postMessage({ type: 'compare' })} />
          <button type="button" className={buttonClass} title="Open the JSON text next to this editor, at the selected entry" onClick={openSelected}>
            <Code size={14} /> Open text
          </button>
          <button type="button" className={buttonClass} disabled={!parsed.ok} title="Copy without line breaks and indentation" onClick={() => vscode.postMessage({ type: 'copy' })}>
            {copied ? <Check size={14} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={14} />}
            {/* Both labels take up the same space, so the buttons don't move. */}
            <span className="grid text-left *:[grid-area:1/1]">
              <span className={copied ? 'invisible' : undefined}>Copy minified</span>
              <span className={copied ? undefined : 'invisible'}>Copied</span>
            </span>
          </button>
        </div>
      </div>

      {parsed.ok ? (
        <Structure
          tree={parsed.tree}
          text={text}
          issues={issues}
          memory={memory}
          goTo={goTo}
          edit={edit}
          flash={flash}
          onOpenText={openText}
          onCopy={(value, what) => {
            vscode.postMessage({ type: 'copy', text: value });
            flash(`${what} copied`);
          }}
        />
      ) : (
        <SyntaxErrors text={text} problems={parsed.problems} onOpen={openText} onFix={(fix) => edit((t) => (t === text ? applyFix(t, fix) : t))} onFixAll={repairAll} />
      )}

      {showIssues && (
        <IssuesDialog
          issues={issues}
          lineOf={(issue) => position(offsetOf(issue)).line}
          onPick={(issue) => {
            setShowIssues(false);
            setGoTo({ path: issue.path });
          }}
          onClose={() => setShowIssues(false)}
        />
      )}
      {notice}
    </div>
  );
}

/** A button that keeps only its icon in a narrow editor. */
function Tool({ icon: Icon, label, title, disabled, onClick }: { icon: LucideIcon; label: string; title: string; disabled?: boolean; onClick(): void }) {
  return (
    <button type="button" className={buttonClass} aria-label={label} title={title} disabled={disabled} onClick={onClick}>
      <Icon size={14} /> <span className="max-[820px]:hidden">{label}</span>
    </button>
  );
}
