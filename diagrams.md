# Diagrams

This file shows examples of the [Mermaid](https://mermaid.js.org) diagrams you can create and edit with Markdown Monkey. Open it in the WYSIWYG editor to see each diagram drawn in place of its source. Hover a diagram and click **&lt;/&gt; Source** to edit its text with a live preview, or **✎ Edit** to open the visual editor. To add a new diagram, use the **◇ Diagram** button, or type `:::mermaid` on a new line and press `Enter`.

## Flowchart

Flowcharts can be edited visually: add, connect and rename nodes, change their shapes and link styles, and switch the layout direction.

:::mermaid
flowchart TD
  A[Open .md file] --> B{Use WYSIWYG?}
  B -->|Yes| C[Markdown Monkey editor]
  B -->|No| D[Plain text editor]
  C --> E[(Saved as plain markdown)]
  D --> E
:::

## Entity relationship diagram

ER diagrams can also be edited visually: add entities and attributes (with PK/FK/UK keys), and set each relationship's cardinality and line style. The **⊟ Entities** button inserts a sample one.

:::mermaid
erDiagram
  NOTE ||--o{ IMAGE : contains
  NOTE ||--o{ DIAGRAM : contains
  NOTE {
    string path PK
    string title
  }
  IMAGE {
    string file PK
    string notePath FK
  }
  DIAGRAM {
    int id PK
    string type
  }
:::

## Sequence diagram

Other diagram types, such as sequence, class and state diagrams, are drawn the same way and edited as source with a live preview.

:::mermaid
sequenceDiagram
  participant User
  participant Webview
  participant Extension
  User->>Webview: Types text
  Webview->>Extension: Debounced markdown
  Extension->>Extension: Apply WorkspaceEdit
  Extension-->>Webview: External changes
:::
