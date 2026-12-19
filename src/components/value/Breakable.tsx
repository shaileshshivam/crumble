import { Fragment } from 'react';

/** Characters a long key, URL or token may wrap after. */
const BREAK_AFTER = /([/.:?&=#,;@|])/;
/** Past this, breaking points would cost more than they help. */
const MAX_BREAKABLE = 4000;

/**
 * Text that wraps at natural points (after "/", ".", ":" …) instead of in
 * the middle of a word, without adding characters to what gets copied.
 * Pair with `overflow-wrap: anywhere` for runs with no such points.
 */
export function Breakable({ text }: { text: string }) {
  if (text.length < 16 || text.length > MAX_BREAKABLE) return <>{text}</>;
  const parts = text.split(BREAK_AFTER);
  return (
    <>
      {parts.map((part, index) =>
        BREAK_AFTER.test(part) ? (
          <Fragment key={index}>
            {part}
            <wbr />
          </Fragment>
        ) : (
          part
        )
      )}
    </>
  );
}
