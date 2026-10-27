import { createEditor, ensureTrailingNewline, getMarkdown as serialize } from './editor';
import { buildToolbar } from './toolbar';

interface VsCodeApi {
  postMessage(message: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

const EDIT_DEBOUNCE_MS = 200;

const editor = createEditor(document.getElementById('editor')!, () => scheduleEdit());

function getMarkdown(): string {
  return serialize(editor);
}

// Webview -> document sync. Debounced so typing doesn't flood the extension.
let editTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleEdit(): void {
  clearTimeout(editTimer);
  editTimer = setTimeout(flushEdit, EDIT_DEBOUNCE_MS);
}

function flushEdit(): void {
  if (editTimer === undefined) {
    return;
  }
  clearTimeout(editTimer);
  editTimer = undefined;
  vscode.postMessage({ type: 'edit', text: ensureTrailingNewline(getMarkdown()) });
}

// Document -> webview sync (initial load and external changes).
let loaded = false;

window.addEventListener('message', (event: MessageEvent) => {
  const message = event.data;
  if (message?.type !== 'update') {
    return;
  }
  const text: string = message.text;
  if (loaded && ensureTrailingNewline(getMarkdown()) === ensureTrailingNewline(text)) {
    return;
  }
  const { from, to } = editor.state.selection;
  editor
    .chain()
    .setMeta('addToHistory', loaded)
    .setContent(text, { emitUpdate: false })
    .run();
  if (loaded) {
    const max = editor.state.doc.content.size;
    editor.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
  } else {
    editor.commands.focus('start');
  }
  loaded = true;
});

// Make sure pending edits land before VS Code handles Save.
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    flushEdit();
  }
}, true);
window.addEventListener('blur', flushEdit);

// Ctrl/Cmd+click opens links, like in the regular text editor.
document.getElementById('editor')!.addEventListener('click', (e) => {
  const anchor = (e.target as HTMLElement).closest('a');
  if (anchor && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    vscode.postMessage({ type: 'openLink', href: anchor.getAttribute('href') });
  }
});

buildToolbar(document.getElementById('toolbar')!, editor);
vscode.postMessage({ type: 'ready' });

// Exposed for automated tests.
(window as any).__vsmarkdown = { editor, getMarkdown, flushEdit };
