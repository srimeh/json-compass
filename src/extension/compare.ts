import * as vscode from 'vscode';
import { textChange, type ComparedFile, type SideName, type TextChange, type ToExtension, type ToWebview } from '@shared/messages';
import { activeUri, allowsComments, showText } from './documents';
import { showPage } from './page';

const isJson = (uri: vscode.Uri) => /\.jsonc?$/i.test(uri.path);
const nameOf = (uri: vscode.Uri) => uri.path.split('/').pop() || uri.path;
/** The folder within the workspace, or just the last folder of a file elsewhere. */
const folderOf = (uri: vscode.Uri) => {
  const folders = (vscode.workspace.getWorkspaceFolder(uri) ? vscode.workspace.asRelativePath(uri) : uri.path).split('/').slice(0, -1);
  return vscode.workspace.getWorkspaceFolder(uri) ? folders.join('/') : (folders.at(-1) ?? '');
};

/** Let the user choose a file: open ones first, then those in the folder, or any other. */
async function pickFile(title: string, not?: vscode.Uri): Promise<vscode.Uri | undefined> {
  type Item = vscode.QuickPickItem & { uri?: vscode.Uri; browse?: boolean };
  const known = new Set([not?.toString()]);
  const item = (uri: vscode.Uri): Item[] => {
    if (known.has(uri.toString())) return [];
    known.add(uri.toString());
    return [{ label: nameOf(uri), description: folderOf(uri), uri }];
  };
  const files = async (): Promise<Item[]> => {
    const open = vscode.window.tabGroups.all.flatMap((g) => g.tabs).flatMap(({ input }) => (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? [input.uri] : []));
    const opened = open.filter((u) => isJson(u) || vscode.workspace.textDocuments.some((d) => d.uri.toString() === u.toString() && /^jsonc?$/.test(d.languageId))).flatMap(item);
    const found = (await vscode.workspace.findFiles('**/*.{json,jsonc}', '**/node_modules/**', 2000)).sort((a, b) => a.path.localeCompare(b.path)).flatMap(item);
    const heading = (label: string): Item => ({ label, kind: vscode.QuickPickItemKind.Separator });
    return [...(opened.length ? [heading('open'), ...opened] : []), ...(found.length ? [heading('in this folder'), ...found] : []), heading('elsewhere'), { label: '$(folder-opened) Browse…', browse: true, alwaysShow: true }];
  };
  const choice = await vscode.window.showQuickPick(files(), { title, placeHolder: 'Choose a JSON file', matchOnDescription: true });
  if (!choice?.browse) return choice?.uri;
  return (await vscode.window.showOpenDialog({ title, openLabel: 'Compare', canSelectMany: false }))?.[0];
}

/** `uris`: the files selected in the Explorer. */
export async function compareFiles(extensionUri: vscode.Uri, uri?: vscode.Uri, uris?: vscode.Uri[]): Promise<void> {
  if (uris && uris.length > 2) {
    void vscode.window.showInformationMessage('Select two JSON files to compare them.');
    return;
  }
  let [left, right] = uris?.length === 2 ? uris : [uri instanceof vscode.Uri ? uri : activeUri()];
  left ??= await pickFile('Compare JSON: first file');
  if (!left) return;
  right ??= await pickFile(`Compare ${nameOf(left)} with…`, left);
  if (right) new Comparison(extensionUri, left, right);
}

/** One open comparison. It follows both files, saved or not. */
class Comparison {
  private readonly panel: vscode.WebviewPanel;
  private readonly watching: vscode.Disposable[];
  private timer?: NodeJS.Timeout;
  /** What the page shows, and so what its changes are based on. */
  private readonly sent: Record<SideName, string> = { left: '', right: '' };
  private readonly undo: { uri: vscode.Uri; before: string; after: string }[] = [];

