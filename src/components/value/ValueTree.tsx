import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { describeRelative } from '../../lib/value-decoder';
import {
  buildTree,
  defaultExpanded,
  formatPath,
  nodeCopyText,
  nodeEntryText,
  nodePreview,
  type TreeNode
} from '../../lib/value-tree';
import type { JsonValue } from '../../lib/value-decoder';
import { Breakable } from './Breakable';
import { CopyButton } from './CopyButton';
import { ChevronIcon, MoreIcon } from './icons';

export interface ValueTreeProps {
  data: JsonValue;
  /** Accessible name for the tree, e.g. "color_mode value". */
  label: string;
  onCopied?: (message: string) => void;
  nowMs?: number;
  /** Expansion depth on first render. */
  initialDepth?: number;
  /** Bumped by the parent to expand (positive) or collapse (negative) all. */
  expandSignal?: number;
}

interface VisibleRow {
  node: TreeNode;
  embeddedOpen: boolean;
}

/** Rows drawn at once; a button draws the next batch (big values stay fast). */
export const TREE_BATCH = 400;
/** Characters of a string shown before "Show all". */
export const STRING_FOLD = 600;
/** Strings longer than this start on their own line, under the key. */
const INLINE_STRING = 40;

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short'
});

export function ValueTree({
  data,
  label,
  onCopied,
  nowMs,
  initialDepth = 2,
  expandSignal = 0
}: ValueTreeProps) {
  const { root, truncated, tooDeep } = useMemo(
    () => buildTree(data, nowMs === undefined ? {} : { nowMs }),
    [data, nowMs]
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => defaultExpanded(root, initialDepth));
  const [embeddedOpen, setEmbeddedOpen] = useState<Set<string>>(() => new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [limit, setLimit] = useState(TREE_BATCH);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  // Relative times ("in 3 days") use one clock per mount so they stay stable.
  const [fallbackNow] = useState(() => Date.now());
  const now = nowMs ?? fallbackNow;

  // "Expand all" / "Collapse" from the parent: adjust state while rendering
  // when the signal changes (React's pattern for deriving from a prop).
  // Callers key this component by its data, so new data remounts it.
  const [seenSignal, setSeenSignal] = useState(expandSignal);
  if (expandSignal !== seenSignal) {
    setSeenSignal(expandSignal);
    setExpanded(expandSignal > 0 ? defaultExpanded(root, Number.POSITIVE_INFINITY) : new Set());
    setLimit(TREE_BATCH);
  }

  // Top level shows the root's children directly: braces for the whole value
  // add nothing.
  const topLevel = useMemo(() => (root.children.length > 0 ? root.children : [root]), [root]);

  const visible = useMemo(() => {
    const rows: VisibleRow[] = [];
    const walk = (nodes: TreeNode[]) => {
      for (const node of nodes) {
        rows.push({ node, embeddedOpen: embeddedOpen.has(node.id) });
        if (node.children.length > 0 && expanded.has(node.id)) walk(node.children);
      }
    };
    walk(topLevel);
    return rows;
  }, [topLevel, expanded, embeddedOpen]);

  const activeId =
    focusedId && visible.some((row) => row.node.id === focusedId)
      ? focusedId
      : (visible[0]?.node.id ?? null);

  const toggle = useCallback((id: string, open?: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const shouldOpen = open ?? !next.has(id);
      if (shouldOpen) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleEmbedded = useCallback((id: string) => {
    setEmbeddedOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const focusRow = (id: string | undefined) => {
    if (!id) return;
    setFocusedId(id);
    rowRefs.current.get(id)?.focus();
  };

  const copy = async (text: string, message: string) => {
    if (await copyText(text)) onCopied?.(message);
  };

  const handleKeyDown = (event: React.KeyboardEvent, node: TreeNode) => {
    const index = visible.findIndex((row) => row.node.id === node.id);
    const isContainer = node.children.length > 0;
    const isOpen = expanded.has(node.id);

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        focusRow(visible[index + 1]?.node.id);
        break;
      case 'ArrowUp':
        event.preventDefault();
        focusRow(visible[index - 1]?.node.id);
        break;
      case 'Home':
        event.preventDefault();
        focusRow(visible[0]?.node.id);
        break;
      case 'End':
        event.preventDefault();
        focusRow(visible[visible.length - 1]?.node.id);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (isContainer && !isOpen) toggle(node.id, true);
        else if (isContainer) focusRow(node.children[0]?.id);
        else if (node.embedded) toggleEmbedded(node.id);
        break;
      case 'ArrowLeft': {
        event.preventDefault();
        if (isContainer && isOpen) {
          toggle(node.id, false);
        } else {
          const parentPath = node.path.slice(0, -1);
          if (parentPath.length > 0) focusRow(formatPath(parentPath));
        }
        break;
      }
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (isContainer) toggle(node.id);
        else if (node.embedded) toggleEmbedded(node.id);
        break;
      case 'c':
      case 'C':
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        void copy(nodeCopyText(node), `Copied ${describeNode(node)}`);
        break;
      case 'p':
      case 'P':
        if (event.metaKey || event.ctrlKey || event.altKey) return;
        event.preventDefault();
        void copy(formatPath(node.path), `Copied path ${formatPath(node.path)}`);
        break;
      case 'Escape':
        if (menuFor) {
          event.preventDefault();
          setMenuFor(null);
        }
        break;
      default:
        break;
    }
  };

  return (
    <div className="vt" role="tree" aria-label={label}>
      {visible.slice(0, limit).map(({ node, embeddedOpen: isEmbeddedOpen }) => (
        <TreeRow
          key={node.id}
          node={node}
          expanded={expanded.has(node.id)}
          embeddedOpen={isEmbeddedOpen}
          tabbable={node.id === activeId}
          menuOpen={menuFor === node.id}
          nowMs={now}
          rowRef={(el) => {
            if (el) rowRefs.current.set(node.id, el);
            else rowRefs.current.delete(node.id);
          }}
          onFocus={() => setFocusedId(node.id)}
          onToggle={() => toggle(node.id)}
          onToggleEmbedded={() => toggleEmbedded(node.id)}
          onKeyDown={(event) => handleKeyDown(event, node)}
          onMenu={(open) => setMenuFor(open ? node.id : null)}
          onCopy={(text, message) => void copy(text, message)}
          {...(onCopied ? { onCopied } : {})}
          label={label}
        />
      ))}
      {visible.length > limit ? (
        <button type="button" className="vt-more" onClick={() => setLimit((n) => n + TREE_BATCH)}>
          Show {Math.min(TREE_BATCH, visible.length - limit).toLocaleString()} more of{' '}
          {visible.length.toLocaleString()} rows
        </button>
      ) : null}
      {tooDeep ? (
        <div className="vt-note">
          Nested more than 100 levels deep: deeper parts are shown as JSON text.
        </div>
      ) : null}
      {truncated ? (
        <div className="vt-note">
          Large value: showing the first 5,000 entries. Copy the raw value to see everything.
        </div>
      ) : null}
    </div>
  );
}

interface TreeRowProps {
  node: TreeNode;
  expanded: boolean;
  embeddedOpen: boolean;
  tabbable: boolean;
  menuOpen: boolean;
  nowMs: number;
  label: string;
  rowRef: (el: HTMLDivElement | null) => void;
  onFocus: () => void;
  onToggle: () => void;
  onToggleEmbedded: () => void;
  onKeyDown: (event: React.KeyboardEvent) => void;
  onMenu: (open: boolean) => void;
  onCopy: (text: string, message: string) => void;
  onCopied?: (message: string) => void;
}

function TreeRow({
  node,
  expanded,
  embeddedOpen,
  tabbable,
  menuOpen,
  nowMs,
  label,
  rowRef,
  onFocus,
  onToggle,
  onToggleEmbedded,
  onKeyDown,
  onMenu,
  onCopy,
  onCopied
}: TreeRowProps) {
  const isContainer = node.children.length > 0;
  const level = node.depth;
  const indent = Math.max(0, level - 1) * 16;
  // A long string reads better under its key, at full width, than squeezed
  // into the space the key leaves.
  const block =
    !isContainer &&
    node.type === 'string' &&
    String(node.value).length + String(node.key ?? '').length > INLINE_STRING;

  return (
    <div
      ref={rowRef}
      className={`vt-row${menuOpen ? ' is-menu' : ''}`}
      role="treeitem"
      aria-level={level}
      aria-expanded={isContainer ? expanded : node.embedded ? embeddedOpen : undefined}
      aria-label={`${node.key ?? 'value'}: ${isContainer ? nodePreview(node) : nodeCopyText(node).slice(0, 80)}`}
      tabIndex={tabbable ? 0 : -1}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
    >
      <div
        className={`vt-line${block ? ' is-block' : ''}`}
        style={{ paddingLeft: indent }}
        onClick={isContainer ? onToggle : undefined}
      >
        <span className={`vt-chevron${isContainer ? '' : ' is-leaf'}${expanded ? ' is-open' : ''}`}>
          {isContainer ? <ChevronIcon size={11} /> : null}
        </span>
        {node.key !== null ? (
          <span className={typeof node.key === 'number' ? 'vt-index' : 'vt-key'}>
            {typeof node.key === 'number' ? node.key : node.key}
          </span>
        ) : null}
        {node.key !== null ? <span className="vt-colon">:</span> : null}
        <span className="vt-value">
          {isContainer ? (
            <span className="vt-preview">{expanded ? summarize(node) : nodePreview(node)}</span>
          ) : (
            <PrimitiveValue node={node} />
          )}
          {node.timestampMs !== null ? (
            <span className="vt-time" title={new Date(node.timestampMs).toISOString()}>
              {dateFormatter.format(node.timestampMs)} · {describeRelative(node.timestampMs, nowMs)}
            </span>
          ) : null}
          {node.embedded ? (
            <button
              type="button"
              className={`vt-embedded${embeddedOpen ? ' is-open' : ''}`}
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                onToggleEmbedded();
              }}
            >
              {node.embedded.kind === 'jwt' ? 'JWT' : 'JSON'}
              <ChevronIcon size={10} />
            </button>
          ) : null}
        </span>
        <span className="vt-actions">
          <CopyButton
            size="sm"
            text={nodeCopyText(node)}
            label={`Copy ${describeNode(node)}`}
            {...(onCopied ? { onCopied: () => onCopied(`Copied ${describeNode(node)}`) } : {})}
          />
          <button
            type="button"
            className="g-copy g-copy--sm"
            aria-label={`More copy options for ${String(node.key ?? 'value')}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation();
              onMenu(!menuOpen);
            }}
          >
            <MoreIcon size={12} />
          </button>
        </span>
      </div>
      {menuOpen ? <RowMenu node={node} onClose={() => onMenu(false)} onCopy={onCopy} /> : null}
      {node.embedded && embeddedOpen && node.embedded.data !== undefined ? (
        <div className="vt-nested" style={{ marginLeft: indent + 18 }}>
          <ValueTree
            data={
              node.embedded.kind === 'jwt' && node.embedded.jwt
                ? node.embedded.jwt.payload
                : node.embedded.data
            }
            label={`${label}, ${String(node.key)} decoded`}
            initialDepth={1}
            {...(onCopied ? { onCopied } : {})}
            nowMs={nowMs}
          />
        </div>
      ) : null}
    </div>
  );
}

function PrimitiveValue({ node }: { node: TreeNode }) {
  switch (node.type) {
    case 'string':
      return <StringValue text={node.value as string} />;
    case 'number':
      return <span className="vt-number">{String(node.value)}</span>;
    case 'boolean':
      return <span className="vt-bool">{String(node.value)}</span>;
    case 'null':
      return <span className="vt-null">null</span>;
    default:
      // Empty object or array.
      return <span className="vt-preview">{node.type === 'array' ? '[]' : '{}'}</span>;
  }
}

/** A string, folded past STRING_FOLD characters, wrapping at natural points. */
function StringValue({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const folded = !all && text.length > STRING_FOLD;
  return (
    <span className="vt-string">
      "<Breakable text={folded ? text.slice(0, STRING_FOLD) : text} />
      {folded ? '…' : '"'}
      {text.length > STRING_FOLD ? (
        <button
          type="button"
          className="vt-fold"
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            setAll(!all);
          }}
        >
          {all ? 'Show less' : `Show all ${text.length.toLocaleString()} characters`}
        </button>
      ) : null}
    </span>
  );
}

function RowMenu({
  node,
  onClose,
  onCopy
}: {
  node: TreeNode;
  onClose: () => void;
  onCopy: (text: string, message: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const items: Array<{ label: string; text: string; hint: string }> = [];
  if (typeof node.key === 'string')
    items.push({ label: 'Copy key', text: node.key, hint: node.key });
  items.push({
    label: 'Copy value',
    text: nodeCopyText(node),
    hint: node.children.length ? 'JSON' : ''
  });
  if (typeof node.key === 'string')
    items.push({ label: 'Copy "key": value', text: nodeEntryText(node), hint: '' });
  items.push({
    label: 'Copy path',
    text: formatPath(node.path, 'jsonpath'),
    hint: formatPath(node.path, 'jsonpath')
  });
  items.push({
    label: 'Copy jq path',
    text: formatPath(node.path, 'jq'),
    hint: formatPath(node.path, 'jq')
  });
  items.push({
    label: 'Copy JS accessor',
    text: formatPath(node.path, 'js'),
    hint: formatPath(node.path, 'js')
  });

  return (
    <div className="vt-menu" role="menu" ref={ref}>
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className="vt-menu-item"
          onClick={(event) => {
            event.stopPropagation();
            onCopy(item.text, item.label.replace('Copy', 'Copied'));
            onClose();
          }}
        >
          <span>{item.label}</span>
          {item.hint ? <span className="vt-menu-hint">{item.hint}</span> : null}
        </button>
      ))}
    </div>
  );
}

function summarize(node: TreeNode): string {
  return node.type === 'array'
    ? `${node.size} item${node.size === 1 ? '' : 's'}`
    : `${node.size} key${node.size === 1 ? '' : 's'}`;
}

function describeNode(node: TreeNode): string {
  if (node.key === null) return 'value';
  if (typeof node.key === 'number') return `item ${node.key}`;
  return node.children.length ? `“${node.key}” object` : `“${node.key}”`;
}
