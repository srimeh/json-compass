import { entriesOf, type Node } from './json';

export interface Side {
  tree: Node;
  text: string;
}
export type Change = 'inside' | 'changed' | 'added' | 'removed';
/** One line of the result: a difference, or an object or list that has some inside. */
export interface DiffRow {
  change: Change;
  depth: number;
  /** Name or position on the left; null for the document itself. */
  key: string | number | null;
  /** Position on the right, if it is another one. */
  keyRight?: number;
  left?: Node;
  right?: Node;
  leftPath: (string | number)[];
  rightPath: (string | number)[];
}
export interface Diff {
  rows: DiffRow[];
  counts: Record<Exclude<Change, 'inside'>, number>;
  /** Lists whose items are in another order, when that is ignored. */
  reordered: number;
}

/** 1.50, 1.5 and 15e-1 are the same number; long numbers are not rounded. */
export function plainNumber(literal: string): string {
  const [, sign, whole, fraction = '', exponent = '0'] = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(literal) ?? [];
  if (whole === undefined) return literal;
  const digits = (whole + fraction).replace(/^0+/, '');
  const short = digits.replace(/0+$/, '');
  return short ? `${sign}${short}e${Number(exponent) - fraction.length + digits.length - short.length}` : '0';
}

/** Gives equal content the same number, so that whole branches are compared at once. */
function identify(ignoreOrder: boolean) {
  const known = new Map<string, number>();
  const ids = new Map<Node, number>();
  const visit = (node: Node, text: string): number => {
    let key: string;
    if (node.type === 'object') {
      // Of names that are defined twice, the last one counts.
      const last = new Map(entriesOf(node).map((e) => [e.key as string, visit(e.node, text)]));
      key = `{${[...last].map(([k, id]) => `${JSON.stringify(k)}:${id}`).sort().join()}`;
    } else if (node.type === 'array') {
      const items = entriesOf(node).map((e) => visit(e.node, text));
      key = `[${(ignoreOrder ? items.sort((a, b) => a - b) : items).join()}`;
    } else key = node.type === 'number' ? `#${plainNumber(text.slice(node.offset, node.offset + node.length))}` : JSON.stringify(node.value);
    let id = known.get(key);
    if (id === undefined) known.set(key, (id = known.size));
    ids.set(node, id);
    return id;
  };
  return { visit, id: (node: Node) => ids.get(node)! };
}

export function sameContent(a: Side, b: Side): boolean {
  const { visit } = identify(false);
  return visit(a.tree, a.text) === visit(b.tree, b.text);
}

type Pair = [left: number, right: number];
const NAMES = ['id', '_id', 'uuid', 'guid', 'key', 'code', 'sku', 'name', 'slug', 'title', 'path', 'url'];
const isContainer = (n: Node) => n.type === 'object' || n.type === 'array';

