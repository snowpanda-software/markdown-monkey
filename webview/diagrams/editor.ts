// The visual diagram editor: a dialog with the live diagram on the left and
// the selected node, entity or link on the right. Click a node in the diagram
// to select it, double-click to rename it, and use Connect to draw a link.
// Changes are written back as Mermaid source when the dialog is closed with
// Done, as one undoable edit.

import {
  ARROWS, DIRECTIONS, SHAPE_NAMES, newNodeId, removeNode, renameNode,
  type FlowEdge, type FlowNode, type Flowchart, type Shape,
} from './flowchart';
import {
  CARDINALITY_NAMES, cleanWord, newEntityName, removeEntity, renameEntity,
  type Cardinality, type ErDiagram, type ErEntity, type ErRelationship,
} from './er';
import { parseDiagram, serializeDiagram, type DiagramModel } from './model';

export interface DiagramEditorOptions {
  source: string;
  render: (source: string) => Promise<string>;
  /** Called with the new source when Done is pressed and something changed. */
  onDone: (source: string) => void;
  /** Called when "Edit source" is pressed, with the new source if something changed. */
  onEditSource: (source: string | undefined) => void;
}

type Selected = { type: 'node'; id: string } | { type: 'edge'; index: number } | null;

const PREVIEW_DELAY_MS = 150;

type Attrs = Record<string, string | boolean | number | undefined | ((e: any) => void)>;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Array<Node | string | null | undefined | false>): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') {
      el.addEventListener(key.replace(/^on/, '').toLowerCase(), value);
    } else if (key === 'className') {
      el.className = String(value);
    } else if (key in el && key !== 'list') {
      (el as any)[key] = value;
    } else {
      el.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined && child !== false) el.append(child);
  }
  return el;
}

function select(options: Array<[string, string]>, value: string, onChange: (value: string) => void, title: string): HTMLSelectElement {
  const el = h('select', { title, 'aria-label': title, onchange: () => onChange(el.value) });
  if (!options.some(([v]) => v === value)) options = [[value, value], ...options];
  for (const [v, label] of options) el.append(new Option(label, v, false, v === value));
  return el;
}

function field(label: string, control: HTMLElement): HTMLElement {
  return h('label', { className: 'de-field' }, h('span', {}, label), control);
}

const isMac = navigator.platform.toUpperCase().includes('MAC');

let openEditor: DiagramEditor | undefined;

export function openDiagramEditor(options: DiagramEditorOptions): boolean {
  const model = parseDiagram(options.source);
  if (!model) return false;
  openEditor?.close();
  openEditor = new DiagramEditor(model, options);
  return true;
}

class DiagramEditor {
  private readonly original: string;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private lastCoalesce: string | undefined;
  private selected: Selected = null;
  private connecting = false;
  private connectFrom: string | undefined;

  private readonly overlay: HTMLElement;
  private readonly canvas: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly status: HTMLElement;
  private readonly connectButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly deleteButton: HTMLButtonElement;
  private previewTimer: ReturnType<typeof setTimeout> | undefined;
  private previewToken = 0;
  private readonly previouslyFocused: Element | null;

