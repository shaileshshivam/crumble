import { describe, expect, it } from 'vitest';
import {
  base64Decode,
  base64Encode,
  checkJson,
  encodeJwt,
  presetExpiryMs,
  splitJwt,
  urlDecode,
  urlEncode
} from './value-transforms';

const seg = (v: unknown) => base64Encode(JSON.stringify(v), true);
const token = `${seg({ alg: 'HS256', typ: 'JWT' })}.${seg({ sub: '1', role: 'user' })}.c2ln`;

describe('value transforms', () => {
  it('URL encode and decode, only when they change something', () => {
    expect(urlDecode('a%20b%3Dc')).toBe('a b=c');
    expect(urlDecode('a+b')).toBe('a b');
    expect(urlDecode('plain')).toBeNull();
    expect(urlDecode('%E0%A4%A')).toBeNull();
    expect(urlEncode('{"a":1}')).toBe('%7B%22a%22%3A1%7D');
    expect(urlEncode('plain')).toBeNull();
  });

  it('Base64 round trips UTF-8 and refuses binary', () => {
    expect(base64Encode('héllo ✓')).toBe('aMOpbGxvIOKckw==');
    expect(base64Decode('aMOpbGxvIOKckw==')).toBe('héllo ✓');
    expect(base64Decode(base64Encode('a?b>', true))).toBe('a?b>');
    expect(base64Decode('/w==')).toBeNull();
    expect(base64Decode('not base64!')).toBeNull();
  });

  it('checks values that look like JSON and says where it breaks', () => {
    expect(checkJson('plain')).toEqual({ kind: 'not-json' });
    expect(checkJson('{"a":[1,2]}')).toEqual({ kind: 'valid', data: { a: [1, 2] } });
    const bad = checkJson('{\n  "a": 1,\n  "b" 2\n}');
    expect(bad.kind).toBe('invalid');
    expect(bad.kind === 'invalid' && bad.message).toMatch(
      /^Not valid JSON(: problem at line 3, column \d+)?\.$/
    );
  });

  it('re-encodes a JWT payload, keeping or dropping the signature', () => {
    const parts = splitJwt(token)!;
    expect(parts.payload).toEqual({ sub: '1', role: 'user' });
    const kept = encodeJwt(parts, { sub: '1', role: 'admin' }, 'keep');
    expect(kept.endsWith('.c2ln')).toBe(true);
    expect(splitJwt(kept)?.payload).toEqual({ sub: '1', role: 'admin' });
    expect(splitJwt(kept)?.header.alg).toBe('HS256');
    const unsigned = encodeJwt(parts, { sub: '2' }, 'unsigned');
    expect(unsigned.endsWith('.')).toBe(true);
    expect(splitJwt(unsigned)?.header).toEqual({ alg: 'none', typ: 'JWT' });
    expect(splitJwt('a.b')).toBeNull();
  });

  it('expiry presets', () => {
    expect(presetExpiryMs('1h', 0)).toBe(3_600_000);
    expect(presetExpiryMs('30d', 1000)).toBe(1000 + 2_592_000_000);
  });
});
