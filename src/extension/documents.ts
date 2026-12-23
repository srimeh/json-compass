import * as vscode from 'vscode';

/** VS Code allows comments in .jsonc files and in some .json files, such as tsconfig.json. */
export const allowsComments = (document: vscode.TextDocument) => document.languageId === 'jsonc';

/** The file in the active tab. */
export function activeUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText ? input.uri : undefined;
}

/** Show the text next to what is open, at an offset. */
export async function showText(document: vscode.TextDocument, offset?: number): Promise<vscode.TextEditor> {
  const editor = await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside });
  if (offset !== undefined) {
    const at = document.positionAt(offset);
    editor.selection = new vscode.Selection(at, at);
    editor.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenter);
  }
  return editor;
}