/** Pairs the items of two lists; -1 where the other list has none. */
function pairItems(a: Node[], b: Node[], id: (n: Node) => number, ignoreOrder: boolean): Pair[] {
  const pairs: Pair[] = [];
  const pair = (i: number, j: number) => void pairs.push([i, j]);

  /** What is left over is paired in turn if it is of the same type. */
  const pairRest = (left: number[], right: number[]) => {
    const kind = (n: Node) => (isContainer(n) ? n.type : 'value');
    const waiting = Map.groupBy(right, (j) => kind(b[j]));
    const used = new Set<number>();
    for (const i of left) {
      const j = waiting.get(kind(a[i]))?.shift();
      if (j !== undefined) used.add(j);
      pair(i, j ?? -1);
    }
    for (const j of right) if (!used.has(j)) pair(-1, j);
  };

  /** Items that carry the same id, name or similar are the same item, even if something in them changed. */
  const pairByName = (left: number[], right: number[]): [number[], number[]] => {
    const valuesOf = (items: Node[], name: string): Map<number, string> | undefined => {
      const values = items.map((n) => (n.type === 'object' ? entriesOf(n).findLast((e) => String(e.key).toLowerCase() === name)?.node : undefined));
      if (values.some((v) => !v || isContainer(v) || v.type === 'null')) return undefined;
      const texts = values.map((v) => JSON.stringify(v!.value));
      return new Set(texts).size === texts.length ? new Map(texts.map((t, i) => [i, t])) : undefined;
    };
    if (!a.length || !b.length) return [left, right];
    for (const name of NAMES) {
      const va = valuesOf(a, name);
      const vb = va && valuesOf(b, name);
      if (!va || !vb) continue;
      const at = new Map(right.map((j) => [vb.get(j)!, j]));
      const used = new Set<number>();
      for (const i of left) {
        const j = at.get(va.get(i)!) ?? -1;
        if (j >= 0) used.add(j);
        pair(i, j);
      }
      for (const j of right) if (!used.has(j)) pair(-1, j);
      return [[], []];
    }
    return [left, right];
  };

  /** Of objects without such a name, the ones with most in common belong together. */
  const pairAlike = (left: number[], right: number[]): [number[], number[]] => {
    if (left.length * right.length > 10_000) return [left, right];
    const parts = (n: Node) => new Set(n.type === 'object' ? entriesOf(n).map((e) => `${JSON.stringify(e.key)}:${id(e.node)}`) : []);
    const [pa, pb] = [left.map((i) => parts(a[i])), right.map((j) => parts(b[j]))];
    const scores = pa.flatMap((x, i) => pb.map((y, j) => ({ i, j, score: [...x].filter((p) => y.has(p)).length }))).filter((s) => s.score > 0);
    scores.sort((x, y) => y.score - x.score);
    const [ua, ub] = [new Set<number>(), new Set<number>()];
    for (const { i, j } of scores) {
      if (ua.has(i) || ub.has(j)) continue;
      ua.add(i);
      ub.add(j);
      pair(left[i], right[j]);
    }
    return [left.filter((_, i) => !ua.has(i)), right.filter((_, j) => !ub.has(j))];
  };

  if (ignoreOrder) {
    const places = Map.groupBy(b.keys(), (j) => id(b[j]));
    const used = new Set<number>();
    const left: number[] = [];
    a.forEach((n, i) => {
      const same = places.get(id(n));
      if (!same?.length) return void left.push(i);
      // Prefer the same position.
      const [j] = same.splice(Math.max(0, same.indexOf(i)), 1);
      used.add(j);
      pair(i, j);
    });
    const right = [...b.keys()].filter((j) => !used.has(j));
    pairRest(...pairAlike(...pairByName(left, right)));
  } else {
    let start = 0;
    while (start < a.length && start < b.length && id(a[start]) === id(b[start])) pair(start, start++);
    let [endA, endB] = [a.length, b.length];
    while (endA > start && endB > start && id(a[endA - 1]) === id(b[endB - 1])) pair(--endA, --endB);
    const [n, m] = [endA - start, endB - start];
    const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, k) => from + k);
    if (n * m > 4_000_000) pairRest(range(start, endA), range(start, endB));
    else {
      // The longest run of equal items stays; what lies between is compared in turn.
      const width = m + 1;
      const length = new Uint32Array((n + 1) * width);
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          length[i * width + j] = id(a[start + i]) === id(b[start + j]) ? length[(i + 1) * width + j + 1] + 1 : Math.max(length[(i + 1) * width + j], length[i * width + j + 1]);
        }
      }
      let [i, j, fromI, fromJ] = [0, 0, 0, 0];
      const gap = () => pairRest(range(start + fromI, start + i), range(start + fromJ, start + j));
      while (i < n && j < m) {
        if (id(a[start + i]) === id(b[start + j])) {
          gap();
          pair(start + i++, start + j++);
          [fromI, fromJ] = [i, j];
        } else if (length[(i + 1) * width + j] >= length[i * width + j + 1]) i++;
        else j++;
      }
      [i, j] = [n, m];
      gap();
    }
  }
  return pairs.sort((x, y) => (x[0] < 0 ? x[1] - 0.5 : x[0]) - (y[0] < 0 ? y[1] - 0.5 : y[0]));
}

/** What differs between two documents. The order of names never counts; that of lists only on request. */
export function compare(left: Side, right: Side, { ignoreOrder = true } = {}): Diff {
  const { visit, id } = identify(ignoreOrder);
  visit(left.tree, left.text);
  visit(right.tree, right.text);
  const rows: DiffRow[] = [];
  const counts = { changed: 0, added: 0, removed: 0 };
  let reordered = 0;

  const walk = (a: Node | undefined, b: Node | undefined, row: Pick<DiffRow, 'depth' | 'key' | 'keyRight' | 'leftPath' | 'rightPath'>) => {
    const same = a && b && id(a) === id(b);
    // Equal branches are still searched for lists in another order.
    if (same && (!ignoreOrder || !isContainer(a))) return;
    if (!a || !b || a.type !== b.type || !isContainer(a)) {
      const change = !a ? 'added' : !b ? 'removed' : 'changed';
      counts[change]++;
      rows.push({ ...row, change, left: a, right: b });
      return;
    }
    if (!same) rows.push({ ...row, change: 'inside', left: a, right: b });
    const child = (key: string | number, x: Node | undefined, y: Node | undefined, keyRight: string | number = key) =>
      walk(x, y, {
        depth: row.depth + 1,
        key,
        keyRight: typeof keyRight === 'number' && keyRight !== key ? keyRight : undefined,
        leftPath: x ? [...row.leftPath, key] : row.leftPath,
        rightPath: y ? [...row.rightPath, keyRight] : row.rightPath,
      });
    if (a.type === 'object') {
      const [x, y] = [a, b].map((n) => new Map(entriesOf(n).map((e) => [e.key, e.node])));
      for (const [k, n] of x) child(k, n, y.get(k));
      for (const [k, n] of y) if (!x.has(k)) child(k, undefined, n);
    } else {
      const [x, y] = [a.children ?? [], b.children ?? []];
      const pairs = pairItems(x, y, id, ignoreOrder);
      const order = pairs.filter(([i, j]) => i >= 0 && j >= 0);
      if (ignoreOrder && order.some(([, j], n) => n > 0 && j < order[n - 1][1])) reordered++;
      for (const [i, j] of pairs) child(i < 0 ? j : i, x[i], y[j], j < 0 ? i : j);
    }
  };
  walk(left.tree, right.tree, { depth: 0, key: null, leftPath: [], rightPath: [] });
  return { rows, counts, reordered };
}
