import * as vscode from 'vscode';
import { isObject, minify, parseDoc, spanOf } from '@shared/json';
import { validate, type Severity } from '@shared/validate';
import type { ToExtension, ToWebview } from '@shared/messages';

const VIEW_TYPE = 'jsonCompass.editor';
const SEVERITY: Record<Severity, vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
};

/** VS Code allows comments in .jsonc files and in some .json files, such as tsconfig.json. */
const allowsComments = (document: vscode.TextDocument) => document.languageId === 'jsonc';
const parse = (document: vscode.TextDocument) => parseDoc(document.getText(), { comments: allowsComments(document) });

/** One open editor tab. */
class Session {
  private flushId = 0;
  private readonly flushes = new Map<number, () => void>();

  constructor(
    readonly document: vscode.TextDocument,
    readonly panel: vscode.WebviewPanel,
  ) {}

  private post(message: ToWebview): void {
    void this.panel.webview.postMessage(message);
  }

  sendDocument(ack?: 'done' | 'stale'): void {
    this.post({ type: 'document', text: this.document.getText(), version: this.document.version, comments: allowsComments(this.document), ack });
  }

  /** Bring a value that is still being typed into the document. Never holds up saving for long. */
  flush(): Promise<void> {
    const id = ++this.flushId;
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.flushes.delete(id);
        resolve();
      };
      const timer = setTimeout(done, 1000);
      this.flushes.set(id, done);
      this.post({ type: 'flush', id });
    });
  }

  async receive(message: ToExtension): Promise<void> {
    const { document } = this;
    switch (message.type) {
      case 'ready':
        return this.sendDocument();
      case 'edit': {
        if (message.version !== document.version) return this.sendDocument('stale');
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, new vscode.Range(document.positionAt(message.start), document.positionAt(message.end)), message.insert);
        const applied = await vscode.workspace.applyEdit(edit);
        this.sendDocument('done');
        if (!applied) void vscode.window.showWarningMessage('The change could not be made. Is the file read-only?');
        return;
      }
      case 'flushed':
        return this.flushes.get(message.id)?.();
      case 'openText':
        return openText(document, message.offset);
      case 'copy':
        if (message.text === undefined) return copyMinified(document);
        return vscode.env.clipboard.writeText(message.text);
    }
  }
}

const sessions = new Set<Session>();
const sessionsOf = (document: vscode.TextDocument) => [...sessions].filter((s) => s.document === document);

class EditorProvider implements vscode.CustomTextEditorProvider {
  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly check: (document: vscode.TextDocument) => void,
  ) {}

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const dist = vscode.Uri.joinPath(this.extensionUri, 'dist');
    const { webview } = panel;
    const session = new Session(document, panel);
    sessions.add(session);
    webview.options = { enableScripts: true, localResourceRoots: [dist] };
    webview.onDidReceiveMessage((m: ToExtension) => session.receive(m));
    panel.onDidDispose(() => sessions.delete(session));
    const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, name)).toString();
    webview.html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}" />
    <link rel="stylesheet" href="${file('webview.css')}" />
    <title>JSON Compass</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="${file('webview.js')}"></script>
  </body>
