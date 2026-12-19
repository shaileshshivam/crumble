import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { highlightJsonLines } from '../../lib/json-highlight';
import {
  decodeValue,
  describeDecoding,
  describeRelative,
  type DecodedValue
} from '../../lib/value-decoder';
import { ErrorBoundary } from '../ErrorBoundary';
import { CopyButton } from './CopyButton';
import { ClockIcon, ShieldIcon } from './icons';
import { ValueTree } from './ValueTree';
import './value-viewer.css';

export interface ValueViewerProps {
  /** Cookie name or storage key. */
  name: string;
  raw: string;
  /** Fixed clock for tests. */
  nowMs?: number;
  /** Longest value to decode (default 64 KB, enough for any cookie). */
  decodeLimit?: number;
}

type ViewId = 'tree' | 'payload' | 'header' | 'text' | 'value' | 'raw';

const dateFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short'
});

/**
 * Shows a cookie or storage value decoded: JWTs split into header, payload
 * and signature with expiry; JSON and form data as a copyable tree; scalars
 * with their meaning (dates, ids). The raw value is always one click away.
 */
/**
 * The viewer, guarded: a value it can't draw shows as raw text instead of
 * taking the panel down with it.
 */
export function ValueViewer(props: ValueViewerProps) {
  return (
    <ErrorBoundary
      resetKey={props.raw}
      fallback={() => (
        <div className="vv">
          <p className="vv-note">This value couldn’t be decoded, so it’s shown as stored.</p>
          <div className="vv-body">
            <pre className="vv-pre">{props.raw}</pre>
          </div>
        </div>
      )}
    >
      <DecodedViewer {...props} />
    </ErrorBoundary>
  );
}

