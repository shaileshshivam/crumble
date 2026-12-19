/**
 * Turns decoded JSON into a tree the viewer can render and copy from.
 *
 * Every node knows its path, so the UI can copy a key, a value, a whole
 * subtree, or the path to reach it (`$.user.roles[0]`, jq `.user.roles[0]`,
 * or JavaScript `data.user.roles[0]`). String leaves that themselves hold
 * structured data (a JWT or JSON inside a claim) carry an `embedded` decode,
 * so nested values can be expanded in place.
 */

import {
  decodeValue,
  parseTimestamp,
  validDateMs,
  type DecodedValue,
  type JsonValue
} from './value-decoder';

export type NodeType = 'object' | 'array' | 'string' | 'number' | 'boolean' | 'null';
export type PathSegment = string | number;

export interface TreeNode {
  /** Stable id built from the path; usable as a React key. */
  id: string;
  key: PathSegment | null;
  path: PathSegment[];
  depth: number;
  type: NodeType;
  value: JsonValue;
  children: TreeNode[];
  /** Number of direct children for objects and arrays. */
  size: number;
  /** For numbers and numeric strings that look like dates or JWT time claims. */
  timestampMs: number | null;
  /** Structured content found inside a string leaf. */
  embedded: DecodedValue | null;
}

export interface BuildTreeOptions {
  /** Caps the number of nodes so huge payloads stay responsive. */
  maxNodes?: number;
  /** Decode JSON/JWT found inside string leaves (one level deep per leaf). */
  decodeEmbedded?: boolean;
  nowMs?: number;
}

/** Deeper containers are shown as JSON text, so hostile nesting can't overflow the stack. */
export const MAX_TREE_DEPTH = 100;

const TIME_CLAIMS = new Set([
  'exp',
  'iat',
  'nbf',
  'auth_time',
  'updated_at',
  'created_at',
  'expires_at'
]);

export function buildTree(
  value: JsonValue,
  options: BuildTreeOptions = {}
): { root: TreeNode; truncated: boolean; tooDeep: boolean } {
  const maxNodes = options.maxNodes ?? 5000;
  const decodeEmbedded = options.decodeEmbedded ?? true;
  let count = 0;
  let truncated = false;
  let tooDeep = false;

  const visit = (
    current: JsonValue,
    key: PathSegment | null,
    path: PathSegment[],
    depth: number
  ): TreeNode => {
    count += 1;
    let type = nodeType(current);
    if ((type === 'object' || type === 'array') && depth >= MAX_TREE_DEPTH) {
      tooDeep = true;
      type = 'string';
      current = deepText(current);
    }
    const node: TreeNode = {
      id: path.length === 0 ? '$' : formatPath(path, 'jsonpath'),
      key,
      path,
      depth,
      type,
      value: current,
      children: [],
      size: 0,
      timestampMs: null,
      embedded: null
    };

    if (type === 'object' || type === 'array') {
      const entries: Array<[PathSegment, JsonValue]> =
        type === 'array'
          ? (current as JsonValue[]).map((item, index) => [index, item])
          : Object.entries(current as Record<string, JsonValue>);
      node.size = entries.length;
      for (const [childKey, childValue] of entries) {
        if (count >= maxNodes) {
          truncated = true;
          break;
        }
        node.children.push(visit(childValue, childKey, [...path, childKey], depth + 1));
      }
      return node;
    }

    node.timestampMs = detectTimestamp(current, key);

    if (decodeEmbedded && type === 'string' && typeof current === 'string' && current.length >= 8) {
      const decoded = decodeValue(
        current,
        options.nowMs === undefined ? {} : { nowMs: options.nowMs }
      );
      if (decoded.data !== undefined && (decoded.kind === 'jwt' || decoded.kind === 'json')) {
        node.embedded = decoded;
      }
    }

    return node;
  };

  return { root: visit(value, null, [], 0), truncated, tooDeep };
}

/** JSON text for a container too deep to draw, without recursing in JS. */
function deepText(value: JsonValue): string {
  try {
    const text = JSON.stringify(value);
    return text.length > 2000 ? `${text.slice(0, 2000)}…` : text;
  } catch {
    return '[nested too deeply to show]';
  }
}

function nodeType(value: JsonValue): NodeType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  switch (typeof value) {
    case 'object':
      return 'object';
    case 'string':
      return 'string';
    case 'number':
      return 'number';
    default:
      return 'boolean';
  }
}

function detectTimestamp(value: JsonValue, key: PathSegment | null): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (typeof key === 'string' && TIME_CLAIMS.has(key) && value > 0) {
      // JWT-style claims are seconds; tolerate milliseconds too.
      return validDateMs(value > 1e12 ? value : value * 1000);
    }
    return parseTimestamp(String(value));
  }
  if (typeof value === 'string') {
    return parseTimestamp(value);
  }
  return null;
}

// ── Paths ───────────────────────────────────────────────────────

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * - `jsonpath`: `$.user.roles[0]`, `$["odd key"]`
 * - `jq`:       `.user.roles[0]`, `.["odd key"]`
 * - `js`:       `data.user.roles[0]`, `data["odd key"]`
 */
export function formatPath(
  path: PathSegment[],
  style: 'jsonpath' | 'jq' | 'js' = 'jsonpath'
): string {
  const root = style === 'jsonpath' ? '$' : style === 'js' ? 'data' : '';
  let out = root;
  for (const segment of path) {
    if (typeof segment === 'number') {
      out += `[${segment}]`;
    } else if (IDENTIFIER_RE.test(segment)) {
      out += `.${segment}`;
    } else {
      out += `${style === 'jq' ? '.' : ''}[${JSON.stringify(segment)}]`;
    }
  }
  return out === '' ? '.' : out;
}

// ── Copy text ───────────────────────────────────────────────────

/** What "copy value" puts on the clipboard for a node. */
export function nodeCopyText(node: Pick<TreeNode, 'type' | 'value'>): string {
  if (node.type === 'string') return node.value as string;
  if (node.type === 'object' || node.type === 'array') return JSON.stringify(node.value, null, 2);
  return String(node.value);
}

/** `"key": value` as it appears in JSON, for "copy entry". */
export function nodeEntryText(node: Pick<TreeNode, 'key' | 'type' | 'value'>): string {
  const valueJson = JSON.stringify(node.value, null, 2);
  if (node.key === null || typeof node.key === 'number') return valueJson;
  return `${JSON.stringify(node.key)}: ${valueJson}`;
}

/** One-line preview for a collapsed object or array. */
export function nodePreview(
  node: Pick<TreeNode, 'type' | 'value' | 'size'>,
  maxLength = 48
): string {
  if (node.type === 'array') return `Array(${node.size})`;
  if (node.type === 'object') {
    const keys = Object.keys(node.value as Record<string, JsonValue>);
    const shown = keys.join(', ');
    return `{ ${shown.length > maxLength ? `${shown.slice(0, maxLength - 1)}…` : shown} }`;
  }
  return nodeCopyText(node);
}

/** Ids of nodes that should start expanded: the root and shallow levels. */
export function defaultExpanded(root: TreeNode, depth = 2): Set<string> {
  const ids = new Set<string>();
  const walk = (node: TreeNode) => {
    if (node.children.length > 0 && node.depth < depth) {
      ids.add(node.id);
      node.children.forEach(walk);
    }
  };
  walk(root);
  return ids;
}
