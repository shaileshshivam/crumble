/**
 * Decodes cookie and web-storage values into something readable.
 *
 * Cookie values are frequently wrapped in one or more encodings: URL
 * encoding, base64 / base64url, JWTs, framework prefixes (Express `j:` and
 * signed `s:` values, Rails `--digest` signing), quoted strings, and
 * form-encoded `a=1&b=2` pairs. `decodeValue` peels those layers in order,
 * records each one in `steps`, and classifies what is left.
 *
 * Pure and synchronous: no DOM, no network, safe to run on every render.
 * Input size and nesting depth are capped, and every pattern is linear, so a
 * hostile value cannot stall the panel.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export type DecodeStep =
  | 'quoted'
  | 'url'
  | 'express-json'
  | 'express-signed'
  | 'rails-signed'
  | 'base64'
  | 'base64url'
  | 'jwt'
  | 'json'
  | 'query';

export type ValueKind =
  | 'empty'
  | 'jwt'
  | 'json'
  | 'query'
  | 'timestamp'
  | 'uuid'
  | 'number'
  | 'boolean'
  | 'hex'
  | 'text';

export interface JwtInfo {
  header: JsonObject;
  payload: JsonValue;
  /** The signature segment as sent (base64url). Never verified here. */
  signature: string;
  algorithm: string | null;
  issuedAtMs: number | null;
  expiresAtMs: number | null;
  notBeforeMs: number | null;
  /** null when the token carries no `exp` claim. */
  expired: boolean | null;
}

export interface ValueHint {
  /** Short label, e.g. "Timestamp". */
  label: string;
  /** Human detail, e.g. an ISO date. */
  detail: string;
  timestampMs?: number;
}

export interface DecodedValue {
  raw: string;
  kind: ValueKind;
  /** Decoding layers applied, outermost first. */
  steps: DecodeStep[];
  /** Final text: pretty JSON for structured kinds, decoded text otherwise. */
  text: string;
  /** Structured content for json, query and jwt (the whole token as a tree). */
  data?: JsonValue;
  jwt?: JwtInfo;
  hints: ValueHint[];
  /** True when the input exceeded `maxLength` and was not decoded. */
  truncated: boolean;
}

export interface DecodeOptions {
  nowMs?: number;
  maxLength?: number;
  maxDepth?: number;
}

const DEFAULT_MAX_LENGTH = 64 * 1024;
const DEFAULT_MAX_DEPTH = 6;

// Plausible epoch range for timestamp detection: 2001-09-09 .. 2096-10-02.
const MIN_EPOCH_S = 1_000_000_000;
const MAX_EPOCH_S = 4_000_000_000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_RE = /^[0-9a-f]{16,}$/i;
const NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const PERCENT_RE = /%[0-9A-Fa-f]{2}/;
const JWT_RE = /^[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]*$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;
const RAILS_SIGNED_RE = /^([A-Za-z0-9+/=]+)--[0-9a-f]{40,128}$/;
const EXPRESS_SIGNED_RE = /^s:(.*)\.[A-Za-z0-9+/]{27,}$/;
const QUERY_PAIR_RE = /^[^=&\s]+=[^&]*$/;

export function decodeValue(raw: string, options: DecodeOptions = {}): DecodedValue {
  const nowMs = options.nowMs ?? Date.now();
  const maxLength = options.maxLength ?? DEFAULT_MAX_LENGTH;
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const input = typeof raw === 'string' ? raw : String(raw ?? '');

  if (input.length > maxLength) {
    return { raw: input, kind: 'text', steps: [], text: input, hints: [], truncated: true };
  }
  if (input.trim() === '') {
    return { raw: input, kind: 'empty', steps: [], text: input, hints: [], truncated: false };
  }

  const steps: DecodeStep[] = [];
  let current = input.trim();

  for (let depth = 0; depth < maxDepth; depth += 1) {
    const structured = tryStructured(current, nowMs);
    if (structured) {
      steps.push(...structured.steps);
      return finishStructured(input, steps, structured, nowMs);
    }

    const peeled = peelLayer(current);
    if (!peeled) break;
    steps.push(peeled.step);
    current = peeled.value;
  }

  return finishScalar(input, steps, current, nowMs);
}

