// A Mermaid flowchart as an editable model, read from and written back to
// Mermaid source. Nodes, links and subgraphs are understood; any other line
// (classDef, style, click, comments, …) is kept verbatim.

export type Shape =
  | 'rect' | 'round' | 'stadium' | 'subroutine' | 'cylinder' | 'circle' | 'doubleCircle'
  | 'asymmetric' | 'rhombus' | 'hexagon' | 'parallelogram' | 'parallelogramAlt'
  | 'trapezoid' | 'trapezoidAlt' | 'custom';

export interface FlowNode {
  id: string;
  /** Undefined: the node shows its id. */
  label?: string;
  shape: Shape;
  /** For shape "custom": the `@{ … }` text, kept as written. */
  custom?: string;
  /** `:::name` classes, as written. */
  classes?: string;
  /** The id of the subgraph the node is in. */
  group?: string;
}

export interface FlowEdge {
  from: string;
  to: string;
  /** The link as written: -->, ---, -.->, ==>, --o, --x, <-->, ~~~, … */
  arrow: string;
  label?: string;
}

export interface FlowGroup {
  id: string;
  title?: string;
  parent?: string;
  direction?: string;
}

export interface Flowchart {
  kind: 'flowchart';
  /** Lines before the header: front matter, %%{init}%%, comments. */
  preamble: string[];
  keyword: string;
  direction: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  groups: FlowGroup[];
  /** Lines kept as written, in order, after the generated ones. */
  extra: string[];
}

// Openers and closers, longest first so (( is tried before (.
const SHAPES: Array<[Shape, string, string]> = [
  ['doubleCircle', '(((', ')))'],
  ['circle', '((', '))'],
  ['stadium', '([', '])'],
  ['subroutine', '[[', ']]'],
  ['cylinder', '[(', ')]'],
  ['parallelogram', '[/', '/]'],
  ['parallelogramAlt', '[\\', '\\]'],
  ['trapezoid', '[/', '\\]'],
  ['trapezoidAlt', '[\\', '/]'],
  ['hexagon', '{{', '}}'],
  ['rhombus', '{', '}'],
  ['round', '(', ')'],
  ['asymmetric', '>', ']'],
  ['rect', '[', ']'],
];

export const SHAPE_NAMES: Record<Exclude<Shape, 'custom'>, string> = {
  rect: 'Rectangle',
  round: 'Rounded',
  stadium: 'Stadium',
  subroutine: 'Subroutine',
  cylinder: 'Database',
  circle: 'Circle',
  doubleCircle: 'Double circle',
  asymmetric: 'Flag',
  rhombus: 'Decision',
  hexagon: 'Hexagon',
  parallelogram: 'Parallelogram',
  parallelogramAlt: 'Parallelogram (alt)',
  trapezoid: 'Trapezoid',
  trapezoidAlt: 'Trapezoid (alt)',
};

export const ARROWS: Array<[string, string]> = [
  ['-->', 'Arrow'],
  ['---', 'Line'],
  ['-.->', 'Dotted arrow'],
  ['-.-', 'Dotted line'],
  ['==>', 'Thick arrow'],
  ['===', 'Thick line'],
  ['<-->', 'Two-way arrow'],
  ['--o', 'Circle end'],
  ['--x', 'Cross end'],
  ['~~~', 'Invisible'],
];

export const DIRECTIONS: Array<[string, string]> = [
  ['TD', 'Top to bottom'],
  ['LR', 'Left to right'],
  ['BT', 'Bottom to top'],
  ['RL', 'Right to left'],
];

