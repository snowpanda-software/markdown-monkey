import type { Editor } from '@tiptap/core';
import { textColors, toHexColor } from './color';
import { ER_SAMPLE, MERMAID_SAMPLE, newDiagramFence } from './mermaid';
import { findToc, insertOrSelectToc } from './toc';
import { canAddImages, pickAndInsertImages } from './image';

interface ButtonSpec {
  label: string;
  title: string;
  className?: string;
  run: (editor: Editor) => void;
  isActive?: (editor: Editor) => boolean;
  isEnabled?: (editor: Editor) => boolean;
  /** Checked once, when the toolbar is built. */
  isVisible?: (editor: Editor) => boolean;
}

export interface ToolbarOptions {
  /** Adds an "Open" button to the link form, for hosts without Ctrl/Cmd+click. */
  onOpenLink?: (href: string) => void;
}

const isMac = navigator.platform.toUpperCase().includes('MAC');
const mod = isMac ? '⌘' : 'Ctrl+';

const groups: ButtonSpec[][] = [
  [
    { label: '↶', title: `Undo (${mod}Z)`, run: (e) => e.chain().focus().undo().run(), isEnabled: (e) => e.can().undo() },
    { label: '↷', title: `Redo (${mod}Shift+Z)`, run: (e) => e.chain().focus().redo().run(), isEnabled: (e) => e.can().redo() },
  ],
  [
    { label: 'B', title: `Bold (${mod}B)`, className: 'fmt-bold', run: (e) => e.chain().focus().toggleBold().run(), isActive: (e) => e.isActive('bold') },
    { label: 'I', title: `Italic (${mod}I)`, className: 'fmt-italic', run: (e) => e.chain().focus().toggleItalic().run(), isActive: (e) => e.isActive('italic') },
    { label: 'U', title: `Underline (${mod}U)`, className: 'fmt-underline', run: (e) => e.chain().focus().toggleUnderline().run(), isActive: (e) => e.isActive('underline') },
    { label: 'S', title: `Strikethrough (${mod}Shift+S)`, className: 'fmt-strike', run: (e) => e.chain().focus().toggleStrike().run(), isActive: (e) => e.isActive('strike') },
    { label: '</>', title: `Inline code (${mod}E)`, className: 'fmt-code', run: (e) => e.chain().focus().toggleCode().run(), isActive: (e) => e.isActive('code') },
  ],
  [
    { label: '• List', title: 'Bulleted list', run: (e) => e.chain().focus().toggleBulletList().run(), isActive: (e) => e.isActive('bulletList') },
    { label: '1. List', title: 'Numbered list', run: (e) => e.chain().focus().toggleOrderedList().run(), isActive: (e) => e.isActive('orderedList') },
    { label: '☑ Tasks', title: 'Task list', run: (e) => e.chain().focus().toggleTaskList().run(), isActive: (e) => e.isActive('taskList') },
  ],
  [
    { label: '❝', title: 'Quote', run: (e) => e.chain().focus().toggleBlockquote().run(), isActive: (e) => e.isActive('blockquote') },
    { label: '{ }', title: 'Code block', run: (e) => e.chain().focus().toggleCodeBlock().run(), isActive: (e) => e.isActive('codeBlock') },
    { label: '―', title: 'Horizontal rule', run: (e) => e.chain().focus().setHorizontalRule().run() },
    {
      label: '▸ Section',
      title: 'Collapsible section',
      // New sections start expanded, so the wrapped text stays visible.
      run: (e) => (e.isActive('details')
        ? e.chain().focus().unsetDetails().run()
        : e.chain().focus().setDetails().updateAttributes('details', { open: true }).run()),
      isActive: (e) => e.isActive('details'),
    },
    {
      label: '▦ Table',
      title: 'Insert table',
      run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
      isActive: (e) => e.isActive('table'),
      isEnabled: (e) => e.can().insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
    },
    {
      label: '🖼 Image',
      title: 'Insert image',
      run: (e) => void pickAndInsertImages(e),
      isEnabled: (e) => !e.isActive('codeBlock'),
      isVisible: (e) => canAddImages(e),
    },
    {
      label: '◇ Diagram',
      title: 'Insert Mermaid diagram',
      run: (e) => e.chain().focus().insertContent({
        type: 'codeBlock',
        attrs: { language: 'mermaid', fence: newDiagramFence() },
        content: [{ type: 'text', text: MERMAID_SAMPLE }],
      }).run(),
      isEnabled: (e) => !e.isActive('table') && !e.isActive('codeBlock'),
    },
    {
      label: '⊟ Entities',
      title: 'Insert entity relationship diagram',
      run: (e) => e.chain().focus().insertContent({
        type: 'codeBlock',
        attrs: { language: 'mermaid', fence: newDiagramFence() },
        content: [{ type: 'text', text: ER_SAMPLE }],
      }).run(),
      isEnabled: (e) => !e.isActive('table') && !e.isActive('codeBlock'),
    },
    {
      label: '☰ Contents',
      title: 'Table of contents',
      run: (e) => insertOrSelectToc(e),
      isActive: (e) => e.isActive('tableOfContents'),
      isEnabled: (e) => findToc(e.state.doc) !== undefined || !e.isActive('table'),
    },
  ],
];

