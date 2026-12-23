import { describe, expect, it } from 'vitest';
import { editInside, holdsJson, offsetInLiteral } from '@shared/embedded';
import { setAt } from '@shared/json';

describe('JSON inside text', () => {
  it('recognises it', () => {
    for (const t of ['{"a":1}', ' [1, 2]\n', '{}', '{"a": 1,}', '{"a": True}']) expect(holdsJson(t), t).toBe(true);
    for (const t of ['', '1', 'true', '"x"', '[Note]', '{name}', '{0} of {1}', 'x {"a":1}', '[a](b)']) expect(holdsJson(t), t).toBe(false);
  });
  it('finds characters behind escapes', () => {
    const literal = String.raw`"{\"\u00f1\/\n\\\":1}"`;
    const value = JSON.parse(literal) as string;
    for (let i = 0; i < value.length; i++) expect(JSON.parse(`"${literal.slice(offsetInLiteral(literal, i), offsetInLiteral(literal, i + 1))}"`)).toBe(value[i]);
    expect(offsetInLiteral(literal, value.length)).toBe(literal.length - 1);
  });
  it('changes only what differs, whatever the escapes', () => {
    const text = String.raw`{"x": "{\"url\":\"a\/b\",\"n\":\"\u00f1\",\"on\":true}", "y": 1.0}`;
    expect(editInside(text, ['x'], (t) => setAt(t, ['on'], false))).toBe(text.replace('true', 'false'));
    expect(editInside(text, ['x'], (t) => setAt(t, ['new'], 'é "q"\n'))).toBe(text.replace('true}', String.raw`true,\"new\":\"\u00e9 \\\"q\\\"\\n\"}`));
    expect(editInside(text, ['x'], (t) => t)).toBe(text);
    expect(editInside(text, ['y'], () => 'no')).toBe(text);
  });
  it('works several levels deep', () => {
    const level = (v: unknown) => JSON.stringify(v);
    const text = level({ a: level({ b: level({ c: 'é\\"' }) }) });
    const next = editInside(text, ['a'], (t) => editInside(t, ['b'], (u) => setAt(u, ['c'], 'x"y')));
    expect(next).toBe(level({ a: level({ b: level({ c: 'x"y' }) }) }));
  });
  it('keeps text on one line', () => {
    expect(setAt('{"a":1}', ['b'], { c: [1] })).toBe('{"a":1,"b":{"c":[1]}}');
    expect(setAt('{"a": 1, "b": 2}', ['c'], 3)).toBe('{"a": 1, "b": 2, "c": 3}');
    expect(setAt('{}', ['b'], 1)).toMatch(/^\{"b": ?1\}$/);
    expect(setAt('{"a":1,"b":2}', ['a'], undefined)).toBe('{"b":2}');
  });
});
