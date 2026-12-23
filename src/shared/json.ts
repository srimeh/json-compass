import { applyEdits, createScanner, findNodeAtLocation, findNodeAtOffset, getNodePath, getNodeValue, modify, parseTree, printParseErrorCode, type FormattingOptions, type JSONPath, type Node, type ParseError } from 'jsonc-parser';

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
  fix?: Fix;
}
/** A change that repairs a syntax error. */
export interface Fix {
  /** What it does, such as "add comma". */
  title: string;
  start: number;
  end: number;
  insert: string;
  /** Something the user wrote is lost, so it is only done on request. */
  loses?: boolean;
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

/** Token kinds of jsonc-parser, whose enum can't be imported with isolated modules. */
export const enum Token { OpenBrace = 1, CloseBrace, OpenBracket, CloseBracket, Comma, Colon, Null, True, False, Text, Number, LineComment, BlockComment, NewLine, Space, Unknown, End }
interface Piece {
  type: number;
  offset: number;
  end: number;
}
/** What comes before a place in the text: the last token, and the brackets that are still open, innermost last. */
interface Context {
  before?: Piece;
  open: Piece[];
}

/** The contexts of several offsets, in one pass over the text. */
function contextsOf(text: string, offsets: number[]): Map<number, Context> {
  const wanted = [...new Set(offsets)].sort((a, b) => a - b);
  const found = new Map<number, Context>();
  const scanner = createScanner(text, true);
  const open: Piece[] = [];
  let before: Piece | undefined;
  for (let n = 0; n < wanted.length; ) {
    const type = scanner.scan() as number;
    const offset = scanner.getTokenOffset();
    while (n < wanted.length && (offset >= wanted[n] || type === Token.End)) found.set(wanted[n++], { before, open: open.slice(-2) });
    before = { type, offset, end: offset + scanner.getTokenLength() };
    if (type === Token.OpenBrace || type === Token.OpenBracket) open.push(before);
    else if (type === Token.CloseBrace || type === Token.CloseBracket) open.pop();
  }
  return found;
}

type Explained = Omit<SyntaxProblem, 'line' | 'column'> & {
  /** Errors up to here only follow from this one. */
  until?: number;
};

const WORDS: Record<string, string> = { None: 'null', undefined: 'null', NaN: 'null', Infinity: 'null' };
const QUOTED = [/^'((?:[^'\\]|\\.)*)'/, /^[‘’]([^‘’]*)[‘’]/, /^[“”]([^“”]*)[“”]/, /^`([^`\\]*)`/];

/** Text in other quotes as JSON text; nothing if it isn't clear where it ends. */
function requote(line: string): { length: number; json: string } | undefined {
  for (const pattern of QUOTED) {
    const m = pattern.exec(line);
    if (!m || !/^(\s|[,:}\]]|$)/.test(line.slice(m[0].length))) continue;
    const json = `"${m[1].replace(/\\(.)|"|\t/g, (s, c) => (s === '"' ? '\\"' : s === '\t' ? '\\t' : c === "'" ? "'" : s))}"`;
    try {
      JSON.parse(json);
      return { length: m[0].length, json };
    } catch {
      return undefined;
    }
  }
}

/**
 * Say what is wrong in plain words, and point at the place to fix rather than where the parser gave up.
 * A fix is only offered where it is clear what was meant.
 */
