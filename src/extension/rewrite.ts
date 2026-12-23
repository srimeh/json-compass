import * as vscode from 'vscode';
import { fixAll, isObject, layoutOf, minify, parseDoc, spanOf, type SyntaxProblem } from '@shared/json';
import { formatJson, sortKeys } from '@shared/layout';
import { textChange } from '@shared/messages';
import { validate } from '@shared/validate';
import { allowsComments, schemaProblems, showText } from './documents';

/** The JSON a command works on: the selected text, or else the whole file. */
export interface Scope {
  document: vscode.TextDocument;
  editor?: vscode.TextEditor;
  text: string;
  start: number;
  selected: boolean;
}
type FindDocument = () => Promise<vscode.TextDocument | undefined>;

async function scopeOf(find: FindDocument): Promise<Scope | undefined> {
  const editor = vscode.window.activeTextEditor;
  const document = editor?.document ?? (await find());
  if (!document) return undefined;
  if (!editor || editor.selection.isEmpty) return { document, editor, text: document.getText(), start: 0, selected: false };
  // Spaces around the selection stay as they are.
  const text = document.getText(editor.selection);
  return { document, editor, text: text.trim(), start: document.offsetAt(editor.selection.start) + text.length - text.trimStart().length, selected: true };
}

/** Put new text in its place. Only what differs is replaced. */
async function apply({ document, editor, text, start, selected }: Scope, next: string): Promise<boolean> {
  const change = textChange(text, next);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(document.positionAt(start + change.start), document.positionAt(start + change.end)), change.insert);
  if (!(await vscode.workspace.applyEdit(edit))) {
    void vscode.window.showWarningMessage('The change could not be made. Is the file read-only?');
    return false;
  }
  if (editor && selected) editor.selection = new vscode.Selection(document.positionAt(start), document.positionAt(start + next.length));
  return true;
}

const lineOf = ({ document, start }: Scope, offset: number) => document.positionAt(start + offset).line + 1;
const say = (message: string) => void vscode.window.setStatusBarMessage(`$(check) ${message}`, 4000);

/** Report a syntax error, with a fix if there is a clear one. */
async function report(scope: Scope, problems: SyntaxProblem[], intro: string): Promise<void> {
  const [first] = problems;
  const { version } = scope.document;
  const fixable = problems.find((p) => !p.fix?.loses)?.fix;
  const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
  const choice = await vscode.window.showErrorMessage(`${intro} Line ${lineOf(scope, first.offset)}: ${first.message}${more}`, ...(fixable ? ['Fix'] : []), 'Go to Line');
  if (choice === 'Fix') {
    if (scope.document.version === version) await fixScope(scope);
    else void vscode.window.showInformationMessage('The text has changed since then. Please run the command again.');
  } else if (choice === 'Go to Line') await goTo(scope, first);
}

