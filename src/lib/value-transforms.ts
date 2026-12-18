import { decodeBase64Text, type JsonValue } from './value-decoder';

/**
 * Small, reversible edits for the value editor. Each returns null when it
 * doesn't apply, so the UI can show only the actions that make sense.
 */

export function urlDecode(value: string): string | null {
  if (!/%[0-9a-f]{2}|\+/i.test(value)) return null;
  try {
    const decoded = decodeURIComponent(value.replace(/\+/g, '%20'));
    return decoded === value ? null : decoded;
  } catch {
    return null;
  }
}

export function urlEncode(value: string): string | null {
  const encoded = encodeURIComponent(value);
  return encoded === value ? null : encoded;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** Decodes Base64 (or Base64url) into printable UTF-8 text. */
export function base64Decode(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 4) return null;
  const standard = BASE64.test(trimmed);
  if (!standard && !BASE64URL.test(trimmed)) return null;
  const text = decodeBase64Text(trimmed, !standard);
  if (!text || !isPrintable(text)) return null;
  return text;
}

export function base64Encode(value: string, urlSafe = false): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary);
  return urlSafe ? encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : encoded;
}

export type JsonCheck =
  | { kind: 'not-json' }
  | { kind: 'valid'; data: JsonValue }
  | { kind: 'invalid'; message: string };

/** Values that look like JSON are checked; others aren't JSON's business. */
export function checkJson(value: string): JsonCheck {
  const trimmed = value.trim();
  if (!/^[[{]/.test(trimmed)) return { kind: 'not-json' };
  try {
    return { kind: 'valid', data: JSON.parse(trimmed) as JsonValue };
  } catch (error) {
    return { kind: 'invalid', message: jsonErrorMessage(trimmed, error) };
  }
}

function jsonErrorMessage(text: string, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const match = /position (\d+)/.exec(raw);
  if (!match) return 'Not valid JSON.';
  const position = Number(match[1]);
  const before = text.slice(0, position);
  const line = before.split('\n').length;
  const column = position - before.lastIndexOf('\n');
  return `Not valid JSON: problem at line ${line}, column ${column}.`;
}

export interface JwtParts {
  header: Record<string, JsonValue>;
  payload: JsonValue;
  signature: string;
}

const JWT = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]*)$/;

export function splitJwt(token: string): JwtParts | null {
  const match = JWT.exec(token.trim());
  if (!match) return null;
  try {
    const header = JSON.parse(decodeBase64Text(match[1]!, true) ?? '') as unknown;
    const payload = JSON.parse(decodeBase64Text(match[2]!, true) ?? '') as JsonValue;
    if (!header || typeof header !== 'object' || Array.isArray(header)) return null;
    return { header: header as Record<string, JsonValue>, payload, signature: match[3]! };
  } catch {
    return null;
  }
}

/**
 * Re-encodes a JWT with a new payload. Nothing is signed: either the
 * original signature is kept (so it no longer matches) or the token is
 * marked unsigned (`alg: none`, empty signature).
 */
export function encodeJwt(parts: JwtParts, payload: JsonValue, mode: 'keep' | 'unsigned'): string {
  const header = mode === 'unsigned' ? { ...parts.header, alg: 'none' } : parts.header;
  const segment = (value: unknown) => base64Encode(JSON.stringify(value), true);
  return `${segment(header)}.${segment(payload)}.${mode === 'unsigned' ? '' : parts.signature}`;
}

export type ExpiryPreset = '1h' | '1d' | '30d';
const PRESET_MS: Record<ExpiryPreset, number> = {
  '1h': 3_600_000,
  '1d': 86_400_000,
  '30d': 30 * 86_400_000
};

export const presetExpiryMs = (preset: ExpiryPreset, nowMs: number) => nowMs + PRESET_MS[preset];

function isPrintable(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code < 32 && code !== 9 && code !== 10 && code !== 13) || code === 127 || code === 0xfffd)
      return false;
  }
  return true;
}