  constructor(private model: DiagramModel, private readonly options: DiagramEditorOptions) {
    this.original = serializeDiagram(model);
    this.previouslyFocused = document.activeElement;
    const flow = model.kind === 'flowchart';
    const noun = flow ? 'node' : 'entity';

    this.connectButton = h('button', { type: 'button', className: 'de-connect', title: `Connect two ${flow ? 'nodes' : 'entities'} (C)`, onclick: () => this.toggleConnect() }, '⤳ Connect');
    this.undoButton = h('button', { type: 'button', title: `Undo (${isMac ? '⌘' : 'Ctrl+'}Z)`, onclick: () => this.undo() }, '↶');
    this.redoButton = h('button', { type: 'button', title: `Redo (${isMac ? '⌘Shift+Z' : 'Ctrl+Y'})`, onclick: () => this.redo() }, '↷');
    this.deleteButton = h('button', { type: 'button', title: 'Delete the selection (Del)', onclick: () => this.deleteSelected() }, '✕ Delete');

    this.canvas = h('div', { className: 'de-canvas', tabIndex: 0, 'aria-label': 'Diagram' });
    this.canvas.addEventListener('click', (e) => this.onCanvasClick(e));
    this.canvas.addEventListener('dblclick', (e) => this.onCanvasDoubleClick(e));
    this.panel = h('div', { className: 'de-panel' });
    this.status = h('div', { className: 'de-status', role: 'status' });

    const dialog = h('div', { className: 'de-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': flow ? 'Edit flowchart' : 'Edit entity relationship diagram' },
      h('div', { className: 'de-toolbar' },
        h('strong', { className: 'de-title' }, flow ? 'Flowchart' : 'Entity relationship diagram'),
        h('button', { type: 'button', className: 'de-add', title: `Add ${noun === 'node' ? 'a node' : 'an entity'} (N)`, onclick: () => this.addNode() }, flow ? '+ Node' : '+ Entity'),
        this.connectButton,
        this.deleteButton,
        this.undoButton,
        this.redoButton,
        h('span', { className: 'de-spacer' }),
        h('button', { type: 'button', title: 'Edit the Mermaid source instead', onclick: () => this.editSource() }, '</> Edit source'),
        h('button', { type: 'button', title: 'Discard changes (Esc)', onclick: () => this.close() }, 'Cancel'),
        h('button', { type: 'button', className: 'de-primary', title: `Save changes (${isMac ? '⌘' : 'Ctrl+'}Enter)`, onclick: () => this.done() }, 'Done'),
      ),
      h('div', { className: 'de-body' }, this.canvas, this.panel),
      this.status,
    );
    this.overlay = h('div', { className: 'de-overlay' }, dialog);
    this.overlay.addEventListener('keydown', (e) => this.onKeyDown(e));
    document.body.append(this.overlay);
    document.body.classList.add('de-open');

    this.renderPanel();
    this.renderPreview(true);
    this.updateStatus();
    this.canvas.focus();
  }

  // ---- State ----

  private snapshot(): string {
    return JSON.stringify(this.model);
  }

  /** Applies a change as one undo step; changes with the same key coalesce (typing). */
  private change(mutate: () => void, coalesce?: string): void {
    if (coalesce === undefined || coalesce !== this.lastCoalesce) {
      this.undoStack.push(this.snapshot());
      this.redoStack = [];
    }
    this.lastCoalesce = coalesce;
    mutate();
    this.renderPreview();
    this.updateButtons();
  }

  /** A structural change: also rebuilds the side panel. */
  private edit(mutate: () => void): void {
    this.change(mutate);
    this.renderPanel();
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (prev === undefined) return;
    this.redoStack.push(this.snapshot());
    this.restore(prev);
  }

  private redo(): void {
    const next = this.redoStack.pop();
    if (next === undefined) return;
    this.undoStack.push(this.snapshot());
    this.restore(next);
  }

  private restore(json: string): void {
    this.model = JSON.parse(json);
    this.lastCoalesce = undefined;
    if (!this.selectionExists()) this.selected = null;
    this.renderPanel();
    this.renderPreview();
    this.updateButtons();
  }

  private selectionExists(): boolean {
    const s = this.selected;
    if (!s) return true;
    if (s.type === 'node') return this.nodeNames().includes(s.id);
    return s.index < this.edgeCount();
  }

  private nodeNames(): string[] {
    return this.model.kind === 'flowchart' ? this.model.nodes.map((n) => n.id) : this.model.entities.map((e) => e.name);
  }

  private edgeCount(): number {
    return this.model.kind === 'flowchart' ? this.model.edges.length : this.model.relationships.length;
  }

  private select(selected: Selected, focusLabel = false): void {
    this.selected = selected;
    this.lastCoalesce = undefined;
    this.renderPanel();
    this.markSelection();
    this.updateButtons();
    if (focusLabel) {
      const input = this.panel.querySelector<HTMLInputElement>('.de-selection input');
      input?.focus();
      input?.select();
    }
  }

  // ---- Actions ----

  private addNode(): void {
    let id: string;
    if (this.model.kind === 'flowchart') {
      const chart = this.model;
      id = newNodeId(chart);
      this.edit(() => chart.nodes.push({ id, label: 'New node', shape: 'rect' }));
    } else {
      const diagram = this.model;
      id = newEntityName(diagram);
      this.edit(() => diagram.entities.push({ name: id, attributes: [{ type: 'int', name: 'id', keys: ['PK'] }] }));
    }
    this.select({ type: 'node', id }, true);
  }

