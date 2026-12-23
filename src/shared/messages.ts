/** Messages between the VS Code extension and its webview. The extension's document is the source of truth. */
export type ToWebview =
  /** Sent on every change. `comments`: they are allowed in this file. `ack` answers the webview's last edit; `stale` means it was made for an older version. */
  | { type: 'document'; text: string; version: number; comments: boolean; ack?: 'done' | 'stale' }
  /** Commit what is being typed, then answer with `flushed`. */
  | { type: 'flush'; id: number }
  /** What VS Code found when checking the document, as it is now, against its JSON schema. */
  | { type: 'schema'; problems: SchemaProblem[] }
  /** The minified document is on the clipboard. */
  | { type: 'copied'; bytes: number }
  | { type: 'compare'; left: ComparedFile; right: ComparedFile; canUndo: boolean };

export interface SchemaProblem {
  message: string;
  severity: 'error' | 'warning';
  offset: number;
  length: number;
}

/** One side of a comparison. `error`: it can't be read. */
export interface ComparedFile {
  name: string;
  folder: string;
  text: string;
  comments: boolean;
  unsaved: boolean;
  error?: string;
}
export type SideName = 'left' | 'right';

export type ToExtension =
  | { type: 'ready' }
  | ({ type: 'edit'; version: number } & TextChange)
  | { type: 'flushed'; id: number }
  | { type: 'openText'; offset?: number }
  /** Without text: the whole document, minified. */
  /** `minified`: confirm it with `copied`. */
  | { type: 'copy'; text?: string; minified?: boolean }
  | { type: 'compare' }
  /** From the comparison. */
  | { type: 'openSide'; side: SideName; offset?: number }
  | { type: 'swap' }
  /** Put this text in place of what was last sent for a side. */
  | ({ type: 'merge'; side: SideName } & TextChange)
  | { type: 'undoMerge' }
  | { type: 'saveSide'; side: SideName }
  | { type: 'textDiff' };

export interface TextChange {
  start: number;
  end: number;
  insert: string;
}

/** The part of the text that differs, so VS Code's undo, cursors and diff see only the real change. */
export function textChange(before: string, after: string): TextChange {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before[start] === after[start]) start++;
  let same = 0;
  while (same < max - start && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  // Positions inside a surrogate pair or a CRLF aren't valid in an editor.
  const splits = (s: string, i: number) => i > 0 && i < s.length && (/[\ud800-\udbff][\udc00-\udfff]/.test(s.slice(i - 1, i + 1)) || s.slice(i - 1, i + 1) === '\r\n');
  if (splits(before, start) || splits(after, start)) start--;
  if (same > 0 && (splits(before, before.length - same) || splits(after, after.length - same))) same--;
  return { start, end: before.length - same, insert: after.slice(start, after.length - same) };
}
