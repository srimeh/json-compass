import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { Braces, ChevronRight, ChevronsDownUp, ChevronsUpDown, Search, X } from 'lucide-react';
import { entriesOf, setAt, startsWithPath, valueText, type JSONPath, type Node } from '@shared/json';
import { holdsJson } from '@shared/embedded';
import type { Issue } from '@shared/validate';
import { IconButton, cx } from '../components/ui';
import { SeverityIcon, Toggle, inputClass } from '../components/controls';
import { Details } from './Details';
import { KINDS, KindIcon } from './kinds';
import { idOf, listRows, openUntil, statsOf, type Row } from './rows';

const ROW = 28;
const EXTRA = 12;
const GUIDES = ['border-violet-400/50', 'border-sky-500/50', 'border-emerald-500/50', 'border-amber-500/50', 'border-rose-400/50'];

/** What was open and selected, kept while another view is shown. */
export interface Memory {
  open: ReadonlySet<string>;
  selected: JSONPath;
  goTo: { path: JSONPath } | null;
}

/** Any JSON as a tree, with the selected entry's details next to it. */
export function Structure({
  tree,
  text,
  issues,
  memory,
  goTo,
  lineOf,
  edit,
  flash,
  onEnter,
  onOpenText,
  onCopy,
}: {
  tree: Node;
  text: string;
  issues: Issue[];
  memory: RefObject<Memory | null>;
  /** Select this entry; a new object each time. */
  goTo: { path: JSONPath } | null;
  /** The line in the file of a place in this text. */
  lineOf(offset: number): number;
  edit(change: (text: string) => string): void;
  /** Show the JSON inside a text value. */
  onEnter(path: JSONPath): void;
  flash(message: string): void;
  onOpenText(offset: number): void;
  onCopy(text: string, what: string): void;
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => memory.current?.open ?? openUntil(tree, 40));
  const [selected, setSelected] = useState<JSONPath>(memory.current?.selected ?? []);
  const [search, setSearch] = useState('');
  const [view, setView] = useState({ top: 0, height: 800 });
  const scroller = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Bring the selection into view, and perhaps its name box into focus, once it is there. */
  const pending = useRef<{ id: string; name: boolean } | null>(null);

  const needle = search.trim().toLowerCase();
  const { rows, matches } = useMemo(() => listRows(tree, text, open, needle), [tree, text, open, needle]);
  const stats = useMemo(() => statsOf(tree), [tree]);
  const selectedId = idOf(selected);
  const index = rows.findIndex((r) => r.id === selectedId);
  const row = rows[index] as Row | undefined;

  /** Worst issue of each entry, and of everything inside it. */
  const marks = useMemo(() => {
    const own = new Map<string, Issue[]>();
    const inside = new Map<string, Issue>();
    for (const i of issues) {
      const id = idOf(i.path);
      own.set(id, [...(own.get(id) ?? []), i]);
      for (let n = 0; n < i.path.length; n++) {
        const up = idOf(i.path.slice(0, n));
        // Issues are sorted, so the first one is the worst.
        if (!inside.has(up)) inside.set(up, i);
      }
    }
    return { own, inside };
  }, [issues]);

  const reveal = (path: JSONPath) =>
    setOpen((o) => {
      const next = new Set(o);
      for (let n = 0; n < path.length; n++) next.add(idOf(path.slice(0, n)));
      return next;
    });
  const select = (path: JSONPath | null, name = false) => {
    if (!path) return;
    pending.current = { id: idOf(path), name };
    setSelected(path);
    reveal(path);
  };

  useEffect(() => {
    if (!goTo || goTo === memory.current?.goTo) return;
    setSearch('');
    select(goTo.path);
  }, [goTo]);
  useEffect(() => {
    memory.current = { open, selected, goTo };
  }, [memory, open, selected, goTo]);

  useEffect(() => {
    const el = scroller.current!;
    const measure = () => setView({ top: el.scrollTop, height: el.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (pending.current?.id !== selectedId || index < 0) return;
    const { name } = pending.current;
    pending.current = null;
    const el = scroller.current!;
    const top = index * ROW;
    if (top < el.scrollTop) el.scrollTop = Math.max(0, top - ROW * 2);
    else if (top + ROW * 2 > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW * 3 - el.clientHeight;
    if (name) {
      const box = panel.current?.querySelector<HTMLInputElement>('input[aria-label="Name"]');
      box?.focus();
      box?.select();
    }
  });

  const toggle = (r: Row) =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(r.id)) next.add(r.id);
      return next;
    });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('input, textarea, select')) return;
    const go = (r?: Row) => r && select(r.path);
    if (e.key === 'ArrowDown') go(rows[index + 1]);
    else if (e.key === 'ArrowUp') go(rows[index < 0 ? 0 : index - 1]);
    else if (e.key === 'Home') go(rows[0]);
    else if (e.key === 'End') go(rows.at(-1));
    else if (e.key === 'ArrowRight' && row) row.size && !row.open && !needle ? toggle(row) : go(rows[index + 1]?.depth === row.depth + 1 ? rows[index + 1] : undefined);
    else if (e.key === 'ArrowLeft' && row) row.open && !needle ? toggle(row) : row.path.length && select(row.path.slice(0, -1));
    else if (e.key === 'Enter' || e.key === 'F2') {
      const box = panel.current?.querySelector<HTMLElement>(e.key === 'F2' ? '[aria-label="Name"]' : 'input[aria-label="Value"], textarea, button[role=switch]');
      box?.focus();
      if (box instanceof HTMLInputElement) box.select();
    } else return;
    e.preventDefault();
  };

  const from = Math.max(0, Math.floor(view.top / ROW) - EXTRA);
  const shown = rows.slice(from, Math.ceil((view.top + view.height) / ROW) + EXTRA);
  const siblings = useMemo(() => {
    if (!row?.path.length) return [];
    let parent: Node | undefined = tree;
    for (const k of row.path.slice(0, -1)) parent = parent && entriesOf(parent).find((e) => e.key === k)?.node;
    return parent ? entriesOf(parent).flatMap((e) => (e.key === row.key ? [] : [String(e.key)])) : [];
  }, [tree, row]);
  const offsetOf = (r: Row) => (r.node.parent?.type === 'property' ? r.node.parent.offset : r.node.offset);

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-zinc-200 px-4 py-2 dark:border-zinc-800">
        <label className="relative block w-64 max-w-full">
          <Search size={13} className="absolute left-2 top-2 text-zinc-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find names or values" aria-label="Find names or values" spellCheck={false} className={cx(inputClass, 'px-7')} />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear the search"
              className="absolute right-1.5 top-1.5 rounded p-0.5 text-zinc-500"
              onClick={() => {
                setSearch('');
                select(selected);
              }}
            >
              <X size={13} />
            </button>
          )}
        </label>
        {needle ? (
          <span role="status" className="text-[12px] text-zinc-500">
            {matches} match{matches === 1 ? '' : 'es'}
          </span>
        ) : (
          <>
            <IconButton icon={ChevronsUpDown} label="Open all" hint="Open every object and list" onClick={() => setOpen(openUntil(tree, Infinity))} />
            <IconButton icon={ChevronsDownUp} label="Close all" hint="Close every object and list" onClick={() => (setOpen(new Set([idOf([])])), setSelected([]))} />
          </>
        )}
        <span className="ml-auto text-[12px] tabular-nums text-zinc-500">
          {stats.values.toLocaleString()} values · {stats.levels} level{stats.levels === 1 ? '' : 's'} · {(new Blob([text]).size / 1024).toFixed(1)} KB
        </span>
      </div>

      <div className="flex min-h-0 flex-1 flex-col @min-[720px]:flex-row">
        <div
          ref={scroller}
          role="tree"
          aria-label="Structure"
          tabIndex={0}
          aria-activedescendant={row ? `row-${selectedId}` : undefined}
          onKeyDown={onKeyDown}
          onScroll={(e) => setView({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
          className="relative min-h-0 min-w-0 flex-1 overflow-auto outline-offset-[-2px]"
        >
          {!rows.length && <p className="p-6 text-center text-zinc-500">Nothing matches “{search.trim()}”</p>}
          <div className="relative my-1" style={{ height: rows.length * ROW }}>
            {shown.map((r, i) => (
              <TreeRow
                // Names that are defined twice share a path.
                key={r.twice ? `${r.id}@${r.node.offset}` : r.id}
                row={r}
                source={text}
                top={(from + i) * ROW}
                line={lineOf(offsetOf(r))}
                selected={r.id === selectedId}
                needle={needle}
                own={marks.own.get(r.id)}
                inside={r.open ? undefined : marks.inside.get(r.id)}
                onSelect={() => setSelected(r.path)}
                onToggle={r.size && !needle ? () => toggle(r) : undefined}
                onSwitch={r.twice ? undefined : (on) => edit((t) => setAt(t, r.path, on))}
                onEnter={r.kind === 'string' && !r.twice && hasJson(r.node) ? () => onEnter(r.path) : undefined}
                onOpenText={() => onOpenText(offsetOf(r))}
              />
            ))}
          </div>
        </div>
        <div ref={panel} className="contents">
          {row && (
            <Details
              key={selectedId}
              row={row}
              siblings={siblings}
              raw={text.slice(row.node.offset, row.node.offset + row.node.length)}
              line={lineOf(offsetOf(row))}
              issues={marks.own.get(selectedId) ?? []}
              edit={edit}
              flash={flash}
              onSelect={select}
              onRenamed={(path, name) => {
                const to = [...path.slice(0, -1), name];
                // What was open stays open under the new name.
                setOpen((o) => new Set([...o].map((id) => (JSON.parse(id) as JSONPath)).map((p) => idOf(startsWithPath(p, path) ? [...to, ...p.slice(path.length)] : p))));
                select(to);
              }}
              onEnter={row.kind === 'string' && !row.twice && hasJson(row.node) ? () => onEnter(row.path) : undefined}
              onOpenText={() => onOpenText(offsetOf(row))}
              onCopy={onCopy}
            />
          )}
        </div>
      </div>
    </div>
  );
}

const known = new WeakMap<Node, boolean>();
/** Whether a text value holds JSON; remembered, because long texts take a while. */
function hasJson(node: Node): boolean {
  let has = known.get(node);
  if (has === undefined) known.set(node, (has = holdsJson(node.value as string)));
  return has;
}

/** What a closed object or list holds, at a glance. */
function summary(r: Row, source: string): string {
  const entries = entriesOf(r.node).slice(0, 6);
  if (r.kind === 'object') return `{ ${entries.map((e) => e.key).join(', ')}${r.size > 6 ? ', …' : ''} }`;
  const values = entries.map((e) => (e.node.children ? (e.node.type === 'object' ? '{…}' : '[…]') : e.node.type === 'string' ? JSON.stringify(e.node.value) : valueText(e.node, source)));
  return `[ ${values.join(', ')}${r.size > 6 ? ', …' : ''} ]`;
}

function TreeRow({
  row: r,
  source,
  top,
  line,
  selected,
  needle,
  own,
  inside,
  onSelect,
  onToggle,
  onSwitch,
  onEnter,
  onOpenText,
}: {
  row: Row;
  source: string;
  top: number;
  line: number;
  selected: boolean;
  needle: string;
  own?: Issue[];
  inside?: Issue;
  onSelect(): void;
  onToggle?(): void;
  onSwitch?(on: boolean): void;
  onEnter?(): void;
  onOpenText(): void;
}) {
  const container = r.kind === 'object' || r.kind === 'array';
  const text = container ? '' : valueText(r.node, source);
  return (
    <div
      id={`row-${r.id}`}
      role="treeitem"
      aria-level={r.depth + 1}
      aria-selected={selected}
      aria-expanded={container && r.size ? r.open : undefined}
      onClick={onSelect}
      onDoubleClick={onToggle}
      style={{ top, height: ROW }}
      className={cx('group absolute inset-x-0 flex cursor-pointer items-center pr-3 pl-2', selected ? 'bg-sky-100 dark:bg-sky-500/20' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800/50')}
    >
      {Array.from({ length: r.depth }, (_, i) => (
        <span key={i} className={cx('ml-2.5 h-full w-2.5 shrink-0 border-l', GUIDES[i % GUIDES.length])} />
      ))}
      <button
        type="button"
        tabIndex={-1}
        aria-label={r.open ? 'Close' : 'Open'}
        title={r.open ? 'Close' : 'Open'}
        onClick={(e) => (e.stopPropagation(), onToggle?.())}
        className={cx('inline-flex size-5 shrink-0 items-center justify-center text-zinc-500', !(container && r.size) && 'invisible')}
      >
        <ChevronRight size={14} className={cx('transition-transform', r.open && 'rotate-90')} />
      </button>
      <KindIcon kind={r.kind} />
      <span className="ml-2 flex min-w-0 flex-1 items-center gap-2">
        <span className={cx('max-w-[60%] shrink-0 truncate', typeof r.key === 'number' ? 'tabular-nums text-zinc-500' : 'font-medium')}>
          {r.key === null ? 'Document' : r.key === '' ? <em className="text-zinc-500">empty name</em> : <Marked text={String(r.key)} needle={typeof r.key === 'string' ? needle : ''} />}
        </span>
        {own?.[0] ? (
          <SeverityIcon severity={own[0].severity} title={own.map((i) => i.message).join('\n')} />
        ) : inside ? (
          <span className="opacity-50">
            <SeverityIcon severity={inside.severity} title={`Inside: ${inside.message}`} />
          </span>
        ) : null}
        {container ? (
          <>
            <span className="shrink-0 rounded-full bg-zinc-500/15 px-1.5 text-[11px] tabular-nums text-zinc-500">{r.size}</span>
            {!r.open && r.size > 0 && <span className="truncate font-mono text-[11px] text-zinc-500">{summary(r, source)}</span>}
          </>
        ) : r.kind === 'boolean' && onSwitch ? (
          <span className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <Toggle on={r.node.value as boolean} label={`${r.key ?? 'Document'}: ${text}`} hint={`Change to ${!r.node.value}`} onChange={onSwitch} />
          </span>
        ) : (
          <span className={cx('flex min-w-0 items-center gap-1.5 font-mono text-[12px]', KINDS[r.kind].text)}>
            {/^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(text) && r.kind === 'string' && <span className="size-3 shrink-0 rounded-sm border border-zinc-400" style={{ background: text }} />}
            <span className="truncate" title={text.length > 60 ? text.slice(0, 1000) : undefined}>
              {text === '' && r.kind === 'string' ? <em className="text-zinc-500">empty text</em> : <Marked text={text.slice(0, 300).replace(/\r?\n/g, ' ↵ ')} needle={needle} />}
            </span>
          </span>
        )}
      </span>
      {onEnter && (
        <button
          type="button"
          tabIndex={-1}
          title="This text holds JSON. Open it as a structure."
          onClick={(e) => (e.stopPropagation(), onEnter())}
          className="ml-2 inline-flex h-5 shrink-0 items-center gap-1 rounded bg-violet-500/15 px-1.5 text-[11px] font-medium text-violet-700 hover:bg-violet-500/30 dark:text-violet-300"
        >
          <Braces size={11} /> Open
        </button>
      )}
      <button
        type="button"
        tabIndex={-1}
        title={`Show line ${line} in the text`}
        onClick={(e) => (e.stopPropagation(), onOpenText())}
        className="ml-3 shrink-0 font-mono text-[11px] tabular-nums text-zinc-500 opacity-60 hover:underline group-hover:opacity-100"
      >
        {line}
      </button>
    </div>
  );
}

function Marked({ text, needle }: { text: string; needle: string }): ReactNode {
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-sm bg-amber-400/40 text-inherit">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}
