import type { KeyboardEvent } from 'react';

/** Arrow keys move between rows; C copies the focused row's value. */
export function onListKeyDown(event: KeyboardEvent<HTMLElement>) {
  const target = event.target as HTMLElement;
  const isRow = target.classList.contains('p-row-main');
  if (!isRow && !target.classList.contains('p-group-toggle')) return;
  const rows = [
    ...(event.currentTarget.querySelectorAll<HTMLElement>('.p-row-main, .p-group-toggle') ?? [])
  ];
  const index = rows.indexOf(target);
  const focus = (i: number) => {
    event.preventDefault();
    rows[Math.max(0, Math.min(rows.length - 1, i))]?.focus();
  };
  switch (event.key) {
    case 'ArrowDown':
      return focus(index + 1);
    case 'ArrowUp':
      if (index === 0) {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('.p-search input')?.focus();
        return;
      }
      return focus(index - 1);
    case 'Home':
      return focus(0);
    case 'End':
      return focus(rows.length - 1);
    case 'c':
    case 'C':
      if (!isRow) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      target.parentElement?.querySelector<HTMLButtonElement>('.p-row-copy')?.click();
  }
}
