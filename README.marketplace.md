# Markdown Monkey

A simple WYSIWYG markdown editor for VS Code. Open any `.md` file and edit it as formatted text, with a toolbar for the common options. The file on disk stays plain markdown, so git, other editors and renderers see normal markdown.

![Markdown Monkey editing a README, with the formatting toolbar at the top](media/main-screen.png)

## Features

- **Formatting**: headings, **bold**, *italic*, underline, ~~strikethrough~~, `inline code` and text color
- **Lists**: bulleted, numbered and task lists, plus quotes, code blocks and horizontal rules
- **Tables**: insert and edit rows and columns, saved as GitHub-flavored markdown tables
- **Mermaid diagrams**: shown as drawings; flowcharts and ER diagrams can be edited visually, other diagram types as source with a live preview
- **Images**: drag and drop, paste or pick a file; copied into an `assets` folder next to the note
- **Table of contents**: generated from your headings and kept up to date
- **Collapsible sections**, saved as `<details>` / `<summary>`
- **Links** with `Ctrl/Cmd+K`, plus markdown shortcuts while typing (`# `, `- `, `> `, ```` ``` ````)
- Uses your VS Code theme, and picks up changes made to the file outside the editor as they happen

## Diagrams

Mermaid diagrams are drawn in place of their source. Flowcharts and entity relationship diagrams open in a visual editor, where you can add, connect and rename nodes and entities. Other diagram types are edited as source with a live preview.

![A flowchart drawn in the editor](media/flowchart.png)

![An entity relationship diagram with three entities and their attributes](media/er-diagram.png)

![A sequence diagram between a user, the webview and the extension](media/sequence-diagram.png)

## Getting started

- Click **Open in WYSIWYG Editor** in the title bar of a markdown file, right-click a `.md` file in the Explorer, or run *Markdown Monkey: Open in WYSIWYG Editor*.
- To make it the default for markdown files, use *Reopen Editor With…* and choose *Configure default editor for '\*.md'…*.
- Click **Open Markdown Source** to switch back to the plain text view.

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Bold / Italic / Underline | `Ctrl/Cmd+B` / `I` / `U` |
| Strikethrough | `Ctrl/Cmd+Shift+S` |
| Inline code | `Ctrl/Cmd+E` |
| Heading 1–6 / Paragraph | `Ctrl/Cmd+Alt+1`…`6` / `0` |
| Link | `Ctrl/Cmd+K` |

## Good to know

- The first edit rewrites the whole file in the editor's markdown style, so unusual formatting (such as `*` list markers) is normalized.
- Markdown has no underline or color syntax, so these are saved as inline HTML (`<u>`, `<span style="color: …">`). GitHub doesn't show text colors.
- Mermaid diagrams keep their ```` ```mermaid ```` or `:::mermaid` (Azure DevOps) form. To save them all one way, set `markdownmonkey.mermaidSyntax` or run **Markdown Monkey: Set Mermaid Diagram Syntax**.

## More

Full documentation, including how each feature is saved as markdown, is on [GitHub](https://github.com/snowpanda-software/markdown-monkey#readme). Issues and feedback: [github.com/snowpanda-software/markdown-monkey/issues](https://github.com/snowpanda-software/markdown-monkey/issues).
