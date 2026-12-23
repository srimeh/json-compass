import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, Code, FileDiff, Minus, PencilLine, Plus, Save, Undo2 } from 'lucide-react';
import { compare, type Change, type DiffRow } from '@shared/compare';
import { entriesOf, lineIndex, parseDoc, valueText, type Node, type Parsed } from '@shared/json';
import { mergeInto } from '@shared/merge';
import { textChange, type ComparedFile, type SideName, type ToWebview } from '@shared/messages';
import { SeverityIcon, Toggle, buttonClass, cardClass } from '../components/controls';
import { useNotice } from '../components/Notice';
import { cx } from '../components/ui';
import { KINDS, KindIcon } from '../structure/kinds';
import { kindOf, pathText } from '../structure/rows';
import { vscode } from '../vscode';

const ROW = 28;
const EXTRA = 12;
const GRID = 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]';
const CHANGES = {
  changed: { icon: PencilLine, label: 'changed', tone: 'text-amber-700 dark:text-amber-300', fill: 'bg-amber-500/15' },
  added: { icon: Plus, label: 'only on the right', tone: 'text-emerald-700 dark:text-emerald-300', fill: 'bg-emerald-500/15' },
  removed: { icon: Minus, label: 'only on the left', tone: 'text-rose-700 dark:text-rose-300', fill: 'bg-rose-500/15' },
} as const satisfies Record<Exclude<Change, 'inside'>, unknown>;

interface Files {
  left: ComparedFile;
  right: ComparedFile;
  canUndo: boolean;
}
/** Make the other side equal to this one. */
type Merge = (row: DiffRow, from: SideName) => void;