interface StructuredResult {
  steps: DecodeStep[];
  kind: 'jwt' | 'json' | 'query';
  data: JsonValue;
  jwt?: JwtInfo;
}

/** Recognises values that are already structured (no further peeling). */
function tryStructured(value: string, nowMs: number): StructuredResult | null {
  const jwt = parseJwt(value, nowMs);
  if (jwt) {
    return {
      steps: ['jwt'],
      kind: 'jwt',
      jwt,
      data: { header: jwt.header, payload: jwt.payload, signature: jwt.signature }
    };
  }

  const json = parseJsonStructure(value);
  if (json !== undefined) {
    return { steps: ['json'], kind: 'json', data: json };
  }

  const query = parseQueryString(value);
  if (query) {
    return { steps: ['query'], kind: 'query', data: query };
  }

  return null;
}

/** Removes one wrapping layer, or returns null when nothing applies. */
function peelLayer(value: string): { step: DecodeStep; value: string } | null {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      const unquoted: unknown = JSON.parse(value);
      if (typeof unquoted === 'string') return { step: 'quoted', value: unquoted };
    } catch {
      return { step: 'quoted', value: value.slice(1, -1) };
    }
  }

  if (value.startsWith('j:')) {
    return { step: 'express-json', value: value.slice(2) };
  }

  const express = EXPRESS_SIGNED_RE.exec(value);
  if (express && express[1] !== undefined) {
    return { step: 'express-signed', value: express[1] };
  }

  if (PERCENT_RE.test(value)) {
    const decoded = safeDecodeURIComponent(value);
    if (decoded !== null && decoded !== value) return { step: 'url', value: decoded };
  }

  const rails = RAILS_SIGNED_RE.exec(value);
  if (rails && rails[1]) {
    const inner = decodeBase64Text(rails[1], false);
    if (inner !== null) return { step: 'rails-signed', value: inner };
  }

  const base64 = tryBase64(value);
  if (base64) return base64;

  return null;
}

function tryBase64(value: string): { step: DecodeStep; value: string } | null {
  if (value.length < 8) return null;
  const isStandard = BASE64_RE.test(value);
  const isUrl = !isStandard && BASE64URL_RE.test(value);
  if (!isStandard && !isUrl) return null;

  const decoded = decodeBase64Text(value, isUrl);
  if (decoded === null) return null;

  // Accept a decode only when it is clearly meaningful: it parses into a
  // structure, or it is printable text and the input carried padding. Plain
  // identifiers (hex ids, random tokens) also match the base64 alphabet and
  // would otherwise decode into garbage.
  const trimmed = decoded.trim();
  const looksStructured =
    parseJsonStructure(trimmed) !== undefined ||
    JWT_RE.test(trimmed) ||
    parseQueryString(trimmed) !== null;
  const paddedText = value.endsWith('=') && isPrintable(decoded);

  if (!looksStructured && !paddedText) return null;
  return { step: isUrl ? 'base64url' : 'base64', value: trimmed };
}

function finishStructured(
  raw: string,
  steps: DecodeStep[],
  result: StructuredResult,
  nowMs: number
): DecodedValue {
  const hints: ValueHint[] = [];
  if (result.jwt) {
    const { expiresAtMs, issuedAtMs, expired } = result.jwt;
    if (expiresAtMs !== null) {
      hints.push({
        label: expired ? 'Expired' : 'Expires',
        detail: `${new Date(expiresAtMs).toISOString()} (${describeRelative(expiresAtMs, nowMs)})`,
        timestampMs: expiresAtMs
      });
    }
    if (issuedAtMs !== null) {
      hints.push({
        label: 'Issued',
        detail: new Date(issuedAtMs).toISOString(),
        timestampMs: issuedAtMs
      });
    }
    hints.push({
      label: 'Signature',
      detail: 'Not verified. Anyone can read a JWT; only the server can check it.'
    });
  }

  const text =
    result.kind === 'jwt' && result.jwt
      ? JSON.stringify(result.jwt.payload, null, 2)
      : JSON.stringify(result.data, null, 2);

  return {
    raw,
    kind: result.kind,
    steps,
    text,
    data: result.data,
    ...(result.jwt ? { jwt: result.jwt } : {}),
    hints,
    truncated: false
  };
}

