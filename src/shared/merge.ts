import { sameContent, type DiffRow } from './compare';
import { entriesOf, inStyleOf, layoutOf, minify, nodeAt, parseDoc, setAt, type JSONPath, type Node } from './json';
import { formatJson } from './layout';

export interface MergeSide {
  text: string;
  comments: boolean;
}

/** The text of a value, laid out for the place it goes to. */
function fit(raw: string, from: MergeSide, to: MergeSide, indent: string): string {
  if (!to.text.trim().includes('\n')) return minify(raw);
  const target = layoutOf(to.text);
  // Comments and trailing commas may not be allowed over there.
  if (!to.comments && !parseDoc(raw).ok) return formatJson(minify(raw), target).replaceAll(target.eol, target.eol + indent);
  const source = layoutOf(from.text).indent;
  const lines = raw.split(/\r?\n/);
  const base = lines.length > 1 ? /^[ \t]*/.exec(lines.at(-1)!)![0] : '';
  return lines
    .map((line, i) => {
      if (!i || !line.trim()) return line;
      const own = /^[ \t]*/.exec(line)![0];
      let rest = own.startsWith(base) ? own.slice(base.length) : own;
      let depth = '';
      while (rest.startsWith(source)) {
        rest = rest.slice(source.length);
        depth += target.indent;
      }
      return indent + depth + rest + line.slice(own.length);
    })
    .join(target.eol);
}

/**
 * Make one side equal to the other in one place: copy the value, or remove what the other side doesn't have.
 * Returns the new text, or nothing if that can't be done safely.
 */
export function mergeInto(from: MergeSide, to: MergeSide, row: DiffRow, direction: 'right' | 'left'): string | undefined {
  const [source, target, sourcePath, targetPath] = direction === 'right' ? [row.left, row.right, row.leftPath, row.rightPath] : [row.right, row.left, row.rightPath, row.leftPath];
  if (row.key === null) return undefined;
  const tree = (text: string) => {
    const parsed = parseDoc(text, { comments: to.comments });
    return parsed.ok ? parsed.tree : undefined;
  };
  if (!source) {
    const text = setAt(to.text, targetPath, undefined);
    const before = nodeAt(to.text, targetPath.slice(0, -1));
    const after = tree(text) && nodeAt(text, targetPath.slice(0, -1));
    return before && after && entriesOf(after).length === entriesOf(before).length - 1 ? text : undefined;
  }

  let { text } = to;
  let path: JSONPath = targetPath;
  if (!target) {
    // The place is named by the parent on the target side.
    const parent = nodeAt(text, targetPath);
    if (!parent) return undefined;
    const key = sourcePath.at(-1)!;
    const at = typeof key === 'number' ? Math.min(key, entriesOf(parent).length) : placeFor(source, parent);
    path = [...targetPath, typeof key === 'number' ? at : key];
    text = setAt(text, path, 0, at);
  }
  const node = nodeAt(text, path);
  if (!node) return undefined;
  const start = (node.parent?.type === 'property' ? node.parent : node).offset;
  const indent = /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', start - 1) + 1, start))![0];
  const raw = from.text.slice(source.offset, source.offset + source.length);
  const result = text.slice(0, node.offset) + inStyleOf(to.text, fit(raw, from, to, indent)) + text.slice(node.offset + node.length);

  // A name that is defined twice, for example, would leave the old value in force.
  const done = tree(result) && lastAt(tree(result)!, path);
  return done && sameContent({ tree: source, text: from.text }, { tree: done, text: result }) ? result : undefined;
}

/** After the same neighbour as on the other side, or else at the end. */
function placeFor(source: Node, parent: Node): number {
  const property = source.parent!;
  const siblings = property.parent!.children!;
  const names = entriesOf(parent).map((e) => e.key);
  for (let i = siblings.indexOf(property) - 1; i >= 0; i--) {
    const at = names.indexOf(siblings[i].children![0].value as string);
    if (at >= 0) return at + 1;
  }
  return siblings.indexOf(property) === 0 ? 0 : names.length;
}

function lastAt(tree: Node, path: JSONPath): Node | undefined {
  let node: Node | undefined = tree;
  for (const key of path) node = node && entriesOf(node).findLast((e) => e.key === key)?.node;
  return node;
}
