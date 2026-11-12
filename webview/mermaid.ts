import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

// Mermaid diagrams, stored the way GitHub renders them: a fenced code block
// with the language "mermaid".
//
//   ```mermaid
//   flowchart TD
//     A --> B
//   ```
//
// They stay ordinary code blocks in the editor, so the markdown round-trips
// unchanged. A decoration draws the diagram under each one and hides the
// source until the cursor is in it: click a diagram to edit its source, with
// a live preview underneath.
//
// Mermaid is large (megabytes), so it is a separate script (mermaid.js, next
// to the editor bundle) that is only loaded once a document has a diagram.

export const MERMAID_SAMPLE = 'flowchart TD\n  A[Start] --> B{Is it working?}\n  B -->|Yes| C[Great]\n  B -->|No| D[Fix it]\n  D --> B';

const RENDER_DELAY_MS = 250;

interface MermaidApi {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
}

// The editor bundle's own <script>, read while it runs, locates mermaid.js and
// carries the nonce VS Code's content security policy requires.
const editorScript = document.currentScript as HTMLScriptElement | null;

let mermaidPromise: Promise<MermaidApi> | undefined;
let initializedTheme: string | undefined;

function loadMermaid(): Promise<MermaidApi> {
  mermaidPromise ??= new Promise<MermaidApi>((resolve, reject) => {
    const existing = (window as any).mermaid as MermaidApi | undefined;
    if (existing) {
      resolve(existing);
      return;
    }
    const script = document.createElement('script');
    script.src = new URL('mermaid.js', editorScript?.src ?? document.baseURI).href;
    if (editorScript?.nonce) {
      script.nonce = editorScript.nonce;
    }
    script.onload = () => resolve((window as any).mermaid);
    script.onerror = () => reject(new Error('Could not load the diagram renderer.'));
    document.head.append(script);
  });
  return mermaidPromise;
}

function theme(): string {
  const classes = document.body.classList;
  if (classes.contains('vscode-light') || classes.contains('vscode-high-contrast-light')) {
    return 'default';
  }
  if (classes.contains('vscode-dark') || classes.contains('vscode-high-contrast')) {
    return 'dark';
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'default';
}

// Mermaid renders through a shared scratch element, so render one at a time.
let queue: Promise<unknown> = Promise.resolve();
let renderCount = 0;
const svgCache = new Map<string, string>();

function renderDiagram(source: string): Promise<string> {
  const key = `${theme()}\n${source}`;
  const cached = svgCache.get(key);
  if (cached !== undefined) {
    return Promise.resolve(cached);
  }
  const result = queue.then(async () => {
    const mermaid = await loadMermaid();
    const currentTheme = theme();
    if (initializedTheme !== currentTheme) {
      mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: currentTheme });
      initializedTheme = currentTheme;
    }
    const id = `mermaid-diagram-${++renderCount}`;
    try {
      const { svg } = await mermaid.render(id, source);
      if (svgCache.size > 50) {
        svgCache.clear();
      }
      svgCache.set(key, svg);
      return svg;
    } finally {
      // A failed render can leave its scratch element behind.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  });
  queue = result.catch(() => undefined);
  return result;
}

export function isMermaid(node: PMNode): boolean {
  return node.type.name === 'codeBlock' && String(node.attrs.language ?? '').toLowerCase() === 'mermaid';
}

// While a diagram's source is being edited its preview is rebuilt on every
// keystroke; start each new preview from the last one to avoid a flash.
let lastEditedSvg = '';

function diagramWidget(view: EditorView, getPos: () => number | undefined, source: string, editing: boolean): HTMLElement {
  const el = document.createElement('div');
  el.className = 'mermaid-diagram';
  el.contentEditable = 'false';
  el.setAttribute('role', 'button');
  el.title = 'Edit diagram';
  el.setAttribute('aria-label', 'Mermaid diagram (click to edit)');
  if (editing && lastEditedSvg) {
    el.innerHTML = lastEditedSvg;
    el.classList.add('is-stale');
  }

  // Clicking the diagram puts the cursor at the end of its source.
  el.addEventListener('mousedown', (e) => {
    e.preventDefault();
    const pos = getPos();
    if (pos === undefined) {
      return;
    }
    // The widget sits right after its code block, so pos - 1 is the block's last text position.
    const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos - 1));
    view.dispatch(tr.scrollIntoView());
    view.focus();
  });

  const show = (svg: string) => {
    el.classList.remove('is-stale', 'has-error');
    el.innerHTML = svg;
    if (editing) {
      lastEditedSvg = svg;
    }
  };
  const showError = (message: string) => {
    el.classList.remove('is-stale');
    el.classList.add('has-error');
    const box = document.createElement('div');
    box.className = 'mermaid-error';
    box.textContent = source.trim() ? `Diagram error: ${message}` : 'Empty diagram: click to add Mermaid source.';
    el.replaceChildren(box);
    if (editing) {
      lastEditedSvg = '';
    }
  };

  const render = () => {
    if (!source.trim()) {
      showError('');
      return;
    }
    renderDiagram(source).then(show, (err) => showError(String(err?.message ?? err).split('\n')[0]));
  };
  if (editing && !svgCache.has(`${theme()}\n${source}`)) {
    setTimeout(() => {
      if (el.isConnected) {
        render();
      }
    }, RENDER_DELAY_MS);
  } else {
    render();
  }
  return el;
}

function hashString(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

const mermaidKey = new PluginKey('mermaidDiagrams');

function decorations(doc: PMNode, selection: { from: number; to: number }): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!isMermaid(node)) {
      return true;
    }
    const end = pos + node.nodeSize;
    const editing = selection.from > pos && selection.to < end;
    decos.push(Decoration.node(pos, end, { class: editing ? 'mermaid-source is-editing' : 'mermaid-source' }));
    const source = node.textContent;
    decos.push(Decoration.widget(end, (view, getPos) => diagramWidget(view, getPos, source, editing), {
      side: -1,
      // Same key, same DOM: diagrams only re-render when their source changes.
      key: `mermaid-${editing ? 'edit' : 'view'}-${theme()}-${hashString(source)}`,
      ignoreSelection: true,
      stopEvent: () => true,
    }));
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export const MermaidDiagrams = Extension.create({
  name: 'mermaidDiagrams',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: mermaidKey,
        state: {
          init: (_config, state) => decorations(state.doc, state.selection),
          apply: (tr, old, oldState, newState) => {
            if (!tr.docChanged && !tr.selectionSet) {
              return old;
            }
            return decorations(newState.doc, newState.selection);
          },
        },
        props: {
          decorations: (state) => mermaidKey.getState(state),
        },
      }),
    ];
  },
});
