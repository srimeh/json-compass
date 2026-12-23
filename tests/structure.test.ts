import { describe, expect, it } from 'vitest';
import { parseDoc, valueText } from '@shared/json';
import { convert, freeName, idOf, listRows, openUntil, pathText, statsOf } from '../src/webview/structure/rows';

const tree = (v: unknown) => {
  const p = parseDoc(typeof v === 'string' ? v : JSON.stringify(v));
  if (!p.ok) throw new Error();
  return p.tree;
};

describe('structure', () => {
  const doc = tree({ a: { b: [1, { c: 'Find me' }] }, d: null });
  it('lists what is open', () => {
    expect(listRows(doc, '', new Set()).rows.map((r) => r.key)).toEqual([null]);
    expect(listRows(doc, '', new Set([idOf([]), idOf(['a'])])).rows.map((r) => r.key)).toEqual([null, 'a', 'b', 'd']);
  });
  it('shows matches with their parents', () => {
    const { rows, matches } = listRows(doc, '', new Set(), 'find');
    expect(rows.map((r) => r.key)).toEqual([null, 'a', 'b', 1, 'c']);
    expect(matches).toBe(1);
    expect(listRows(doc, '', new Set(), 'nothing').rows).toEqual([]);
  });
  it('shows and finds numbers as they are written', () => {
    const text = '[4.50, 12345678901234567890]';
    expect(listRows(tree(text), text, new Set(), '567890').matches).toBe(1);
    expect(valueText(tree(text).children![0], text)).toBe('4.50');
  });
  it('opens levels up to a limit', () => {
    expect(openUntil(doc, 1)).toEqual(new Set([idOf([])]));
    expect(listRows(doc, '', openUntil(doc, Infinity)).rows).toHaveLength(7);
  });
  it('marks names that are defined twice, and what is inside them', () => {
    const { rows } = listRows(tree('{"a": 1, "b": 2, "a": {"c": 3}}'), '', openUntil(tree('{"a": 1, "b": 2, "a": {"c": 3}}'), Infinity));
    expect(rows.filter((r) => r.twice).map((r) => r.key)).toEqual(['a', 'a', 'c']);
  });
  it('counts, names and converts', () => {
    expect(statsOf(doc)).toEqual({ values: 3, levels: 4 });
    expect(pathText(['a', 0, 'b c'])).toBe('$.a[0]["b c"]');
    expect(freeName(['x', 'x2'], 'x')).toBe('x3');
    expect(convert({ a: 1 }, 'string')).toBe('{"a":1}');
    expect(convert('{"a":1}', 'object')).toEqual({ a: 1 });
    expect(convert('false', 'boolean')).toBe(false);
    expect(convert('12', 'number')).toBe(12);
    expect(convert('x', 'array')).toEqual(['x']);
  });
  it('is quick for large documents', () => {
    const big = tree(Array.from({ length: 20000 }, (_, i) => ({ id: i, name: `n${i}`, on: true })));
    const t = performance.now();
    expect(listRows(big, '', openUntil(big, Infinity)).rows).toHaveLength(80001);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