function finishScalar(
  raw: string,
  steps: DecodeStep[],
  value: string,
  nowMs: number
): DecodedValue {
  const base = { raw, steps, text: value, truncated: false };

  const timestampMs = parseTimestamp(value);
  if (timestampMs !== null) {
    return {
      ...base,
      kind: 'timestamp',
      hints: [
        {
          label: 'Timestamp',
          detail: `${new Date(timestampMs).toISOString()} (${describeRelative(timestampMs, nowMs)})`,
          timestampMs
        }
      ]
    };
  }
  if (value === 'true' || value === 'false') return { ...base, kind: 'boolean', hints: [] };
  if (NUMBER_RE.test(value)) return { ...base, kind: 'number', hints: [] };
  if (UUID_RE.test(value)) return { ...base, kind: 'uuid', hints: [] };
  if (HEX_RE.test(value)) return { ...base, kind: 'hex', hints: [] };

  return { ...base, kind: 'text', hints: embeddedTimestampHints(value, nowMs) };
}

// ── JWT ─────────────────────────────────────────────────────────

function parseJwt(value: string, nowMs: number): JwtInfo | null {
  if (!JWT_RE.test(value)) return null;
  const [headerPart, payloadPart, signature = ''] = value.split('.');
  if (!headerPart || !payloadPart) return null;

  const headerText = decodeBase64Text(headerPart, true);
  if (headerText === null) return null;
  const header = parseJsonStructure(headerText);
  if (
    !isPlainObject(header) ||
    (typeof header.alg !== 'string' && typeof header.typ !== 'string')
  ) {
    return null;
  }

  const payloadText = decodeBase64Text(payloadPart, true);
  if (payloadText === null) return null;
  const payloadJson = parseJsonStructure(payloadText);
  const payload: JsonValue = payloadJson === undefined ? payloadText : payloadJson;

  const claim = (name: string): number | null => {
    if (!isPlainObject(payload)) return null;
    const v = payload[name];
    return typeof v === 'number' ? validDateMs(v * 1000) : null;
  };
  const expiresAtMs = claim('exp');

  return {
    header,
    payload,
    signature,
    algorithm: typeof header.alg === 'string' ? header.alg : null,
    issuedAtMs: claim('iat'),
    expiresAtMs,
    notBeforeMs: claim('nbf'),
    expired: expiresAtMs === null ? null : expiresAtMs <= nowMs
  };
}

// ── JSON and query strings ──────────────────────────────────────

/** Parses only objects and arrays; scalars stay text. */
export function parseJsonStructure(value: string): JsonValue | undefined {
  const trimmed = value.trim();
  const first = trimmed[0];
  const last = trimmed[trimmed.length - 1];
  if (!((first === '{' && last === '}') || (first === '[' && last === ']'))) return undefined;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed !== null && typeof parsed === 'object' ? (parsed as JsonValue) : undefined;
  } catch {
    return undefined;
  }
}

/** `a=1&b=two` → `{ a: "1", b: "two" }`. Needs at least two pairs. */
export function parseQueryString(value: string): JsonObject | null {
  if (!value.includes('&') || value.includes(' ') || value.length > 8192) return null;
  const pairs = value.split('&');
  if (pairs.length < 2 || !pairs.every((pair) => QUERY_PAIR_RE.test(pair))) return null;

  const result: JsonObject = {};
  for (const pair of pairs) {
    const index = pair.indexOf('=');
    const key =
      safeDecodeURIComponent(pair.slice(0, index).replace(/\+/g, ' ')) ?? pair.slice(0, index);
    const val =
      safeDecodeURIComponent(pair.slice(index + 1).replace(/\+/g, ' ')) ?? pair.slice(index + 1);
    const existing = result[key];
    if (existing === undefined) result[key] = val;
    else if (Array.isArray(existing)) existing.push(val);
    else result[key] = [existing, val];
  }
  return result;
}

// ── Timestamps ──────────────────────────────────────────────────

/** Largest time a Date can hold (±100,000,000 days from 1970). */
const MAX_DATE_MS = 8.64e15;

/** The time, if a Date can show it; otherwise null (never "Invalid Date"). */
export function validDateMs(ms: number): number | null {
  return Number.isFinite(ms) && Math.abs(ms) <= MAX_DATE_MS ? ms : null;
}

