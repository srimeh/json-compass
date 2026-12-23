import { pathAt, type JSONPath, type Node } from './json';
import type { SchemaProblem } from './messages';

export type Severity = 'error' | 'warning';
export interface Issue {
  severity: Severity;
  path: JSONPath;
  message: string;
  /** Where it is, if the path is not enough: a key that is defined twice. */
  span?: { offset: number; length: number };
  /** Comes from the document's JSON schema. */
  schema?: boolean;
}

/** Problems that the syntax allows, but that lose or hide data. */
function checkNode(node: Node, path: JSONPath, out: Issue[]): void {
  if (node.type === 'object') {
    const seen = new Set<string>();
    for (const prop of node.children ?? []) {
      const { value, offset, length } = prop.children![0];
      const key = value as string;
      const span = { offset, length };
      if (seen.has(key)) out.push({ severity: 'error', path: [...path, key], message: `"${key}" is defined twice; only the last one is used`, span });
      else if (key.trim() !== key) out.push({ severity: 'warning', path: [...path, key], message: `The name ${JSON.stringify(key)} starts or ends with a space`, span });
      else if (!key) out.push({ severity: 'warning', path: [...path, key], message: 'This name is empty', span });
      seen.add(key);
      if (prop.children![1]) checkNode(prop.children![1], [...path, key], out);
    }
  } else if (node.type === 'array') node.children?.forEach((c, i) => checkNode(c, [...path, i], out));
  else if (node.type === 'number' && (!Number.isFinite(node.value) || (Number.isInteger(node.value) && !Number.isSafeInteger(node.value)))) {
    out.push({ severity: 'warning', path, message: 'This number is too large to be read exactly by most programs; consider writing it as text' });
  }
}

/** Everything suspicious in a syntactically valid document, errors first. */
export function validate(tree: Node): Issue[] {
  const out: Issue[] = [];
  checkNode(tree, [], out);
  return worstFirst(out);
}

export const worstFirst = (issues: Issue[]) => issues.sort((a, b) => Number(a.severity !== 'error') - Number(b.severity !== 'error'));

/** Schema problems by the entry they are about, so that they stay with it while the text changes. */
export const schemaIssues = (tree: Node, problems: SchemaProblem[]): Issue[] => problems.map((p) => ({ severity: p.severity, message: p.message, path: pathAt(tree, p.offset), schema: true }));
