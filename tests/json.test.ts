import { describe, expect, it } from 'vitest';
import { duplicateEntry, getAt, minify, moveEntry, parseDoc, renameKey, setAt, setNumber } from '@shared/json';
import { validate } from '@shared/validate';

const first = (text: string) => {
  const p = parseDoc(text);
  if (p.ok) throw new Error('valid');
  return p.problems[0];
};

describe('syntax errors', () => {
  it.each([
    ['{\n  "a": 1\n  "b": 2\n}', 2, 'A comma is missing after this'],
    ['{\n  "a": 1,\n}', 2, 'Remove this comma'],
    ['[1,\n2,\n]', 2, 'Remove this comma'],
    ['{\n  "a" 1\n}', 2, 'A colon (:) is missing'],
    ['{\n  "a": True\n}', 2, 'Write true in lower case'],
    ['{\n  "a": undefined\n}', 2, 'use null'],
    ["{\n  'a': 1\n}", 2, 'straight double quotes'],
    ['{\n  a: 1\n}', 2, 'needs double quotes'],
    ['{\n  "a": "x\n}', 2, 'closing double quote'],
    ['{\n  "a": {\n    "b": 1\n}', 4, 'missing for the { in line 1'],
    ['[1, 2', 1, 'missing for the [ in line 1'],
    ['{\n  "a": \n}', 3, 'A value is expected'],
    ['{"a": 1}\nx', 2, 'extra'],
    ['{\n  // note\n  "a": 1\n}', 2, 'Comments are not allowed'],
    ['{"a": "\\x"}', 1, 'after a backslash'],
    ['', 1, 'empty'],
  ])('%j', (text, line, message) => {
    const p = first(text);
    expect(p.message).toContain(message);
    expect(p.line).toBe(line);
  });

  it('leaves out errors that only follow from another one', () => {
    const p = parseDoc('{\n  "a": True,\n  "b": \'x\'\n}');
    expect(p.ok ? [] : p.problems.map((x) => x.line)).toEqual([2, 3]);
  });

  it('allows comments and trailing commas where VS Code does', () => {
    expect(parseDoc('{\n // x\n "a": 1,\n}', { comments: true }).ok).toBe(true);
    expect(minify('{\n // x\n "a": [1, 2,],\n}')).toBe('{"a":[1,2]}');
  });
});

describe('any JSON', () => {
  const issues = (text: string) => {
    const p = parseDoc(text);
    if (!p.ok) throw new Error(p.problems[0].message);
    return validate(p.tree);
  };
  it('accepts any structure', () => {
    for (const text of ['[]', '3', '"x"', 'null', '{"dependencies": {"a": "1"}}']) expect(issues(text)).toEqual([]);
  });
  it('reports what is wrong in any document', () => {
    const text = '{"a": 1, "a": 2, " b": 12345678901234567890, "": 0}';
    const found = issues(text);
    expect(found.map((i) => i.severity)).toEqual(['error', 'warning', 'warning', 'warning']);
    expect(found[0].span!.offset).toBe(9);
  });
});

describe('structure edits', () => {
  it('changes only the edited value, keeping \\u escapes and tabs', () => {
    const text = '{\n\t"b": 1.10,\n\t"2": "Espa\\u00f1a",\n\t"1": {\n\t\t"x": true\n\t}\n}\n';
    expect(setAt(text, ['1', 'x'], false)).toBe(text.replace('true', 'false'));
    const added = setAt(text, ['1', 'y'], 'Área');
    expect(added).toBe(text.replace('true\n', 'true,\n\t\t"y": "\\u00c1rea"\n'));
    expect(setAt(added, ['1', 'y'], undefined)).toBe(text);
    expect(minify(text)).toBe('{"b":1.10,"2":"Espa\\u00f1a","1":{"x":true}}');
  });
  it('edits files with comments and trailing commas', () => {
    const text = '{\n  // one\n  "a": 1, // two\n  "b": [1, 2,],\n}\n';
    const ok = (t: string) => {
      const p = parseDoc(t, { comments: true });
      if (!p.ok) throw new Error(`${p.problems[0].message}\n${t}`);
      return p.value;
    };
    expect(ok(setAt(text, ['a'], 5))).toEqual({ a: 5, b: [1, 2] });
    expect(ok(setAt(text, ['c'], 3))).toEqual({ a: 1, b: [1, 2], c: 3 });
    expect(ok(setAt(text, ['b', 2], 3))).toEqual({ a: 1, b: [1, 2, 3] });
    expect(ok(setAt(text, ['b'], undefined))).toEqual({ a: 1 });
    expect(ok(setAt(text, ['a'], undefined))).toEqual({ b: [1, 2] });
    expect(ok(setAt(text, ['b', 1], undefined))).toEqual({ a: 1, b: [1] });
    expect(ok(duplicateEntry(text, ['b'], 'c'))).toEqual({ a: 1, b: [1, 2], c: [1, 2] });
    expect(ok(moveEntry(text, ['a'], 1))).toEqual({ a: 1, b: [1, 2] });
    expect(getAt(ok(renameKey(text, ['a'], 'z')), ['z'])).toBe(1);
  });
  it('renames in place, unless the name is taken', () => {
    expect(renameKey('{"a": 1, "b": {"c": 2}}', ['b', 'c'], 'd "x"')).toBe('{"a": 1, "b": {"d \\"x\\"": 2}}');
    expect(renameKey('{"a": 1, "b": 2}', ['a'], 'b')).toBe('{"a": 1, "b": 2}');
    expect(renameKey('[1]', [0], 'b')).toBe('[1]');
  });
  it('moves entries', () => {
    expect(moveEntry('{\n  "a": 1,\n  "b": [2]\n}', ['a'], 1)).toBe('{\n  "b": [2],\n  "a": 1\n}');
    expect(moveEntry('[1, 22, 3]', [2], -1)).toBe('[1, 3, 22]');
    expect(moveEntry('[1, 2]', [0], -1)).toBe('[1, 2]');
  });
  it('duplicates entries with their layout', () => {
    expect(duplicateEntry('{\n\t"a": 1.50,\n\t"b": 2\n}', ['a'], 'a2')).toBe('{\n\t"a": 1.50,\n\t"a2": 1.50,\n\t"b": 2\n}');
    expect(duplicateEntry('{\n\t"a": 1,\n\t"b": 2\n}', ['b'], 'b2')).toBe('{\n\t"a": 1,\n\t"b": 2,\n\t"b2": 2\n}');
    expect(duplicateEntry('[1,2]', [0], '')).toBe('[1,1,2]');
  });
  it('keeps numbers as typed', () => {
    expect(setNumber('{"a": 1}', ['a'], '1.50')).toBe('{"a": 1.50}');
    expect(setNumber('{"a": 1}', ['a'], '01')).toBe('{"a": 1}');
  });
});
