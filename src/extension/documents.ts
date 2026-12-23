import * as vscode from 'vscode';
import type { SchemaProblem } from '@shared/messages';

/** VS Code allows comments in .jsonc files and in some .json files, such as tsconfig.json. */
export const allowsComments = (document: vscode.TextDocument) => document.languageId === 'jsonc';

/**
 * What VS Code's own JSON support found with the schema of a file. It names no source for these,
 * unlike other extensions, and reports syntax problems with codes 0x100 to 0x2ff.
 */
export function schemaProblems(document: vscode.TextDocument): SchemaProblem[] {
  return vscode.languages.getDiagnostics(document.uri).flatMap((d) => {
    if (d.source && d.source !== 'json' && d.source !== 'jsonc') return [];
    if (typeof d.code === 'number' && d.code >= 0x100 && d.code < 0x300) return [];
    const offset = document.offsetAt(d.range.start);
    return [{ message: d.message, severity: d.severity === vscode.DiagnosticSeverity.Error ? 'error' : 'warning', offset, length: document.offsetAt(d.range.end) - offset }];
  });
}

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
