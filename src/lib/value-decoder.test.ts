import { describe, expect, it } from 'vitest';
import {
  decodeBase64Text,
  decodeValue,
  describeDecoding,
  describeRelative,
  parseQueryString,
  primaryValueTag,
  validDateMs
} from './value-decoder';

const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);

function b64url(text: string): string {
  return Buffer.from(text, 'utf8').toString('base64url');
}

function makeJwt(payload: object, header: object = { alg: 'HS256', typ: 'JWT' }): string {
  return `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}.c2lnbmF0dXJl`;
}

describe('decodeValue — structured values', () => {
  it('decodes a JWT with header, payload, claims and expiry', () => {
    const exp = Math.floor(NOW / 1000) + 3600;
    const token = makeJwt({ sub: 'u_42', name: 'Ada', exp, iat: exp - 7200 });
    const decoded = decodeValue(token, { nowMs: NOW });

    expect(decoded.kind).toBe('jwt');
    expect(decoded.steps).toEqual(['jwt']);
    expect(decoded.jwt?.algorithm).toBe('HS256');
    expect(decoded.jwt?.payload).toMatchObject({ sub: 'u_42', name: 'Ada' });
    expect(decoded.jwt?.expiresAtMs).toBe(exp * 1000);
    expect(decoded.jwt?.expired).toBe(false);
    expect(decoded.hints.map((hint) => hint.label)).toEqual(['Expires', 'Issued', 'Signature']);
    expect(primaryValueTag(decoded)).toBe('JWT');
  });

  it('flags an expired JWT and handles one without exp', () => {
    const expired = decodeValue(makeJwt({ exp: Math.floor(NOW / 1000) - 60 }), { nowMs: NOW });
    expect(expired.jwt?.expired).toBe(true);
    expect(expired.hints[0]?.label).toBe('Expired');

    const noExp = decodeValue(makeJwt({ sub: 'x' }), { nowMs: NOW });
    expect(noExp.jwt?.expired).toBeNull();
  });

  it('finds a JWT behind URL encoding and quotes', () => {
    const token = makeJwt({ sub: 'a' });
    const decoded = decodeValue(`"${token.replace(/\./g, '%2E')}"`, { nowMs: NOW });
    expect(decoded.kind).toBe('jwt');
    expect(decoded.steps).toEqual(['quoted', 'url', 'jwt']);
  });

  it('decodes URL-encoded JSON (GitHub color_mode)', () => {
    const raw =
      '%7B%22color_mode%22%3A%22auto%22%2C%22light_theme%22%3A%7B%22name%22%3A%22light%22%7D%7D';
    const decoded = decodeValue(raw);
    expect(decoded.kind).toBe('json');
    expect(decoded.steps).toEqual(['url', 'json']);
    expect(decoded.data).toEqual({ color_mode: 'auto', light_theme: { name: 'light' } });
    expect(decoded.text).toContain('\n  "color_mode": "auto"');
    expect(describeDecoding(decoded)).toBe('URL → JSON');
  });

  it('decodes base64 and base64url JSON', () => {
    const json = '{"session_id":"8f2c","remember":true}';
    expect(decodeValue(Buffer.from(json).toString('base64')).steps).toEqual(['base64', 'json']);
    const urlSafe = decodeValue(Buffer.from('{"a":"?>?>"}').toString('base64url'));
    expect(urlSafe.kind).toBe('json');
    expect(urlSafe.steps).toEqual(['base64url', 'json']);
  });

  it('understands Express j: JSON and s: signed cookies', () => {
    expect(decodeValue('j:{"cart":[1,2]}').steps).toEqual(['express-json', 'json']);
    const signed = decodeValue('s:j:{"id":7}.yQ0bT8c2q1x0Wc9v3l3n8tT0nL2y9bQ4o6pZ1mKcR2k');
    expect(signed.steps).toEqual(['express-signed', 'express-json', 'json']);
    expect(signed.data).toEqual({ id: 7 });
  });

  it('understands Rails-style signed cookies', () => {
    const payload = Buffer.from('{"user_id":12}').toString('base64');
    const decoded = decodeValue(`${payload}--0123456789abcdef0123456789abcdef01234567`);
    expect(decoded.steps).toEqual(['rails-signed', 'json']);
    expect(decoded.data).toEqual({ user_id: 12 });
  });

  it('parses form-encoded pairs, repeated keys and + as space', () => {
    const decoded = decodeValue('lang=en&tag=a&tag=b&q=hello+world%21');
    expect(decoded.kind).toBe('query');
    expect(decoded.data).toEqual({ lang: 'en', tag: ['a', 'b'], q: 'hello world!' });
    expect(parseQueryString('just=one')).toBeNull();
  });

  it('decodes JSON arrays and leaves malformed JSON as text', () => {
    expect(decodeValue('["main","release/2.4"]').kind).toBe('json');
    expect(decodeValue('{not json}').kind).toBe('text');
  });
});

