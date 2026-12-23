import * as vscode from 'vscode';
import type { ComparedFile, SideName, ToExtension, ToWebview } from '@shared/messages';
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
      return { ...file, text: document.getText(), comments: allowsComments(document) };
    } catch {
      return { ...file, text: '', comments: false, error: 'This file can’t be read as text. It may have been moved or deleted.' };
    }
  }

  private async send(): Promise<void> {
    const [left, right] = await Promise.all([this.read(this.left), this.read(this.right)]);
    const message: ToWebview = { type: 'compare', left, right };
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
      case 'openSide':
        return this.open(message.side, message.offset);
      case 'textDiff':
        await vscode.commands.executeCommand('vscode.diff', this.left, this.right, this.panel.title);
    }
  }

  private async open(side: SideName, offset?: number): Promise<void> {
    try {
      await showText(await vscode.workspace.openTextDocument(this[side]), offset);
    } catch {
      void vscode.window.showErrorMessage(`${nameOf(this[side])} can’t be opened.`);
    }
  }
}
