import { Node as TiptapNode, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

// Table of contents: a block that lists the document's headings and keeps
// itself up to date. It is saved between the markers markdown-toc and other
// tools use, as a plain list of links to GitHub-style heading anchors, so it
// reads well and its links work on GitHub and in VS Code's preview:
//
//   <!-- toc -->
//   - [Install](#install)
//     - [On Android](#on-android)
//   <!-- tocstop -->
//
// The list between the markers is regenerated on every save, so edits to it
// by hand are replaced.

export interface TocEntry {
  level: number;
  text: string;
  slug: string;
}

type SerializerState = {
  write(text: string): void;
  ensureNewLine(): void;
  closeBlock(node: unknown): void;
};

type MarkdownIt = {
  core: { ruler: { push(name: string, fn: (state: { tokens: Token[] }) => void): void } };
  __tocRule?: boolean;
};
type Token = { type: string; content: string; level: number };

const START = /^<!--\s*toc\s*-->$/i;
const STOP = /^<!--\s*tocstop\s*-->$/i;
const PLACEHOLDER = '<nav data-type="table-of-contents"></nav>\n';

/** GitHub's heading anchor: lowercase, punctuation dropped, spaces to hyphens. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

export function headings(doc: PMNode): TocEntry[] {
  const entries: TocEntry[] = [];
  const seen = new Map<string, number>();
  doc.descendants((node) => {
    if (node.type.name !== 'heading') {
      return true;
    }
    const text = node.textContent.trim();
    if (text) {
      const base = slugify(text);
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      entries.push({ level: node.attrs.level, text, slug: count ? `${base}-${count}` : base });
    }
    return false;
  });
  return entries;
}

/** Nesting depth of each entry, so a document that starts at ## isn't indented. */
function depths(entries: TocEntry[]): number[] {
  const stack: number[] = [];
  return entries.map(({ level }) => {
    while (stack.length && stack[stack.length - 1] >= level) {
      stack.pop();
    }
    stack.push(level);
    return stack.length - 1;
  });
}

function escapeLinkText(text: string): string {
  return text.replace(/[\\[\]]/g, (c) => `\\${c}`);
}

export function tocMarkdown(entries: TocEntry[]): string {
  const levels = depths(entries);
  return entries
    .map((entry, i) => `${'  '.repeat(levels[i])}- [${escapeLinkText(entry.text)}](#${entry.slug})`)
    .join('\n');
}

/** markdown-it rule: replace <!-- toc --> … <!-- tocstop --> with the block. */
function tocRule(state: { tokens: Token[] }): void {
  const tokens = state.tokens;
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i].type !== 'html_block' || !START.test(tokens[i].content.trim())) {
      continue;
    }
    const stop = tokens.findIndex((t, j) => j > i && t.type === 'html_block' && t.level === tokens[i].level && STOP.test(t.content.trim()));
    if (stop === -1) {
      continue;
    }
    tokens[i].content = PLACEHOLDER;
    tokens.splice(i + 1, stop - i);
  }
}

function findHeadingPos(doc: PMNode, index: number): number | undefined {
  let seen = 0;
  let found: number | undefined;
  doc.descendants((node, pos) => {
    if (found !== undefined) {
      return false;
    }
    if (node.type.name !== 'heading') {
      return true;
    }
    if (node.textContent.trim() && seen++ === index) {
      found = pos;
    }
    return false;
  });
  return found;
}

