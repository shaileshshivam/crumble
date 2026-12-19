import { describe, expect, it } from 'vitest';
import {
  buildTree,
  defaultExpanded,
  formatPath,
  nodeCopyText,
  nodeEntryText,
  nodePreview
} from './value-tree';

const sample = {
  user: { name: 'Ada', roles: ['admin', 'dev'], 'display name': 'A. L.' },
  exp: 1796070991,
  active: true,
  note: null
};

describe('value-tree', () => {
  it('builds nodes with paths, types and sizes', () => {
    const { root, truncated } = buildTree(sample);
    expect(truncated).toBe(false);
    expect(root.type).toBe('object');
    expect(root.size).toBe(4);

    const user = root.children[0]!;
    expect(user.id).toBe('$.user');
    const role = user.children.find((c) => c.key === 'roles')!.children[1]!;
    expect(role.path).toEqual(['user', 'roles', 1]);
    expect(role.id).toBe('$.user.roles[1]');
    expect(root.children.find((c) => c.key === 'note')!.type).toBe('null');
  });

  it('formats paths for JSONPath, jq and JavaScript, quoting odd keys', () => {
    const path = ['user', 'display name', 0];
    expect(formatPath(path, 'jsonpath')).toBe('$.user["display name"][0]');
    expect(formatPath(path, 'jq')).toBe('.user.["display name"][0]');
    expect(formatPath(path, 'js')).toBe('data.user["display name"][0]');
    expect(formatPath([], 'jq')).toBe('.');
  });

  it('produces copy text for leaves, subtrees and entries', () => {
    const { root } = buildTree(sample);
    const name = root.children[0]!.children[0]!;
    expect(nodeCopyText(name)).toBe('Ada');
    expect(nodeCopyText(root.children[0]!.children[1]!)).toBe('[\n  "admin",\n  "dev"\n]');
    expect(nodeEntryText(name)).toBe('"name": "Ada"');
    expect(nodeCopyText(root.children[2]!)).toBe('true');
  });

  it('annotates JWT time claims and timestamp-like values', () => {
    const { root } = buildTree({ exp: 1796070991, iat: 1, other: 1796070991, count: 3 });
    expect(root.children[0]!.timestampMs).toBe(1796070991000);
    expect(root.children[1]!.timestampMs).toBe(1000);
    expect(root.children[2]!.timestampMs).toBe(1796070991000);
    expect(root.children[3]!.timestampMs).toBeNull();
  });

  it('decodes JSON and JWTs nested inside string leaves', () => {
    const header = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    const payload = Buffer.from('{"sub":"x"}').toString('base64url');
    const { root } = buildTree({
      prefs: '{"theme":"dark"}',
      token: `${header}.${payload}.`,
      plain: 'hello world'
    });
    expect(root.children[0]!.embedded?.kind).toBe('json');
    expect(root.children[1]!.embedded?.kind).toBe('jwt');
    expect(root.children[2]!.embedded).toBeNull();
  });

  it('caps node count on huge payloads', () => {
    const big = Array.from({ length: 50 }, (_, i) => ({ i }));
    const { root, truncated } = buildTree(big, { maxNodes: 20 });
    expect(truncated).toBe(true);
    expect(root.children.length).toBeLessThan(50);
  });

  it('previews collapsed nodes and picks default expansion', () => {
    const { root } = buildTree(sample);
    expect(nodePreview(root.children[0]!)).toBe('{ name, roles, display name }');
    expect(nodePreview(root.children[0]!.children[1]!)).toBe('Array(2)');
    const expanded = defaultExpanded(root, 1);
    expect(expanded.has('$')).toBe(true);
    expect(expanded.has('$.user')).toBe(false);
  });
});

describe('hostile trees', () => {
  it('ignores time claims no date can hold', () => {
    const { root } = buildTree({ exp: 1e20, iat: 1700000000 });
    const [exp, iat] = root.children;
    expect(exp?.timestampMs).toBeNull();
    expect(iat?.timestampMs).toBe(1700000000 * 1000);
  });

  it('draws 100 levels and shows anything deeper as text, without overflowing', () => {
    let value: unknown = 'bottom';
    for (let i = 0; i < 20_000; i += 1) value = [value];
    const { root, tooDeep } = buildTree(value as never);
    expect(tooDeep).toBe(true);
    let node = root;
    while (node.children[0]) node = node.children[0];
    expect(node.depth).toBe(100);
    expect(node.type).toBe('string');
    // JSON text, or a note when even that is too deep for the browser.
    expect(String(node.value)).toMatch(/^\[\[\[|nested too deeply/);
    expect(() => defaultExpanded(root, Number.POSITIVE_INFINITY)).not.toThrow();
  });
});
