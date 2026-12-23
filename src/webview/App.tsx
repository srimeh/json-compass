import { useMemo, useRef, useState } from 'react';
import { Code, Copy } from 'lucide-react';
import { lineIndex, spanOf, type JSONPath } from '@shared/json';
import type { Issue } from '@shared/validate';
import { SyntaxErrors } from './SyntaxErrors';
import { IssuesButton, IssuesDialog } from './components/Issues';
import { useNotice } from './components/Notice';
import { buttonClass } from './components/controls';
import { Structure, type Memory } from './structure/Structure';
import { useDocument, vscode } from './useDocument';

export function App() {
  const { text, parsed, issues, edit } = useDocument();
  const { flash, element: notice } = useNotice();
  const [showIssues, setShowIssues] = useState(false);
  const [goTo, setGoTo] = useState<{ path: JSONPath } | null>(null);
  // Survives a syntax error, during which the structure isn't shown.
  const memory = useRef<Memory>(null);
  const position = useMemo(() => lineIndex(text ?? ''), [text]);
  if (text === null) return null;

  const openText = (offset?: number) => vscode.postMessage({ type: 'openText', offset });
  const offsetOf = (issue: Issue) => issue.span?.offset ?? (parsed.ok ? spanOf(parsed.tree, issue.path).offset : 0);
  const openSelected = () => {
    const path = memory.current?.selected;
    openText(parsed.ok && path?.length ? spanOf(parsed.tree, path).offset : undefined);
  };

  return (
    <div className="relative flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <IssuesButton parsed={parsed} issues={issues} onClick={() => (parsed.ok ? setShowIssues(true) : openText())} />
        <div className="ml-auto flex items-center gap-2">
          <button type="button" className={buttonClass} title="Open the JSON text next to this editor, at the selected entry" onClick={openSelected}>
            <Code size={14} /> Open text
          </button>
          <button type="button" className={buttonClass} disabled={!parsed.ok} title="Copy without line breaks and indentation" onClick={() => vscode.postMessage({ type: 'copy' })}>
            <Copy size={14} /> Copy minified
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
        <SyntaxErrors text={text} problems={parsed.problems} onOpen={openText} />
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