  /** Adds a node linked from the given one. */
  private addLinkedNode(from: string): void {
    if (this.model.kind === 'flowchart') {
      const chart = this.model;
      const id = newNodeId(chart);
      const group = chart.nodes.find((n) => n.id === from)?.group;
      this.edit(() => {
        chart.nodes.push({ id, label: 'New node', shape: 'rect', ...(group ? { group } : {}) });
        chart.edges.push({ from, to: id, arrow: '-->' });
      });
      this.select({ type: 'node', id }, true);
    } else {
      const diagram = this.model;
      const name = newEntityName(diagram);
      this.edit(() => {
        diagram.entities.push({ name, attributes: [{ type: 'int', name: 'id', keys: ['PK'] }] });
        diagram.relationships.push({ from, to: name, fromCardinality: 'one', toCardinality: 'zeroOrMore', identifying: true, label: 'has' });
      });
      this.select({ type: 'node', id: name }, true);
    }
  }

  private connect(from: string, to: string): void {
    let index: number;
    if (this.model.kind === 'flowchart') {
      const chart = this.model;
      index = chart.edges.length;
      this.edit(() => chart.edges.push({ from, to, arrow: '-->' }));
    } else {
      const diagram = this.model;
      index = diagram.relationships.length;
      this.edit(() => diagram.relationships.push({ from, to, fromCardinality: 'one', toCardinality: 'zeroOrMore', identifying: true, label: 'has' }));
    }
    this.select({ type: 'edge', index });
  }

  private deleteSelected(): void {
    const s = this.selected;
    if (!s) return;
    const m = this.model;
    this.selected = null;
    this.edit(() => {
      if (s.type === 'node') {
        if (m.kind === 'flowchart') removeNode(m, s.id);
        else removeEntity(m, s.id);
      } else if (m.kind === 'flowchart') {
        m.edges.splice(s.index, 1);
      } else {
        m.relationships.splice(s.index, 1);
      }
    });
    this.markSelection();
  }

  private toggleConnect(force?: boolean): void {
    this.connecting = force ?? !this.connecting;
    this.connectFrom = this.connecting && this.selected?.type === 'node' ? this.selected.id : undefined;
    this.connectButton.classList.toggle('is-active', this.connecting);
    this.connectButton.setAttribute('aria-pressed', String(this.connecting));
    this.overlay.classList.toggle('is-connecting', this.connecting);
    this.updateStatus();
  }

  private done(): void {
    const source = serializeDiagram(this.model);
    this.close();
    if (source !== this.original) this.options.onDone(source);
  }

  private editSource(): void {
    const source = serializeDiagram(this.model);
    this.close();
    this.options.onEditSource(source !== this.original ? source : undefined);
  }

  close(): void {
    clearTimeout(this.previewTimer);
    this.overlay.remove();
    document.body.classList.remove('de-open');
    if (openEditor === this) openEditor = undefined;
    if (this.previouslyFocused instanceof HTMLElement) this.previouslyFocused.focus({ preventScroll: true });
  }

  // ---- Events ----

