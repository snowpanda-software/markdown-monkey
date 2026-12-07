import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Markdown } from 'tiptap-markdown';
import { collapsibleSections } from './details';
import { tables } from './table';
import { textColor } from './color';
import { MermaidCodeBlock, MermaidDiagrams } from './mermaid';
import { TableOfContents } from './toc';
import { Images, type ImageHost } from './image';

// Editor setup for the VS Code webview.

// tiptap-markdown only tracks "tight" (no blank lines between items) for bullet
// and ordered lists; give task lists the same attribute so they round-trip.
const TightTaskLists = Extension.create({
  name: 'tightTaskLists',
  addGlobalAttributes: () => [{
    types: ['taskList'],
    attributes: {
      tight: {
        default: true,
        parseHTML: (element) => element.getAttribute('data-tight') === 'true' || !element.querySelector('p'),
        renderHTML: (attributes) => ({ 'data-tight': attributes.tight ? 'true' : null }),
      },
    },
  }],
});

export interface EditorOptions {
  /** How images are shown and added; see image.ts. */
  images?: ImageHost;
}

export function createEditor(element: HTMLElement, onUpdate: () => void, options: EditorOptions = {}): Editor {
  return new Editor({
    element,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: { openOnClick: false, autolink: true },
        // Replaced by MermaidCodeBlock, which also handles :::mermaid diagrams.
        codeBlock: false,
      }),
      MermaidCodeBlock,
      TaskList,
      TaskItem.configure({ nested: true }),
      TightTaskLists,
      ...collapsibleSections,
      ...tables,
      ...textColor,
      MermaidDiagrams,
      TableOfContents,
      Images.configure({ host: options.images ?? {} }),
      Markdown.configure({
        // Markdown has no underline or color syntax, so underline is stored as
        // <u>…</u> and text color as <span style="color: …">…</span>.
        html: true,
        tightLists: true,
        bulletListMarker: '-',
        linkify: true,
        transformPastedText: true,
      }),
    ],
    editorProps: {
      attributes: { class: 'markdown-body', spellcheck: 'true' },
    },
    onUpdate,
  });
}

export function getMarkdown(editor: Editor): string {
  return (editor.storage as any).markdown.getMarkdown();
}

export function ensureTrailingNewline(text: string): string {
  return text.length === 0 || text.endsWith('\n') ? text : text + '\n';
}
