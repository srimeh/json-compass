import type { JSONPath, Node } from '@shared/json';

export type Kind = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';

/** One line of the tree. */
export interface Row {
  id: string;
  path: JSONPath;
  /** Name in an object, position in a list; null for the document itself. */
  key: string | number | null;
  kind: Kind;
  node: Node;
  depth: number;
  /** Number of entries, for objects and lists. */
  size: number;
  open: boolean;
  /** The same name comes earlier or later in the object. A path can't tell them apart, so it is edited as text. */
  twice: boolean;
  first: boolean;
  last: boolean;
}

export const idOf = (path: JSONPath) => JSON.stringify(path);
export const kindOf = (node: Node) => node.type as Kind;

export function entriesOf(node: Node): { key: string | number; node: Node }[] {
  if (node.type === 'array') return (node.children ?? []).map((n, i) => ({ key: i, node: n }));
  if (node.type === 'object') return (node.children ?? []).flatMap((p) => (p.children![1] ? [{ key: p.children![0].value as string, node: p.children![1] }] : []));
  return [];
}

/** A number as it is written: reading it could round it. */
export const valueText = (node: Node, source: string) => (node.type === 'number' ? source.slice(node.offset, node.offset + node.length) : String(node.value));

const matches = (key: string | number | null, node: Node, needle: string, source: string) =>
  (typeof key === 'string' && key.toLowerCase().includes(needle)) || (!node.children && valueText(node, source).toLowerCase().includes(needle));

/** The visible lines. With a search only matches and their parents are shown, whatever is open. */
export function listRows(tree: Node, source: string, open: ReadonlySet<string>, needle = ''): { rows: Row[]; matches: number } {
  let count = 0;
  const visit = (node: Node, path: JSONPath, key: Row['key'], place: Pick<Row, 'twice' | 'first' | 'last'>, out: Row[]): boolean => {
    const id = idOf(path);
    const entries = entriesOf(node);
    const row: Row = { id, path, key, kind: kindOf(node), node, depth: path.length, size: entries.length, open: !needle && open.has(id), ...place };
    const at = out.length;
    out.push(row);
    let found = !!needle && matches(key, node, needle, source);
    if (found) count++;
    if (needle || row.open) {
      const seen = new Map<string | number, number>();
      if (node.type === 'object') for (const e of entries) seen.set(e.key, (seen.get(e.key) ?? 0) + 1);
      entries.forEach((e, i) => {
        const twice = place.twice || (seen.get(e.key) ?? 0) > 1;
        if (visit(e.node, [...path, e.key], e.key, { twice, first: i === 0, last: i === entries.length - 1 }, out) && needle) {
          row.open = true;
          found = true;
        }
      });
    }
    if (needle && !found) out.length = at;
    return found;
  };
  const rows: Row[] = [];
  visit(tree, [], null, { twice: false, first: true, last: true }, rows);
  return { rows, matches: count };
}

/** Ids of all objects and lists, level by level, until about `limit` lines would be visible. */
export function openUntil(tree: Node, limit: number): Set<string> {
  const open = new Set<string>();
  let level: { node: Node; path: JSONPath }[] = [{ node: tree, path: [] }];
  let lines = 1;
  while (level.length) {
    const next = level.flatMap(({ node, path }) => entriesOf(node).map((e) => ({ node: e.node, path: [...path, e.key] })));
    if (open.size && lines + next.length > limit) break;
    for (const { node, path } of level) if (node.children?.length) open.add(idOf(path));
    lines += next.length;
    level = next.filter((e) => e.node.children?.length);
  }
  return open;
}

export function statsOf(tree: Node): { values: number; levels: number } {
  let values = 0;
  let levels = 0;
  const visit = (node: Node, depth: number) => {
    levels = Math.max(levels, depth);
    if (!node.children) values++;
    for (const e of entriesOf(node)) visit(e.node, depth + 1);
  };
  visit(tree, 0);
  return { values, levels };
}

/** $.name["other name"][0] */
export const pathText = (path: JSONPath) => path.reduce<string>((out, k) => out + (typeof k === 'number' ? `[${k}]` : /^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`), '$');

/** A free name like "copy2" next to the existing ones. */
export function freeName(taken: string[], wanted: string): string {
  let name = wanted;
  for (let i = 2; taken.includes(name); i++) name = `${wanted}${i}`;
  return name;
}

/** Change the type of a value and keep what can be kept. Objects and lists become their JSON text, and back. */
export function convert(value: unknown, to: Kind): unknown {
  const text = typeof value === 'string' ? value : value === null ? '' : JSON.stringify(value);
  switch (to) {
    case 'string':
      return text;
    case 'number':
      return typeof value === 'boolean' ? Number(value) : text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : 0;
    case 'boolean':
      return /^(true|1|yes|on)$/i.test(text.trim());
    case 'null':
      return null;
    default: {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        /* not JSON text */
      }
      if (to === 'array') return Array.isArray(parsed) ? parsed : value === null || value === '' ? [] : [value];
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : Array.isArray(value) ? Object.fromEntries(value.map((v, i) => [String(i), v])) : {};
    }
  }
}
