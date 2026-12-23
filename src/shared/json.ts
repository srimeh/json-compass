import { applyEdits, createScanner, findNodeAtLocation, getNodeValue, modify, parseTree, printParseErrorCode, type FormattingOptions, type JSONPath, type Node, type ParseError } from 'jsonc-parser';

/**
 * Model for JSON documents.
 * The text is the single source of truth: edits are applied to the text, so everything the
 * user didn't touch (key order, indentation, \u escapes, number notation) stays as it was.
 */

export type { JSONPath, Node };
export type JsonObject = Record<string, unknown>;

export interface SyntaxProblem {
  message: string;
  line: number;
  column: number;
  offset: number;
  length: number;
}
/** With syntax errors there is at least one problem; later ones are often caused by the first. */
export type Parsed = { ok: true; tree: Node; value: unknown } | { ok: false; problems: SyntaxProblem[] };

export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Line and column (from 1) of any offset, without searching the text again each time. */
export function lineIndex(text: string): (offset: number) => { line: number; column: number } {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low + 1, column: offset - starts[low] + 1 };
  };
}

const MAX_PROBLEMS = 100;

/** The innermost bracket that is still open at an offset. */
function openBracket(text: string, end: number): { char: string; offset: number } | undefined {
  const scanner = createScanner(text, true);
  const open: { char: string; offset: number }[] = [];
  for (let token = scanner.scan(); token !== 17 /* EOF */ && scanner.getTokenOffset() < end; token = scanner.scan()) {
    if (token === 1 || token === 3) open.push({ char: token === 1 ? '{' : '[', offset: scanner.getTokenOffset() });
    else if (token === 2 || token === 4) open.pop();
  }
  return open.at(-1);
}