  private onKeyDown(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey;
    const inField = (e.target as HTMLElement).matches('input, select, textarea');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (this.connecting) this.toggleConnect(false);
      else if (inField) this.canvas.focus();
      else if (this.selected) this.select(null);
      else this.close();
    } else if (mod && e.key === 'Enter') {
      e.preventDefault();
      this.done();
    } else if (!inField && mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (!inField && mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.redo();
    } else if (!inField && !mod && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault();
      this.deleteSelected();
    } else if (!inField && !mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      this.toggleConnect();
    } else if (!inField && !mod && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      this.addNode();
    } else if (e.key === 'Tab') {
      // Keep focus inside the dialog.
      const focusable = [...this.overlay.querySelectorAll<HTMLElement>('button, input, select, [tabindex="0"]')].filter((el) => !(el as HTMLButtonElement).disabled);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    e.stopPropagation();
  }

  private hit(target: EventTarget | null): Selected | undefined {
    const el = target as Element | null;
    if (!el?.closest) return undefined;
    const svg = this.canvas.querySelector('svg');
    if (!svg) return undefined;
    const node = el.closest('g.node');
    if (node && svg.contains(node)) {
      const prefix = `${svg.id}-${this.model.kind === 'flowchart' ? 'flowchart' : 'entity'}-`;
      if (node.id.startsWith(prefix)) {
        const id = node.id.slice(prefix.length).replace(/-\d+$/, '');
        if (this.nodeNames().includes(id)) return { type: 'node', id };
      }
      return undefined;
    }
    const edgeId = el.closest('[data-edge-index]')?.getAttribute('data-edge-index')
      ?? el.closest('.edgeLabel')?.querySelector('[data-id]')?.getAttribute('data-id') ?? null;
    if (edgeId !== null) {
      const index = /^\d+$/.test(edgeId) ? Number(edgeId) : this.edgePaths().findIndex((p) => p.dataset.id === edgeId);
      if (index >= 0 && index < this.edgeCount()) return { type: 'edge', index };
    }
    return undefined;
  }

  private onCanvasClick(e: MouseEvent): void {
    const hit = this.hit(e.target);
    if (this.connecting) {
      if (hit?.type !== 'node') return;
      if (this.connectFrom === undefined) {
        this.connectFrom = hit.id;
        this.select(hit);
        this.updateStatus();
      } else {
        const from = this.connectFrom;
        this.toggleConnect(false);
        this.connect(from, hit.id);
      }
      return;
    }
    this.select(hit ?? null);
  }

  private onCanvasDoubleClick(e: MouseEvent): void {
    const hit = this.hit(e.target);
    if (hit && !this.connecting) this.select(hit, true);
  }

  // ---- Preview ----

  /** The rendered links, in source order, when they line up with the model. */
  private edgePaths(): SVGPathElement[] {
    const paths = [...this.canvas.querySelectorAll<SVGPathElement>('svg path[data-edge]')];
    return paths.length === this.edgeCount() ? paths : [];
  }

  private renderPreview(now = false): void {
    clearTimeout(this.previewTimer);
    const run = () => {
      const token = ++this.previewToken;
      const source = serializeDiagram(this.model);
      this.options.render(source).then((svg) => {
        if (token !== this.previewToken || !this.overlay.isConnected) return;
        this.canvas.classList.remove('has-error');
        this.canvas.innerHTML = svg;
        this.decorate();
      }, (err) => {
        if (token !== this.previewToken || !this.overlay.isConnected) return;
        this.canvas.classList.add('has-error');
        this.canvas.querySelector('.de-error')?.remove();
        this.canvas.prepend(h('div', { className: 'de-error' }, `Diagram error: ${String(err?.message ?? err).split('\n')[0]}`));
      });
    };
    if (now) run();
    else this.previewTimer = setTimeout(run, PREVIEW_DELAY_MS);
  }

  /** Gives each link a wide invisible twin that is easy to click. */
  private decorate(): void {
    this.edgePaths().forEach((path, index) => {
      const hit = path.cloneNode(false) as SVGPathElement;
      hit.removeAttribute('id');
      hit.removeAttribute('marker-start');
      hit.removeAttribute('marker-end');
      hit.removeAttribute('data-edge');
      hit.setAttribute('class', 'de-hit');
      hit.setAttribute('style', '');
      hit.setAttribute('data-edge-index', String(index));
      path.setAttribute('data-edge-index', String(index));
      path.after(hit);
    });
    this.markSelection();
  }

  private markSelection(): void {
    this.canvas.querySelectorAll('.de-selected').forEach((el) => el.classList.remove('de-selected'));
    const s = this.selected;
    const svg = this.canvas.querySelector('svg');
    if (!s || !svg) return;
    if (s.type === 'node') {
      const prefix = `${svg.id}-${this.model.kind === 'flowchart' ? 'flowchart' : 'entity'}-${s.id}-`;
      [...svg.querySelectorAll('g.node')].find((g) => g.id.startsWith(prefix) && /^\d+$/.test(g.id.slice(prefix.length)))?.classList.add('de-selected');
    } else {
      this.edgePaths()[s.index]?.classList.add('de-selected');
    }
  }

  private updateStatus(): void {
    const flow = this.model.kind === 'flowchart';
    const noun = flow ? 'node' : 'entity';
    if (this.connecting) {
      this.status.textContent = this.connectFrom === undefined
        ? `Click the ${noun} to connect from. Esc cancels.`
        : `Click the ${noun} to connect “${this.connectFrom}” to. Esc cancels.`;
    } else {
      const a = flow ? 'a node' : 'an entity';
      this.status.textContent = `Click ${a} or link to edit it. Double-click ${a} to rename it. C connects, N adds, Del deletes.`;
    }
  }

  private updateButtons(): void {
    this.undoButton.disabled = this.undoStack.length === 0;
    this.redoButton.disabled = this.redoStack.length === 0;
    this.deleteButton.disabled = !this.selected;
  }

  // ---- Side panel ----

  private renderPanel(): void {
    const sections = this.model.kind === 'flowchart' ? this.flowchartPanel(this.model) : this.erPanel(this.model);
    this.panel.replaceChildren(...sections);
    this.updateButtons();
  }

  /** Refreshes list rows after typing, without rebuilding the inputs. */
  private refreshLists(): void {
    this.panel.querySelectorAll<HTMLElement>('[data-row]').forEach((row) => {
      const [kind, index] = row.dataset.row!.split(':');
      row.textContent = kind === 'node' ? this.nodeRowText(Number(index)) : this.edgeRowText(Number(index));
    });
    this.updateStatus();
  }

  private nodeRowText(index: number): string {
    if (this.model.kind === 'flowchart') {
      const n = this.model.nodes[index];
      return n.label !== undefined && n.label !== n.id ? `${n.label} (${n.id})` : n.id;
    }
    const e = this.model.entities[index];
    return e.alias ? `${e.alias} (${e.name})` : e.name;
  }

  private edgeRowText(index: number): string {
    if (this.model.kind === 'flowchart') {
      const e = this.model.edges[index];
      return `${e.from} ${e.arrow} ${e.to}${e.label ? `: ${e.label}` : ''}`;
    }
    const r = this.model.relationships[index];
    return `${r.from} → ${r.to}: ${r.label}`;
  }

  private list(title: string, kind: 'node' | 'edge', count: number, onAdd: (() => void) | undefined): HTMLElement {
    const rows = h('ul', { className: 'de-list' });
    for (let i = 0; i < count; i++) {
      const s = this.selected;
      const active = kind === 'node' ? s?.type === 'node' && s.id === this.nodeNames()[i] : s?.type === 'edge' && s.index === i;
      const row = h('button', {
        type: 'button',
        className: active ? 'is-active' : undefined,
        'data-row': `${kind}:${i}`,
        onclick: () => this.select(kind === 'node' ? { type: 'node', id: this.nodeNames()[i] } : { type: 'edge', index: i }),
      }, kind === 'node' ? this.nodeRowText(i) : this.edgeRowText(i));
      rows.append(h('li', {}, row));
    }
    return h('section', { className: 'de-section' },
      h('div', { className: 'de-section-head' },
        h('h3', {}, `${title} (${count})`),
        onAdd && h('button', { type: 'button', className: 'de-small', onclick: onAdd }, '+ Add'),
      ),
      count ? rows : h('p', { className: 'de-empty' }, 'None yet.'),
    );
  }

  private textInput(value: string, title: string, onInput: (value: string, input: HTMLInputElement) => void, coalesce: string, attrs: Attrs = {}): HTMLInputElement {
    const input = h('input', { type: 'text', value, title, 'aria-label': title, ...attrs });
    input.spellcheck = false;
    input.addEventListener('input', () => {
      this.change(() => onInput(input.value, input), coalesce);
      this.refreshLists();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.canvas.focus();
      }
    });
    return input;
  }

