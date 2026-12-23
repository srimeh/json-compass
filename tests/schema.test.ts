import { expect, it } from 'vitest';
import { parseDoc, pathAt } from '@shared/json';
import { schemaIssues } from '@shared/validate';

it('finds the entry a schema problem is about', () => {
  const text = '{"a": [1, {"b": "x"}], "c": {}}';
  const p = parseDoc(text);
  if (!p.ok) throw new Error();
  const at = (s: string) => pathAt(p.tree, text.indexOf(s));
  expect([at('"a"'), at('[1'), at('1,'), at('{"b"'), at('"b"'), at('"x"'), at('"c"'), at('{}')]).toEqual([['a'], ['a'], ['a', 0], ['a', 1], ['a', 1, 'b'], ['a', 1, 'b'], ['c'], ['c']]);
  expect(pathAt(p.tree, 0)).toEqual([]);
  expect(schemaIssues(p.tree, [{ message: 'm', severity: 'warning', offset: text.indexOf('"b"'), length: 3 }])).toEqual([{ message: 'm', severity: 'warning', path: ['a', 1, 'b'], schema: true }]);
});