// Shown only while the cursor is in a table.
const tableButtons: ButtonSpec[] = [
  { label: '+ Row ↑', title: 'Add row above', run: (e) => e.chain().focus().addRowBefore().run(), isEnabled: (e) => e.can().addRowBefore() },
  { label: '+ Row ↓', title: 'Add row below', run: (e) => e.chain().focus().addRowAfter().run() },
  { label: '+ Col ←', title: 'Add column left', run: (e) => e.chain().focus().addColumnBefore().run() },
  { label: '+ Col →', title: 'Add column right', run: (e) => e.chain().focus().addColumnAfter().run() },
  { label: '− Row', title: 'Delete row', run: (e) => e.chain().focus().deleteRow().run(), isEnabled: (e) => e.can().deleteRow() },
  { label: '− Col', title: 'Delete column', run: (e) => e.chain().focus().deleteColumn().run(), isEnabled: (e) => e.can().deleteColumn() },
  { label: '✕ Table', title: 'Delete table', run: (e) => e.chain().focus().deleteTable().run() },
];

export function buildToolbar(root: HTMLElement, editor: Editor, options: ToolbarOptions = {}): void {
  const refreshers: Array<() => void> = [];

  // Block type selector: paragraph or heading level 1–6.
  const select = document.createElement('select');
  select.title = 'Text style';
  select.setAttribute('aria-label', 'Text style');
  select.append(new Option('Paragraph', '0'));
  for (let level = 1; level <= 6; level++) {
    select.append(new Option(`Heading ${level}`, String(level)));
  }
  select.addEventListener('change', () => {
    const level = Number(select.value);
    if (level === 0) {
      editor.chain().focus().setParagraph().run();
    } else {
      editor.chain().focus().setHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 }).run();
    }
  });
  refreshers.push(() => {
    const heading = [1, 2, 3, 4, 5, 6].find((level) => editor.isActive('heading', { level }));
    select.value = String(heading ?? 0);
  });
  root.append(group(select));

  const makeButtons = (specs: ButtonSpec[]) => specs.filter((spec) => spec.isVisible?.(editor) ?? true).map((spec) => {
    const button = makeButton(spec.label, spec.title, spec.className, () => spec.run(editor));
    refreshers.push(() => {
      if (spec.isActive) {
        button.classList.toggle('is-active', spec.isActive(editor));
        button.setAttribute('aria-pressed', String(spec.isActive(editor)));
      }
      button.disabled = spec.isEnabled ? !spec.isEnabled(editor) : false;
    });
    return button;
  });

  for (const [index, specs] of groups.entries()) {
    const el = group(...makeButtons(specs));
    if (index === 1) {
      // Text color sits with the other inline formatting.
      el.append(...buildColorControls(editor, refreshers));
    }
    root.append(el);
  }

  root.append(group(...buildLinkControls(editor, refreshers, options)));

  const tableGroup = group(...makeButtons(tableButtons));
  tableGroup.classList.add('table-controls');
  tableGroup.setAttribute('aria-label', 'Table');
  tableGroup.hidden = true;
  root.append(tableGroup);
  refreshers.push(() => {
    const show = editor.isActive('table');
    if (show && tableGroup.hidden) {
      tableGroup.hidden = false;
      // On a phone the toolbar is one scrolling row; bring the controls into view.
      tableGroup.scrollIntoView?.({ block: 'nearest', inline: 'start' });
    }
    tableGroup.hidden = !show;
  });

  const refresh = () => refreshers.forEach((fn) => fn());
  editor.on('selectionUpdate', refresh);
  editor.on('transaction', refresh);
  refresh();
}

