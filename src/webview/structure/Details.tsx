import { useState } from 'react';
import { ArrowDown, ArrowUp, Braces, ClipboardCopy, Code, CopyPlus, Link, Plus, Trash2 } from 'lucide-react';
import { getNodeValue } from 'jsonc-parser';
import { duplicateEntry, entriesOf, isNumberText, moveEntry, renameKey, setAt, setNumber, type JSONPath } from '@shared/json';
import type { Issue } from '@shared/validate';
import { IconButton } from '../components/ui';
import { SeverityIcon, TextInput, Toggle, buttonClass, inputClass } from '../components/controls';
import { KINDS } from './kinds';
import { convert, freeName, pathText, type Kind, type Row } from './rows';

/** Everything about the selected entry, and what can be done with it. */
export function Details({
  row,
  siblings,
  raw,
  line,
  issues,
  edit,
  onSelect,
  onRenamed,
  onEnter,
  onOpenText,
  onCopy,
  flash,
}: {
  row: Row;
  /** Names next to this one. */
  siblings: string[];
  raw: string;
  line: number;
  issues: Issue[];
  edit(change: (text: string) => string): void;
  onSelect(path: JSONPath | null, focusName?: boolean): void;
  onRenamed(path: JSONPath, name: string): void;
  /** Only for text that holds JSON. */
  onEnter?(): void;
  onOpenText(): void;
  onCopy(text: string, what: string): void;
  flash(message: string): void;
}) {
  const { path, key, kind, node, size, twice } = row;
  const [problem, setProblem] = useState<string | null>(null);
  const parent = path.slice(0, -1);
  const container = kind === 'object' || kind === 'array';

  const rename = (name: string) => {
    if (siblings.includes(name)) return setProblem(`"${name}" already exists here, so the name was not changed.`);
    setProblem(null);
    edit((t) => renameKey(t, path, name));
    onRenamed(path, name);
  };
  const add = () => {
    const entries = entriesOf(node);
    if (kind === 'object') {
      const name = freeName(entries.map((e) => String(e.key)), 'newName');
      edit((t) => setAt(t, [...path, name], ''));
      onSelect([...path, name], true);
    } else {
      // Lists usually hold one type of value.
      const blank: Record<Kind, unknown> = { object: {}, array: [], string: '', number: 0, boolean: false, null: null };
      const last = entries.at(-1)?.node.type as Kind | undefined;
      edit((t) => setAt(t, [...path, size], blank[last ?? 'string']));
      onSelect([...path, size]);
    }
  };
  const move = (by: -1 | 1) => {
    edit((t) => moveEntry(t, path, by));
    if (typeof key === 'number') onSelect([...parent, key + by]);
  };
  const duplicate = () => {
    const name = typeof key === 'string' ? freeName([key, ...siblings], `${key}Copy`) : '';
    edit((t) => duplicateEntry(t, path, name));
    onSelect([...parent, typeof key === 'number' ? key + 1 : name], typeof key === 'string');
  };
  const remove = () => {
    edit((t) => setAt(t, path, undefined));
    onSelect(parent);
    flash(`${typeof key === 'number' ? `Item ${key}` : key || 'Entry'} deleted; use Undo to bring it back`);
  };

  return (
    <aside
      aria-label="Selected entry"
      className="max-h-[45%] shrink-0 overflow-y-auto border-t border-zinc-200 bg-white @min-[720px]:max-h-none @min-[720px]:w-[320px] @min-[720px]:border-l @min-[720px]:border-t-0 dark:border-zinc-800 dark:bg-zinc-900"
    >
      <div className="flex items-center gap-1 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800">
        <IconButton icon={ArrowUp} label="Move up" hint="Move this entry up" disabled={key === null || row.first || twice} onClick={() => move(-1)} />
        <IconButton icon={ArrowDown} label="Move down" hint="Move this entry down" disabled={key === null || row.last || twice} onClick={() => move(1)} />
        <IconButton icon={CopyPlus} label="Duplicate" hint="Add a copy of this entry below it" disabled={key === null || twice} onClick={duplicate} />
        <IconButton icon={Trash2} label="Delete" hint="Delete this entry" disabled={key === null || twice} onClick={remove} />
        <span className="flex-1" />
        <IconButton icon={Link} label="Copy path" hint={`Copy the path of this entry: ${pathText(path).slice(0, 200)}`} onClick={() => onCopy(pathText(path), 'Path')} />
        <IconButton icon={ClipboardCopy} label="Copy value" hint="Copy the value of this entry as JSON" onClick={() => onCopy(raw, 'Value')} />
        <button type="button" onClick={onOpenText} title="Show in the text" className="flex h-6 items-center gap-1 rounded px-1.5 text-[12px] text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800">
          <Code size={13} /> Line {line}
        </button>
      </div>

      <div className="space-y-3 p-4">
        <p className="selectable break-all font-mono text-[11px] text-zinc-500">{pathText(path)}</p>
        {issues.length > 0 && (
          <ul className="space-y-1.5 rounded-lg bg-zinc-100 p-2.5 text-[12px] dark:bg-zinc-950/60">
            {issues.map((i, n) => (
              <li key={n} className="flex gap-1.5">
                <SeverityIcon severity={i.severity} /> <span className="selectable min-w-0">{i.message}</span>
              </li>
            ))}
          </ul>
        )}
        {twice ? (
          <>
            <p className="text-[12px]">This name, or one above it, is defined twice. Remove one of them in the text to edit it here.</p>
            <button type="button" className={buttonClass} title="Show this entry in the text" onClick={onOpenText}>
              <Code size={14} /> Open text
            </button>
          </>
        ) : (
          <>
            {typeof key === 'string' && (
              <Labelled label="Name">
                <TextInput value={key} label="Name" onCommit={rename} className="font-mono text-[12px]" />
              </Labelled>
            )}
            <Labelled label="Type">
              <select
                title="Change the type of the value. What fits the new type is kept."
                aria-label="Type"
                value={kind}
                className={inputClass}
                onChange={(e) => {
                  const to = e.target.value as Kind;
                  setProblem(null);
                  edit((t) => setAt(t, path, convert(getNodeValue(node), to)));
                }}
              >
                {(Object.keys(KINDS) as Kind[]).map((k) => (
                  <option key={k} value={k}>
                    {KINDS[k].label}
                  </option>
                ))}
              </select>
            </Labelled>
            {kind === 'string' && (
              <Labelled label={`Value (${(node.value as string).length} characters)`}>
                <TextInput
                  // A one-line box would drop line breaks.
                  multiline={/[\r\n]/.test(node.value as string) || (node.value as string).length > 40}
                  value={node.value as string}
                  label="Value"
                  onCommit={(v) => edit((t) => setAt(t, path, v))}
                />
              </Labelled>
            )}
            {onEnter && (
              <button type="button" className={buttonClass} title="This text holds JSON. Edit it as a structure; it stays text in the file." onClick={onEnter}>
                <Braces size={14} /> Open as JSON
              </button>
            )}
            {kind === 'number' && (
              <Labelled label="Value">
                <TextInput
                  value={raw}
                  label="Value"
                  inputMode="decimal"
                  className="font-mono text-[12px]"
                  onCommit={(v) => {
                    const ok = isNumberText(v.trim());
                    setProblem(ok ? null : `${v.trim() || 'Nothing'} is not a JSON number, so it was not applied.`);
                    if (ok) edit((t) => setNumber(t, path, v.trim()));
                  }}
                />
              </Labelled>
            )}
            {kind === 'boolean' && (
              <Labelled label="Value">
                <span className="flex items-center gap-2">
                  <Toggle on={node.value as boolean} label="Value" hint={`Change to ${!node.value}`} onChange={(on) => edit((t) => setAt(t, path, on))} /> {String(node.value)}
                </span>
              </Labelled>
            )}
            {container && (
              <button type="button" className={buttonClass} title={kind === 'object' ? 'Add a name and a value to this object' : 'Add an item to the end of this list'} onClick={add}>
                <Plus size={14} /> {kind === 'object' ? 'Add entry' : 'Add item'}
              </button>
            )}
            {problem && (
              <p role="alert" className="text-[12px] text-rose-600 dark:text-rose-400">
                {problem}
              </p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

const Labelled = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <span className="mb-1 block text-[12px] text-zinc-600 dark:text-zinc-400">{label}</span>
    {children}
  </div>
);