async function goTo({ document, editor, start }: Scope, { offset, length }: { offset: number; length: number }): Promise<void> {
  const shown = editor ? await vscode.window.showTextDocument(document, { viewColumn: editor.viewColumn }) : await showText(document);
  shown.selection = new vscode.Selection(document.positionAt(start + offset), document.positionAt(start + offset + length));
  shown.revealRange(shown.selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

async function fixScope(scope: Scope): Promise<void> {
  const { text, fixed, left } = fixAll(scope.text, { comments: allowsComments(scope.document) });
  if (fixed && !(await apply(scope, text))) return;
  const done = fixed ? `${fixed} error${fixed === 1 ? '' : 's'} fixed` : 'Nothing was changed';
  if (left.length) return report({ ...scope, text }, left, `${done}, but one needs your attention.`);
  say(fixed ? `${done}. The JSON is valid.` : 'The JSON is valid already');
}

export async function fixErrors(find: FindDocument): Promise<void> {
  const scope = await scopeOf(find);
  if (scope) await fixScope(scope);
}

/** What a selection's lines after the first are indented by. */
const indentAt = ({ document, start, selected }: Scope) => (selected ? /^\s*/.exec(document.lineAt(document.positionAt(start)).text)![0] : '');

const CHANGES = {
  format: {
    run: (scope: Scope) => {
      const { document, editor, text } = scope;
      const { indent, eol } = layoutOf(text);
      const { insertSpaces, tabSize } = editor?.options ?? {};
      // Without indentation in the text itself, follow the editor's settings.
      const own = /\n[ \t]+\S/.test(text) && !scope.selected;
      const step = own || !editor ? indent : insertSpaces ? ' '.repeat(Number(tabSize) || 2) : '\t';
      const formatted = formatJson(text, { indent: step, eol: document.eol === vscode.EndOfLine.CRLF ? '\r\n' : eol });
      const base = indentAt(scope);
      // JSON text never spans lines, so every line break is layout.
      return base ? formatted.replace(/\n(?=[^\r\n])/g, `\n${base}`) : formatted;
    },
    done: 'JSON formatted',
    already: 'The JSON is formatted already',
    failed: 'Not formatted.',
  },
  minify: { run: ({ text }: Scope) => minify(text), done: 'JSON minified', already: 'The JSON is minified already', failed: 'Not minified.' },
  sort: { run: ({ text }: Scope) => sortKeys(text), done: 'Keys sorted', already: 'The keys are sorted already', failed: 'Not sorted.' },
};

export async function rewrite(what: keyof typeof CHANGES, find: FindDocument): Promise<void> {
  const scope = await scopeOf(find);
  if (!scope) return;
  const { run, done, already, failed } = CHANGES[what];
  // These keep comments, or drop them in the case of minifying.
  const parsed = parseDoc(scope.text, { comments: true });
  if (!parsed.ok) return report(scope, parsed.problems, failed);
  const next = run(scope);
  if (next === scope.text) return say(already);
  if (await apply(scope, next)) say(done);
}

const describe = (value: unknown): string => {
  if (Array.isArray(value)) return `a list of ${value.length} item${value.length === 1 ? '' : 's'}`;
  if (isObject(value)) return `an object with ${Object.keys(value).length} name${Object.keys(value).length === 1 ? '' : 's'}`;
  return value === null ? 'null' : `a ${typeof value === 'string' ? 'text' : typeof value} value`;
};

export type ShowProblems = (document: vscode.TextDocument, found: { offset: number; length: number; message: string; severity: 'error' | 'warning' }[]) => void;

/** Check the selected text, or else the whole file, as JSON. Works in any kind of file. */
export async function validateText(find: FindDocument, show: ShowProblems): Promise<void> {
  const scope = await scopeOf(find);
  if (!scope) return;
  const { document, text, start, selected } = scope;
  const parsed = parseDoc(text, { comments: allowsComments(document) });
  const found = parsed.ok
    ? validate(parsed.tree).map((i) => ({ severity: i.severity, message: i.message, ...(i.span ?? spanOf(parsed.tree, i.path)) }))
    : parsed.problems.map((p) => ({ severity: 'error' as const, message: p.message, offset: p.offset, length: p.length }));
  // JSON Compass itself shows the problems of a file that is open there.
  if (scope.editor) show(document, found.map((f) => ({ ...f, offset: f.offset + start })));

  const what = selected ? 'The selection' : 'The file';
  if (!parsed.ok) {
    if (scope.editor) await goTo(scope, parsed.problems[0]);
    return report(scope, parsed.problems, `${what} is not valid JSON.`);
  }
  // VS Code lists these itself. They are about the whole file.
  const [mismatch, ...others] = selected ? [] : schemaProblems(document);
  if (!found.length && mismatch) {
    if (scope.editor) await goTo(scope, mismatch);
    const more = others.length ? ` (and ${others.length} more)` : '';
    const choice = await vscode.window.showWarningMessage(`The file is valid JSON, but doesn't match its schema. Line ${lineOf(scope, mismatch.offset)}: ${mismatch.message}${more}`, 'Show Problems');
    if (choice) await vscode.commands.executeCommand('workbench.actions.view.problems');
    return;
  }
  if (!found.length) {
    void vscode.window.showInformationMessage(`${what} is valid JSON: ${describe(parsed.value)}.`);
    return;
  }
  const [first] = found;
  if (scope.editor) await goTo(scope, first);
  const more = found.length > 1 ? ` (and ${found.length - 1} more)` : '';
  const choice = await vscode.window.showWarningMessage(`${what} is valid JSON, but check line ${lineOf(scope, first.offset)}: ${first.message}${more}`, 'Show Problems');
  if (choice) await vscode.commands.executeCommand('workbench.actions.view.problems');
}
