import * as vscode from 'vscode';
import { documentFolder, type ImageFile, type InsertedImage, linkImageUris, pickImages, saveImageFiles } from './images';

/** Messages sent from the webview to the extension. */
type WebviewMessage =
  | { type: 'ready' }
  | { type: 'edit'; text: string }
  | { type: 'openLink'; href: string }
  | { type: 'saveImages'; id: number; files: ImageFile[] }
  | { type: 'linkImages'; id: number; uris: string[] }
  | { type: 'pickImages'; id: number };

/**
 * Custom text editor that renders a markdown file in a WYSIWYG webview.
 *
 * The TextDocument stays the single source of truth: edits made in the
 * webview are written back to it as markdown, and changes made elsewhere
 * (another editor, git, etc.) are pushed into the webview.
 */
export class MarkdownEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = 'markdownmonkey.editor';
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
    // The note's folder and the workspace are readable so its images can be shown.
    const folder = documentFolder(document);
    const workspaceRoots = (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri);
    panel.webview.options = {
      enableScripts: true,
      localResourceRoots: [mediaRoot, ...workspaceRoots, ...(folder ? [folder] : [])],
    };
    panel.webview.html = this.getHtml(panel.webview, mediaRoot, folder);

    // Text we last wrote to the document ourselves, so we don't echo it back.
    let pendingText: string | undefined;

    const sendDocument = () => {
      void panel.webview.postMessage({ type: 'update', text: normalizeEol(document.getText()) });
    };

    const sendSettings = () => {
      const config = vscode.workspace.getConfiguration('markdownmonkey', document.uri);
      void panel.webview.postMessage({ type: 'settings', mermaidSyntax: config.get('mermaidSyntax', 'auto') });
    };

    // Answers an image request; the webview inserts whatever comes back.
    const reply = (id: number, work: () => Promise<InsertedImage[]>) => {
      work().then(
        (images) => panel.webview.postMessage({ type: 'images', id, images }),
        (error: unknown) => {
          void vscode.window.showErrorMessage(`Could not add the image: ${error instanceof Error ? error.message : String(error)}`);
          void panel.webview.postMessage({ type: 'images', id, images: [] });
        },
      );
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
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('markdownmonkey.mermaidSyntax', document.uri)) {
          sendSettings();
        }
      }),
      panel.onDidChangeViewState(trackActive),
      panel.webview.onDidReceiveMessage(async (message: WebviewMessage) => {
        switch (message.type) {
          case 'ready':
            sendSettings();
            sendDocument();
            break;
          case 'edit':
            pendingText = message.text;
            await this.replaceDocument(document, message.text);
            break;
          case 'openLink':
            await this.openLink(document, message.href);
            break;
          case 'saveImages':
            reply(message.id, () => saveImageFiles(document, message.files));
            break;
          case 'linkImages':
            reply(message.id, () => linkImageUris(document, message.uris.map((u) => vscode.Uri.parse(u))));
            break;
          case 'pickImages':
            reply(message.id, () => pickImages(document));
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

  private getHtml(webview: vscode.Webview, mediaRoot: vscode.Uri, folder: vscode.Uri | undefined): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'webview.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, 'webview.css'));
    const nonce = getNonce();
    // Relative image paths in the note are resolved against this.
    const documentBase = folder ? `${webview.asWebviewUri(folder).toString().replace(/\/$/, '')}/` : '';

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} https: data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${styleUri}" rel="stylesheet">
  <title>Markdown Monkey</title>
</head>
<body data-document-base="${escapeAttribute(documentBase)}">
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

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
