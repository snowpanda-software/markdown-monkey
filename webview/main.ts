import { createEditor, ensureTrailingNewline, getMarkdown as serialize } from './editor';
import { buildToolbar } from './toolbar';
import { parseDiagram, serializeDiagram } from './diagrams';
import { setMermaidSyntax } from './mermaid';
import type { ImageHost, InsertedImage } from './image';

interface VsCodeApi {
  postMessage(message: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

const EDIT_DEBOUNCE_MS = 200;

// Images: the extension stores them next to the note and answers with the
// markdown src; relative srcs are shown through the note folder's webview URI.
const pendingImageRequests = new Map<number, { resolve: (images: InsertedImage[]) => void }>();
let nextImageRequest = 1;
const documentBase: string | undefined = document.body.dataset.documentBase || undefined;

function requestImages(message: Record<string, unknown>, transfer?: unknown): Promise<InsertedImage[]> {
  const id = nextImageRequest++;
  return new Promise((resolve) => {
    pendingImageRequests.set(id, { resolve });
    vscode.postMessage({ ...message, id, ...(transfer as object) });
  });
}

const imageHost: ImageHost = {
  resolveSrc(src) {
    if (!documentBase || /^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) {
      return src;
    }
    try {
      return new URL(src, documentBase).href;
    } catch {
      return src;
    }
  },
  async saveFiles(files) {
    const payload = await Promise.all(files.map(async (file) => ({
      name: file.name,
      type: file.type,
      data: new Uint8Array(await file.arrayBuffer()),
    })));
    return requestImages({ type: 'saveImages' }, { files: payload });
  },
  linkUris: (uris) => requestImages({ type: 'linkImages', uris }),
  pickImages: () => requestImages({ type: 'pickImages' }),
};

const editor = createEditor(document.getElementById('editor')!, () => scheduleEdit(), { images: imageHost });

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
  if (message?.type === 'images') {
    pendingImageRequests.get(message.id)?.resolve(message.images ?? []);
    pendingImageRequests.delete(message.id);
    return;
  }
  if (message?.type === 'settings') {
    setMermaidSyntax(message.mermaidSyntax);
    // A changed setting is applied to the open document straight away (it is
    // sent before the document on load, so a file is not changed by opening it).
    if (loaded) {
      vscode.postMessage({ type: 'edit', text: ensureTrailingNewline(getMarkdown()) });
    }
    return;
  }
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
(window as any).__markdownmonkey = { editor, getMarkdown, flushEdit, diagrams: { parseDiagram, serializeDiagram } };
