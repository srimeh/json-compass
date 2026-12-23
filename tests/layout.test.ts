import { describe, expect, it } from 'vitest';
import { minify } from '@shared/json';
import { formatJson, keepsAll, sortKeys } from '@shared/layout';

const COMMENTED = `// top
{
  // about b
  "b": 1, // one
  "a": { "z": 1.50, "y": [2,1] }, /* two */
  /* about c */ "c": {}
  // end
}
`;

describe('format', () => {
  it('puts one entry on a line and keeps notation', () => {
    expect(formatJson('{"a":[1.50,"\\u00f1"],"b":{},"c":[]}')).toBe('{\n  "a": [\n    1.50,\n    "\\u00f1"\n  ],\n  "b": {},\n  "c": []\n}');
    expect(formatJson('{\r\n\t"a": {"b": 1}}\r\n')).toBe('{\r\n\t"a": {\r\n\t\t"b": 1\r\n\t}\r\n}\r\n');
    expect(formatJson('3')).toBe('3');
  });
  it('keeps comments where they were', () => {
    const once = formatJson(COMMENTED);
    expect(once).toBe('// top\n{\n  // about b\n  "b": 1, // one\n  "a": {\n    "z": 1.50,\n    "y": [\n      2,\n      1\n    ]\n  }, /* two */\n  /* about c */\n  "c": {}\n  // end\n}\n');
    expect(formatJson(once)).toBe(once);
    for (const t of ['[1 // x\n, 2]', '{"a": /* v */ 1}', '{"a": // v\n 1}', '{ // x\n}', '[/* a */]', '{"a" /* k */ : 1 /* e */}']) {
      expect(keepsAll(t, formatJson(t)), t).toBe(true);
      expect(formatJson(formatJson(t)), t).toBe(formatJson(t));
    }
  });
});

describe('sort', () => {
  it('sorts names at every level, but not lists', () => {
    expect(sortKeys('{"b":1, "a":[2,{"d":1,"c":1.0}],"item10":0,"item2":0}')).toBe('{"a":[2,{"c":1.0,"d":1}], "b":1,"item2":0,"item10":0}');
    expect(sortKeys('{\n\t"b": 1,\n\t"a": 2\n}\n')).toBe('{\n\t"a": 2,\n\t"b": 1\n}\n');
  });
  it('moves comments along with their entry', () => {
    expect(sortKeys('{\n  // about b\n  "b": 1, // one\n  "a": 2 // two\n}')).toBe('{\n  "a": 2, // two\n  // about b\n  "b": 1 // one\n}');
    expect(keepsAll(COMMENTED, sortKeys(COMMENTED))).toBe(true);
    for (const t of ['{"b": 1, // x\n"a": 2}', '{ // top\n  "b": 1,\n  "a": 2,\n}', '{"b": 1, /* a */ "a": 2, "0": 3 // z\n}', '{\n  "b": 1\n  , "a": 2\n}']) {
      const s = sortKeys(t);
      expect(keepsAll(t, s), s).toBe(true);
      expect(s, t).not.toBe(t);
    }
  });
  it('keeps the meaning of names that are defined twice', () => {
    expect(sortKeys('{"b":1,"a":1,"b":2}')).toBe('{"a":1,"b":1,"b":2}');
  });
});

it('formats, sorts and minifies large documents quickly', () => {
  const big = JSON.stringify(Array.from({ length: 40000 }, (_, i) => ({ name: `n${i}`, id: i, tags: ['a', 'b'] })));
  const t = performance.now();
  expect(minify(sortKeys(formatJson(big)))).toBe(JSON.stringify(Array.from({ length: 40000 }, (_, i) => ({ id: i, name: `n${i}`, tags: ['a', 'b'] }))));
  expect(performance.now() - t).toBeLessThan(5000);
});
