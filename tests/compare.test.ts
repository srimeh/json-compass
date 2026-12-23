import { describe, expect, it } from 'vitest';
import { compare, plainNumber } from '@shared/compare';
import { parseDoc } from '@shared/json';

const side = (v: unknown) => {
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  const p = parseDoc(text);
  if (!p.ok) throw new Error(p.problems[0].message);
  return { tree: p.tree, text };
};
const diff = (a: unknown, b: unknown, ignoreOrder = true) => {
  const d = compare(side(a), side(b), { ignoreOrder });
  const show = (n?: { value?: unknown; type: string }) => (n ? (n.value ?? n.type) : undefined);
  return { ...d, list: d.rows.filter((r) => r.change !== 'inside').map((r) => [r.change, (r.left ? r.leftPath : r.rightPath).join('.'), show(r.left), show(r.right)]) };
};

describe('compare', () => {
  it('ignores formatting, order of names and notation of numbers', () => {
    expect(diff('{"a": 1.50, "b": [1, 2]}', '{\n "b": [1,2],\n "a": 15e-1 }')).toMatchObject({ rows: [], reordered: 0 });
    expect(diff('12345678901234567890', '12345678901234567891').list).toHaveLength(1);
    expect(['0.0', '-0', '100', '1e2', '1.0E+2', '0.010'].map(plainNumber)).toEqual(['0', '0', '1e2', '1e2', '1e2', '1e-2']);
  });
  it('finds what changed, was added and removed', () => {
    const d = diff({ a: { x: 1, y: 2 }, old: null, t: '1' }, { t: 1, a: { x: 1, y: 3 }, new: [1] });
    expect(d.list).toEqual([['changed', 'a.y', 2, 3], ['removed', 'old', 'null', undefined], ['changed', 't', '1', 1], ['added', 'new', undefined, 'array']]);
    expect(d.counts).toEqual({ changed: 2, added: 1, removed: 1 });
    expect(d.rows.map((r) => r.key)).toEqual([null, 'a', 'y', 'old', 't', 'new']);
  });
  it('recognises items of a list by their id', () => {
    const d = diff([{ id: 1, n: 'a' }, { id: 2, n: 'b' }, { id: 3, n: 'c' }], [{ id: 3, n: 'c' }, { id: 2, n: 'B' }, { id: 4, n: 'a' }]);
    expect(d.list).toEqual([['removed', '0', 'object', undefined], ['changed', '1.n', 'b', 'B'], ['added', '2', undefined, 'object']]);
    expect(d.reordered).toBe(1);
  });
  it('recognises alike items without an id', () => {
    const d = diff([{ a: 1, b: 1 }, { a: 2, b: 2 }, { a: 3, b: 3 }], [{ a: 3, b: 4 }, { a: 1, b: 1 }]);
    expect(d.list).toEqual([['removed', '1', 'object', undefined], ['changed', '2.b', 3, 4]]);
  });
  it('can look at the order of lists', () => {
    expect(diff([1, 2, 3], [3, 1, 2])).toMatchObject({ list: [], reordered: 1 });
    expect(diff({ x: [[1, 2]] }, { x: [[2, 1]] })).toMatchObject({ list: [], reordered: 1 });
    expect(diff([1, 2, 3], [0, 1, 2, 3], false).list).toEqual([['added', '0', undefined, 0]]);
    expect(diff([1, 2, 3], [1, 3], false).list).toEqual([['removed', '1', 2, undefined]]);
    expect(diff([1, 2, 3], [1, 9, 3], false).list).toEqual([['changed', '1', 2, 9]]);
    expect(diff([1, 2], [2, 1], false).list.length).toBe(2);
  });
  it('compares duplicates one to one', () => {
    expect(diff(['a', 'a', 'b'], ['a', 'b', 'b']).list).toEqual([['changed', '1', 'a', 'b']]);
  });
  it('is quick for large documents', () => {
    const make = (n: number) => Array.from({ length: 30000 }, (_, i) => ({ id: i, name: `n${i}`, on: i !== n }));
    const [a, b] = [side(make(5)), side(make(7).reverse())];
    for (const ignoreOrder of [true, false]) {
      const t = performance.now();
      const d = compare(a, b, { ignoreOrder });
      if (ignoreOrder) expect(d.counts).toEqual({ changed: 2, added: 0, removed: 0 });
      expect(performance.now() - t).toBeLessThan(4000);
    }
  });
});
