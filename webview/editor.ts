import { Editor, Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Markdown } from 'tiptap-markdown';
import { collapsibleSections } from './details';
import { tables } from './table';
import { textColor } from './color';


// Tiptap's StarterKit doesn't include a color extension, so we add one for text color support.
const TextColor = Extension.create({
  name: 'textColor',
  addOptions() {
    return {
      colors: ['#000000', '#e60000', '#ff9500', '#f2c94c', '#23d160', '#00d8d6', '#007bff', '#a333c8', '#ffffff'],
    };
  },
  addAttributes() {
    return {
      textColor: {
        default: null,
        parseHTML: element => element.style.color || element.getAttribute('style')?.match(/color:\s*([^;]+);/)?.[1]?.trim(),
        renderHTML: attributes => {
          if (!attributes.textColor) return {};
          return { style: `color: ${attributes.textColor}` };
        },
      },
    };
  },
  addCommands() {
    return {
      textColor: attrs => ({ chain }) => {
        return chain().focus().setTextColor(attrs.textColor).run();
      },
      unsetTextColor: () => ({ chain }) => {
        return chain().focus().unsetTextColor().run();
      },
    };
  },
  addKeyboardShortcuts() {
    return {};
  },
});
// Editor setup shared by the VS Code webview and the Android app.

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

export function createEditor(element: HTMLElement, onUpdate: () => void): Editor {
  return new Editor({
    element,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4, 5, 6] },
        link: { openOnClick: false, autolink: true },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TightTaskLists,
      TextColor,
      ...collapsibleSections,
      ...tables,
      ...textColor,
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
