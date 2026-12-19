import { useEffect, useRef, useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { CheckIcon, CopyIcon } from './icons';

export interface CopyButtonProps {
  /** Text placed on the clipboard. */
  text: string;
  /** Accessible name, e.g. "Copy value". */
  label: string;
  /** Called after a successful copy, e.g. to show a "Copied" message. */
  onCopied?: (label: string) => void;
  size?: 'sm' | 'md';
  /** Show a text label next to the icon. */
  showLabel?: boolean;
  className?: string;
}

const RESET_MS = 1400;

/**
 * The one copy control used everywhere: an icon button that turns into a
 * green check for a moment after copying.
 */
export function CopyButton({
  text,
  label,
  onCopied,
  size = 'md',
  showLabel = false,
  className
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const handleClick = async (event: React.MouseEvent) => {
    event.stopPropagation();
    const ok = await copyText(text);
    if (!ok) return;
    setCopied(true);
    onCopied?.(label);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), RESET_MS);
  };

  const classes = [
    'g-copy',
    `g-copy--${size}`,
    copied ? 'is-copied' : '',
    showLabel ? 'g-copy--labelled' : '',
    className ?? ''
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      className={classes}
      onClick={handleClick}
      aria-label={label}
      title={copied ? 'Copied' : label}
    >
      {copied ? (
        <CheckIcon size={size === 'sm' ? 12 : 14} />
      ) : (
        <CopyIcon size={size === 'sm' ? 12 : 14} />
      )}
      {showLabel ? (
        // Both words share one grid cell, so the button keeps the width of
        // the longer one and nothing beside it moves when it says Copied.
        <span className="g-copy-text" aria-hidden="true">
          <span className="g-copy-word is-idle">{label}</span>
          <span className="g-copy-word is-done">Copied</span>
        </span>
      ) : null}
    </button>
  );
}
