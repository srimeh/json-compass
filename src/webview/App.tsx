import { Fragment, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AlignLeft, ArrowDownAZ, ArrowLeft, Check, ChevronRight, Code, Copy, GitCompareArrows, type LucideIcon } from 'lucide-react';
import { editInside, offsetInLiteral } from '@shared/embedded';
import { applyFix, fixAll, getAt, lineIndex, minify, nodeAt, parseDoc, spanOf, type JSONPath, type Parsed } from '@shared/json';
import { formatJson, sortKeys } from '@shared/layout';
import type { ToWebview } from '@shared/messages';
import { validate, type Issue } from '@shared/validate';
import { SyntaxErrors } from './SyntaxErrors';
import { IssuesButton, IssuesDialog } from './components/Issues';
import { useNotice } from './components/Notice';
import { buttonClass } from './components/controls';
import { Structure, type Memory } from './structure/Structure';
import { pathText } from './structure/rows';
import { useDocument } from './useDocument';
import { vscode } from './vscode';

const BROKEN = 'Fix the syntax errors first';

/** The document, or the JSON inside one of its text values. */
interface Level {
  text: string;
  parsed: Parsed;
  issues: Issue[];
  /** Where it is in the level above. */
  path: JSONPath;
}

export function App() {
  const { text: fileText, comments, parsed: file, issues: fileIssues, edit: editFile } = useDocument();
  const { flash, element: notice } = useNotice();
  const [showIssues, setShowIssues] = useState(false);
  const [goTo, setGoTo] = useState<{ path: JSONPath } | null>(null);
  /** The text values that were opened as JSON, one inside the other. */
  const [inside, setInside] = useState<JSONPath[]>([]);
  // What is open and selected survives a syntax error and a look inside a text.
  const memories = useRef(new Map<string, RefObject<Memory | null>>()).current;
  const position = useMemo(() => lineIndex(fileText ?? ''), [fileText]);
  const [copied, setCopied] = useState(false);

  const levels = useMemo(() => {
    const out: Level[] = [{ text: fileText ?? '', parsed: file, issues: fileIssues, path: [] }];
    for (const path of inside) {
      const { parsed } = out.at(-1)!;
      const text = parsed.ok ? getAt(parsed.value, path) : undefined;
      // The file may have changed meanwhile: show what is still there.
      if (typeof text !== 'string' || !/^\s*[[{]/.test(text)) break;
      const inner = parseDoc(text);
      out.push({ text, parsed: inner, issues: inner.ok ? validate(inner.tree) : [], path });
    }
    return out;
  }, [fileText, file, fileIssues, inside]);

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
  if (fileText === null) return null;

  const { text, parsed, issues } = levels.at(-1)!;
  const paths = levels.slice(1).map((l) => l.path);
  const isInside = paths.length > 0;
  const id = JSON.stringify(paths);
  if (!memories.has(id)) memories.set(id, { current: null });
  const memory = memories.get(id)!;

  /** The place in the file of a place in the text that is shown. */
  const inFile = (offset: number) => {
    for (let n = levels.length - 1; n > 0; n--) {
      const above = levels[n - 1];
      const node = nodeAt(above.text, levels[n].path)!;
      offset = node.offset + offsetInLiteral(above.text.slice(node.offset, node.offset + node.length), offset);
    }
    return offset;
  };
  // A text value never spans lines.
  const line = isInside ? position(inFile(0)).line : 0;
  const lineOf = (offset: number) => (isInside ? line : position(offset).line);

  const edit = (change: (text: string) => string) => {
    const at = (t: string, n: number): string => (n === paths.length ? change(t) : editInside(t, paths[n], (inner) => at(inner, n + 1)));
    editFile((t) => at(t, 0));
  };
  const show = (to: JSONPath[]) => {
    setGoTo(null);
    setInside(to);
  };
  const openText = (offset?: number) => vscode.postMessage({ type: 'openText', offset: offset === undefined ? undefined : inFile(offset) });
  const offsetOf = (issue: Issue) => issue.span?.offset ?? (parsed.ok ? spanOf(parsed.tree, issue.path).offset : 0);
  const openSelected = () => {
    const path = memory.current?.selected;
    openText(parsed.ok && path?.length ? spanOf(parsed.tree, path).offset : isInside ? 0 : undefined);
  };
  const rewrite = (change: (text: string) => string, done: string, already: string) => {
    if (change(text) === text) return flash(already);
    edit(change);
    flash(done);
  };
  const repairAll = () => {
    const { text: repaired, fixed, left } = fixAll(text, { comments: comments && !isInside });
    // Only for the text it was worked out for.
    edit((t) => (t === text ? repaired : t));
    flash(`${fixed} error${fixed === 1 ? '' : 's'} fixed${left.length ? `; line ${left[0].line} needs your attention` : ''}`);
  };

  return (
    <div className="relative flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <IssuesButton parsed={parsed} issues={issues} onClick={() => (parsed.ok ? setShowIssues(true) : openText(parsed.problems[0].offset))} />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Tool icon={AlignLeft} label="Format" title={parsed.ok ? 'Put one entry on each line' : BROKEN} disabled={!parsed.ok} onClick={() => rewrite((t) => formatJson(t), 'Formatted', 'Already formatted')} />
          <Tool icon={ArrowDownAZ} label="Sort keys" title={parsed.ok ? 'Sort the names in every object from A to Z' : BROKEN} disabled={!parsed.ok} onClick={() => rewrite(sortKeys, 'Keys sorted', 'The keys are already sorted')} />
          <Tool icon={GitCompareArrows} label="Compare" title="Compare with another JSON file" onClick={() => vscode.postMessage({ type: 'compare' })} />
          <button type="button" className={buttonClass} title="Open the JSON text next to this editor, at the selected entry" onClick={openSelected}>
            <Code size={14} /> Open text
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={!parsed.ok}
            title={parsed.ok ? 'Copy without line breaks and indentation' : BROKEN}
            onClick={() => vscode.postMessage(isInside ? { type: 'copy', text: minify(text), minified: true } : { type: 'copy' })}
          >
            {copied ? <Check size={14} className="text-emerald-600 dark:text-emerald-400" /> : <Copy size={14} />}
            {/* Both labels take up the same space, so the buttons don't move. */}
            <span className="grid text-left *:[grid-area:1/1]">
              <span className={copied ? 'invisible' : undefined}>Copy minified</span>
              <span className={copied ? undefined : 'invisible'}>Copied</span>
            </span>
          </button>
        </div>
      </div>

      {isInside && (
        <nav aria-label="JSON inside text" className="flex shrink-0 items-center gap-1 border-b border-zinc-200 bg-violet-500/10 px-4 py-1.5 text-[12px] dark:border-zinc-800">
          <button type="button" className="mr-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-violet-500/20" title="Go back to where this text is" onClick={() => show(paths.slice(0, -1))}>
            <ArrowLeft size={13} /> Back
          </button>
          {[[] as JSONPath, ...paths].map((path, n) => (
            <Fragment key={n}>
              {n > 0 && <ChevronRight size={12} className="shrink-0 text-zinc-500" />}
              {n === paths.length ? (
                <span aria-current="page" className="truncate font-mono" title={pathText(path)}>
                  {pathText(path).replace(/^\$\.?/, '')}
                </span>
              ) : (
                <button type="button" className="max-w-[40%] shrink-0 truncate rounded px-1 font-mono hover:underline" title={n ? `Go back to ${pathText(path)}` : 'Go back to the whole document'} onClick={() => show(paths.slice(0, n))}>
                  {n ? pathText(path).replace(/^\$\.?/, '') : 'Document'}
                </button>
              )}
            </Fragment>
          ))}
          <span className="ml-auto shrink-0 pl-3 text-zinc-500">JSON inside text · line {line}</span>
        </nav>
      )}

      {parsed.ok ? (
        <Structure
          key={id}
          tree={parsed.tree}
          text={text}
          issues={issues}
          memory={memory}
          goTo={goTo}
          lineOf={lineOf}
          edit={edit}
          flash={flash}
          onEnter={(path) => show([...paths, path])}
          onOpenText={openText}
          onCopy={(value, what) => {
            vscode.postMessage({ type: 'copy', text: value });
            flash(`${what} copied`);
          }}
        />
      ) : (
        <SyntaxErrors text={text} problems={parsed.problems} inside={isInside} onOpen={openText} onFix={(fix) => edit((t) => (t === text ? applyFix(t, fix) : t))} onFixAll={repairAll} />
      )}

      {showIssues && (
        <IssuesDialog
          issues={issues}
          lineOf={(issue) => lineOf(offsetOf(issue))}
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
