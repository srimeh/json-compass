import type { ToExtension } from '@shared/messages';

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };
/** Can be acquired only once per page. */
export const vscode = acquireVsCodeApi();