/** 10-digit seconds or 13-digit milliseconds within a plausible range. */
export function parseTimestamp(value: string): number | null {
  if (/^\d{10}$/.test(value)) {
    const seconds = Number(value);
    return seconds >= MIN_EPOCH_S && seconds <= MAX_EPOCH_S ? seconds * 1000 : null;
  }
  if (/^\d{13}$/.test(value)) {
    const ms = Number(value);
    return ms >= MIN_EPOCH_S * 1000 && ms <= MAX_EPOCH_S * 1000 ? ms : null;
  }
  return null;
}

/** Finds timestamps inside ids such as `GA1.2.123456.1700000000`. */
function embeddedTimestampHints(value: string, nowMs: number): ValueHint[] {
  if (value.length > 256) return [];
  const hints: ValueHint[] = [];
  for (const token of value.split(/[.\-_:|]/)) {
    const ms = parseTimestamp(token);
    if (ms !== null) {
      hints.push({
        label: 'Contains a timestamp',
        detail: `${token} → ${new Date(ms).toISOString()} (${describeRelative(ms, nowMs)})`,
        timestampMs: ms
      });
    }
    if (hints.length >= 2) break;
  }
  return hints;
}

/** "in 3 days", "5 minutes ago". */
export function describeRelative(targetMs: number, nowMs: number): string {
  const diff = targetMs - nowMs;
  const abs = Math.abs(diff);
  const units: Array<[string, number]> = [
    ['year', 365 * 86_400_000],
    ['month', 30 * 86_400_000],
    ['day', 86_400_000],
    ['hour', 3_600_000],
    ['minute', 60_000]
  ];
  for (const [name, size] of units) {
    if (abs >= size) {
      const n = Math.round(abs / size);
      const label = `${n} ${name}${n === 1 ? '' : 's'}`;
      return diff >= 0 ? `in ${label}` : `${label} ago`;
    }
  }
  return diff >= 0 ? 'in under a minute' : 'just now';
}

// ── Low-level helpers ───────────────────────────────────────────

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** Decodes base64 or base64url to UTF-8 text; null if not valid UTF-8. */
export function decodeBase64Text(value: string, urlSafe: boolean): string | null {
  let normalized = urlSafe ? value.replace(/-/g, '+').replace(/_/g, '/') : value;
  normalized = normalized.replace(/=+$/, '');
  if (normalized.length % 4 === 1) return null;
  normalized += '='.repeat((4 - (normalized.length % 4)) % 4);

  let binary: string;
  try {
    binary = atob(normalized);
  } catch {
    return null;
  }

  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function isPrintable(text: string): boolean {
  if (!text) return false;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const allowedWhitespace = code === 9 || code === 10 || code === 13;
    if ((code < 32 && !allowedWhitespace) || code === 127 || code === 0xfffd) return false;
  }
  return true;
}

function isPlainObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Short tag for a decoded value, e.g. "JWT", "JSON", "URL → JSON". */
export function describeDecoding(decoded: DecodedValue): string | null {
  const labels: Record<DecodeStep, string | null> = {
    quoted: null,
    url: 'URL',
    'express-json': 'Express',
    'express-signed': 'Signed',
    'rails-signed': 'Rails signed',
    base64: 'Base64',
    base64url: 'Base64',
    jwt: 'JWT',
    json: 'JSON',
    query: 'Form'
  };
  const parts = decoded.steps
    .map((step) => labels[step])
    .filter((label): label is string => Boolean(label));
  if (parts.length === 0) {
    if (decoded.kind === 'timestamp') return 'Timestamp';
    if (decoded.kind === 'uuid') return 'UUID';
    return null;
  }
  return parts.join(' → ');
}

/** The single most useful label for a list row. */
export function primaryValueTag(decoded: DecodedValue): string | null {
  if (decoded.kind === 'jwt') return 'JWT';
  if (decoded.kind === 'json') return 'JSON';
  if (decoded.kind === 'query') return 'Form';
  if (decoded.kind === 'timestamp') return 'Time';
  if (decoded.kind === 'uuid') return 'UUID';
  if (decoded.steps.includes('url')) return 'URL';
  if (decoded.steps.includes('base64') || decoded.steps.includes('base64url')) return 'Base64';
  return null;
}