function DecodedViewer({ name, raw, nowMs, decodeLimit = 64 * 1024 }: ValueViewerProps) {
  const decoded = useMemo(
    () => decodeValue(raw, { maxLength: decodeLimit, ...(nowMs === undefined ? {} : { nowMs }) }),
    [raw, nowMs, decodeLimit]
  );
  const views = useMemo(() => viewsFor(decoded), [decoded]);
  const [chosenView, setView] = useState<ViewId>(views[0]?.id ?? 'raw');
  // Derived, so a new value with different views never shows a stale tab.
  const view: ViewId = views.some((item) => item.id === chosenView)
    ? chosenView
    : (views[0]?.id ?? 'raw');
  const [expandSignal, setExpandSignal] = useState(0);
  const [message, setMessage] = useState('');
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fallbackNow] = useState(() => Date.now());
  const now = nowMs ?? fallbackNow;

  useEffect(
    () => () => {
      if (messageTimer.current) clearTimeout(messageTimer.current);
    },
    []
  );

  const announce = (text: string) => {
    setMessage(text);
    if (messageTimer.current) clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(''), 1600);
  };

  const chain = describeDecoding(decoded);
  const isTreeView = view === 'tree' || view === 'payload' || view === 'header';
  const currentText = textForView(decoded, view);

  return (
    <div className="vv">
      <div className="vv-toolbar">
        <div className="vv-chain">
          {chain ? (
            <span className="vv-tag">{chain}</span>
          ) : (
            <span className="vv-tag is-plain">Plain value</span>
          )}
          <span className="vv-size">{formatSize(byteLength(raw))}</span>
        </div>
        <CopyButton
          text={currentText}
          label={copyLabelForView(view)}
          onCopied={(label) => announce(label.replace('Copy', 'Copied'))}
          showLabel
          size="sm"
        />
      </div>

      {decoded.jwt ? <JwtStatus decoded={decoded} nowMs={now} /> : null}

      {views.length > 1 ? (
        <div className="vv-tabs" role="tablist" aria-label="Value view">
          {views.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={view === item.id}
              className={`vv-tab${view === item.id ? ' is-active' : ''}`}
              onClick={() => setView(item.id)}
            >
              {item.label}
            </button>
          ))}
          {isTreeView ? (
            <span className="vv-tab-tools">
              <button
                type="button"
                className="vv-link"
                onClick={() => setExpandSignal((n) => Math.abs(n) + 1)}
              >
                Expand all
              </button>
              <button
                type="button"
                className="vv-link"
                onClick={() => setExpandSignal((n) => -(Math.abs(n) + 1))}
              >
                Collapse
              </button>
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="vv-body" role="tabpanel">
        {view === 'tree' && decoded.data !== undefined ? (
          <ValueTree
            key={`tree:${raw}`}
            data={decoded.data}
            label={`${name} value`}
            onCopied={announce}
            nowMs={now}
            expandSignal={expandSignal}
          />
        ) : null}
        {view === 'payload' && decoded.jwt ? (
          <ValueTree
            key={`payload:${raw}`}
            data={decoded.jwt.payload}
            label={`${name} JWT payload`}
            onCopied={announce}
            nowMs={now}
            expandSignal={expandSignal}
          />
        ) : null}
        {view === 'header' && decoded.jwt ? (
          <ValueTree
            key={`header:${raw}`}
            data={decoded.jwt.header}
            label={`${name} JWT header`}
            onCopied={announce}
            nowMs={now}
            expandSignal={expandSignal}
          />
        ) : null}
        {view === 'text' ? <JsonText text={currentText} /> : null}
        {view === 'value' ? <ScalarValue decoded={decoded} /> : null}
        {view === 'raw' ? <pre className="vv-pre">{raw}</pre> : null}
      </div>

      {decoded.hints.length > 0 && !decoded.jwt ? (
        <ul className="vv-hints">
          {decoded.hints.map((hint) => (
            <li key={hint.label + hint.detail}>
              <ClockIcon size={13} />
              <span>
                <strong>{hint.label}</strong>{' '}
                {hint.timestampMs !== undefined
                  ? `${dateFormatter.format(hint.timestampMs)} · ${describeRelative(hint.timestampMs, now)}`
                  : hint.detail}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {decoded.truncated ? (
        <p className="vv-note">
          This value is larger than {Math.round(decodeLimit / 1024)} KB, so it’s shown as stored,
          not decoded.
        </p>
      ) : null}

      <div className="vv-live" role="status" aria-live="polite">
        {message ? <span className="vv-flash">{message}</span> : null}
      </div>
    </div>
  );
}

function JwtStatus({ decoded, nowMs }: { decoded: DecodedValue; nowMs: number }) {
  const jwt = decoded.jwt;
  if (!jwt) return null;
  // Colour only when it matters: expired, or expiring within the hour.
  const state =
    jwt.expired === true
      ? 'expired'
      : jwt.expiresAtMs !== null && jwt.expiresAtMs - nowMs < 3_600_000
        ? 'soon'
        : jwt.expired === false
          ? 'valid'
          : 'none';
  return (
    <div className={`vv-jwt is-${state}`}>
      <div className="vv-jwt-row">
        <ClockIcon size={13} />
        {jwt.expiresAtMs !== null ? (
          <span>
            <strong>{jwt.expired ? 'Expired' : 'Expires'}</strong>{' '}
            {describeRelative(jwt.expiresAtMs, nowMs)} · {dateFormatter.format(jwt.expiresAtMs)}
          </span>
        ) : (
          <span>
            <strong>No expiry</strong> claim (exp) in this token
          </span>
        )}
      </div>
      <div className="vv-jwt-row is-muted">
        <ShieldIcon size={13} />
        <span>
          {jwt.algorithm ? `${jwt.algorithm} · ` : ''}Signature not verified. Anyone can read a JWT;
          only the server can trust it.
        </span>
      </div>
    </div>
  );
}

/** Lines drawn at once in the JSON view. */
const JSON_LINES = 1500;

function JsonText({ text }: { text: string }) {
  const lines = useMemo(() => highlightJsonLines(text), [text]);
  const [limit, setLimit] = useState(JSON_LINES);
  return (
    <pre
      className="vv-pre vv-code"
      // Line numbers as wide as the longest one.
      style={{ '--vv-ln': `${String(lines.length).length}ch` } as CSSProperties}
    >
      {lines.slice(0, limit).map((tokens, index) => (
        <span className="vv-code-line" key={index}>
          <span className="vv-ln" aria-hidden="true">
            {index + 1}
          </span>
          <span>
            {tokens.map((token, i) => (
              <span key={i} className={`tk-${token.kind}`}>
                {token.text}
              </span>
            ))}
          </span>
          {'\n'}
        </span>
      ))}
      {lines.length > limit ? (
        <button type="button" className="vt-more" onClick={() => setLimit(lines.length)}>
          Show all {lines.length.toLocaleString()} lines
        </button>
      ) : null}
    </pre>
  );
}

function ScalarValue({ decoded }: { decoded: DecodedValue }) {
  const kindLabel: Record<string, string> = {
    timestamp: 'Timestamp',
    uuid: 'UUID',
    number: 'Number',
    boolean: 'Boolean',
    hex: 'Hex identifier',
    text: 'Text',
    empty: 'Empty value'
  };
  return (
    <div className="vv-scalar">
      <span className="vv-scalar-kind">{kindLabel[decoded.kind] ?? 'Value'}</span>
      <pre className="vv-pre">{decoded.kind === 'empty' ? '(empty)' : decoded.text}</pre>
    </div>
  );
}

function viewsFor(decoded: DecodedValue): Array<{ id: ViewId; label: string }> {
  if (decoded.kind === 'jwt') {
    return [
      { id: 'payload', label: 'Payload' },
      { id: 'header', label: 'Header' },
      { id: 'raw', label: 'Raw' }
    ];
  }
  if (decoded.kind === 'json' || decoded.kind === 'query') {
    return [
      { id: 'tree', label: 'Tree' },
      { id: 'text', label: 'JSON' },
      { id: 'raw', label: 'Raw' }
    ];
  }
  return decoded.steps.length > 0
    ? [
        { id: 'value', label: 'Decoded' },
        { id: 'raw', label: 'Raw' }
      ]
    : [{ id: 'value', label: 'Value' }];
}

function textForView(decoded: DecodedValue, view: ViewId): string {
  switch (view) {
    case 'payload':
      return decoded.jwt ? JSON.stringify(decoded.jwt.payload, null, 2) : decoded.text;
    case 'header':
      return decoded.jwt ? JSON.stringify(decoded.jwt.header, null, 2) : decoded.text;
    case 'tree':
    case 'text':
    case 'value':
      return decoded.text;
    default:
      return decoded.raw;
  }
}

function copyLabelForView(view: ViewId): string {
  switch (view) {
    case 'payload':
      return 'Copy payload';
    case 'header':
      return 'Copy header';
    case 'raw':
      return 'Copy raw';
    case 'tree':
    case 'text':
      return 'Copy JSON';
    default:
      return 'Copy value';
  }
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}
