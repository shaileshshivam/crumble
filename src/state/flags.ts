/**
 * On/off values that can be flipped with a switch. The opposite keeps the
 * same spelling style (true → false, TRUE → FALSE, Yes → No), so the site
 * reads the form it wrote.
 */
const PAIRS: Array<[string, string]> = [
  ['true', 'false'],
  ['1', '0'],
  ['on', 'off'],
  ['yes', 'no'],
  ['enabled', 'disabled']
];

export interface Flag {
  on: boolean;
  /** The value that flips it. */
  opposite: string;
}

function matchCase(template: string, word: string): string {
  if (template === template.toUpperCase() && template !== template.toLowerCase())
    return word.toUpperCase();
  if (template[0] === template[0]?.toUpperCase() && template !== template.toLowerCase())
    return word.charAt(0).toUpperCase() + word.slice(1);
  return word;
}

export function parseFlag(value: string): Flag | null {
  const lower = value.toLowerCase();
  for (const [on, off] of PAIRS) {
    if (lower === on) return { on: true, opposite: matchCase(value, off) };
    if (lower === off) return { on: false, opposite: matchCase(value, on) };
  }
  return null;
}
