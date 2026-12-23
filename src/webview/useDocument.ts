import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseDoc } from '@shared/json';
import { validate } from '@shared/validate';
import { textChange, type ToExtension, type ToWebview } from '@shared/messages';

declare function acquireVsCodeApi(): { postMessage(message: ToExtension): void };
export const vscode = acquireVsCodeApi();

type Change = (text: string) => string;

/**
 * The document lives in VS Code. Changes are sent one at a time, each computed on the text VS Code
 * answered with, so quick edits and edits made in a text editor at the same time don't get lost.
 */
export function useDocument() {
  const [text, setText] = useState<string | null>(null);
  const [comments, setComments] = useState(false);
  const sync = useRef({ text: '', version: -1, queue: [] as Change[], sent: null as Change | null, flushes: [] as number[] }).current;

  const pump = useCallback(() => {
    while (!sync.sent && sync.queue.length) {
      const change = sync.queue.shift()!;
      const next = change(sync.text);
      if (next === sync.text) continue;
      sync.sent = change;
      vscode.postMessage({ type: 'edit', version: sync.version, ...textChange(sync.text, next) });
    }
    if (!sync.sent) for (const id of sync.flushes.splice(0)) vscode.postMessage({ type: 'flushed', id });
  }, [sync]);

  useEffect(() => {
    const onMessage = (e: MessageEvent<ToWebview>) => {
      const m = e.data;
      if (m.type === 'document') {
        sync.text = m.text;
        sync.version = m.version;
        setText(m.text);
        setComments(m.comments);
        if (m.ack) {
          if (m.ack === 'stale' && sync.sent) sync.queue.unshift(sync.sent);
          sync.sent = null;
        }
        pump();
      } else if (m.type === 'flush') {
        // Leaving a box commits it.
        const box = document.activeElement;
        if (box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) {
          box.blur();
          box.focus();
        }
        sync.flushes.push(m.id);
        pump();
      }
    };
    window.addEventListener('message', onMessage);
    vscode.postMessage({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, [sync, pump]);

  const edit = useCallback(
    (change: Change) => {
      sync.queue.push(change);
      pump();
    },
    [sync, pump],
  );
  const parsed = useMemo(() => parseDoc(text ?? '', { comments }), [text, comments]);
  const issues = useMemo(() => (parsed.ok ? validate(parsed.tree) : []), [parsed]);
  return { text, parsed, issues, edit };
}
