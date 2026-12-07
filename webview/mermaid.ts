import { Extension, textblockTypeInputRule } from '@tiptap/core';
import CodeBlock from '@tiptap/extension-code-block';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { canEditVisually, openDiagramEditor } from './diagrams';

// Mermaid diagrams, stored either as a GitHub-style fence or as a ::: container
// block (the form Azure DevOps wikis use):
//
//   ```mermaid              :::mermaid
//   flowchart TD            flowchart TD
//     A --> B                 A --> B
//   ```                     :::
//
// Each diagram remembers which of the two it was written with (its "fence"
// attribute). The markdownmonkey.mermaidSyntax setting decides how diagrams
// are saved: "auto" keeps each one as it was (new diagrams follow the
// document's other diagrams, else ```), "backticks" and "colons" save them all
// in that form.
//
// In the editor a diagram is an ordinary code block with the language
// "mermaid". A decoration draws the diagram under each one and hides the
// source until the cursor is in it: click a diagram to edit its source, with
// a live preview underneath. Flowcharts and entity relationship diagrams open
// in a visual editor instead (diagrams/editor.ts), with "Source" for the text.
//
// Mermaid is large (megabytes), so it is a separate script (mermaid.js, next
// to the editor bundle) that is only loaded once a document has a diagram.

export const ER_SAMPLE = 'erDiagram\n  CUSTOMER {\n    int id PK\n    string name\n  }\n  ORDER {\n    int id PK\n    int customer_id FK\n    date placed\n  }\n  CUSTOMER ||--o{ ORDER : places';

export const MERMAID_SAMPLE = 'flowchart TD\n  A[Start] --> B{Is it working?}\n  B -->|Yes| C[Great]\n  B -->|No| D[Fix it]\n  D --> B';

const RENDER_DELAY_MS = 250;

export type MermaidFence = '```' | ':::';
export type MermaidSyntax = 'auto' | 'backticks' | 'colons';

let syntax: MermaidSyntax = 'auto';
// The fence of the document's first diagram that has one, kept up to date by
// the MermaidDiagrams plugin; new diagrams follow it in "auto" mode.
let documentFence: MermaidFence | undefined;

export function setMermaidSyntax(value: unknown): void {
  syntax = value === 'backticks' || value === 'colons' ? value : 'auto';
}

/** The fence a diagram added now gets. */
export function newDiagramFence(): MermaidFence {
  if (syntax === 'backticks') return '```';
  if (syntax === 'colons') return ':::';
  return documentFence ?? '```';
}

/** The fence a diagram is saved with. */
function fenceFor(node: PMNode): MermaidFence {
  if (syntax === 'auto' && (node.attrs.fence === '```' || node.attrs.fence === ':::')) {
    return node.attrs.fence;
  }
  return newDiagramFence();
}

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

export function renderDiagram(source: string): Promise<string> {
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

/** The diagram's code block, found from its widget or else by its source. */
function findBlock(view: EditorView, getPos: () => number | undefined, source: string): { from: number; node: PMNode } | undefined {
  const pos = getPos();
  if (pos !== undefined && pos <= view.state.doc.content.size) {
    const node = view.state.doc.resolve(pos).nodeBefore;
    if (node && isMermaid(node) && node.textContent === source) {
      return { from: pos - node.nodeSize, node };
    }
  }
  let found: { from: number; node: PMNode } | undefined;
  view.state.doc.descendants((node, from) => {
    if (!found && isMermaid(node) && node.textContent === source) {
      found = { from, node };
    }
    return !found;
  });
  return found;
}

function replaceSource(view: EditorView, block: { from: number; node: PMNode }, source: string): void {
  const start = block.from + 1;
  const tr = view.state.tr.replaceWith(start, start + block.node.content.size, source ? view.state.schema.text(source) : []);
  view.dispatch(tr);
}

/** Puts the cursor at the end of the diagram's source, showing it for editing. */
function editSource(view: EditorView, block: { from: number; node: PMNode }): void {
  const end = block.from + block.node.nodeSize - 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)).scrollIntoView());
  view.focus();
}