function explain(text: string, e: ParseError, { before, open }: Context, lineOf: (offset: number) => { line: number }): Explained {
  const end = e.offset + e.length;
  const found = text.slice(e.offset, end);
  const newline = text.indexOf('\n', e.offset);
  const line = text.slice(e.offset, newline === -1 ? undefined : newline).replace(/\r$/, '');
  const at = (message: string, offset = e.offset, length = Math.max(1, e.length), more: Partial<Explained> = {}): Explained => ({ message, offset, length, ...more });
  const replace = (title: string, start: number, stop: number, insert: string): Fix => ({ title, start, end: stop, insert });
  const last = before ? before.end - 1 : -1;
  const next = found[0] ?? '';
  const code = printParseErrorCode(e.error);
  const inner = open.at(-1);
  /** Where the next token starts, for errors that hide the one after them. */
  const following = () => end + /^\s*/.exec(text.slice(end, end + 1000))![0].length;

  /** Close the innermost bracket: on a line of its own if its content is on other lines. */
  const closer = (bracket: Piece): Fix => {
    const close = text[bracket.offset] === '{' ? '}' : ']';
    const own = lineOf(bracket.offset).line !== lineOf(Math.max(0, last)).line;
    const lineStart = text.lastIndexOf('\n', bracket.offset) + 1;
    const indent = /^[ \t]*/.exec(text.slice(lineStart, bracket.offset))![0];
    return replace(`add ${close}`, last + 1, last + 1, own ? `${eolOf(text)}${indent}${close}` : close);
  };

  if (['PropertyNameExpected', 'ValueExpected'].includes(code) && before?.type === Token.Comma && ['}', ']', ''].includes(next)) {
    return at(next ? `Remove this comma: nothing follows it before "${next}"` : 'The text ends after this comma', last, 1, { fix: replace('remove comma', last, last + 1, '') });
  }
  if (['CommaExpected', 'ValueExpected', 'PropertyNameExpected', 'ColonExpected'].includes(code) && inner && (next === '}' || next === ']') && (text[inner.offset] === '{') !== (next === '}')) {
    const close = next === '}' ? ']' : '}';
    // Inside another bracket the closing one was probably forgotten; otherwise it is the wrong one.
    const fix = before?.type === Token.Colon ? undefined : open.length > 1 ? closer(inner) : replace(`use ${close}`, e.offset, end, close);
    return at(`A closing ${close} is expected here, for the ${text[inner.offset]} in line ${lineOf(inner.offset).line}`, e.offset, 1, { fix });
  }
  switch (code) {
    case 'InvalidSymbol': {
      if (before && !inner) return at('The JSON is already complete here; this text is extra', e.offset, end - e.offset, found === ';' ? { fix: replace('remove semicolon', e.offset, end, '') } : {});
      if (found === ';') {
        const after = text[following()] ?? '';
        return at('Use a comma here, not a semicolon', e.offset, 1, { until: following() + 1, fix: replace(/[}\]]|^$/.test(after) ? 'remove semicolon' : 'use a comma', e.offset, end, /[}\]]|^$/.test(after) ? '' : ',') });
      }
      if (found === '=' && before?.type === Token.Text) return at('Use a colon (:) here, not =', e.offset, 1, { until: following() + 1, fix: replace('use a colon', e.offset, end, ':') });
      const clear = before?.type !== Token.Unknown;
      const word = /^[\w$'’‘“”-]+/.exec(line)?.[0] ?? found;
      const swap = (to: string) => (clear && word === found ? { fix: replace(`change to ${to}`, e.offset, end, to) } : {});
      if (/^(true|false|null)$/i.test(word)) return at(`Write ${word.toLowerCase()} in lower case, not ${word}`, e.offset, word.length, swap(word.toLowerCase()));
      if (Object.hasOwn(WORDS, word)) return at(`${word} doesn't exist in JSON; use null`, e.offset, word.length, swap(WORDS[word]));
      if (/^['’‘“”`]/.test(line)) {
        const text = requote(line);
        const mark = `Use straight double quotes (") around text and names, not ${line[0]}`;
        return text ? at(mark, e.offset, text.length, { until: e.offset + text.length, fix: clear ? replace('use double quotes', e.offset, e.offset + text.length, text.json) : undefined }) : at(mark);
      }
      const number = found.replace(/^\+/, '').replace(/^\./, '0.');
      if (isNumberText(number)) return at(`Write this number as ${number}`, e.offset, e.length, swap(number));
      // A single word, not the start of a sentence or of code.
      const single = /^[A-Za-z_$][\w$-]*$/.test(found) && /^[ \t]*([,:}\]]|$)/.test(line.slice(found.length));
      return at(`${word} needs double quotes around it`, e.offset, Math.max(1, word.length), clear && single ? { fix: replace('add double quotes', e.offset, end, `"${found}"`) } : {});
    }
    case 'PropertyNameExpected':
    case 'ValueExpected':
      if (next === ',' && before?.type !== Token.Colon) return at('There is a comma too many here', e.offset, 1, { fix: replace('remove comma', e.offset, end, '') });
      if (code === 'PropertyNameExpected') return at('A name in double quotes is expected here');
      if (next === ',') return at('The value is missing before this comma');
      return next ? at('A value is expected here') : at('The text ends where a value is expected', Math.max(0, last), 1);
    case 'ColonExpected':
      return at('A colon (:) is missing after this name', Math.max(0, last), 1, next && !/[,}\]]/.test(next) ? { fix: replace('add colon', last + 1, last + 1, ':') } : {});
    case 'CommaExpected': {
      if (before?.type === Token.Number && before.end === e.offset) {
        const digits = /^-?\d+(\.\d+)?/.exec(text.slice(before.offset, before.offset + 400))![0];
        const number = digits.replace(/^(-?)0+(?=\d)/, '$1');
        if (number !== digits) return at("A number can't start with 0", before.offset, digits.length, { until: before.offset + digits.length, fix: replace(`change to ${number}`, before.offset, before.offset + digits.length, number) });
      }
      const fits = inner && text[inner.offset] === '{' ? next === '"' : before?.type !== Token.Unknown;
      return at('A comma is missing after this', Math.max(0, last), 1, fits ? { fix: replace('add comma', last + 1, last + 1, ',') } : {});
    }
    case 'CloseBraceExpected':
    case 'CloseBracketExpected': {
      const close = code === 'CloseBraceExpected' ? '}' : ']';
      if (!inner) return at(`A closing ${close} is missing`, Math.max(0, last), 1);
      return at(`A closing ${close} is missing for the ${text[inner.offset]} in line ${lineOf(inner.offset).line}`, Math.max(0, last), 1, before?.type === Token.Colon ? {} : { fix: closer(inner) });
    }
    case 'EndOfFileExpected':
      return at('The JSON is already complete here; this text is extra');
    case 'InvalidCommentToken':
      return at('Comments are not allowed in JSON', e.offset, e.length, { fix: { ...replace('remove comment', e.offset, end, ''), loses: true } });
    case 'UnexpectedEndOfComment':
      return at('This comment is not closed with */');
    case 'UnexpectedEndOfString': {
      // After a colon the value ends with the line, before a comma.
      const value = line.trimEnd().replace(/,$/, '');
      const clear = before?.type === Token.Colon && !/[“”]|\\$|[}\]]$/.test(value) && !/"/.test(value.slice(1));
      return at('The closing double quote of this text is missing', e.offset, Math.max(1, e.length), clear ? { fix: replace('add double quote', e.offset + value.length, e.offset + value.length, '"') } : {});
    }
    case 'UnexpectedEndOfNumber':
      return at('This number is not complete', e.offset, Math.max(1, e.length), /^-?\d+\.$/.test(found) ? { fix: replace(`change to ${found.slice(0, -1)}`, e.offset, end, found.slice(0, -1)) } : {});
    case 'InvalidUnicode':
      return at('\\u must be followed by four hexadecimal digits, such as \\u00f1');
    case 'InvalidEscapeCharacter':
      return at('Only \\" \\\\ \\/ \\b \\f \\n \\r \\t and \\u are allowed after a backslash; write \\\\ for a backslash itself');
    case 'InvalidCharacter':
      return at('Tabs and other control characters must be escaped in text, such as \\t', e.offset, e.length, /^[^\x00-\x08\x0a-\x1f]*$/.test(found) ? { fix: replace('escape tabs', e.offset, end, found.replaceAll('\t', '\\t')) } : {});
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
  const first = errors.slice(0, MAX_PROBLEMS);
  const contexts = contextsOf(text, first.map((e) => e.offset));
  const seen = new Set<number>();
  /** Where the last unreadable word ends. The parser skips it and then misses a value there. */
  let skipped = -1;
  let until = -1;
  const problems = first.flatMap((e) => {
    const code = printParseErrorCode(e.error);
    if (code === 'InvalidSymbol') skipped = e.offset + e.length;
    else if (skipped >= 0 && ['ValueExpected', 'PropertyNameExpected'].includes(code) && !text.slice(skipped, e.offset).trim()) return [];
    if (e.offset < until) return [];
    const { until: covers = -1, ...p } = explain(text, e, contexts.get(e.offset)!, lineOf);
    until = Math.max(until, covers);
    if (seen.has(p.offset)) return [];
    seen.add(p.offset);
    return [{ ...p, ...lineOf(p.offset) }];
  });
  return { ok: false, problems: problems.length ? problems : [{ message: 'This is not valid JSON', line: 1, column: 1, offset: 0, length: 1 }] };
}

