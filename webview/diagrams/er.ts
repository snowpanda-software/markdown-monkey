// A Mermaid entity relationship diagram (erDiagram) as an editable model,
// read from and written back to Mermaid source. Entities, their attributes
// and relationships are understood; any other line is kept verbatim.

import { headerLine } from './flowchart';

export type Cardinality = 'one' | 'zeroOrOne' | 'zeroOrMore' | 'oneOrMore';

export interface ErAttribute {
  type: string;
  name: string;
  /** PK, FK and/or UK. */
  keys: string[];
  comment?: string;
}

export interface ErEntity {
  name: string;
  /** The display name, from NAME[Alias]. */
  alias?: string;
  attributes: ErAttribute[];
  classes?: string;
}

export interface ErRelationship {
  from: string;
  to: string;
  /** How many `from` entities each `to` relates to. */
  fromCardinality: Cardinality;
  /** How many `to` entities each `from` relates to. */
  toCardinality: Cardinality;
  /** Solid line (--) when true, dashed (..) when false. */
  identifying: boolean;
  label: string;
}

export interface ErDiagram {
  kind: 'er';
  preamble: string[];
  direction?: string;
  entities: ErEntity[];
  relationships: ErRelationship[];
  extra: string[];
}

export const CARDINALITY_NAMES: Record<Cardinality, string> = {
  one: 'Exactly one',
  zeroOrOne: 'Zero or one',
  zeroOrMore: 'Zero or more',
  oneOrMore: 'One or more',
};

const LEFT: Record<string, Cardinality> = { '||': 'one', '|o': 'zeroOrOne', '}o': 'zeroOrMore', '}|': 'oneOrMore' };
const RIGHT: Record<string, Cardinality> = { '||': 'one', 'o|': 'zeroOrOne', 'o{': 'zeroOrMore', '|{': 'oneOrMore' };
const LEFT_TEXT = Object.fromEntries(Object.entries(LEFT).map(([k, v]) => [v, k])) as Record<Cardinality, string>;
const RIGHT_TEXT = Object.fromEntries(Object.entries(RIGHT).map(([k, v]) => [v, k])) as Record<Cardinality, string>;

const NAME = String.raw`(?:"[^"]+"|[\p{L}\p{N}_][\p{L}\p{N}_\-]*)`;
const REL_RE = new RegExp(String.raw`^(${NAME})\s*(\|o|\|\||\}o|\}\|)(--|\.\.)(o\||\|\||o\{|\|\{)\s*(${NAME})\s*:\s*(.*?)\s*;?$`, 'u');
const ENTITY_RE = new RegExp(String.raw`^(${NAME})(?:\[\s*("[^"]*"|[^\]]*?)\s*\])?(?::::([\w\-,]+))?\s*(\{)?\s*(.*?)$`, 'u');
const ATTR_RE = /^([\p{L}_][\p{L}\p{N}_\-()[\]<>,.]*)\s+([\p{L}_*][\p{L}\p{N}_\-()[\]]*)((?:\s+(?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*)?)(?:\s+"([^"]*)")?\s*$/u;

const unquote = (s: string) => s.replace(/^"(.*)"$/, '$1');

export function isErDiagram(source: string): boolean {
  const lines = source.split('\n');
  const i = headerLine(lines);
  return i >= 0 && /^erDiagram\s*$/.test(lines[i].trim());
}

function parseAttribute(line: string): ErAttribute | null {
  const m = ATTR_RE.exec(line.trim());
  if (!m) return null;
  const attr: ErAttribute = { type: m[1], name: m[2], keys: m[3] ? m[3].split(',').map((k) => k.trim()).filter(Boolean) : [] };
  if (m[4] !== undefined) attr.comment = m[4];
  return attr;
}