export const TableOfContents = TiptapNode.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  parseHTML: () => [{ tag: 'nav[data-type="table-of-contents"]' }],
  renderHTML: () => ['nav', { 'data-type': 'table-of-contents' }],

  addStorage() {
    return {
      markdown: {
        serialize(this: { editor: Editor }, state: SerializerState, node: unknown) {
          const list = tocMarkdown(headings(this.editor.state.doc));
          state.write('<!-- toc -->');
          state.ensureNewLine();
          if (list) {
            state.write(list);
            state.ensureNewLine();
          }
          state.write('<!-- tocstop -->');
          state.closeBlock(node);
        },
        parse: {
          setup(markdownit: MarkdownIt) {
            // setup runs before every parse; add the rule once.
            if (!markdownit.__tocRule) {
              markdownit.__tocRule = true;
              markdownit.core.ruler.push('table_of_contents', tocRule);
            }
          },
        },
      },
    };
  },

  addNodeView() {
    return ({ editor, getPos }) => {
      const dom = document.createElement('nav');
      dom.className = 'toc';
      dom.dataset.type = 'table-of-contents';
      dom.contentEditable = 'false';
      dom.setAttribute('aria-label', 'Table of contents');

      const caption = document.createElement('div');
      caption.className = 'toc-caption';
      caption.textContent = 'Contents';
      const body = document.createElement('div');
      body.className = 'toc-body';
      dom.append(caption, body);

      let rendered = '';
      const render = () => {
        const entries = headings(editor.state.doc);
        const signature = JSON.stringify(entries);
        if (signature === rendered) {
          return;
        }
        rendered = signature;
        if (!entries.length) {
          const empty = document.createElement('p');
          empty.className = 'toc-empty';
          empty.textContent = 'Add headings and they will be listed here.';
          body.replaceChildren(empty);
          return;
        }
        const levels = depths(entries);
        const root = document.createElement('ul');
        const lists: HTMLUListElement[] = [root];
        entries.forEach((entry, i) => {
          const depth = levels[i];
          while (lists.length > depth + 1) {
            lists.pop();
          }
          while (lists.length < depth + 1) {
            const parent = lists[lists.length - 1];
            const nested = document.createElement('ul');
            (parent.lastElementChild ?? parent.appendChild(document.createElement('li'))).append(nested);
            lists.push(nested);
          }
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = `#${entry.slug}`;
          a.textContent = entry.text;
          a.dataset.index = String(i);
          li.append(a);
          lists[lists.length - 1].append(li);
        });
        body.replaceChildren(root);
      };

      // Clicking an entry jumps to its heading; clicking elsewhere selects the block.
      dom.addEventListener('mousedown', (e) => {
        e.preventDefault();
        const link = (e.target as HTMLElement).closest('a');
        const { view } = editor;
        if (link) {
          const pos = findHeadingPos(view.state.doc, Number(link.dataset.index));
          if (pos !== undefined) {
            const heading = view.state.doc.nodeAt(pos)!;
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + heading.nodeSize - 1)));
            view.focus();
            (view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }
          return;
        }
        const pos = typeof getPos === 'function' ? getPos() : undefined;
        if (pos !== undefined) {
          view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
          view.focus();
        }
      });
      dom.addEventListener('click', (e) => e.preventDefault());

      const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
        if (transaction.docChanged) {
          render();
        }
      };
      editor.on('transaction', onTransaction);
      render();
      return {
        dom,
        ignoreMutation: () => true,
        stopEvent: (e: Event) => e.type.startsWith('mouse') || e.type === 'click',
        destroy: () => editor.off('transaction', onTransaction),
      };
    };
  },
});

/** Position of the document's table of contents, if it has one. */
export function findToc(doc: PMNode): number | undefined {
  let found: number | undefined;
  doc.descendants((node, pos) => {
    if (found !== undefined) {
      return false;
    }
    if (node.type.name === 'tableOfContents') {
      found = pos;
      return false;
    }
    return true;
  });
  return found;
}

/** Toolbar action: insert a table of contents, or go to the existing one. */
export function insertOrSelectToc(editor: Editor): boolean {
  const pos = findToc(editor.state.doc);
  if (pos === undefined) {
    return editor.chain().focus().insertContent({ type: 'tableOfContents' }).run();
  }
  const ok = editor.chain().focus().setNodeSelection(pos).run();
  (editor.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
  return ok;
}
