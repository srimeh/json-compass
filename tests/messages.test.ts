import { describe, expect, it } from 'vitest';
import { getAt, parseDoc, setAt, spanOf } from '@shared/json';
import { textChange } from '@shared/messages';

const apply = (text: string, c: ReturnType<typeof textChange>) => text.slice(0, c.start) + c.insert + text.slice(c.end);

describe('VS Code edits', () => {
  it('sends only what differs', () => {
    expect(textChange('{"a": true}', '{"a": false}')).toEqual({ start: 6, end: 9, insert: 'fals' });
    expect(textChange('same', 'same')).toEqual({ start: 4, end: 4, insert: '' });
    const pairs = [['aaa', 'aa'], ['aa', 'aaa'], ['', 'x'], ['x', ''], ['abcabc', 'abc'], ['{\r\n}', '{\r\n\t"a": 1\r\n}'], ['a\r\nb', 'a\r\r\nb']];
    for (const [a, b] of pairs) expect(apply(a, textChange(a, b))).toBe(b);
  });

  it('never cuts through a surrogate pair or a line end', () => {
    // 😀 and 😁 share their first half; 😀 and 🨀 share their second.
    for (const [a, b] of [['x😀y', 'x😁y'], ['x😀y', 'x\ud83e\ude00y'], ['a\r\nb', 'a\r\n\r\nb'], ['a\nb', 'a\r\nb']]) {
      const c = textChange(a, b);
      expect(apply(a, c)).toBe(b);
      for (const i of [c.start, c.end]) {
        expect(a.slice(i - 1, i + 1)).not.toBe('\r\n');
        expect(a.slice(Math.max(0, i - 1), i + 1)).not.toMatch(/[\ud800-\udbff][\udc00-\udfff]/);
      }
    }
  });

  it('finds the text of a setting, or its nearest parent', () => {
    const text = '{"a": [1, {"b": 2}]}';
    const p = parseDoc(text);
    if (!p.ok) throw new Error();
    const at = (path: (string | number)[]) => { const s = spanOf(p.tree, path); return text.slice(s.offset, s.offset + s.length); };
    expect(at(['a', 1, 'b'])).toBe('"b"');
    expect(at(['a', 0])).toBe('1');
    expect(at(['a', 1, 'missing'])).toBe('{"b": 2}');
    expect(getAt(JSON.parse(setAt(text, ['a', 1, 'b'], 3)), ['a', 1, 'b'])).toBe(3);
  });
});
