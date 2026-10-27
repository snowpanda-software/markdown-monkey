import { EditorState } from '@tiptap/pm/state';
import { createEditor, ensureTrailingNewline, getMarkdown as serialize } from '../../webview/editor';
import { buildToolbar } from '../../webview/toolbar';

/** Methods MainActivity exposes to the page through addJavascriptInterface. */
interface AndroidBridge {
  onReady(): void;
  onChange(markdown: string, dirty: boolean): void;
  openLink(href: string): void;
}
declare const VsMarkdownAndroid: AndroidBridge | undefined;

// Lets the page run in a plain browser (tests, debugging) without the app.
const bridge: AndroidBridge = typeof VsMarkdownAndroid !== 'undefined'
  ? VsMarkdownAndroid
  : { onReady() {}, onChange() {}, openLink() {} };

const CHANGE_DEBOUNCE_MS = 200;

const editor = createEditor(document.getElementById('editor')!, () => scheduleChange());

function getMarkdown(): string {
  return ensureTrailingNewline(serialize(editor));
}

// Markdown as of the last open or save; null when that is unknown (a restored
// draft with unsaved changes). The document is dirty when it differs.
let baseline: string | null = getMarkdown();
let changeTimer: ReturnType<typeof setTimeout> | undefined;

function scheduleChange(): void {
  clearTimeout(changeTimer);
  changeTimer = setTimeout(flushChange, CHANGE_DEBOUNCE_MS);
}

function flushChange(): void {
  if (changeTimer === undefined) {
    return;
  }
  clearTimeout(changeTimer);
  changeTimer = undefined;
  report();
}

/** Replaces the document. With `keepDirty`, the new text counts as unsaved changes. */
function load(text: string, keepDirty = false): void {
  clearTimeout(changeTimer);
  changeTimer = undefined;
  editor.commands.setContent(text, { emitUpdate: false });
  // Fresh state so undo can't step back into the previous document.
  editor.view.updateState(EditorState.create({ doc: editor.state.doc, plugins: editor.state.plugins }));
  editor.commands.focus('start');
  baseline = keepDirty ? null : getMarkdown();
  report();
}

function markSaved(markdown: string): void {
  baseline = markdown;
  report();
}

function report(): void {
  const markdown = getMarkdown();
  bridge.onChange(markdown, markdown !== baseline);
}

document.addEventListener('visibilitychange', flushChange);
window.addEventListener('blur', flushChange);

buildToolbar(document.getElementById('toolbar')!, editor, {
  onOpenLink: (href) => bridge.openLink(href),
});

// Called from MainActivity via evaluateJavascript.
(window as any).vsmarkdown = { load, getMarkdown, markSaved, editor };
bridge.onReady();