  private nodeSelect(value: string, title: string, onChange: (value: string) => void): HTMLSelectElement {
    return select(this.nodeNames().map((n) => [n, n]), value, onChange, title);
  }

  // Flowchart

  private flowchartPanel(chart: Flowchart): HTMLElement[] {
    const sections: HTMLElement[] = [];
    const s = this.selected;
    if (s?.type === 'node') {
      const node = chart.nodes.find((n) => n.id === s.id);
      if (node) sections.push(this.flowNodeSection(chart, node));
    } else if (s?.type === 'edge' && chart.edges[s.index]) {
      sections.push(this.flowEdgeSection(chart, chart.edges[s.index], s.index));
    }
    sections.push(h('section', { className: 'de-section' },
      h('h3', {}, 'Diagram'),
      field('Direction', select(DIRECTIONS, chart.direction === 'TB' ? 'TD' : chart.direction, (v) => this.edit(() => { chart.direction = v; }), 'Direction')),
    ));
    sections.push(this.list('Nodes', 'node', chart.nodes.length, () => this.addNode()));
    sections.push(this.list('Links', 'edge', chart.edges.length, chart.nodes.length ? () => this.connect(chart.nodes[0].id, chart.nodes[chart.nodes.length - 1].id) : undefined));
    sections.push(this.groupSection(chart));
    if (chart.extra.length) sections.push(this.extraNote(chart.extra.length));
    return sections;
  }