export const applyFix = (text: string, fix: Fix) => text.slice(0, fix.start) + fix.insert + text.slice(fix.end);

/**
 * Apply every clear fix. One at a time, because an error often causes the ones after it; for the same
 * reason it stops at the first error without a fix. Comments are left for the user to decide on.
 */
export function fixAll(text: string, options: { comments?: boolean } = {}): { text: string; fixed: number; left: SyntaxProblem[] } {
  const stop = Date.now() + 5000;
  for (let fixed = 0; ; fixed++) {
    const parsed = parseDoc(text, options);
    if (parsed.ok) return { text, fixed, left: [] };
    const fix = parsed.problems.find((p) => !p.fix?.loses)?.fix;
    if (!fix || fixed >= 1000 || Date.now() > stop) return { text, fixed, left: parsed.problems };
    text = applyFix(text, fix);
  }
}

/** The entries of an object or list. */
export function entriesOf(node: Node): { key: string | number; node: Node }[] {
  if (node.type === 'array') return (node.children ?? []).map((n, i) => ({ key: i, node: n }));
  if (node.type === 'object') return (node.children ?? []).flatMap((p) => (p.children![1] ? [{ key: p.children![0].value as string, node: p.children![1] }] : []));
  return [];
}

/** A number as it is written: reading it could round it. */
export const valueText = (node: Node, source: string) => (node.type === 'number' ? source.slice(node.offset, node.offset + node.length) : String(node.value));