/** Link button plus an inline URL field (window.prompt is not available in webviews). */
function buildLinkControls(editor: Editor, refreshers: Array<() => void>, options: ToolbarOptions): HTMLElement[] {
  const form = document.createElement('form');
  form.className = 'link-form';
  form.hidden = true;
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'https://example.com';
  input.setAttribute('aria-label', 'Link URL');
  const apply = makeButton('Apply', 'Apply link');
  apply.type = 'submit';
  const remove = makeButton('Remove', 'Remove link', undefined, () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    form.hidden = true;
  });
  form.append(input, apply, remove);
  const onOpenLink = options.onOpenLink;
  const open = onOpenLink && makeButton('Open', 'Open link', undefined, () => {
    const href = input.value.trim();
    if (href) {
      onOpenLink(href);
    }
  });
  if (open) {
    form.append(open);
  }

  const toggle = makeButton('🔗', `Link (${mod}K)`, undefined, () => openForm());

  const openForm = () => {
    input.value = editor.getAttributes('link').href ?? '';
    remove.hidden = !editor.isActive('link');
    if (open) {
      open.hidden = !editor.isActive('link');
    }
    form.hidden = false;
    input.focus();
    input.select();
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const href = input.value.trim();
    const chain = editor.chain().focus().extendMarkRange('link');
    if (!href) {
      chain.unsetLink().run();
    } else if (editor.state.selection.empty && !editor.isActive('link')) {
      chain.insertContent({ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
    form.hidden = true;
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      form.hidden = true;
      editor.commands.focus();
    }
  });

  editor.view.dom.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openForm();
    }
  });

  refreshers.push(() => toggle.classList.toggle('is-active', editor.isActive('link')));
  return [toggle, form];
}

/** Text color button plus a palette of preset colors, a custom color and "Default". */
function buildColorControls(editor: Editor, refreshers: Array<() => void>): HTMLElement[] {
  const currentColor = (): string | null => {
    const color = editor.getAttributes('textStyle').color;
    return color ? toHexColor(color) : null;
  };

  const palette = document.createElement('div');
  palette.className = 'color-palette';
  palette.hidden = true;
  palette.setAttribute('role', 'group');
  palette.setAttribute('aria-label', 'Text color');

  const close = () => {
    palette.hidden = true;
    toggle.classList.remove('is-active');
  };
  const apply = (color: string | null) => {
    if (color) {
      editor.chain().focus().setColor(color).run();
    } else {
      editor.chain().focus().unsetColor().run();
    }
    close();
  };

  const swatches = textColors.map(({ name, value }) => {
    const swatch = makeButton('', name, 'color-swatch', () => apply(value));
    swatch.style.setProperty('--swatch', value);
    swatch.dataset.color = value;
    return swatch;
  });

  // The native picker for any other color. It takes focus while open, so
  // the editor selection is restored by focus() when the color is applied.
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.className = 'color-custom';
  custom.title = 'Custom color';
  custom.setAttribute('aria-label', 'Custom color');
  custom.addEventListener('change', () => apply(custom.value));

  const reset = makeButton('Default', 'Default color', undefined, () => apply(null));
  palette.append(reset, ...swatches, custom);

  const toggle = makeButton('A', 'Text color', 'fmt-color', () => {
    if (!palette.hidden) {
      close();
      return;
    }
    custom.value = currentColor() ?? '#000000';
    palette.hidden = false;
    toggle.classList.add('is-active');
    // On a phone the toolbar is one scrolling row; bring the palette into view.
    palette.scrollIntoView?.({ block: 'nearest', inline: 'start' });
  });
  palette.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      close();
      editor.commands.focus();
    }
  });

  refreshers.push(() => {
    const color = currentColor();
    toggle.style.setProperty('--text-color', color ?? 'currentColor');
    for (const swatch of swatches) {
      swatch.classList.toggle('is-active', swatch.dataset.color === color);
    }
  });
  return [toggle, palette];
}

function makeButton(label: string, title: string, className?: string, onClick?: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.title = title;
  button.setAttribute('aria-label', title);
  if (className) {
    button.classList.add(className);
  }
  if (onClick) {
    // mousedown keeps the editor selection while clicking toolbar buttons.
    button.addEventListener('mousedown', (e) => e.preventDefault());
    button.addEventListener('click', onClick);
  }
  return button;
}

function group(...children: HTMLElement[]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'toolbar-group';
  el.append(...children);
  return el;
}
