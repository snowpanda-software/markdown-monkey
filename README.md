# Markdown Monkey for VS Code

A simple WYSIWYG markdown editor extension for Visual Studio Code. Open any `.md` file and edit it as formatted text, with a toolbar for the common options. The file on disk stays plain markdown.

## Features

- **Text style**: paragraph or heading level 1–6
- **Bold**, *italic*, <u>underline</u>, ~~strikethrough~~, `inline code`
- Text color: pick from a palette of preset colors or any custom color, saved as `<span style="color: …">`
- Bulleted, numbered and task lists
- Quotes, code blocks and horizontal rules
- Tables: insert, add/remove rows and columns, saved as GitHub-flavored markdown tables
- Collapsible sections (expand/collapse), saved as `<details>` / `<summary>`
- Mermaid diagrams: ```` ```mermaid ```` and `:::mermaid` blocks are drawn as diagrams; flowcharts and entity relationship diagrams can be edited visually, and any diagram's source can be edited with a live preview
- Table of contents: generated from the headings and kept up to date, saved as a linked list between `<!-- toc -->` markers
- Images: drag and drop, paste, or pick one with the **🖼 Image** button; shown inline and saved to an `assets` folder next to the note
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

Markdown shortcuts also work while typing, e.g. `# `for a heading, `- `for a list, `> `for a quote and ```` ``` ```` for a code block.

### Tables

The **▦ Table** button inserts a 3×3 table with a header row. While the cursor is in a table, extra toolbar buttons add a row above or below, add a column left or right, and delete the row, the column or the whole table. `Tab` / `Shift+Tab`move between cells, and `Tab` in the last cell adds a row.

Tables are saved as GitHub-flavored markdown, and column alignment (`:---`, `:---:`, `---:`) is kept:

```markdown
| Item | Qty |
| --- | ---: |
| Milk | 2 |
```

A markdown table cell is a single line, so `Enter` inside a cell adds a line break, saved as `<br>`, and the first row is always the header row. A `|` typed in a cell is saved as `\|`. Tables that markdown can't express, such as HTML tables with merged cells, are kept as HTML.

### Collapsible sections

The **▸ Section** button wraps the current block in a section with a title that can be expanded and collapsed with its arrow. It is saved as HTML that GitHub and most renderers show as a collapsible block, with markdown inside:

```markdown
<details open>
<summary>Section title</summary>

Any **markdown** content.

</details>
```

`open` records whether the section is expanded, so toggling a section is a change to the file.

### Mermaid diagrams