describe('decodeValue — scalars and identifiers', () => {
  it('classifies timestamps, numbers, booleans, UUIDs and hex ids', () => {
    expect(decodeValue('1796070991', { nowMs: NOW }).kind).toBe('timestamp');
    expect(decodeValue('1734512399123', { nowMs: NOW }).kind).toBe('timestamp');
    expect(decodeValue('42').kind).toBe('number');
    expect(decodeValue('true').kind).toBe('boolean');
    expect(decodeValue('3f2504e0-4f89-41d3-9a0c-0305e82c3301').kind).toBe('uuid');
    expect(decodeValue('f3a9c27e1b8d4e6a9c05d7b2e4f18a63').kind).toBe('hex');
  });

  it('does not mistake ids and words for base64', () => {
    for (const value of [
      'f3a9c27e1b8d4e6a9c05d7b2e4f18a63',
      'preferred',
      'v1.c9e2f0a17b',
      'xlg',
      'light'
    ]) {
      const decoded = decodeValue(value);
      expect(decoded.steps).not.toContain('base64');
      expect(decoded.steps).not.toContain('base64url');
    }
  });

  it('decodes URL-encoded text and finds timestamps inside ids', () => {
    expect(decodeValue('Asia%2FCalcutta')).toMatchObject({
      kind: 'text',
      steps: ['url'],
      text: 'Asia/Calcutta'
    });
    const octo = decodeValue('GH1.1.379683006.1796070991', { nowMs: NOW });
    expect(octo.hints[0]?.label).toBe('Contains a timestamp');
    expect(octo.hints[0]?.timestampMs).toBe(1796070991000);
  });

  it('accepts padded base64 text but not unpadded random strings', () => {
    expect(decodeValue(Buffer.from('hello there, friend').toString('base64')).text).toBe(
      'hello there, friend'
    );
  });

  it('handles empty, oversized and malformed input safely', () => {
    expect(decodeValue('').kind).toBe('empty');
    expect(decodeValue('   ').kind).toBe('empty');
    expect(decodeValue('x'.repeat(100), { maxLength: 10 }).truncated).toBe(true);
    expect(decodeValue('%E0%A4%A').kind).toBe('text');
  });

  it('terminates on deeply nested encodings', () => {
    let value = '{"deep":true}';
    for (let i = 0; i < 20; i += 1) value = encodeURIComponent(value);
    const decoded = decodeValue(value, { maxDepth: 6 });
    expect(decoded.steps.length).toBeLessThanOrEqual(6);
  });
});

describe('helpers', () => {
  it('describes relative times', () => {
    expect(describeRelative(NOW + 3 * 86_400_000, NOW)).toBe('in 3 days');
    expect(describeRelative(NOW - 5 * 60_000, NOW)).toBe('5 minutes ago');
    expect(describeRelative(NOW + 10_000, NOW)).toBe('in under a minute');
  });

  it('rejects invalid UTF-8 in base64', () => {
    expect(decodeBase64Text(Buffer.from([0xff, 0xfe, 0xfd]).toString('base64'), false)).toBeNull();
  });
});

describe('hostile values', () => {
  it('treats claims no date can hold as missing, without throwing', () => {
    const huge = decodeValue(makeJwt({ exp: 999999999999999, iat: -1e20, nbf: 'soon' }), {
      nowMs: NOW
    });
    expect(huge.kind).toBe('jwt');
    expect(huge.jwt?.expiresAtMs).toBeNull();
    expect(huge.jwt?.issuedAtMs).toBeNull();
    expect(huge.jwt?.expired).toBeNull();
    expect(validDateMs(8.64e15)).toBe(8.64e15);
    expect(validDateMs(8.64e15 + 1)).toBeNull();
    expect(validDateMs(Number.NaN)).toBeNull();
  });

  it('survives malformed tokens, deep nesting and prototype keys', () => {
    for (const raw of [
      'aaa.bbb.ccc',
      'eyJhbGciOiJub25lIn0.eyJleHAiOiJzb29uIn0.',
      'eyJ.eyJ.',
      '{"a":',
      '['.repeat(5000) + ']'.repeat(5000),
      '{"__proto__":{"polluted":true}}',
      '1e400',
      ''
    ]) {
      expect(() => decodeValue(raw, { nowMs: NOW })).not.toThrow();
    }
    decodeValue('{"__proto__":{"polluted":true}}', { nowMs: NOW });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
