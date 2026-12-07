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

    vscode.commands.registerCommand('markdownmonkey.setMermaidSyntax', setMermaidSyntax),
  );
}

const mermaidSyntaxChoices = [
  { value: 'auto', label: 'Keep as written', detail: 'Each diagram keeps its own syntax; new diagrams match the others in the file (``` if there are none).' },
  { value: 'backticks', label: '```mermaid', detail: 'GitHub, GitLab, the VS Code preview and most other tools.' },
  { value: 'colons', label: ':::mermaid', detail: 'Azure DevOps wikis.' },
];

/** Picks how Mermaid diagrams are saved, for this workspace (or for all files when no folder is open). */
async function setMermaidSyntax(): Promise<void> {
  const config = vscode.workspace.getConfiguration('markdownmonkey');
  const current = config.get<string>('mermaidSyntax', 'auto');
  const workspace = (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
  const picked = await vscode.window.showQuickPick(
    mermaidSyntaxChoices.map((c) => ({ ...c, description: c.value === current ? '(current)' : undefined })),
    {
      title: 'Save Mermaid diagrams as',
      placeHolder: workspace ? 'Applies to this workspace' : 'Applies to all files (no folder is open)',
    },
  );
  if (picked) {
    await config.update('mermaidSyntax', picked.value, workspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
  }
}

export function deactivate(): void {}