export function parseErDiagram(source: string): ErDiagram | null {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const header = headerLine(lines);
  if (header < 0 || !/^erDiagram\s*$/.test(lines[header].trim())) return null;
  const diagram: ErDiagram = { kind: 'er', preamble: lines.slice(0, header), entities: [], relationships: [], extra: [] };
  const byName = new Map<string, ErEntity>();
  const entity = (name: string): ErEntity => {
    name = unquote(name);
    let e = byName.get(name);
    if (!e) {
      e = { name, attributes: [] };
      byName.set(name, e);
      diagram.entities.push(e);
    }
    return e;
  };

  let open: ErEntity | undefined;
  for (const raw of lines.slice(header + 1)) {
    const line = raw.trim();
    if (!line) continue;
    if (open) {
      // Inside NAME { … }; a closing brace may follow the last attribute.
      const body = line.replace(/\}\s*$/, '').trim();
      if (body) {
        const attr = parseAttribute(body);
        if (attr) open.attributes.push(attr);
        else diagram.extra.push(`%% ${body}`);
      }
      if (line.endsWith('}')) open = undefined;
      continue;
    }
    if (line.startsWith('%%')) {
      diagram.extra.push(line);
      continue;
    }
    const dir = /^direction\s+(TB|TD|BT|RL|LR)\s*$/i.exec(line);
    if (dir) {
      diagram.direction = dir[1].toUpperCase();
      continue;
    }
    if (/^(classDef|class|style|accTitle|accDescr)\b/.test(line)) {
      diagram.extra.push(line);
      continue;
    }
    const rel = REL_RE.exec(line);
    if (rel) {
      const from = entity(rel[1]).name;
      const to = entity(rel[5]).name;
      diagram.relationships.push({
        from,
        to,
        fromCardinality: LEFT[rel[2]],
        identifying: rel[3] === '--',
        toCardinality: RIGHT[rel[4]],
        label: unquote(rel[6]),
      });
      continue;
    }
    const ent = ENTITY_RE.exec(line);
    if (ent) {
      const e = entity(ent[1]);
      if (ent[2] !== undefined) e.alias = unquote(ent[2]);
      if (ent[3]) e.classes = ent[3];
      if (ent[4]) {
        // NAME { … } on one line, or the start of a block.
        let rest = ent[5];
        const closes = rest.endsWith('}');
        rest = rest.replace(/\}\s*$/, '').trim();
        if (rest) {
          for (const part of rest.split(/\s{2,}|;/)) {
            const attr = parseAttribute(part);
            if (attr) e.attributes.push(attr);
          }
        }
        if (!closes) open = e;
      } else if (ent[5]) {
        diagram.extra.push(line);
      }
      continue;
    }
    diagram.extra.push(line);
  }
  return diagram;
}

// ---- Writing ----

function nameText(name: string): string {
  return /^[\p{L}\p{N}_][\p{L}\p{N}_\-]*$/u.test(name) ? name : `"${name.replace(/"/g, "'")}"`;
}

function labelText(label: string): string {
  return /^[\p{L}\p{N}_\-]+$/u.test(label) ? label : `"${label.replace(/"/g, "'")}"`;
}

/** Attribute types and names can't hold spaces. */
export function cleanWord(text: string): string {
  return text.trim().replace(/\s+/g, '_').replace(/["{}]/g, '');
}

export function serializeErDiagram(diagram: ErDiagram): string {
  const out = [...diagram.preamble, 'erDiagram'];
  if (diagram.direction) out.push(`  direction ${diagram.direction}`);
  const related = new Set(diagram.relationships.flatMap((r) => [r.from, r.to]));
  for (const e of diagram.entities) {
    const alias = e.alias !== undefined && e.alias !== '' ? `["${e.alias.replace(/"/g, "'")}"]` : '';
    const cls = e.classes ? `:::${e.classes}` : '';
    const head = nameText(e.name) + alias + cls;
    if (e.attributes.length) {
      out.push(`  ${head} {`);
      for (const a of e.attributes) {
        let line = `    ${a.type || 'string'} ${a.name || 'field'}`;
        if (a.keys.length) line += ' ' + a.keys.join(', ');
        if (a.comment) line += ` "${a.comment.replace(/"/g, "'")}"`;
        out.push(line);
      }
      out.push('  }');
    } else if (alias || cls || !related.has(e.name)) {
      out.push(`  ${head}`);
    }
  }
  for (const r of diagram.relationships) {
    const line = `${LEFT_TEXT[r.fromCardinality]}${r.identifying ? '--' : '..'}${RIGHT_TEXT[r.toCardinality]}`;
    out.push(`  ${nameText(r.from)} ${line} ${nameText(r.to)} : ${labelText(r.label || 'has')}`);
  }
  for (const line of diagram.extra) out.push('  ' + line);
  return out.join('\n');
}

export function newEntityName(diagram: ErDiagram): string {
  const names = new Set(diagram.entities.map((e) => e.name));
  for (let i = diagram.entities.length + 1; ; i++) {
    if (!names.has(`ENTITY${i}`)) return `ENTITY${i}`;
  }
}

/** Renames an entity and its relationships. Returns false if the name is taken or empty. */
export function renameEntity(diagram: ErDiagram, from: string, to: string): boolean {
  to = to.trim();
  if (from === to) return true;
  if (!to || to.includes('"') || diagram.entities.some((e) => e.name === to)) return false;
  for (const e of diagram.entities) if (e.name === from) e.name = to;
  for (const r of diagram.relationships) {
    if (r.from === from) r.from = to;
    if (r.to === from) r.to = to;
  }
  return true;
}

export function removeEntity(diagram: ErDiagram, name: string): void {
  diagram.entities = diagram.entities.filter((e) => e.name !== name);
  diagram.relationships = diagram.relationships.filter((r) => r.from !== name && r.to !== name);
}