export function getAt(root: unknown, path: JSONPath): unknown {
  let v: unknown = root;
  for (const key of path) {
    if (typeof v !== 'object' || v === null || !Object.hasOwn(v, key)) return undefined;
    v = (v as Record<string | number, unknown>)[key];
  }
  return v;
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');
/** Indentation and line ends as used in the text; two spaces if it has none. */
export function layoutOf(text: string): { indent: string; eol: string } {
  return { indent: /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ', eol: eolOf(text) };
}
/** Nothing for text on one line: it stays on one line. */
function formatting(text: string): FormattingOptions | undefined {
  if (!text.trim().includes('\n')) return undefined;
  const { indent, eol } = layoutOf(text);
  return { insertSpaces: !indent.startsWith('\t'), tabSize: indent.startsWith('\t') ? 4 : indent.length, eol };
}

const NON_ASCII = /[\u0080-\uffff]/g;
const escapeNonAscii = (s: string) => s.replace(NON_ASCII, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Text to put into a document: one that writes "ñ" as \u00f1 keeps doing so. */
export const inStyleOf = (text: string, insert: string) => (text.search(NON_ASCII) === -1 && /\\u[0-9a-f]{4}/i.test(text) ? escapeNonAscii(insert) : insert);

/** Set a value (or remove it with `undefined`). Missing parents are created. `insert`: a new list item or name, at this position. */
export function setAt(text: string, path: JSONPath, value: unknown, insert?: number): string {
  const layout = formatting(text);
  const edits = modify(text, path, value, { formattingOptions: layout, ...(insert !== undefined && { isArrayInsertion: true, getInsertionIndex: () => insert }) });
  return applyEdits(text, edits.map((e) => ({ ...e, content: inStyleOf(text, layout ? e.content : inLine(text, e.content)) })));
}

/** A new entry for text on one line, with spaces after colons and commas only if the text has them. */
function inLine(text: string, entry: string): string {
  const tight = /":\S/.test(text) ? entry.replace(/^(,?"(?:[^"\\]|\\.)*":) /, '$1') : entry;
  return tight.startsWith(',') && /, \S/.test(text) ? `, ${tight.slice(1)}` : tight;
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

export const nodeAt = (text: string, path: JSONPath): Node | undefined => {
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
  return text.slice(0, key.offset) + inStyleOf(text, JSON.stringify(name)) + text.slice(key.offset + key.length);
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
  const copy = entry.type === 'property' ? text.slice(entry.offset, node.offset).replace(/^"(?:[^"\\]|\\.)*"/, () => inStyleOf(text, JSON.stringify(name))) + source : source;
  const end = entry.offset + entry.length;
  return `${text.slice(0, end)},${space}${copy}${text.slice(end)}`;
}

/** The entry at a place in the text; the document itself if there is none. */
export function pathAt(tree: Node, offset: number): JSONPath {
  const node = findNodeAtOffset(tree, offset);
  return node ? getNodePath(node) : [];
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
