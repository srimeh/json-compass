import * as vscode from 'vscode';

/** Fill a webview with the editor or the comparison. */
export function showPage(webview: vscode.Webview, extensionUri: vscode.Uri, view: 'editor' | 'compare'): void {
  const dist = vscode.Uri.joinPath(extensionUri, 'dist');
  const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(dist, name)).toString();
  webview.options = { enableScripts: true, localResourceRoots: [dist] };
  webview.html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}" />
    <link rel="stylesheet" href="${file('webview.css')}" />
    <title>JSON Compass</title>
  </head>
  <body data-view="${view}">
    <div id="root"></div>
    <script type="module" src="${file('webview.js')}"></script>
  </body>
</html>`;
}
