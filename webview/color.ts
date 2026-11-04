import { Color, TextStyle } from '@tiptap/extension-text-style';

// Text color. Markdown has no color syntax, so colored text is stored as
// inline HTML, the same way underline is stored as <u>…</u>:
//
//   Some <span style="color: #e03131">red</span> text.
//
// markdown-it passes the span through as inline HTML and the editor parses it
// back into a colored text mark. Only the color is kept; any other inline
// styles (from pasted web content, say) are dropped.

/** Preset colors offered in the toolbar; chosen to read on light and dark themes. */
export const textColors: Array<{ name: string; value: string }> = [
  { name: 'Red', value: '#e03131' },
  { name: 'Orange', value: '#e8590c' },
  { name: 'Yellow', value: '#f59f00' },
  { name: 'Green', value: '#2f9e44' },
  { name: 'Teal', value: '#0c8599' },
  { name: 'Blue', value: '#1971c2' },
  { name: 'Purple', value: '#9c36b5' },
  { name: 'Pink', value: '#d6336c' },
  { name: 'Gray', value: '#868e96' },
];

/** Normalizes a CSS color (hex or rgb()) to lowercase #rrggbb; other values pass through. */
export function toHexColor(value: string): string {
  const color = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(color);
  if (short) {
    return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*1(?:\.0*)?\s*)?\)$/.exec(color);
  if (rgb) {
    return '#' + rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('');
  }
  return color;
}

// Keeps a stray quote or angle bracket from breaking out of the style attribute.
const safeColor = (value: string) => /^[#\w(),.%\s-]+$/.test(value);

const ColoredText = TextStyle.extend({
  addStorage() {
    return {
      markdown: {
        serialize: {
          open(_state: unknown, mark: { attrs: { color?: string | null } }) {
            const color = mark.attrs.color && toHexColor(mark.attrs.color);
            return color && safeColor(color) ? `<span style="color: ${color}">` : '';
          },
          close(_state: unknown, mark: { attrs: { color?: string | null } }) {
            const color = mark.attrs.color && toHexColor(mark.attrs.color);
            return color && safeColor(color) ? '</span>' : '';
          },
        },
        parse: {
          // handled by markdown-it (html: true)
        },
      },
    };
  },
});

export const textColor = [ColoredText, Color];
