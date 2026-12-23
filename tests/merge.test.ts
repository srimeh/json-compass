import { describe, expect, it } from 'vitest';
import { compare } from '@shared/compare';
import { parseDoc } from '@shared/json';
import { mergeInto } from '@shared/merge';

const diff = (left: string, right: string, comments = false) => {
  const [a, b] = [left, right].map((text) => {
    const p = parseDoc(text, { comments });
    if (!p.ok) throw new Error(`${p.problems[0].message}\n${text}`);
    return { tree: p.tree, text };
  });
  return compare(a, b).rows;
};
const merge = (left: string, right: string, name: string | number, direction: 'left' | 'right', [lc, rc] = [false, false]) => {
  const row = diff(left, right, lc || rc).find((r) => r.key === name)!;
  const [l, r] = [{ text: left, comments: lc }, { text: right, comments: rc }];
  return direction === 'right' ? mergeInto(l, r, row, 'right') : mergeInto(r, l, row, 'left');
};

const LEFT = '{\n    "a": 1.50,\n    "list": [\n        {\n            "id": 1,\n            "tags": ["x", "y"]\n        }\n    ],\n    "z": "\u00f1"\n}\n';
const RIGHT = '{\n  "z": "n",\n  "a": 2,\n  "b": null\n}\n';

describe('merge', () => {
  it('copies values as they are written', () => {
    expect(merge(LEFT, RIGHT, 'a', 'right')).toBe(RIGHT.replace('2', '1.50'));
    expect(merge(LEFT, RIGHT, 'a', 'left')).toBe(LEFT.replace('1.50', '2'));
    expect(merge('{"a": "é"}', '{"a": "\\u00f1"}', 'a', 'right')).toBe('{"a": "\\u00e9"}');
  });
  it('adds what is missing next to the same neighbour, in the layout of the file', () => {
    expect(merge(LEFT, RIGHT, 'list', 'right')).toBe('{\n  "z": "n",\n  "a": 2,\n  "list": [\n    {\n      "id": 1,\n      "tags": ["x", "y"]\n    }\n  ],\n  "b": null\n}\n');
    expect(merge(LEFT, '{"b":1}', 'list', 'right')).toBe('{"b":1,"list":[{"id":1,"tags":["x","y"]}]}');
    expect(merge('{"a": 1, "b": 2}', '{\n\t"b": 2\n}', 'a', 'right')).toBe('{\n\t"a": 1,\n\t"b": 2\n}');
    expect(merge('{"a": {"b": 1}}', '{"a": {}}', 'b', 'right')).toBe('{"a": {"b": 1}}');
  });
  it('removes what the other side lacks', () => {
    expect(merge(LEFT, RIGHT, 'b', 'right')).toBe('{\n  "z": "n",\n  "a": 2\n}\n');
    expect(merge('[1, 2, 3]', '[1, 3]', 1, 'left')).toBe('[1, 3]');
  });
  it('merges list items that moved', () => {
    const [a, b] = ['[{"id": 1, "v": 1}, {"id": 2, "v": 2}]', '[{"id": 2, "v": 9}, {"id": 1, "v": 1}]'];
    expect(merge(a, b, 'v', 'right')).toBe(b.replace('9', '2'));
    expect(merge(a, '[{"id": 2, "v": 2}]', 0, 'right')).toBe('[{"id":1,"v":1},{"id": 2, "v": 2}]');
  });
  it('leaves comments behind where they are not allowed', () => {
    const left = '{\n  // c\n  "a": [ // x\n    1,\n  ],\n}';
    expect(merge(left, '{\n  "b": 1\n}', 'a', 'right', [true, false])).toBe('{\n  "a": [\n    1\n  ],\n  "b": 1\n}');
    expect(merge(left, '{\n  "b": 1,\n}', 'a', 'right', [true, true])).toContain('[ // x\n    1,\n  ]');
  });
  it('refuses what it cannot do', () => {
    expect(merge('{"a": 1}', '{"a": 2, "a": 3}', 'a', 'right')).toBeUndefined();
    expect(mergeInto({ text: '1', comments: false }, { text: '2', comments: false }, diff('1', '2')[0], 'right')).toBeUndefined();
  });
  it('ends in equal files, copying one difference after the other', () => {
    const pairs = [[LEFT, RIGHT], [RIGHT, LEFT], ['{"a":[1,2,{"x":[]}],"b":{"c":{"d":1}}}', '{\n  "b": {},\n  "a": [2, {"x": [3]}, 4],\n  "e": ""\n}'], ['[[1],[2]]', '[]']];
    for (const [left, start] of pairs) {
      let right = start;
      for (let n = 0; n < 50; n++) {
        const row = diff(left, right).find((r) => r.change !== 'inside');
        if (!row) break;
        const next = mergeInto({ text: left, comments: false }, { text: right, comments: false }, row, 'right');
        expect(next, `${JSON.stringify(row.key)} in\n${right}`).toBeDefined();
        right = next!;
      }
      expect(diff(left, right)).toEqual([]);
    }
  });
});
