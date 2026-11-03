import { Extension } from '@tiptap/core';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { DOMSerializer, type Node as PMNode } from '@tiptap/pm/model';

// Tables, stored as GitHub-flavored markdown:
//
//   | Name | Qty |
//   | :--- | ---: |
//   | Milk | 2 |
//
// GFM cells hold one line of inline text, so cells here hold a single
// paragraph, Enter inserts a line break (saved as <br>), and the first row is
// always the header row. Column alignment (:---, :---:, ---:) is kept.
// A table that markdown can't express (merged cells, from pasted HTML) is
// saved as HTML instead.

type Align = 'left' | 'center' | 'right' | null;

type SerializerState = {
  inTable: boolean;
  write(text: string): void;
  text(text: string, escape?: boolean): void;
  esc(text: string, startOfLine?: boolean): string;
  ensureNewLine(): void;
  closeBlock(node: unknown): void;
  renderInline(node: PMNode): void;
};

// Cells only hold a paragraph; extension-table already keeps `align`.
const cellOptions = { content: 'paragraph' };

const MarkdownTableCell = TableCell.extend(cellOptions);
const MarkdownTableHeader = TableHeader.extend(cellOptions);

function delimiter(align: Align): string {
  switch (align) {
    case 'left': return ':---';
    case 'center': return ':---:';
    case 'right': return '---:';
    default: return '---';
  }
}

function canBeMarkdown(table: PMNode): boolean {
  let ok = true;
  table.forEach((row) => {
    if (row.childCount !== table.firstChild!.childCount) {
      ok = false;
    }
    row.forEach((cell) => {
      if (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1) {
        ok = false;
      }
    });
  });
  return ok;
}

function serializeAsHtml(state: SerializerState, node: PMNode): void {
  // Cloned: Chromium can keep an empty style="" on the original after removeAttribute.
  const dom = DOMSerializer.fromSchema(node.type.schema).serializeNode(node).cloneNode(true) as HTMLElement;
  // Drop editor-only markup (column widths) so the file stays clean.
  dom.querySelectorAll('colgroup').forEach((el) => el.remove());
  dom.removeAttribute('style');
  dom.removeAttribute('class');
  state.write(dom.outerHTML);
  state.closeBlock(node);
}

const MarkdownTable = Table.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: SerializerState, node: PMNode) {
          if (!canBeMarkdown(node)) {
            serializeAsHtml(state, node);
            return;
          }
          // A "|" in cell text would split the cell, so escape it (GFM wants
          // this inside code spans too).
          const text = state.text;
          state.text = (value: string, escape?: boolean) => {
            const escaped = escape === false ? value : state.esc(value);
            text.call(state, escaped.replace(/\|/g, '\\|'), false);
          };
          state.inTable = true;
          node.forEach((row, _offset, rowIndex) => {
            state.write('|');
            row.forEach((cell) => {
              state.write(' ');
              if (cell.textContent.trim() || cell.firstChild?.childCount) {
                state.renderInline(cell.firstChild!);
              }
              state.write(' |');
            });
            state.ensureNewLine();
            if (rowIndex === 0) {
              const cells: string[] = [];
              row.forEach((cell) => cells.push(delimiter(cell.attrs.align)));
              state.write(`| ${cells.join(' | ')} |`);
              state.ensureNewLine();
            }
          });
          state.inTable = false;
          state.text = text;
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
}).configure({ resizable: false });

// A cell is one line in markdown, so Enter adds a line break instead of a paragraph.
const TableLineBreaks = Extension.create({
  name: 'tableLineBreaks',
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => (editor.isActive('tableCell') || editor.isActive('tableHeader')
        ? editor.commands.setHardBreak()
        : false),
    };
  },
});

export const tables = [MarkdownTable, TableRow, MarkdownTableHeader, MarkdownTableCell, TableLineBreaks];
