# VsMarkdown

A simple WYSIWYG markdown editor for Visual Studio Code. Open any `.md` file and
edit it as formatted text, with a toolbar for the common options. The file on
disk stays plain markdown.

## Features

- **Text style**: paragraph or heading level 1–6
- **Bold**, *italic*, <u>underline</u>, ~~strikethrough~~, `inline code`
- Text color: pick from a palette of preset colors or any custom color, saved as `<span style="color: …">`
- Bulleted, numbered and task lists
- Quotes, code blocks and horizontal rules
- Tables: insert, add/remove rows and columns, saved as GitHub-flavored markdown tables
- Collapsible sections (expand/collapse), saved as `<details>` / `<summary>`
- Links (toolbar or `Ctrl/Cmd+K`; `Ctrl/Cmd+click` opens a link)
- Undo / redo
- Uses your VS Code theme colors and fonts
- Two-way sync: changes from other editors, git, etc. show up live

### Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Bold / Italic / Underline | `Ctrl/Cmd+B` / `I` / `U` |
| Strikethrough | `Ctrl/Cmd+Shift+S` |
| Inline code | `Ctrl/Cmd+E` |
| Heading 1–6 | `Ctrl/Cmd+Alt+1`…`6` |
| Paragraph | `Ctrl/Cmd+Alt+0` |
| Link | `Ctrl/Cmd+K` |

Markdown shortcuts also work while typing, e.g. `# ` for a heading, `- ` for a
list, `> ` for a quote and ` ``` ` for a code block.

### Tables

The **▦ Table** button inserts a 3×3 table with a header row. While the cursor is
in a table, extra toolbar buttons add a row above or below, add a column left or
right, and delete the row, the column or the whole table. `Tab` / `Shift+Tab`
move between cells, and `Tab` in the last cell adds a row.

Tables are saved as GitHub-flavored markdown, and column alignment (`:---`,
`:---:`, `---:`) is kept:

```markdown
| Item | Qty |
| --- | ---: |
| Milk | 2 |
```

A markdown table cell is a single line, so `Enter` inside a cell adds a line
break, saved as `<br>`, and the first row is always the header row. A `|` typed
in a cell is saved as `\|`. Tables that markdown can't express, such as HTML
tables with merged cells, are kept as HTML.

### Collapsible sections

The **▸ Section** button wraps the current block in a section with a title that
can be expanded and collapsed with its arrow. It is saved as HTML that GitHub and
most renderers show as a collapsible block, with markdown inside:

```markdown
<details open>
<summary>Section title</summary>

Any **markdown** content.

</details>
```

`open` records whether the section is expanded, so toggling a section is a
change to the file.

### A note on underline

Markdown has no underline syntax. VsMarkdown stores underlined text as inline
HTML, `<u>text</u>`, which GitHub, the VS Code preview and most renderers
display as underlined.

### A note on text color

Markdown has no color syntax either, so colored text is stored as inline HTML:
`<span style="color: #e03131">text</span>`. Colors are saved as `#rrggbb`.
The VS Code preview and most renderers show the color; GitHub strips inline
styles, so on github.com the text appears in the normal color.

## Usage

- Click the **Open in WYSIWYG Editor** button in the title bar of a markdown file,
  or right-click a `.md` file in the Explorer, or run *VsMarkdown: Open in WYSIWYG Editor*.
- *Reopen Editor With…* → *VsMarkdown WYSIWYG* also works. To make it the default
  for markdown files, choose *Configure default editor for '*.md'…* in that picker.
- Use the **Open Markdown Source** button to switch back to the plain text view.

## Android app

The same editor is also available as a standalone Android app that saves
documents as `.md` and exports them as PDF. See [android/README.md](android/README.md).

## Development

```sh
npm install
npm run build       # bundle extension + webview into dist/
npm run watch       # rebuild on change
npm run typecheck
npm test            # headless browser tests for the editor webview
npm run build:android-web && npm run test:android   # same for the Android editor page
npm run package     # produce vsmarkdown-<version>.vsix
```

Press `F5` in VS Code to launch an Extension Development Host.
Install a packaged build with *Extensions: Install from VSIX…*. Pushing a
version tag (e.g. `v0.2.0`) also builds the `.vsix` and attaches it to a GitHub
Release, next to the Android APK; see [android/README.md](android/README.md#release-builds).

### How it works

- `src/markdownEditorProvider.ts` registers a `CustomTextEditorProvider` for
  `*.md` / `*.markdown`. The `TextDocument` is the source of truth, so save,
  dirty state, hot exit and git all behave like the normal text editor.
- `webview/` is the editor UI (`editor.ts` holds the setup shared with the Android app), built on [Tiptap](https://tiptap.dev) with
  [tiptap-markdown](https://github.com/aguingand/tiptap-markdown) for parsing and
  serializing markdown. Edits are sent back to the extension as markdown
  (debounced) and applied to the document.

### Known limitations

- Opening a file does not change it, but the first edit re-serializes the
  whole file, so unusual formatting (e.g. `*` list markers, `Setext` headings)
  is normalized to the editor's style.
- Tables and relative image paths are not supported yet.