  constructor(
    extensionUri: vscode.Uri,
    private left: vscode.Uri,
    private right: vscode.Uri,
  ) {
    this.panel = vscode.window.createWebviewPanel('jsonCompass.compare', '', vscode.ViewColumn.Active, { retainContextWhenHidden: true });
    const later = (changed: vscode.Uri) => {
      if (![this.left, this.right].some((u) => u.toString() === changed.toString())) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.send(), 250);
    };
    this.watching = [
      vscode.workspace.onDidChangeTextDocument((e) => later(e.document.uri)),
      vscode.workspace.onDidSaveTextDocument((d) => later(d.uri)),
      // VS Code forgets files that aren't open, so watch them on disk too.
      ...[left, right].flatMap((u) => {
        const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(u, '..'), nameOf(u).replace(/[[\]{}*?]/g, '?')));
        return [w, w.onDidChange(later), w.onDidCreate(later), w.onDidDelete(later)];
      }),
    ];
    this.panel.onDidDispose(() => {
      clearTimeout(this.timer);
      this.watching.forEach((d) => d.dispose());
    });
    this.panel.webview.onDidReceiveMessage((m: ToExtension) => this.receive(m));
    showPage(this.panel.webview, extensionUri, 'compare');
    this.name();
  }

  private name(): void {
    this.panel.title = `${nameOf(this.left)} ↔ ${nameOf(this.right)}`;
  }

  private async read(uri: vscode.Uri): Promise<ComparedFile> {
    const file = { name: nameOf(uri), folder: folderOf(uri) };
    try {
      const document = await vscode.workspace.openTextDocument(uri);
      return { ...file, text: document.getText(), comments: allowsComments(document), unsaved: document.isDirty };
    } catch {
      return { ...file, text: '', comments: false, unsaved: false, error: 'This file can’t be read as text. It may have been moved or deleted.' };
    }
  }

  private async send(): Promise<void> {
    const [left, right] = await Promise.all([this.read(this.left), this.read(this.right)]);
    this.sent.left = left.text;
    this.sent.right = right.text;
    const message: ToWebview = { type: 'compare', left, right, canUndo: this.undo.length > 0 };
    void this.panel.webview.postMessage(message);
  }

  private async receive(message: ToExtension): Promise<void> {
    switch (message.type) {
      case 'ready':
        return this.send();
      case 'swap':
        [this.left, this.right] = [this.right, this.left];
        this.name();
        return this.send();
      case 'merge':
        return this.merge(message.side, message);
      case 'undoMerge': {
        const last = this.undo.at(-1);
        if (!last) return;
        const document = await vscode.workspace.openTextDocument(last.uri);
        this.undo.pop();
        if (document.getText() === last.after) await this.replace(document, textChange(last.after, last.before));
        else void vscode.window.showInformationMessage(`${nameOf(last.uri)} was changed since, so this can only be undone in the file itself.`);
        return this.send();
      }
      case 'saveSide':
        if (!(await (await vscode.workspace.openTextDocument(this[message.side])).save())) void vscode.window.showErrorMessage(`${nameOf(this[message.side])} could not be saved.`);
        return this.send();
      case 'openSide':
        return this.open(message.side, message.offset);
      case 'textDiff':
        await vscode.commands.executeCommand('vscode.diff', this.left, this.right, this.panel.title);
    }
  }

  private async merge(side: SideName, change: TextChange): Promise<void> {
    const uri = this[side];
    const document = await vscode.workspace.openTextDocument(uri);
    const before = document.getText();
    // The file changed at the same moment: show it again rather than write in the wrong place.
    if (before === this.sent[side] && (await this.replace(document, change))) this.undo.push({ uri, before, after: document.getText() });
    clearTimeout(this.timer);
    return this.send();
  }

  private async replace(document: vscode.TextDocument, { start, end, insert }: TextChange): Promise<boolean> {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(start), document.positionAt(end)), insert);
    const done = await vscode.workspace.applyEdit(edit);
    if (!done) void vscode.window.showWarningMessage('The change could not be made. Is the file read-only?');
    return done;
  }

  private async open(side: SideName, offset?: number): Promise<void> {
    try {
      await showText(await vscode.workspace.openTextDocument(this[side]), offset);
    } catch {
      void vscode.window.showErrorMessage(`${nameOf(this[side])} can’t be opened.`);
    }
  }
}
