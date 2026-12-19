import { useEffect, useRef } from 'react';

export interface PopMenuItem {
  label: string;
  danger?: boolean;
  run(): void;
}

/**
 * A small popup menu anchored in a `.p-menu-anchor`: focuses its first item,
 * moves with the arrow keys, and closes on Escape, a choice or focus leaving.
 */
export function PopMenu({
  label,
  items,
  className = '',
  onClose
}: {
  label: string;
  items: PopMenuItem[];
  className?: string;
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, []);

  const returnFocus = () =>
    ref.current?.parentElement?.querySelector<HTMLElement>('[aria-haspopup="menu"]')?.focus();

  return (
    <div
      ref={ref}
      className={`p-pop p-menu ${className}`.trim()}
      role="menu"
      aria-label={label}
      onKeyDown={(event) => {
        const menuItems = [
          ...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])
        ];
        const index = menuItems.indexOf(document.activeElement as HTMLElement);
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          returnFocus();
          onClose();
        } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          event.stopPropagation();
          const next =
            (index + (event.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
          menuItems[next]?.focus();
        }
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onClose();
      }}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className={`p-menu-item${item.danger ? ' is-danger' : ''}`}
          onClick={() => {
            onClose();
            item.run();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