/** Two JSON files, compared by content. */
export function Compare() {
  const [files, setFiles] = useState<Files | null>(null);
  useEffect(() => {
    const onMessage = ({ data: m }: MessageEvent<ToWebview>) => m.type === 'compare' && setFiles({ left: m.left, right: m.right, canUndo: m.canUndo });
    window.addEventListener('message', onMessage);
    vscode.postMessage({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);
  return files && <Result files={files} />;
}

const parse = (f: ComparedFile): Parsed => parseDoc(f.text, { comments: f.comments });
const openSide = (side: SideName, offset?: number) => vscode.postMessage({ type: 'openSide', side, offset });

function Result({ files: { left, right, canUndo } }: { files: Files }) {
  const { flash, element: notice } = useNotice();
  const [ignoreOrder, setIgnoreOrder] = useState(true);
  const a = useMemo(() => parse(left), [left.text, left.comments]);
  const b = useMemo(() => parse(right), [right.text, right.comments]);
  const diff = useMemo(
    () => (a.ok && b.ok && !left.error && !right.error ? compare({ tree: a.tree, text: left.text }, { tree: b.tree, text: right.text }, { ignoreOrder }) : null),
    [a, b, left.error, right.error, ignoreOrder],
  );
  const merge: Merge = (row, from) => {
    const [source, target] = from === 'left' ? [left, right] : [right, left];
    const next = mergeInto(source, target, row, from === 'left' ? 'right' : 'left');
    if (next === undefined) return flash(`Not possible here. Please change ${target.name} by hand.`);
    vscode.postMessage({ type: 'merge', side: from === 'left' ? 'right' : 'left', ...textChange(target.text, next) });
    flash(`${target.name} changed; not saved yet`);
  };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key === 'z') vscode.postMessage({ type: 'undoMerge' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="relative flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        {diff &&
          (Object.keys(CHANGES) as (keyof typeof CHANGES)[]).map((c) => {
            const { icon: Icon, label, tone } = CHANGES[c];
            return (
              <span key={c} className={cx('flex items-center gap-1.5 text-[12px] tabular-nums', diff.counts[c] ? tone : 'text-zinc-500')}>
                <Icon size={13} /> {diff.counts[c].toLocaleString()} {label}
              </span>
            );
          })}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <span className="mr-2 flex items-center gap-2 text-[12px]" title="Treat lists with the same items in another order as equal">
            <Toggle on={ignoreOrder} onChange={setIgnoreOrder} label="Ignore the order of lists" hint={ignoreOrder ? 'Click to show items in another place as differences' : 'Click to treat lists with the same items in another order as equal'} /> Ignore the order of lists
          </span>
          {canUndo && (
            <button type="button" className={buttonClass} title="Undo the last copy made here" onClick={() => vscode.postMessage({ type: 'undoMerge' })}>
              <Undo2 size={14} /> Undo
            </button>
          )}
          <button type="button" className={buttonClass} title="Swap the left and the right file in this view" onClick={() => vscode.postMessage({ type: 'swap' })}>
            <ArrowLeftRight size={14} /> Swap
          </button>
          <button type="button" className={buttonClass} title="Compare the text line by line in VS Code" onClick={() => vscode.postMessage({ type: 'textDiff' })}>
            <FileDiff size={14} /> Text diff
          </button>
        </div>
      </div>
      {diff ? (
        diff.rows.length ? (
          <Differences key={String(ignoreOrder)} rows={diff.rows} left={left} right={right} reordered={diff.reordered} onMerge={merge} />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <Check size={28} className="text-emerald-600 dark:text-emerald-400" />
            <h1 className="text-base font-semibold">No differences</h1>
            <p className="max-w-md text-zinc-500">
              {left.name} and {right.name}{' '}
              {left.text === right.text ? 'are identical.' : diff.reordered ? `have the same content. ${reorderedText(diff.reordered)}` : 'have the same content. Only the formatting, the order of names or the way numbers are written differs.'}
            </p>
            <div className="flex gap-2">
              {([['left', left], ['right', right]] as const).map(([side, file]) => file.unsaved && <SaveButton key={side} side={side} file={file} named />)}
            </div>
          </div>
        )
      ) : (
        <div className="mx-auto w-full max-w-2xl space-y-4 overflow-y-auto p-5">
          <h1 className="text-base font-semibold">The files can't be compared yet</h1>
          {([['left', left, a], ['right', right, b]] as const).map(
            ([side, file, parsed]) =>
              (file.error || !parsed.ok) && (
                <section key={side} className={cx(cardClass, 'flex items-start gap-2 px-4 py-3')}>
                  <span className="pt-0.5">
                    <SeverityIcon severity="error" />
                  </span>
                  <p className="selectable min-w-0 flex-1">
                    <strong className="font-semibold">{file.name}</strong>
                    <span className="block">{file.error ?? (!parsed.ok && `Line ${parsed.problems[0].line}: ${parsed.problems[0].message}`)}</span>
                  </p>
                  {!file.error && !parsed.ok && (
                    <button type="button" className={buttonClass} title={`Open ${file.name} as text, at this error`} onClick={() => openSide(side, parsed.problems[0].offset)}>
                      <Code size={14} /> Go to line {parsed.problems[0].line}
                    </button>
                  )}
                </section>
              ),
          )}
        </div>
      )}
      {notice}
    </div>
  );
}

function SaveButton({ side, file, named }: { side: SideName; file: ComparedFile; named?: boolean }) {
  return (
    <button type="button" className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-zinc-300 px-1.5 text-[12px] font-medium hover:bg-zinc-200/70 dark:border-zinc-700 dark:hover:bg-zinc-800" aria-label={`Save ${file.name}`} title={`${file.name} has unsaved changes`} onClick={() => vscode.postMessage({ type: 'saveSide', side })}>
      <Save size={12} /> Save{named && ` ${file.name}`}
    </button>
  );
}

const reorderedText = (n: number) => `${n === 1 ? 'One list has its items' : `${n.toLocaleString()} lists have their items`} in another order.`;

/** A value in one line. */
function brief(node: Node, text: string): string {
  if (node.type === 'object' || node.type === 'array') return text.slice(node.offset, node.offset + Math.min(node.length, 600)).replace(/\s+/g, ' ').slice(0, 200);
  return node.value === '' ? '""' : valueText(node, text).slice(0, 300).replace(/\r?\n/g, ' ↵ ');
}

function Differences({ rows, left, right, reordered, onMerge }: { rows: DiffRow[]; left: ComparedFile; right: ComparedFile; reordered: number; onMerge: Merge }) {
  const [selected, setSelected] = useState(() => Math.max(0, rows.findIndex((r) => r.change !== 'inside')));
  const [view, setView] = useState({ top: 0, height: 800 });
  const scroller = useRef<HTMLDivElement>(null);
  // The files may change while this is open.
  const index = Math.min(selected, rows.length - 1);
  const row = rows[index];

  useEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const go = (n: number) => {
    const to = Math.max(0, Math.min(rows.length - 1, n));
    const el = scroller.current!;
    const top = to * ROW;
    setSelected(to);
    if (top < el.scrollTop) el.scrollTop = Math.max(0, top - ROW);
    else if (top + ROW * 2 > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW * 2 - el.clientHeight;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) return;
    if (e.altKey) {
      if ((e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || row.key === null) return;
      onMerge(row, e.key === 'ArrowRight' ? 'left' : 'right');
    } else if (e.key === 'ArrowDown') go(index + 1);
    else if (e.key === 'ArrowUp') go(index - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(rows.length - 1);
    else return;
    e.preventDefault();
  };
  const from = Math.max(0, Math.floor(view.top / ROW) - EXTRA);
  const shown = rows.slice(from, Math.ceil((view.top + view.height) / ROW) + EXTRA);

  return (
    <>
      <div className={cx(GRID, 'shrink-0 border-b border-zinc-200 text-[12px] font-medium dark:border-zinc-800')}>
        <span className="px-4 py-1.5 text-zinc-500">Name</span>
        {(['left', 'right'] as const).map((side) => {
          const file = side === 'left' ? left : right;
          return (
            <div key={side} className="flex min-w-0 items-center border-l border-zinc-200 pr-2 dark:border-zinc-800">
              <button type="button" title={`Open ${file.folder ? `${file.folder}/` : ''}${file.name} as text`} onClick={() => openSide(side)} className="flex min-w-0 flex-1 items-baseline gap-2 px-3 py-1.5 text-left hover:underline">
                <span className="truncate">{file.name}</span>
                <span className="truncate text-[11px] font-normal text-zinc-500">{file.folder}</span>
              </button>
              {file.unsaved && <SaveButton side={side} file={file} />}
            </div>
          );
        })}
      </div>
      <div
        ref={scroller}
        role="listbox"
        aria-label="Differences"
        aria-activedescendant={`diff-${index}`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
        className="relative min-h-0 flex-1 overflow-auto outline-offset-[-2px]"
      >
        <div className="relative my-1" style={{ height: rows.length * ROW }}>
          {shown.map((r, i) => (
            <Line key={from + i} id={`diff-${from + i}`} row={r} top={(from + i) * ROW} selected={from + i === index} left={left.text} right={right.text} onSelect={() => setSelected(from + i)} onMerge={onMerge} names={{ left: left.name, right: right.name }} />
          ))}
        </div>
      </div>
      {reordered > 0 && <p className="shrink-0 border-t border-zinc-200 px-4 py-1.5 text-[12px] text-zinc-500 dark:border-zinc-800">{reorderedText(reordered)}</p>}
      {row && <Detail row={row} left={left} right={right} onMerge={onMerge} />}
    </>
  );
}

/** What copying from a side does to the other. */
const mergeText = (row: DiffRow, from: SideName, other: string) => `${row[from] ? 'Copy to' : 'Remove from'} ${other}`;

function Line({
  id,
  row: r,
  top,
  selected,
  left,
  right,
  names,
  onSelect,
  onMerge,
}: {
  id: string;
  row: DiffRow;
  top: number;
  selected: boolean;
  left: string;
  right: string;
  names: Record<SideName, string>;
  onSelect(): void;
  onMerge: Merge;
}) {
  const change = r.change === 'inside' ? null : CHANGES[r.change];
  const node = (r.left ?? r.right)!;
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      style={{ top, height: ROW }}
      className={cx(GRID, 'group absolute inset-x-0 cursor-pointer', selected ? 'bg-sky-100 dark:bg-sky-500/20' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/50')}
    >
      <span className="flex min-w-0 items-center gap-2 pr-2" style={{ paddingLeft: 12 + Math.min(r.depth, 20) * 14 }}>
        <span className={cx('inline-flex w-4 shrink-0 justify-center', change?.tone)}>{change && <change.icon size={13} role="img" aria-label={change.label} />}</span>
        <KindIcon kind={kindOf(node)} />
        <span className={cx('truncate', typeof r.key === 'number' ? 'tabular-nums text-zinc-500' : 'font-medium')} title={String(r.key ?? 'Document')}>
          {r.key === null ? 'Document' : r.key === '' ? <em className="text-zinc-500">empty name</em> : r.key}
          {r.keyRight !== undefined && ` → ${r.keyRight}`}
          {typeof r.key === 'number' && <ItemName node={node} />}
        </span>
      </span>
      {([['left', r.left, left], ['right', r.right, right]] as const).map(([side, n, text]) => (
        <span key={side} className={cx('relative flex min-w-0 items-center border-l border-zinc-200 px-3 font-mono text-[12px] dark:border-zinc-800', change && n && change.fill)}>
          {change && (n ? <span className={cx('truncate', KINDS[kindOf(n)].text)}>{brief(n, text)}</span> : <span className="text-zinc-400">–</span>)}
          {r.key !== null && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={mergeText(r, side, names[side === 'left' ? 'right' : 'left'])}
              title={mergeText(r, side, names[side === 'left' ? 'right' : 'left'])}
              onClick={(e) => (e.stopPropagation(), onMerge(r, side))}
              className={cx(
                'absolute top-0.5 right-1 flex size-6 items-center justify-center rounded border border-zinc-300 bg-white text-zinc-700 shadow-sm hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-700',
                !selected && 'opacity-0 group-hover:opacity-100',
              )}
            >
              {side === 'left' ? <ArrowRight size={13} /> : <ArrowLeft size={13} />}
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/** What an item of a list is called, so that it isn't just a number. */
function ItemName({ node }: { node: Node }) {
  if (node.type !== 'object') return null;
  const entries = entriesOf(node);
  const name = ['name', 'title', 'id', 'key', 'code', 'sku'].map((k) => entries.find((e) => String(e.key).toLowerCase() === k)?.node).find((n) => n && (n.type === 'string' || n.type === 'number'));
  return name ? <span className="ml-2 text-zinc-600 dark:text-zinc-400">{String(name.value)}</span> : null;
}

/** Nested values without the indentation of the place they are in. */
function outdent(value: string): string {
  const indent = /\n([ \t]+)[}\]]$/.exec(value)?.[1];
  return indent ? value.replaceAll(`\n${indent}`, '\n') : value;
}

/** Both values in full. */
function Detail({ row, left, right, onMerge }: { row: DiffRow; left: ComparedFile; right: ComparedFile; onMerge: Merge }) {
  const lines = useMemo(() => ({ left: lineIndex(left.text), right: lineIndex(right.text) }), [left.text, right.text]);
  const side = (name: SideName) => {
    const [node, path, text] = name === 'left' ? [row.left, row.leftPath, left.text] : [row.right, row.rightPath, right.text];
    const start = node?.parent?.type === 'property' ? node.parent.offset : node?.offset;
    return (
      <div className="flex min-h-0 min-w-0 flex-col border-zinc-200 not-first:border-l dark:border-zinc-800">
        <div className="flex h-8 shrink-0 items-center gap-2 px-3">
          <span className="selectable min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-500" title={pathText(path)}>
            {node ? pathText(path) : 'Not in this file'}
          </span>
          {row.key !== null && (
            <button type="button" title={`${mergeText(row, name, name === 'left' ? right.name : left.name)} (Alt+${name === 'left' ? '→' : '←'}). Nothing is saved yet.`} onClick={() => onMerge(row, name)} className="flex h-6 min-w-0 items-center gap-1 rounded px-1.5 text-[12px] font-medium hover:bg-zinc-200/70 dark:hover:bg-zinc-800">
              {name === 'right' && <ArrowLeft size={13} className="shrink-0" />}
              <span className="truncate">{mergeText(row, name, name === 'left' ? right.name : left.name)}</span>
              {name === 'left' && <ArrowRight size={13} className="shrink-0" />}
            </button>
          )}
          {start !== undefined && (
            <button type="button" title="Show in the text" onClick={() => openSide(name, start)} className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[12px] text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800">
              <Code size={13} /> Line {lines[name](start).line}
            </button>
          )}
        </div>
        {node && (
          <pre className="selectable min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-3 pb-3 font-mono text-[12px] leading-5">
            {outdent(text.slice(node.offset, node.offset + node.length)).slice(0, 20_000)}
            {node.length > 20_000 && '…'}
          </pre>
        )}
      </div>
    );
  };
  return (
    <section aria-label="Selected difference" className="grid h-[28%] min-h-28 shrink-0 grid-cols-2 border-t border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
      {side('left')}
      {side('right')}
    </section>
  );
}