The **◇ Diagram** button inserts a sample [Mermaid](https://mermaid.js.org) flowchart; typing ```` ```mermaid ```` or `:::mermaid` on a new line and pressing `Enter` starts an empty one. Diagrams are read and saved in either of two forms:

````markdown
```mermaid
flowchart TD
  A[Start] --> B[End]
```

:::mermaid
flowchart TD
  A[Start] --> B[End]
:::
````

The ```` ``` ```` form is what GitHub, GitLab, the VS Code preview and most tools draw; Azure DevOps wikis use the `:::` form. The `markdownmonkey.mermaidSyntax` setting picks how diagrams are saved:

| Value | Saved as |
| --- | --- |
| `auto` (default) | Each diagram keeps the form it was written in. New diagrams match the file's other diagrams, or use ```` ``` ```` if there are none. |
| `backticks` | Every diagram as ```` ```mermaid ````. |
| `colons` | Every diagram as `:::mermaid`. |

Run **Markdown Monkey: Set Mermaid Diagram Syntax** from the Command Palette to switch it for the workspace (put it in `.vscode/settings.json` to share it with the repo, e.g. `"markdownmonkey.mermaidSyntax": "colons"` for an Azure DevOps wiki). Changing it rewrites the diagrams in files open in the editor; other files are converted the next time they are edited there.

The editor shows the drawing and hides the source. Hover a diagram for two buttons: **&lt;/&gt; Source** edits the source, with the drawing updating underneath as you type (mistakes show an error message instead of the drawing), and **✎ Edit** opens the visual editor. Mermaid is only loaded once a document has a diagram.

#### Visual editing

Flowcharts (`flowchart` / `graph`) and entity relationship diagrams (`erDiagram`) open in a visual editor when clicked; the **⊟ Entities** button inserts a sample ER diagram. The editor shows the live diagram next to a side panel:

- Click a node, entity or link in the diagram (or in the side lists) to select it; double-click a node to rename it.
- **+ Node** / **+ Entity** adds one, **+ Linked node** / **+ Related entity**adds one already connected to the selection, and **⤳ Connect** (or `C`) links two by clicking them in turn. `Del` deletes the selection.
- Flowcharts: edit node labels, shapes, ids and subgraphs, link labels, ends and line styles, and the layout direction.
- ER diagrams: edit entity names and display names, attributes (type, name, PK/FK/UK, comment), and each relationship's cardinality on both sides, identifying (solid) or non-identifying (dashed) line, and label.
- The editor has its own undo/redo. **Done** (`Ctrl+Enter`) writes the changes back to the diagram's source as one undoable edit; **Cancel**discards them; **&lt;/&gt; Edit source** switches to the text.

The source is rewritten in a tidy form when visual changes are saved: node and entity declarations first, then links. Lines the visual editor doesn't understand (`classDef`, `style`, `click`, comments, newer syntax) are kept as written. Other diagram types (sequence, class, state, …) are edited as source.

### Table of contents

The **☰ Contents** button inserts a table of contents at the cursor (or, if the document already has one, selects it). It lists every heading, nested by level, and updates as you edit headings; clicking an entry jumps to that heading. It is saved between the markers that markdown-toc and similar tools use, with links to GitHub-style heading anchors, so the links also work on [github.com](http://github.com)and in the VS Code preview:

```markdown
<!-- toc -->
- [Install](#install)
  - [On Windows](#on-windows)
<!-- tocstop -->
```

The list is regenerated whenever the file is saved from the editor, so edits made to it by hand are replaced. Delete the block to remove it.

### Images

Images are shown inline, as they look in the rendered note. To add one:

- **Drag an image file** into the editor. From your file manager, hold Shift while dropping (VS Code otherwise opens the file in a new tab). From VS Code's Explorer, also hold Shift.
- **Paste** an image, e.g. a screenshot from the clipboard.
- Click **🖼 Image** in the toolbar and pick one or more files.

Image files are copied into an `assets` folder next to the note and linked with a relative path, so the note and its images move and commit together:

```markdown
![screenshot](assets/screenshot.png)
```

File names are cleaned up so they need no escaping (`My Photo (1).JPG` becomes `assets/My-Photo-1.jpg`), pasted screenshots get a timestamped name, and a name already taken by a different file gets a `-1`, `-2`… suffix (the same file is reused). An image that is already inside the note's folder is linked where it is rather than copied. Notes must be saved before images can be added, since an untitled note has no folder yet. Remote (`https://…`) and `data:` images in existing notes are shown too.

### A note on underline

Markdown has no underline syntax. Markdown Monkey stores underlined text as inline HTML, `<u>text</u>`, which GitHub, the VS Code preview and most renderers display as underlined.

### A note on text color

Markdown has no color syntax either, so colored text is stored as inline HTML: `<span style="color: #e03131">text</span>`. Colors are saved as `#rrggbb`. The VS Code preview and most renderers show the color; GitHub strips inline styles, so on [github.com](http://github.com) the text appears in the normal color.

## Installation

Download `markdown-monkey-<version>.vsix` from the repository's [Releases](https://github.com/snowpanda-software/markdown-monkey/releases) page, then in VS Code run *Extensions: Install from VSIX…* and pick the file. Or from a terminal:

```sh
code --install-extension markdown-monkey-<version>.vsix
```

Requires VS Code 1.85 or newer.

## Usage

- Click the **Open in WYSIWYG Editor** button in the title bar of a markdown file, or right-click a `.md` file in the Explorer, or run *Markdown Monkey: Open in WYSIWYG Editor*.
- *Reopen Editor With…* → *Markdown Monkey WYSIWYG* also works. To make it the default for markdown files, choose *Configure default editor for '*.md'…\* in that picker.
- Use the **Open Markdown Source** button to switch back to the plain text view.

## Development

```sh
npm install
npm run build       # bundle extension + webview into dist/
npm run watch       # rebuild on change
npm run typecheck
npm test            # headless browser tests for the editor webview
npm run package     # produce markdownmonkey-<version>.vsix
```

Press `F5` in VS Code to launch an Extension Development Host. Install a packaged build with *Extensions: Install from VSIX…*.

The VS Marketplace page uses the shorter [README.marketplace.md](README.marketplace.md), packaged with `vsce package --readme-path`. When you add or change a feature, update both files.

### Releases

Pushing a version tag (e.g. `v0.2.0`) runs the *Release* workflow, which sets the extension version from the tag, builds `markdown-monkey-<version>.vsix` and attaches it to a GitHub Release for that tag. Tags with a suffix such as `v0.2.0-beta.1` are published as pre-releases. An existing tag can be rebuilt from the Actions tab with *Run workflow*.

### How it works

- `src/markdownEditorProvider.ts` registers a `CustomTextEditorProvider` for `*.md` / `*.markdown`. The `TextDocument` is the source of truth, so save, dirty state, hot exit and git all behave like the normal text editor.
- `webview/` is the editor UI (`main.ts` talks to the extension, `editor.ts`sets up the editor), built on [Tiptap](https://tiptap.dev) with [tiptap-markdown](https://github.com/aguingand/tiptap-markdown) for parsing and serializing markdown. Edits are sent back to the extension as markdown (debounced) and applied to the document.

### Known limitations

- Opening a file does not change it, but the first edit re-serializes the whole file, so unusual formatting (e.g. `*` list markers, `Setext` headings) is normalized to the editor's style.
- Images can't be resized in the editor; markdown has no size syntax.
- Images outside the note's folder and the open workspace can't be shown.
