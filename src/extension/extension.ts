import * as vscode from 'vscode';
import { minify, parseDoc, spanOf } from '@shared/json';
import { validate, type Severity } from '@shared/validate';
import type { ToExtension, ToWebview } from '@shared/messages';
import { compareFiles } from './compare';
import { activeUri, allowsComments, schemaProblems, showText } from './documents';
import { showPage } from './page';
import { fixErrors, rewrite, validateText } from './rewrite';

const VIEW_TYPE = 'jsonCompass.editor';
const SEVERITY: Record<Severity, vscode.DiagnosticSeverity> = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
};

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

  sendSchema(): void {
    this.post({ type: 'schema', problems: schemaProblems(this.document) });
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
        this.sendDocument();
        return this.sendSchema();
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
        if (message.text === undefined) {
          const bytes = await copyMinified(document);
          if (bytes !== undefined) this.post({ type: 'copied', bytes });
          return;
        }
        await vscode.env.clipboard.writeText(message.text);
        if (message.minified) this.post({ type: 'copied', bytes: Buffer.byteLength(message.text) });
        return;
      case 'compare':
        return void vscode.commands.executeCommand('jsonCompass.compare', document.uri);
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
    const session = new Session(document, panel);
    sessions.add(session);
    panel.webview.onDidReceiveMessage((m: ToExtension) => session.receive(m));
    panel.onDidDispose(() => sessions.delete(session));
    showPage(panel.webview, this.extensionUri, 'editor');
    this.check(document);
  }
}

/** The text next to the editor, at an offset or else at the first syntax error. Both stay in step. */
async function openText(document: vscode.TextDocument, offset?: number): Promise<void> {
  const parsed = parse(document);
  const target = offset ?? (parsed.ok ? undefined : parsed.problems[0].offset);
  await showText(document, target);
}

/** Returns the size of what was copied, or nothing if it could not be. */
async function copyMinified(document: vscode.TextDocument): Promise<number | undefined> {
  await Promise.all(sessionsOf(document).map((s) => s.flush()));
  const text = document.getText();
  const parsed = parse(document);
  if (!parsed.ok) {
    void vscode.window.showErrorMessage(`Not copied: syntax error in line ${parsed.problems[0].line}.`);
    return undefined;
  }
  const small = minify(text);
  await vscode.env.clipboard.writeText(small);
  const bytes = Buffer.byteLength(small);
  void vscode.window.setStatusBarMessage(`$(check) Minified JSON copied (${(bytes / 1024).toFixed(1)} KB)`, 4000);
  return bytes;
}

/** The file a command is about: the one it was called on, or the one in the active tab. */
async function targetDocument(uri?: vscode.Uri): Promise<vscode.TextDocument | undefined> {
  const target = uri instanceof vscode.Uri ? uri : activeUri();
  if (target) return vscode.workspace.openTextDocument(target);
  void vscode.window.showInformationMessage('Open a JSON file first.');
  return undefined;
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

  /** The document of the active tab, with what is being typed in JSON Compass. */
  const current = async () => {
    const document = await targetDocument();
    if (document) await Promise.all(sessionsOf(document).map((s) => s.flush()));
    return document;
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
    vscode.commands.registerCommand('jsonCompass.validate', () =>
      validateText(current, (document, found) => {
        const at = (offset: number) => document.positionAt(offset);
        manual.set(document.uri, found.map((f) => diagnostic(new vscode.Range(at(f.offset), at(f.offset + f.length)), f.message, f.severity)));
      }),
    ),
    vscode.commands.registerCommand('jsonCompass.fix', () => fixErrors(current)),
    ...(['format', 'minify', 'sort'] as const).map((what) => vscode.commands.registerCommand(`jsonCompass.${what}`, () => rewrite(what, current))),
    vscode.commands.registerCommand('jsonCompass.compare', (uri?: vscode.Uri, uris?: vscode.Uri[]) => compareFiles(context.extensionUri, uri, uris)),
    vscode.languages.onDidChangeDiagnostics(({ uris }) => {
      const changed = new Set(uris.map(String));
      for (const s of sessions) if (changed.has(s.document.uri.toString())) s.sendSchema();
    }),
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
