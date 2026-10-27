import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';

// Collapsible sections, stored the way GitHub renders them:
//
//   <details>
//   <summary>Title</summary>
//
//   Markdown content…
//
//   </details>
//
// markdown-it passes the tags through as HTML blocks and parses the content
// between them as markdown, so the editor reads this back as the same section.

type SerializerState = {
  write(text: string): void;
  ensureNewLine(): void;
  closeBlock(node: unknown): void;
  renderContent(node: unknown): void;
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const CollapsibleSection = Details.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: SerializerState, node: { attrs: { open?: boolean } }) {
          state.write(node.attrs.open ? '<details open>' : '<details>');
          state.ensureNewLine();
          state.renderContent(node);
          state.ensureNewLine();
          state.write('</details>');
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
}).configure({
  // Keep the expanded/collapsed state in the file (<details open>), like GitHub.
  persist: true,
  HTMLAttributes: { class: 'details' },
});

const CollapsibleSummary = DetailsSummary.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: SerializerState, node: { textContent: string }) {
          state.write(`<summary>${escapeHtml(node.textContent)}</summary>`);
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

const CollapsibleContent = DetailsContent.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: SerializerState, node: unknown) {
          state.renderContent(node);
          state.closeBlock(node);
        },
        parse: {},
      },
    };
  },
});

export const collapsibleSections = [CollapsibleSection, CollapsibleSummary, CollapsibleContent];
