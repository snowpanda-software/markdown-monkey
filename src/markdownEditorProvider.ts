import * as vscode from 'vscode';

/** Messages sent from the webview to the extension. */
type WebviewMessage =
  | { type: 'ready' }
  | { type: 'edit'; text: string }
  | { type: 'openLink'; href: string };

/**
 * Custom text editor that renders a markdown file in a WYSIWYG webview.
 *
 * The TextDocument stays the single source of truth: edits made in the
 * webview are written back to it as markdown, and changes made elsewhere
 * (another editor, git, etc.) are pushed into the webview.
 */
export class MarkdownEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = 'vsmarkdown.editor';
  public static activeDocumentUri: vscode.Uri | undefined;

  public static register(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(
      MarkdownEditorProvider.viewType,
      new MarkdownEditorProvider(context),
      { webviewOptions: { retainContextWhenHidden: true } },
    );
  }

  private constructor(private readonly context: vscode.ExtensionContext) {}

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
  ): Promise<void> {
    const mediaRoot = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    panel.webview.options = { enableScripts: true, localResourceRoots: [mediaRoot] };
    panel.webview.html = this.getHtml(panel.webview, mediaRoot);

    // Text we last wrote to the document ourselves, so we don't echo it back.
    let pendingText: string | undefined;

    const sendDocument = () => {
      void panel.webview.postMessage({ type: 'update', text: normalizeEol(document.getText()) });
    };

    const trackActive = () => {
      if (panel.active) {
        MarkdownEditorProvider.activeDocumentUri = document.uri;
      }
    };
    trackActive();

    const disposables: vscode.Disposable[] = [
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== document.uri.toString() || e.contentChanges.length === 0) {
          return;
        }
        if (pendingText !== undefined && normalizeEol(document.getText()) === pendingText) {
          pendingText = undefined;
          return;
        }
        sendDocument();
      }),
      panel.onDidChangeViewState(trackActive),
      panel.webview.onDidReceiveMessage(async (message: WebviewMessage) => {
        switch (message.type) {
          case 'ready':
            sendDocument();
            break;
          case 'edit':
            pendingText = message.text;
            await this.replaceDocument(document, message.text);
            break;
          case 'openLink':
            await this.openLink(document, message.href);
            break;
        }
      }),
    ];

    panel.onDidDispose(() => disposables.forEach((d) => d.dispose()));
  }

  private replaceDocument(document: vscode.TextDocument, text: string): Thenable<boolean> {
    if (normalizeEol(document.getText()) === text) {
      return Promise.resolve(true);
    }
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), text);
    return vscode.workspace.applyEdit(edit);
  }

  private async openLink(document: vscode.TextDocument, href: string): Promise<void> {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) {
      await vscode.env.openExternal(vscode.Uri.parse(href));
      return;
    }
    // Relative link: resolve it against the markdown file's folder.
    const [path] = href.split('#');
    if (path) {
      const target = vscode.Uri.joinPath(document.uri, '..', decodeURI(path));
      await vscode.commands.executeCommand('vscode.open', target);
    }
  }

  private getHtml(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'webview.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'webview.css'));
    const nonce = getNonce();

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${styleUri}" rel="stylesheet">
  <title>VsMarkdown</title>
</head>
<body>
  <div id="toolbar" role="toolbar" aria-label="Formatting"></div>
  <div id="editor"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

/** The webview always works with LF; VS Code keeps the file's own line endings on write. */
function normalizeEol(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
