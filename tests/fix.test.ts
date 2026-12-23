import { describe, expect, it } from 'vitest';
import { applyFix, fixAll, parseDoc } from '@shared/json';

const first = (text: string) => {
  const p = parseDoc(text);
  if (p.ok) throw new Error('valid');
  return p.problems[0];
};

describe('fixes', () => {
  it.each([
    ['{\n  "a": 1\n  "b": 2\n}', '{\n  "a": 1,\n  "b": 2\n}'],
    ['[1 2]', '[1, 2]'],
    ['{"a": 1,}', '{"a": 1}'],
    ['[1,,2]', '[1,2]'],
    ['[,1]', '[1]'],
    ['{"a": True}', '{"a": true}'],
    ['{"a": None}', '{"a": null}'],
    ['{"a": NaN}', '{"a": null}'],
    ["{'a b': 1}", '{"a b": 1}'],
    [`{"a": 'it\\'s "big", x: y'}`, `{"a": "it's \\"big\\", x: y"}`],
    ['{“a”: ‘b c’}', '{"a": "b c"}'],
    ['{a: 1, b-c: d}', '{"a": 1, "b-c": "d"}'],
    ['{"a" 1}', '{"a": 1}'],
    ['{"a" = 1}', '{"a" : 1}'],
    ['{"a": 1; "b": 2;}', '{"a": 1, "b": 2}'],
    ['{"a": 1};', '{"a": 1}'],
    ['[007, +5, .5, 1.]', '[7, 5, 0.5, 1]'],
    ['[-012.50]', '[-12.50]'],
    ['{\n  "a": [\n    1', '{\n  "a": [\n    1\n  ]\n}'],
    ['{"a": [1, 2}', '{"a": [1, 2]}'],
    ['[1, 2}', '[1, 2]'],
    ['{"a": 1]', '{"a": 1}'],
    ['{\n  "a": "x,\n  "b": 1\n}', '{\n  "a": "x",\n  "b": 1\n}'],
    ['["a\tb"]', '["a\\tb"]'],
    ["{'name': 'Ann', 'on': True, 'tags': ['x', 'y',],}", '{"name": "Ann", "on": true, "tags": ["x", "y"]}'],
  ])('%j', (text, want) => {
    const { text: got, left } = fixAll(text);
    expect(left).toEqual([]);
    expect(got).toBe(want);
    expect(() => JSON.parse(got)).not.toThrow();
  });

  it.each(['{"a": hello big world}', '{"a": }', '{"a": "C:\\x"}', '{"a": f(1)}', "{'it's': 1}", '{"a": 1} {"b": 2}', '{"a": , "b": 1}', '{"a": 1 2}', '{"a": /x/}'])('offers none where it is not clear: %s', (text) => {
    expect(first(text).fix).toBeUndefined();
    expect(fixAll(text)).toMatchObject({ text, fixed: 0 });
  });

  it('leaves comments to the user', () => {
    const text = '{\n  // note\n  "a": 1,\n}';
    expect(applyFix(text, first(text).fix!)).toBe('{\n  \n  "a": 1,\n}');
    const { text: got, left } = fixAll(text);
    expect(got).toBe('{\n  // note\n  "a": 1\n}');
    expect(left.map((p) => p.message)).toEqual(['Comments are not allowed in JSON']);
    expect(fixAll('{\n  "a": 1 // one\n  "b": 2\n}', { comments: true }).text).toBe('{\n  "a": 1, // one\n  "b": 2\n}');
  });

  it('reports text in wrong quotes once', () => {
    const p = parseDoc(`{"a": 'one, two: three', "b": 1}`);
    expect(p.ok ? 0 : p.problems.length).toBe(1);
  });

  it('never makes things worse', () => {
    // Remove or double one character anywhere: the result must be valid, or say what is left.
    const good = '{"a": [1, {"b": "x y", "c": null}], "d": true, "e": -1.5e3}';
    for (let i = 0; i < good.length; i++) {
      for (const text of [good.slice(0, i) + good.slice(i + 1), good.slice(0, i) + good[i] + good.slice(i)]) {
        const r = fixAll(text);
        expect(r.fixed).toBeLessThan(6);
        if (!r.left.length) expect(() => JSON.parse(r.text)).not.toThrow();
      }
    }
  });
});