</html>`;
    this.check(document);
  }
}

/** The text next to the editor, at an offset or else at the first syntax error. Both stay in step. */
async function openText(document: vscode.TextDocument, offset?: number): Promise<void> {
  const parsed = parse(document);
  const target = offset ?? (parsed.ok ? undefined : parsed.problems[0].offset);
  const editor = await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside });
  if (target === undefined) return;
  const at = document.positionAt(target);
  editor.selection = new vscode.Selection(at, at);
  editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
}

async function copyMinified(document: vscode.TextDocument): Promise<void> {
  await Promise.all(sessionsOf(document).map((s) => s.flush()));
  const text = document.getText();
  const parsed = parse(document);
  if (!parsed.ok) {
    void vscode.window.showErrorMessage(`Not copied: syntax error in line ${parsed.problems[0].line}.`);
    return;
  }
  const small = minify(text);
  await vscode.env.clipboard.writeText(small);
  void vscode.window.setStatusBarMessage(`$(check) Minified JSON copied (${(Buffer.byteLength(small) / 1024).toFixed(1)} KB)`, 4000);
}

/** The file a command is about: the one it was called on, or the one in the active tab. */
async function targetDocument(uri?: vscode.Uri): Promise<vscode.TextDocument | undefined> {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const target = uri instanceof vscode.Uri ? uri : input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText ? input.uri : undefined;
  if (target) return vscode.workspace.openTextDocument(target);
  void vscode.window.showInformationMessage('Open a JSON file first.');
  return undefined;
}

const describe = (value: unknown): string => {
  if (Array.isArray(value)) return `a list of ${value.length} item${value.length === 1 ? '' : 's'}`;
  if (isObject(value)) return `an object with ${Object.keys(value).length} name${Object.keys(value).length === 1 ? '' : 's'}`;
  return value === null ? 'null' : `a ${typeof value === 'string' ? 'text' : typeof value} value`;
};

/** Check the selected text, or else the whole file, as JSON. Works in any kind of file. */
async function validateText(problems: vscode.DiagnosticCollection): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    // JSON Compass itself is in front: it shows every problem already, so bring up the text.
    const document = await targetDocument();
    if (!document) return;
    await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside });
    return validateText(problems);
  }
  const { document, selection } = editor;
  const text = document.getText(selection.isEmpty ? undefined : selection);
  const start = selection.isEmpty ? 0 : document.offsetAt(selection.start);
  const parsed = parseDoc(text, { comments: allowsComments(document) });
  const found = parsed.ok
    ? validate(parsed.tree).map((i) => ({ severity: i.severity, message: i.message, ...(i.span ?? spanOf(parsed.tree, i.path)) }))
    : parsed.problems.map((p) => ({ severity: 'error' as const, message: p.message, offset: p.offset, length: p.length }));
  const diagnostics = found.map((f) => {
    const range = new vscode.Range(document.positionAt(start + f.offset), document.positionAt(start + f.offset + f.length));
    return diagnostic(range, f.message, f.severity);
  });
  problems.set(document.uri, diagnostics);

  const what = selection.isEmpty ? 'The file' : 'The selection';
  if (!diagnostics.length) {
    void vscode.window.showInformationMessage(`${what} is valid JSON: ${describe(parsed.ok && parsed.value)}.`);
    return;
  }
  const [first] = diagnostics;
  editor.selection = new vscode.Selection(first.range.start, first.range.end);
  editor.revealRange(first.range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  const more = diagnostics.length > 1 ? ` (and ${diagnostics.length - 1} more)` : '';
  const message = `${what} is ${parsed.ok ? 'valid JSON, but' : 'not valid JSON.'} ${parsed.ok ? 'check line' : 'Line'} ${first.range.start.line + 1}: ${first.message}${more}`;
  const show = parsed.ok ? vscode.window.showWarningMessage : vscode.window.showErrorMessage;
  if ((await show(message, 'Show Problems')) === 'Show Problems') await vscode.commands.executeCommand('workbench.actions.view.problems');
}

function diagnostic(range: vscode.Range, message: string, severity: Severity): vscode.Diagnostic {
  const d = new vscode.Diagnostic(range, message, SEVERITY[severity]);
  d.source = 'JSON Compass';
  return d;
}

export function activate(context: vscode.ExtensionContext): void {
  const manual = vscode.languages.createDiagnosticCollection('json-compass-validate');
  const problems = vscode.languages.createDiagnosticCollection('json-compass');
  // Only files that were opened in this editor are checked.
  const checked = new Set<vscode.TextDocument>();
  const timers = new Map<vscode.TextDocument, NodeJS.Timeout>();

  const check = (document: vscode.TextDocument) => {
    checked.add(document);
    const parsed = parse(document);
    // VS Code itself reports syntax errors.
    const issues = parsed.ok ? validate(parsed.tree) : [];
    problems.set(
      document.uri,
      issues.map((issue) => {
        const { offset, length } = issue.span ?? (parsed.ok ? spanOf(parsed.tree, issue.path) : { offset: 0, length: 0 });
        return diagnostic(new vscode.Range(document.positionAt(offset), document.positionAt(offset + length)), issue.message, issue.severity);
      }),
    );
  };

  context.subscriptions.push(
    problems,
    manual,
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new EditorProvider(context.extensionUri, check), {
      // Keeps half-typed values and the scroll position while another tab is in front.
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('jsonCompass.openEditor', async (uri?: vscode.Uri) => {
      const document = await targetDocument(uri);
      if (document) await vscode.commands.executeCommand('vscode.openWith', document.uri, VIEW_TYPE);
    }),
    vscode.commands.registerCommand('jsonCompass.openText', async (uri?: vscode.Uri) => {
      const document = await targetDocument(uri);
      if (document) await openText(document);
    }),
    vscode.commands.registerCommand('jsonCompass.copyMinified', async (uri?: vscode.Uri) => {
      const document = await targetDocument(uri);
      if (document) await copyMinified(document);
    }),
    vscode.commands.registerCommand('jsonCompass.validate', () => validateText(manual)),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!e.contentChanges.length) return;
      sessionsOf(e.document).forEach((s) => s.sendDocument());
      // The result of "Validate JSON" belongs to the text as it was.
      manual.delete(e.document.uri);
      if (!checked.has(e.document)) return;
      clearTimeout(timers.get(e.document));
      timers.set(
        e.document,
        setTimeout(() => {
          timers.delete(e.document);
          if (checked.has(e.document)) check(e.document);
        }, 300),
      );
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      clearTimeout(timers.get(document));
      timers.delete(document);
      manual.delete(document.uri);
      if (checked.delete(document)) problems.delete(document.uri);
    }),
    vscode.workspace.onWillSaveTextDocument((e) => {
      // Auto save must not cut in while the user is typing.
      if (e.reason === vscode.TextDocumentSaveReason.Manual) e.waitUntil(Promise.all(sessionsOf(e.document).map((s) => s.flush())));
    }),
    { dispose: () => timers.forEach((t) => clearTimeout(t)) },
  );
}
