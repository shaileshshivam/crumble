/**
 * Splits pretty-printed JSON into coloured tokens per line, for rendering
 * as React elements (never as HTML strings).
 */

export type TokenKind = 'key' | 'string' | 'number' | 'bool' | 'null' | 'punct' | 'text';

export interface Token {
  kind: TokenKind;
  text: string;
}

const TOKEN_RE =
  /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],])/g;

export function highlightJsonLines(text: string): Token[][] {
  return text.split('\n').map((line) => {
    const tokens: Token[] = [];
    let last = 0;
    TOKEN_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = TOKEN_RE.exec(line))) {
      if (match.index > last) tokens.push({ kind: 'text', text: line.slice(last, match.index) });
      if (match[1]) {
        tokens.push({ kind: match[2] ? 'key' : 'string', text: match[1] });
        if (match[2]) tokens.push({ kind: 'punct', text: match[2] });
      } else if (match[3]) {
        tokens.push({ kind: 'bool', text: match[0] });
      } else if (match[4]) {
        tokens.push({ kind: 'null', text: match[0] });
      } else if (match[5]) {
        tokens.push({ kind: 'number', text: match[0] });
      } else {
        tokens.push({ kind: 'punct', text: match[0] });
      }
      last = TOKEN_RE.lastIndex;
    }
    if (last < line.length) tokens.push({ kind: 'text', text: line.slice(last) });
    return tokens;
  });
}