  private flowNodeSection(chart: Flowchart, node: FlowNode): HTMLElement {
    const idInput = this.textInput(node.id, 'Id', (value, input) => {
      const ok = renameNode(chart, (this.selected as { id: string }).id, value.trim());
      input.classList.toggle('is-invalid', !ok);
      if (ok) this.selected = { type: 'node', id: value.trim() };
    }, `id:${node.id}`);
    const shapes = Object.entries(SHAPE_NAMES) as Array<[string, string]>;
    if (node.shape === 'custom') shapes.unshift(['custom', 'Custom (@{…})']);
    const groups: Array<[string, string]> = [['', 'None'], ...chart.groups.map((g): [string, string] => [g.id, g.title ?? g.id])];
    return h('section', { className: 'de-section de-selection' },
      h('h3', {}, 'Node'),
      field('Label', this.textInput(node.label ?? '', 'Label', (value) => {
        node.label = value === '' ? undefined : value;
        if (node.shape === 'custom' && node.custom && /label:\s*"[^"]*"/.test(node.custom)) {
          node.custom = node.custom.replace(/label:\s*"[^"]*"/, `label: "${value.replace(/"/g, "'")}"`);
        }
      }, `label:${node.id}`, { placeholder: node.id })),
      field('Shape', select(shapes, node.shape, (v) => this.edit(() => {
        node.shape = v as Shape;
        delete node.custom;
      }), 'Shape')),
      field('Id', idInput),
      chart.groups.length ? field('Subgraph', select(groups, node.group ?? '', (v) => this.edit(() => {
        if (v) node.group = v;
        else delete node.group;
      }), 'Subgraph')) : null,
      h('div', { className: 'de-actions' },
        h('button', { type: 'button', onclick: () => this.addLinkedNode(node.id) }, '+ Linked node'),
        h('button', { type: 'button', onclick: () => { this.select({ type: 'node', id: node.id }); this.toggleConnect(true); } }, '⤳ Connect to…'),
        h('button', { type: 'button', className: 'de-danger', onclick: () => this.deleteSelected() }, 'Delete node'),
      ),
    );
  }

  private flowEdgeSection(chart: Flowchart, edge: FlowEdge, index: number): HTMLElement {
    return h('section', { className: 'de-section de-selection' },
      h('h3', {}, 'Link'),
      field('Label', this.textInput(edge.label ?? '', 'Link label', (value) => {
        if (value === '') delete edge.label;
        else edge.label = value;
      }, `edge-label:${index}`)),
      field('From', this.nodeSelect(edge.from, 'From', (v) => this.edit(() => { edge.from = v; }))),
      field('To', this.nodeSelect(edge.to, 'To', (v) => this.edit(() => { edge.to = v; }))),
      field('Style', select(ARROWS, edge.arrow, (v) => this.edit(() => { edge.arrow = v; }), 'Link style')),
      h('div', { className: 'de-actions' },
        h('button', { type: 'button', onclick: () => this.edit(() => { [edge.from, edge.to] = [edge.to, edge.from]; }) }, '⇄ Reverse'),
        h('button', { type: 'button', className: 'de-danger', onclick: () => this.deleteSelected() }, 'Delete link'),
      ),
    );
  }

  private groupSection(chart: Flowchart): HTMLElement {
    const rows = chart.groups.map((g) => h('li', { className: 'de-group' },
      this.textInput(g.title ?? g.id, `Subgraph ${g.id} title`, (value) => { g.title = value; }, `group:${g.id}`),
      h('button', {
        type: 'button', className: 'de-small', title: 'Remove subgraph (keeps its nodes)',
        onclick: () => this.edit(() => {
          chart.groups = chart.groups.filter((other) => other !== g);
          for (const other of chart.groups) if (other.parent === g.id) other.parent = g.parent;
          for (const n of chart.nodes) if (n.group === g.id) n.group = g.parent;
          for (const n of chart.nodes) if (n.group === undefined) delete n.group;
        }),
      }, '✕'),
    ));
    return h('section', { className: 'de-section' },
      h('div', { className: 'de-section-head' },
        h('h3', {}, `Subgraphs (${chart.groups.length})`),
        h('button', {
          type: 'button', className: 'de-small',
          onclick: () => this.edit(() => {
            const ids = new Set([...chart.groups.map((g) => g.id), ...chart.nodes.map((n) => n.id)]);
            let i = chart.groups.length + 1;
            while (ids.has(`group${i}`)) i++;
            chart.groups.push({ id: `group${i}`, title: 'Group' });
            const s = this.selected;
            if (s?.type === 'node') {
              const node = chart.nodes.find((n) => n.id === s.id);
              if (node) node.group = `group${i}`;
            }
          }),
        }, '+ Add'),
      ),
      rows.length ? h('ul', { className: 'de-list' }, ...rows) : h('p', { className: 'de-empty' }, 'None. Adding one puts the selected node in it.'),
    );
  }

  // Entity relationship diagram

  private erPanel(diagram: ErDiagram): HTMLElement[] {
    const sections: HTMLElement[] = [];
    const s = this.selected;
    if (s?.type === 'node') {
      const entity = diagram.entities.find((e) => e.name === s.id);
      if (entity) sections.push(this.entitySection(diagram, entity));
    } else if (s?.type === 'edge' && diagram.relationships[s.index]) {
      sections.push(this.relationshipSection(diagram.relationships[s.index], s.index));
    }
    sections.push(h('section', { className: 'de-section' },
      h('h3', {}, 'Diagram'),
      field('Direction', select([['', 'Default'], ...DIRECTIONS], diagram.direction === 'TB' ? 'TD' : diagram.direction ?? '', (v) => this.edit(() => {
        if (v) diagram.direction = v;
        else delete diagram.direction;
      }), 'Direction')),
    ));
    sections.push(this.list('Entities', 'node', diagram.entities.length, () => this.addNode()));
    sections.push(this.list('Relationships', 'edge', diagram.relationships.length, diagram.entities.length
      ? () => this.connect(diagram.entities[0].name, diagram.entities[diagram.entities.length - 1].name)
      : undefined));
    if (diagram.extra.length) sections.push(this.extraNote(diagram.extra.length));
    return sections;
  }

  private entitySection(diagram: ErDiagram, entity: ErEntity): HTMLElement {
    const attrRows = entity.attributes.map((attr, i) => {
      const key = (k: string) => h('label', { className: 'de-key', title: { PK: 'Primary key', FK: 'Foreign key', UK: 'Unique key' }[k] },
        h('input', {
          type: 'checkbox', checked: attr.keys.includes(k),
          onchange: (e: Event) => this.change(() => {
            const on = (e.target as HTMLInputElement).checked;
            attr.keys = ['PK', 'FK', 'UK'].filter((x) => (x === k ? on : attr.keys.includes(x)));
          }),
        }), k);
      return h('tr', {},
        h('td', {}, this.textInput(attr.type, 'Type', (v) => { attr.type = cleanWord(v); }, `attr-type:${entity.name}:${i}`, { className: 'de-attr-type' })),
        h('td', {}, this.textInput(attr.name, 'Name', (v) => { attr.name = cleanWord(v); }, `attr-name:${entity.name}:${i}`)),
        h('td', { className: 'de-keys' }, key('PK'), key('FK'), key('UK')),
        h('td', {}, this.textInput(attr.comment ?? '', 'Comment', (v) => {
          if (v) attr.comment = v;
          else delete attr.comment;
        }, `attr-comment:${entity.name}:${i}`, { placeholder: 'Comment' })),
        h('td', {}, h('button', { type: 'button', className: 'de-small', title: 'Remove attribute', onclick: () => this.edit(() => { entity.attributes.splice(i, 1); }) }, '✕')),
      );
    });
    const nameInput = this.textInput(entity.name, 'Name', (value, input) => {
      const ok = renameEntity(diagram, (this.selected as { id: string }).id, value);
      input.classList.toggle('is-invalid', !ok);
      if (ok) this.selected = { type: 'node', id: value.trim() };
    }, `name:${entity.name}`);
    return h('section', { className: 'de-section de-selection' },
      h('h3', {}, 'Entity'),
      field('Name', nameInput),
      field('Display name', this.textInput(entity.alias ?? '', 'Display name', (v) => {
        if (v) entity.alias = v;
        else delete entity.alias;
      }, `alias:${entity.name}`, { placeholder: 'Same as name' })),
      h('div', { className: 'de-section-head' },
        h('h4', {}, 'Attributes'),
        h('button', {
          type: 'button', className: 'de-small',
          onclick: () => {
            this.edit(() => entity.attributes.push({ type: 'string', name: `field${entity.attributes.length + 1}`, keys: [] }));
            const inputs = this.panel.querySelectorAll<HTMLInputElement>('.de-attrs tr:last-child input[type=text]');
            inputs[1]?.focus();
            inputs[1]?.select();
          },
        }, '+ Attribute'),
      ),
      attrRows.length
        ? h('table', { className: 'de-attrs' }, h('tbody', {}, ...attrRows))
        : h('p', { className: 'de-empty' }, 'No attributes.'),
      h('div', { className: 'de-actions' },
        h('button', { type: 'button', onclick: () => this.addLinkedNode(entity.name) }, '+ Related entity'),
        h('button', { type: 'button', onclick: () => { this.select({ type: 'node', id: entity.name }); this.toggleConnect(true); } }, '⤳ Connect to…'),
        h('button', { type: 'button', className: 'de-danger', onclick: () => this.deleteSelected() }, 'Delete entity'),
      ),
    );
  }

  private relationshipSection(rel: ErRelationship, index: number): HTMLElement {
    const cards = Object.entries(CARDINALITY_NAMES) as Array<[string, string]>;
    return h('section', { className: 'de-section de-selection' },
      h('h3', {}, 'Relationship'),
      field('Label', this.textInput(rel.label, 'Relationship label', (v) => { rel.label = v; }, `rel-label:${index}`)),
      h('div', { className: 'de-rel' },
        this.nodeSelect(rel.from, 'From entity', (v) => this.edit(() => { rel.from = v; })),
        select(cards, rel.fromCardinality, (v) => this.edit(() => { rel.fromCardinality = v as Cardinality; }), `How many ${rel.from}`),
        select([['solid', 'identifying ——'], ['dashed', 'non-identifying ‐ ‐']], rel.identifying ? 'solid' : 'dashed', (v) => this.edit(() => { rel.identifying = v === 'solid'; }), 'Line'),
        select(cards, rel.toCardinality, (v) => this.edit(() => { rel.toCardinality = v as Cardinality; }), `How many ${rel.to}`),
        this.nodeSelect(rel.to, 'To entity', (v) => this.edit(() => { rel.to = v; })),
      ),
      h('p', { className: 'de-hint' }, `Each ${rel.to} has ${CARDINALITY_NAMES[rel.fromCardinality].toLowerCase()} ${rel.from}; each ${rel.from} has ${CARDINALITY_NAMES[rel.toCardinality].toLowerCase()} ${rel.to}.`),
      h('div', { className: 'de-actions' },
        h('button', {
          type: 'button',
          onclick: () => this.edit(() => {
            [rel.from, rel.to] = [rel.to, rel.from];
            [rel.fromCardinality, rel.toCardinality] = [rel.toCardinality, rel.fromCardinality];
          }),
        }, '⇄ Swap sides'),
        h('button', { type: 'button', className: 'de-danger', onclick: () => this.deleteSelected() }, 'Delete relationship'),
      ),
    );
  }

  private extraNote(count: number): HTMLElement {
    return h('p', { className: 'de-hint' }, `${count} line${count === 1 ? '' : 's'} (styles, classes, comments or syntax this editor doesn't handle) ${count === 1 ? 'is' : 'are'} kept as written. Use Edit source to change ${count === 1 ? 'it' : 'them'}.`);
  }
}