const HEADER_RE = /^(flowchart|graph)(?:\s+(TB|TD|BT|RL|LR))?\s*;?\s*$/i;
const ID_RE = /^[\p{L}\p{N}_$]+(?:[.\-][\p{L}\p{N}_$]+)*/u;
const LINK_RE = /^(<?)(-{2,}|={2,}|-\.+-|~{3,})([>ox]?)/;
// "-- text -->", "== text ==>", "-. text .->"
const TEXT_LINK_RE = /^(--|==|-\.)\s+(.+?)\s+(-{2,}[>ox]?|={2,}[>ox]?|\.-+[>ox]?)(?=\s|[\p{L}\p{N}_$"]|$)/u;

export function isFlowchart(source: string): boolean {
  const header = headerLine(source.split('\n'));
  return header >= 0 && HEADER_RE.test(source.split('\n')[header].trim());
}

/** The index of the diagram's first line, after front matter and directives. */
export function headerLine(lines: string[]): number {
  let i = 0;
  if (lines[0]?.trim() === '---') {
    const close = lines.findIndex((l, n) => n > 0 && l.trim() === '---');
    if (close < 0) {
      return -1;
    }
    i = close + 1;
  }
  for (; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t === '' || t.startsWith('%%')) {
      continue;
    }
    return i;
  }
  return -1;
}

class Cursor {
  constructor(public text: string, public pos = 0) {}
  get rest() { return this.text.slice(this.pos); }
  skipSpace() { while (this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos++; }
  done() { this.skipSpace(); return this.pos >= this.text.length; }
  eat(s: string) {
    if (this.text.startsWith(s, this.pos)) { this.pos += s.length; return true; }
    return false;
  }
}

interface ParsedNode { id: string; label?: string; shape?: Shape; custom?: string; classes?: string }

function unescapeLabel(text: string): string {
  return text.replace(/#quot;/g, '"');
}

function readShape(c: Cursor): Pick<ParsedNode, 'label' | 'shape' | 'custom'> | null | undefined {
  if (c.rest.startsWith('@{')) {
    let depth = 0;
    let i = c.pos + 1;
    let quote = false;
    for (; i < c.text.length; i++) {
      const ch = c.text[i];
      if (ch === '"') quote = !quote;
      else if (!quote && ch === '{') depth++;
      else if (!quote && ch === '}' && --depth === 0) break;
    }
    if (i >= c.text.length) return null;
    const custom = c.text.slice(c.pos, i + 1);
    c.pos = i + 1;
    const label = /label:\s*"([^"]*)"/.exec(custom)?.[1];
    return { shape: 'custom', custom, label };
  }
  for (const [shape, open, close] of SHAPES) {
    if (!c.rest.startsWith(open)) continue;
    const start = c.pos + open.length;
    let label: string;
    let end: number;
    if (c.text[start] === '"') {
      const q = c.text.indexOf('"', start + 1);
      if (q < 0 || !c.text.startsWith(close, q + 1)) continue;
      label = c.text.slice(start + 1, q);
      end = q + 1 + close.length;
    } else {
      const q = c.text.indexOf(close, start);
      if (q < 0) continue;
      label = c.text.slice(start, q);
      // "A(x)" must not be read as a round node whose label ends at a nested ")".
      if (/[[\](){}"]/.test(label)) continue;
      end = q + close.length;
    }
    c.pos = end;
    return { shape, label: unescapeLabel(label.trim()) };
  }
  return undefined;
}

function readNode(c: Cursor): ParsedNode | null {
  c.skipSpace();
  const m = ID_RE.exec(c.rest);
  if (!m) return null;
  const id = m[0];
  c.pos += id.length;
  const node: ParsedNode = { id };
  const shape = readShape(c);
  if (shape === null) return null;
  if (shape) Object.assign(node, shape);
  const cls = /^:::([\w\-,]+)/.exec(c.rest);
  if (cls) {
    node.classes = cls[1];
    c.pos += cls[0].length;
  }
  return node;
}

function readNodeGroup(c: Cursor): ParsedNode[] | null {
  const nodes: ParsedNode[] = [];
  for (;;) {
    const node = readNode(c);
    if (!node) return null;
    nodes.push(node);
    c.skipSpace();
    if (!c.eat('&')) return nodes;
  }
}

function readLink(c: Cursor): { arrow: string; label?: string } | null {
  c.skipSpace();
  const text = TEXT_LINK_RE.exec(c.rest);
  if (text) {
    c.pos += text[0].length;
    const close = text[3];
    // Rebuild the matching plain link: "-- a -->" is "-->|a|".
    const arrow = text[1] === '-.' ? '-' + close : close;
    return { arrow, label: unescapeLabel(text[2].replace(/^"|"$/g, '')) };
  }
  const m = LINK_RE.exec(c.rest);
  if (!m || (m[1] && m[3] !== '>')) return null;
  c.pos += m[0].length;
  const link: { arrow: string; label?: string } = { arrow: m[0] };
  c.skipSpace();
  if (c.rest.startsWith('|')) {
    const end = c.text.indexOf('|', c.pos + 1);
    if (end < 0) return null;
    link.label = unescapeLabel(c.text.slice(c.pos + 1, end).trim().replace(/^"|"$/g, ''));
    c.pos = end + 1;
  }
  return link;
}

/** One statement: a node, or a chain of linked node groups. */
function parseStatement(text: string): { nodes: ParsedNode[]; edges: FlowEdge[] } | null {
  const c = new Cursor(text);
  const nodes: ParsedNode[] = [];
  const edges: FlowEdge[] = [];
  let left = readNodeGroup(c);
  if (!left) return null;
  nodes.push(...left);
  while (!c.done()) {
    const link = readLink(c);
    if (!link) return null;
    const right = readNodeGroup(c);
    if (!right) return null;
    nodes.push(...right);
    for (const a of left) {
      for (const b of right) {
        edges.push({ from: a.id, to: b.id, arrow: link.arrow, ...(link.label !== undefined ? { label: link.label } : {}) });
      }
    }
    left = right;
  }
  return { nodes, edges };
}

/** Splits a line on semicolons that are outside quotes and brackets. */
function splitStatements(line: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = false;
  let start = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quote = !quote;
    else if (!quote && '[({'.includes(ch)) depth++;
    else if (!quote && '])}'.includes(ch)) depth = Math.max(0, depth - 1);
    else if (!quote && depth === 0 && ch === ';') {
      parts.push(line.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(line.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const SUBGRAPH_RE = /^subgraph\s+(.+)$/i;

function parseSubgraphHeader(text: string, index: number): { id: string; title?: string } {
  const quoted = /^"([^"]*)"$/.exec(text);
  if (quoted) {
    return { id: `group${index}`, title: quoted[1] };
  }
  const c = new Cursor(text);
  const m = ID_RE.exec(text);
  if (m) {
    c.pos = m[0].length;
    c.skipSpace();
    const shape = readShape(c);
    if (shape && c.done()) {
      return { id: m[0], title: shape.label };
    }
    if (m[0].length === text.length) {
      return { id: m[0] };
    }
  }
  // "subgraph Some title": Mermaid uses the title as the id.
  return { id: text.replace(/\s+/g, '_'), title: text };
}

export function parseFlowchart(source: string): Flowchart | null {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const header = headerLine(lines);
  if (header < 0) return null;
  const h = HEADER_RE.exec(lines[header].trim());
  if (!h) return null;
  const chart: Flowchart = {
    kind: 'flowchart',
    preamble: lines.slice(0, header).filter((l, i, all) => l.trim() !== '' || i < all.length - 1),
    keyword: h[1],
    direction: (h[2] ?? 'TD').toUpperCase(),
    nodes: [],
    edges: [],
    groups: [],
    extra: [],
  };
  const byId = new Map<string, FlowNode>();
  const stack: FlowGroup[] = [];

  const addNode = (p: ParsedNode) => {
    let node = byId.get(p.id);
    if (!node) {
      node = { id: p.id, shape: 'rect' };
      byId.set(p.id, node);
      chart.nodes.push(node);
    }
    if (p.shape) {
      node.shape = p.shape;
      node.label = p.label;
      if (p.custom) node.custom = p.custom;
    }
    if (p.classes) node.classes = p.classes;
    if (stack.length && node.group === undefined) node.group = stack[stack.length - 1].id;
  };

  for (const raw of lines.slice(header + 1)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('%%')) {
      chart.extra.push(line);
      continue;
    }
    const sub = SUBGRAPH_RE.exec(line);
    if (sub) {
      const group: FlowGroup = { ...parseSubgraphHeader(sub[1].trim(), chart.groups.length + 1) };
      if (stack.length) group.parent = stack[stack.length - 1].id;
      chart.groups.push(group);
      stack.push(group);
      continue;
    }
    if (/^end\s*;?$/i.test(line) && stack.length) {
      stack.pop();
      continue;
    }
    const dir = /^direction\s+(TB|TD|BT|RL|LR)\s*;?$/i.exec(line);
    if (dir && stack.length) {
      stack[stack.length - 1].direction = dir[1].toUpperCase();
      continue;
    }
    if (/^(classDef|class|style|linkStyle|click|accTitle|accDescr|direction)\b/.test(line)) {
      chart.extra.push(line);
      continue;
    }
    const statements = splitStatements(line).map(parseStatement);
    if (statements.some((s) => s === null)) {
      chart.extra.push(line);
      continue;
    }
    for (const s of statements) {
      s!.nodes.forEach(addNode);
      chart.edges.push(...s!.edges);
    }
  }
  return chart;
}

// ---- Writing ----

function quoteLabel(label: string): string {
  if (label !== '' && /^[\p{L}\p{N} _\-.,!?'/:+*=]+$/u.test(label) && label.trim() === label && !/^(end|graph|subgraph)$/i.test(label)) {
    return label;
  }
  return `"${label.replace(/"/g, '#quot;')}"`;
}

function nodeText(node: FlowNode): string {
  let text = node.id;
  if (node.shape === 'custom' && node.custom) {
    text += node.custom;
  } else if (node.label !== undefined || node.shape !== 'rect') {
    const [, open, close] = SHAPES.find(([s]) => s === node.shape) ?? SHAPES[SHAPES.length - 1];
    text += open + quoteLabel(node.label ?? node.id) + close;
  }
  if (node.classes) text += ':::' + node.classes;
  return text;
}

function groupHeader(group: FlowGroup): string {
  if (group.title === undefined) return `subgraph ${group.id}`;
  return `subgraph ${group.id} [${quoteLabel(group.title)}]`;
}

export function serializeFlowchart(chart: Flowchart): string {
  const out: string[] = [...chart.preamble];
  out.push(`${chart.keyword} ${chart.direction}`);
  const linked = new Set(chart.edges.flatMap((e) => [e.from, e.to]));
  const needsDeclaration = (n: FlowNode) => n.group !== undefined || n.label !== undefined || n.shape !== 'rect' || !!n.classes || !linked.has(n.id);

  const writeGroup = (group: FlowGroup | undefined, indent: string) => {
    const id = group?.id;
    if (group) {
      out.push(indent + groupHeader(group));
      if (group.direction) out.push(`${indent}  direction ${group.direction}`);
    }
    const inner = group ? indent + '  ' : indent;
    for (const node of chart.nodes) {
      if (node.group === id && needsDeclaration(node)) out.push(inner + nodeText(node));
    }
    for (const child of chart.groups) {
      if (child.parent === id) writeGroup(child, inner);
    }
    if (group) out.push(indent + 'end');
  };
  writeGroup(undefined, '  ');

  for (const edge of chart.edges) {
    const label = edge.label !== undefined && edge.label !== '' ? `|${quoteLabel(edge.label)}|` : '';
    out.push(`  ${edge.from} ${edge.arrow}${label} ${edge.to}`);
  }
  for (const line of chart.extra) out.push('  ' + line);
  return out.join('\n');
}

export function newNodeId(chart: Flowchart): string {
  const ids = new Set(chart.nodes.map((n) => n.id));
  for (let i = chart.nodes.length + 1; ; i++) {
    if (!ids.has(`N${i}`)) return `N${i}`;
  }
}

/** Renames a node and every link to it. Returns false if the id is taken or invalid. */
export function renameNode(chart: Flowchart, from: string, to: string): boolean {
  if (from === to) return true;
  if (!ID_RE.test(to) || ID_RE.exec(to)![0] !== to || chart.nodes.some((n) => n.id === to) || /^end$/i.test(to)) return false;
  for (const n of chart.nodes) if (n.id === from) n.id = to;
  for (const e of chart.edges) {
    if (e.from === from) e.from = to;
    if (e.to === from) e.to = to;
  }
  return true;
}

export function removeNode(chart: Flowchart, id: string): void {
  chart.nodes = chart.nodes.filter((n) => n.id !== id);
  chart.edges = chart.edges.filter((e) => e.from !== id && e.to !== id);
}