export function openVisualEditor(view: EditorView, getPos: () => number | undefined, source: string): boolean {
  return openDiagramEditor({
    source,
    render: renderDiagram,
    onDone: (next) => {
      const block = findBlock(view, getPos, source);
      if (block) {
        replaceSource(view, block, next);
      }
      view.focus();
    },
    onEditSource: (next) => {
      let block = findBlock(view, getPos, source);
      if (block && next !== undefined) {
        replaceSource(view, block, next);
        block = findBlock(view, () => block!.from + next.length + 2, next);
      }
      if (block) {
        editSource(view, block);
      }
    },
  });
}

function diagramWidget(view: EditorView, getPos: () => number | undefined, source: string, editing: boolean): HTMLElement {
  const visual = canEditVisually(source);
  const el = document.createElement('div');
  el.className = 'mermaid-diagram';
  el.contentEditable = 'false';
  el.setAttribute('role', 'button');
  el.title = visual && !editing ? 'Edit diagram' : 'Edit diagram source';
  el.setAttribute('aria-label', `Mermaid diagram (click to edit${visual && !editing ? '' : ' its source'})`);
  if (editing && lastEditedSvg) {
    el.innerHTML = lastEditedSvg;
    el.classList.add('is-stale');
  }

  const toSource = () => {
    const block = findBlock(view, getPos, source);
    if (block) {
      editSource(view, block);
    }
  };

  // Clicking a flowchart or ER diagram opens the visual editor; others (and a
  // diagram whose source is open) put the cursor at the end of the source.
  el.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if ((e.target as Element).closest?.('.mermaid-actions')) {
      return;
    }
    if (!(visual && !editing && openVisualEditor(view, getPos, source))) {
      toSource();
    }
  });

  // Hover buttons: the visual editor and the source.
  const actions = document.createElement('div');
  actions.className = 'mermaid-actions';
  const action = (label: string, title: string, run: () => void) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.title = title;
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      run();
    });
    actions.append(button);
  };
  if (visual) {
    action('✎ Edit', 'Edit the diagram visually', () => {
      if (!openVisualEditor(view, getPos, source)) {
        toSource();
      }
    });
  }
  if (!editing) {
    action('</> Source', 'Edit the Mermaid source', toSource);
  }
  el.prepend(actions);

  const show = (svg: string) => {
    el.classList.remove('is-stale', 'has-error');
    el.innerHTML = svg;
    el.prepend(actions);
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
    el.replaceChildren(actions, box);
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
  let firstFence: MermaidFence | undefined;
  doc.descendants((node, pos) => {
    if (!isMermaid(node)) {
      return true;
    }
    firstFence ??= node.attrs.fence ?? undefined;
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
  documentFence = firstFence;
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

// ---- Markdown: the :::mermaid container ----

// The parts of markdown-it used here (tiptap-markdown bundles markdown-it).
type StateBlock = {
  src: string;
  bMarks: number[];
  eMarks: number[];
  tShift: number[];
  sCount: number[];
  blkIndent: number;
  line: number;
  push(type: string, tag: string, nesting: number): Token;
  getLines(begin: number, end: number, indent: number, keepLastLF: boolean): string;
};
type Token = {
  type: string;
  info: string;
  content: string;
  markup: string;
  map: [number, number] | null;
  attrSet(name: string, value: string): void;
};
type BlockRule = (state: StateBlock, startLine: number, endLine: number, silent: boolean) => boolean;
type MarkdownIt = {
  set(options: Record<string, unknown>): void;
  block: { ruler: { before(name: string, ruleName: string, rule: BlockRule, options?: { alt: string[] }): void } };
  core: { ruler: { after(name: string, ruleName: string, rule: (state: { tokens: Token[] }) => void): void } };
  __mermaidContainer?: boolean;
};

const OPEN_RE = /^:::\s*mermaid\s*$/i;
const CLOSE_RE = /^:::\s*$/;

// A markdown-it block rule that reads :::mermaid … ::: as a fence with the
// language "mermaid", so it becomes the same code block as ```mermaid.
function mermaidContainerRule(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) {
    return false;
  }
  const lineText = (line: number) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
  if (!OPEN_RE.test(lineText(startLine))) {
    return false;
  }
  if (silent) {
    return true;
  }
  // Like an unclosed ``` fence, an unclosed block runs to the end of the document.
  let nextLine = startLine + 1;
  let closed = false;
  for (; nextLine < endLine; nextLine++) {
    if (state.sCount[nextLine] < state.blkIndent && lineText(nextLine) !== '') {
      break;
    }
    if (state.sCount[nextLine] - state.blkIndent < 4 && CLOSE_RE.test(lineText(nextLine))) {
      closed = true;
      break;
    }
  }
  const token = state.push('fence', 'code', 0);
  token.info = 'mermaid';
  token.content = state.getLines(startLine + 1, nextLine, state.sCount[startLine], true);
  token.markup = ':::';
  token.map = [startLine, nextLine + (closed ? 1 : 0)];
  state.line = nextLine + (closed ? 1 : 0);
  return true;
}

// Marks each Mermaid fence with how it was written (data-fence on its <code>),
// so the code block's fence attribute can remember it.
function mermaidFenceRule(state: { tokens: Token[] }): void {
  for (const token of state.tokens) {
    if (token.type === 'fence' && token.info.trim().toLowerCase() === 'mermaid') {
      token.attrSet('data-fence', token.markup.startsWith(':') ? ':::' : '```');
    }
  }
}

type SerializerState = {
  write(text: string): void;
  text(text: string, escape?: boolean): void;
  ensureNewLine(): void;
  closeBlock(node: unknown): void;
};

// The editor's code block: saves Mermaid diagrams with their fence (see above)
// and everything else as a ``` fence, as before.
export const MermaidCodeBlock = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      fence: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const value = element.querySelector('code')?.getAttribute('data-fence') ?? element.getAttribute('data-fence');
          return value === '```' || value === ':::' ? value : null;
        },
        renderHTML: (attributes: { fence?: string | null }) => (attributes.fence ? { 'data-fence': attributes.fence } : {}),
      },
    };
  },

  addStorage() {
    const languageClassPrefix = this.options.languageClassPrefix ?? 'language-';
    return {
      markdown: {
        serialize(state: SerializerState, node: PMNode) {
          const language = String(node.attrs.language ?? '');
          const colons = language.toLowerCase() === 'mermaid' && fenceFor(node) === ':::';
          state.write(colons ? ':::mermaid\n' : '```' + language + '\n');
          state.text(node.textContent, false);
          state.ensureNewLine();
          state.write(colons ? ':::' : '```');
          state.closeBlock(node);
        },
        parse: {
          setup(markdownit: MarkdownIt) {
            markdownit.set({ langPrefix: languageClassPrefix });
            // setup runs before every parse; add the rule once.
            if (!markdownit.__mermaidContainer) {
              markdownit.__mermaidContainer = true;
              markdownit.block.ruler.before('fence', 'mermaid_container', mermaidContainerRule, {
                alt: ['paragraph', 'reference', 'blockquote', 'list'],
              });
              markdownit.core.ruler.after('block', 'mermaid_fence', mermaidFenceRule);
            }
          },
          updateDOM(element: HTMLElement) {
            element.innerHTML = element.innerHTML.replace(/\n<\/code><\/pre>/g, '</code></pre>');
          },
        },
      },
    };
  },

  addInputRules() {
    // Typing :::mermaid or ```mermaid and Enter (or a space) starts an empty
    // diagram with that fence. These come first so they win over the plain
    // ``` rule.
    return [
      textblockTypeInputRule({
        find: /^:::mermaid[\s\n]$/i,
        type: this.type,
        getAttributes: () => ({ language: 'mermaid', fence: ':::' }),
      }),
      textblockTypeInputRule({
        find: /^```mermaid[\s\n]$/i,
        type: this.type,
        getAttributes: () => ({ language: 'mermaid', fence: '```' }),
      }),
      ...(this.parent?.() ?? []),
    ];
  },
});
