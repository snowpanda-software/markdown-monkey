import * as vscode from 'vscode';
import { MarkdownEditorProvider } from './markdownEditorProvider';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    MarkdownEditorProvider.register(context),

    vscode.commands.registerCommand('markdownmonkey.openEditor', (uri?: vscode.Uri) => {
      const target = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (target) {
        void vscode.commands.executeCommand('vscode.openWith', target, MarkdownEditorProvider.viewType);
      }
    }),

    vscode.commands.registerCommand('markdownmonkey.openSource', (uri?: vscode.Uri) => {
      const target = uri ?? MarkdownEditorProvider.activeDocumentUri;
      if (target) {
        void vscode.commands.executeCommand('vscode.openWith', target, 'default');
      }
    }),
  );
}

export function deactivate(): void {}