/** Say what is wrong in plain words, and point at the place to fix rather than where the parser gave up. */
function explain(text: string, e: ParseError, lineOf: (offset: number) => { line: number }): Omit<SyntaxProblem, 'line' | 'column'> {
  const found = text.slice(e.offset, e.offset + e.length);
  const at = (message: string, offset = e.offset, length = Math.max(1, e.length)) => ({ message, offset, length });
  let previous = e.offset - 1;
  while (previous >= 0 && /\s/.test(text[previous])) previous--;
  const next = /\S/.exec(text.slice(e.offset))?.[0] ?? '';
  const code = printParseErrorCode(e.error);

  if (['PropertyNameExpected', 'ValueExpected'].includes(code) && text[previous] === ',' && ['}', ']', ''].includes(next)) {
    return at(next ? `Remove this comma: nothing follows it before "${next}"` : 'The text ends after this comma', previous, 1);
  }
  switch (code) {
    case 'InvalidSymbol': {
      if (previous >= 0 && !openBracket(text, e.offset)) return at('The JSON is already complete here; this text is extra');
      const word = /^[\w$'’‘“”-]+/.exec(text.slice(e.offset))?.[0] ?? found;
      if (/^(true|false|null)$/i.test(word)) return at(`Write ${word.toLowerCase()} in lower case, not ${word}`, e.offset, word.length);
      if (/^(None|undefined|NaN|Infinity)$/.test(word)) return at(`${word} doesn't exist in JSON; use null`, e.offset, word.length);
      if (/^['’‘“”]/.test(word)) return at(`Use straight double quotes (") around text and names, not ${word[0]}`);
      return at(`${word} needs double quotes around it`, e.offset, Math.max(1, word.length));
    }
    case 'PropertyNameExpected':
      return at(next === ',' ? 'There is a comma too many here' : 'A name in double quotes is expected here');
    case 'ValueExpected':
      if (next === ',') return at(text[previous] === ':' ? 'The value is missing before this comma' : 'There is a comma too many here');
      return next ? at('A value is expected here') : at('The text ends where a value is expected', Math.max(0, previous), 1);
    case 'ColonExpected':
      return at('A colon (:) is missing after this name', Math.max(0, previous), 1);
    case 'CommaExpected':
      return at('A comma is missing after this', Math.max(0, previous), 1);
    case 'CloseBraceExpected':
    case 'CloseBracketExpected': {
      const open = openBracket(text, e.offset);
      const close = code === 'CloseBraceExpected' ? '}' : ']';
      return at(open ? `A closing ${close} is missing for the ${open.char} in line ${lineOf(open.offset).line}` : `A closing ${close} is missing`, Math.max(0, previous), 1);
    }
    case 'EndOfFileExpected':
      return at('The JSON is already complete here; this text is extra');
    case 'InvalidCommentToken':
      return at('Comments are not allowed in JSON');
    case 'UnexpectedEndOfComment':
      return at('This comment is not closed with */');
    case 'UnexpectedEndOfString':
      return at('The closing double quote of this text is missing');
    case 'UnexpectedEndOfNumber':
      return at('This number is not complete');
    case 'InvalidUnicode':
      return at('\\u must be followed by four hexadecimal digits, such as \\u00f1');
    case 'InvalidEscapeCharacter':
      return at('Only \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\u are allowed after a backslash; write \\\\ for a backslash itself');
    case 'InvalidCharacter':
      return at('Tabs and other control characters must be escaped in text, such as \\t');
    default:
      return at('This is not valid JSON');
  }
}

/** `comments`: allow comments and trailing commas, as in .jsonc files and tsconfig.json. */
export function parseDoc(text: string, { comments = false } = {}): Parsed {
  if (!text.trim()) return { ok: false, problems: [{ message: 'The document is empty', line: 1, column: 1, offset: 0, length: 0 }] };
  const errors: ParseError[] = [];
  const tree = parseTree(text, errors, { disallowComments: !comments, allowTrailingComma: comments });
  if (!errors.length && tree) return { ok: true, tree, value: getNodeValue(tree) };
  const lineOf = lineIndex(text);
  const seen = new Set<number>();
  /** Where the last unreadable word ends. The parser skips it and then misses a value there. */
  let skipped = -1;
  const problems = errors.slice(0, MAX_PROBLEMS).flatMap((e) => {
    const code = printParseErrorCode(e.error);
    if (code === 'InvalidSymbol') skipped = e.offset + e.length;
    else if (skipped >= 0 && ['ValueExpected', 'PropertyNameExpected'].includes(code) && !text.slice(skipped, e.offset).trim()) return [];
    const p = explain(text, e, lineOf);
    if (seen.has(p.offset)) return [];
    seen.add(p.offset);
    return [{ ...p, ...lineOf(p.offset) }];
  });
  return { ok: false, problems: problems.length ? problems : [{ message: 'This is not valid JSON', line: 1, column: 1, offset: 0, length: 1 }] };
}

export function getAt(root: unknown, path: JSONPath): unknown {
  let v: unknown = root;
  for (const key of path) {
    if (typeof v !== 'object' || v === null || !Object.hasOwn(v, key)) return undefined;
    v = (v as Record<string | number, unknown>)[key];
  }
  return v;
}

function formatting(text: string): FormattingOptions {
  const indent = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ';
  return { insertSpaces: !indent.startsWith('\t'), tabSize: indent.startsWith('\t') ? 4 : indent.length, eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

const NON_ASCII = /[\u0080-\uffff]/g;
const escapeNonAscii = (s: string) => s.replace(NON_ASCII, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Set a value (or remove it with `undefined`). Missing parents are created. */
export function setAt(text: string, path: JSONPath, value: unknown): string {
  const edits = modify(text, path, value, { formattingOptions: formatting(text) });
  // A file that writes "ñ" as \u00f1 keeps doing so.
  const escaped = text.search(NON_ASCII) === -1 && /\\u[0-9a-f]{4}/i.test(text);
  return applyEdits(text, escaped ? edits.map((e) => ({ ...e, content: escapeNonAscii(e.content) })) : edits);
}

/** Drop whitespace, comments and trailing commas; strings, numbers and key order are copied as they are. */
export function minify(text: string): string {
  const scanner = createScanner(text, true);
  let out = '';
  let comma = false;
  for (let token = scanner.scan(); token !== 17 /* EOF */; token = scanner.scan()) {
    if (comma && token !== 2 && token !== 4) out += ',';
    comma = token === 5;
    if (!comma) out += text.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength());
  }
  return out;
}

const nodeAt = (text: string, path: JSONPath): Node | undefined => {
  const tree = parseTree(text, [], { allowTrailingComma: true });
  return tree && findNodeAtLocation(tree, path);
};
const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?$/;
export const isNumberText = (s: string) => NUMBER.test(s);

/** Set a number exactly as written, so 1.50 or a very long number isn't changed. */
export function setNumber(text: string, path: JSONPath, literal: string): string {
  const node = nodeAt(text, path);
  return node && isNumberText(literal) ? text.slice(0, node.offset) + literal + text.slice(node.offset + node.length) : text;
}

/** Rename a key in place. Does nothing if the new name is taken. */
export function renameKey(text: string, path: JSONPath, name: string): string {
  const property = nodeAt(text, path)?.parent;
  if (property?.type !== 'property' || property.parent?.children?.some((p) => p.children![0].value === name)) return text;
  const key = property.children![0];
  const escaped = text.search(NON_ASCII) === -1 && /\\u[0-9a-f]{4}/i.test(text);
  const quoted = JSON.stringify(name);
  return text.slice(0, key.offset) + (escaped ? escapeNonAscii(quoted) : quoted) + text.slice(key.offset + key.length);
}

/** Swap an entry with the one before (-1) or after (1) it. The text of both stays the same. */
export function moveEntry(text: string, path: JSONPath, by: -1 | 1): string {
  const node = nodeAt(text, path);
  const entry = node?.parent?.type === 'property' ? node.parent : node;
  const siblings = entry?.parent?.children;
  if (!entry || !siblings) return text;
  const other = siblings[siblings.indexOf(entry) + by];
  if (!other) return text;
  const [a, b] = by === 1 ? [entry, other] : [other, entry];
  const cut = (n: Node) => text.slice(n.offset, n.offset + n.length);
  return text.slice(0, a.offset) + cut(b) + text.slice(a.offset + a.length, b.offset) + cut(a) + text.slice(b.offset + b.length);
}

/** Copy an entry and put the copy right after it: under `name` in an object, as the next item in a list. */
export function duplicateEntry(text: string, path: JSONPath, name: string): string {
  const node = nodeAt(text, path);
  const entry = node?.parent?.type === 'property' ? node.parent : node;
  if (!node || !entry?.parent) return text;
  const source = text.slice(node.offset, node.offset + node.length);
  // Repeat the whitespace before the entry, so the copy is laid out like it.
  const space = /\s*$/.exec(text.slice(entry.parent.offset + 1, entry.offset))![0] || (text.includes('\n') ? ' ' : '');
  const copy = entry.type === 'property' ? text.slice(entry.offset, node.offset).replace(/^"(?:[^"\\]|\\.)*"/, () => JSON.stringify(name)) + source : source;
  const end = entry.offset + entry.length;
  return `${text.slice(0, end)},${space}${copy}${text.slice(end)}`;
}

/** Where an entry is in the text: its key if it has one, else the value. Falls back to the nearest parent that exists. */
export function spanOf(tree: Node, path: JSONPath): { offset: number; length: number } {
  for (let p = path; ; p = p.slice(0, -1)) {
    const node = findNodeAtLocation(tree, p);
    if (node) {
      const { offset, length } = node.parent?.type === 'property' ? node.parent.children![0] : node;
      return { offset, length };
    }
    if (!p.length) return { offset: 0, length: 0 };
  }
}

export const startsWithPath = (path: JSONPath, prefix: JSONPath) => prefix.every((k, i) => path[i] === k);
