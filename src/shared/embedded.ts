import { inStyleOf, nodeAt, parseDoc, type JSONPath } from './json';
import { textChange } from './messages';

/** Text that holds an object or a list as JSON, or was clearly meant to. */
export function holdsJson(value: string): boolean {
  if (!/^\s*[[{]/.test(value) || !/[\]}]\s*$/.test(value)) return false;
  const parsed = parseDoc(value);
  return parsed.ok || /^\s*[[{][\s\S]*"\s*:/.test(value);
}

/** Where a character of a text value is in its JSON literal, quotes and escapes included. */
export function offsetInLiteral(literal: string, index: number): number {
  let at = 1;
  for (let n = 0; n < index; n++) at += literal[at] !== '\\' ? 1 : literal[at + 1] === 'u' ? 6 : 2;
  return at;
}

/** Change the JSON inside a text value. Only the characters that differ are written, escaped as needed. */
export function editInside(text: string, path: JSONPath, change: (inner: string) => string): string {
  const node = nodeAt(text, path);
  if (node?.type !== 'string') return text;
  const before = node.value as string;
  const { start, end, insert } = textChange(before, change(before));
  if (start === end && !insert) return text;
  const literal = text.slice(node.offset, node.offset + node.length);
  const [from, to] = [start, end].map((i) => node.offset + offsetInLiteral(literal, i));
  return text.slice(0, from) + inStyleOf(text, JSON.stringify(insert).slice(1, -1)) + text.slice(to);
}
