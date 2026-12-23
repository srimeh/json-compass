import { createScanner } from 'jsonc-parser';
import { sameContent } from './compare';
import { Token, layoutOf, parseDoc, type Node } from './json';

/** One entry per line. Strings, numbers, comments and the order stay exactly as they are. */
export function formatJson(text: string, { indent, eol } = layoutOf(text)): string {
  const scanner = createScanner(text, false);
  let out = '';
  let depth = 0;
  let breakNext = false;
  /** A line break came since the last token, so a comment stands on its own line. */
  let newLine = true;
  let previous = 0;
  const put = (s: string) => {
    if (breakNext && out) out += eol + indent.repeat(depth);
    breakNext = false;
    out += s;
  };
  for (let token = scanner.scan() as number; token !== Token.End; token = scanner.scan() as number) {
    if (token === Token.NewLine) newLine = true;
    if (token === Token.NewLine || token === Token.Space) continue;
    const s = text.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength());
    switch (token) {
      case Token.LineComment:
      case Token.BlockComment:
        if (newLine || !out) {
          breakNext = true;
          put(s);
          breakNext = true;
        } else {
          // Stays behind what it follows; what comes next may have been on the same line.
          const was: boolean = breakNext;
          breakNext = false;
          put(` ${s}`);
          breakNext = was || token === Token.LineComment;
          if (!breakNext) out += ' ';
        }
        break;
      case Token.OpenBrace:
      case Token.OpenBracket:
        put(s);
        depth++;
        breakNext = true;
        break;
      case Token.CloseBrace:
      case Token.CloseBracket:
        depth--;
        breakNext = previous !== Token.OpenBrace && previous !== Token.OpenBracket;
        put(s);
        break;
      case Token.Comma:
        // A comma never starts a line, unless a line comment is in the way.
        if (previous !== Token.LineComment) breakNext = false;
        put(s);
        breakNext = true;
        break;
      case Token.Colon:
        put(': ');
        break;
      default:
        put(s);
    }
    previous = token;
    newLine = false;
  }
  return out + (/\n\s*$/.test(text) ? eol : '');
}

const byName = new Intl.Collator('en', { numeric: true });

/** The text between two entries: comments that end the first one's line, and what leads to the second. */
function splitGap(gap: string): { comma: boolean; trail: string; lead: string } {
  const scanner = createScanner(gap, false);
  let comma = false;
  let first = '';
  let rest = '';
  let broken = false;
  for (let token = scanner.scan() as number; token !== Token.End; token = scanner.scan() as number) {
    if (token === Token.NewLine) broken = true;
    if (token === Token.Comma) comma = true;
    else if (broken) rest += gap.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength());
    else first += gap.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength());
  }
  return broken ? { comma, trail: first.trim(), lead: rest } : { comma, trail: '', lead: first };
}

/** Sort the names of every object. Comments move along with the entry they belong to; lists keep their order. */
export function sortKeys(text: string): string {
  const { eol } = layoutOf(text);
  const visit = (node: Node): string => {
    const children = node.children ?? [];
    if (!children.length) return text.slice(node.offset, node.offset + node.length);
    if (node.type === 'array') {
      let out = '';
      let at = node.offset;
      for (const c of children) {
        out += text.slice(at, c.offset) + visit(c);
        at = c.offset + c.length;
      }
      return out + text.slice(at, node.offset + node.length);
    }
    const starts = [...children.map((c) => c.offset), node.offset + node.length - 1];
    const ends = [node.offset + 1, ...children.map((c) => c.offset + c.length)];
    const gaps = starts.map((s, i) => splitGap(text.slice(ends[i], s)));
    const entries = children.map((c, i) => {
      const [key, value] = c.children!;
      return { name: key.value as string, text: text.slice(c.offset, value.offset) + visit(value), lead: gaps[i].lead, trail: gaps[i + 1].trail };
    });
    const sorted = [...entries].sort((a, b) => byName.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    let out = '{';
    /** Nothing may follow a line comment in its line. */
    const add = (s: string, after: string) => (out += (/\/\/[^\n]*$/.test(after) && !/^\s*\n/.test(s) ? eol : '') + s);
    let trail = gaps[0].trail;
    if (trail) out += ` ${trail}`;
    sorted.forEach((e, i) => {
      // Whitespace belongs to the place, comments to the entry.
      add((/\S/.test(e.lead) ? e.lead : /\S/.test(entries[i].lead) ? /^\s*/.exec(entries[i].lead)![0] : entries[i].lead) + e.text, trail);
      if (i < sorted.length - 1 || gaps.at(-1)!.comma) out += ',';
      trail = e.trail;
      if (trail) out += ` ${trail}`;
    });
    add(`${gaps.at(-1)!.lead}}`, trail);
    return out;
  };
  const parsed = parseDoc(text, { comments: true });
  if (!parsed.ok) return text;
  const { offset, length } = parsed.tree;
  const sorted = text.slice(0, offset) + visit(parsed.tree) + text.slice(offset + length);
  return keepsAll(text, sorted) ? sorted : text;
}

/** The same content and as many comments: a guard against ever losing something. */
export function keepsAll(before: string, after: string): boolean {
  const comments = (text: string) => {
    const scanner = createScanner(text, false);
    const found: string[] = [];
    for (let t = scanner.scan() as number; t !== Token.End; t = scanner.scan() as number) {
      if (t === Token.LineComment || t === Token.BlockComment) found.push(text.slice(scanner.getTokenOffset(), scanner.getTokenOffset() + scanner.getTokenLength()).trim());
    }
    return found.sort().join('\n');
  };
  const [a, b] = [before, after].map((t) => parseDoc(t, { comments: true }));
  return a.ok && b.ok && sameContent({ tree: a.tree, text: before }, { tree: b.tree, text: after }) && comments(before) === comments(after);
}
