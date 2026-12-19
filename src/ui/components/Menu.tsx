import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { SearchIcon } from '../../components/value/icons';
import { useAppStore, useAppState, useController } from '../app-context';
import { buildCommands, filterCommands, type Command } from '../commands';

/** The ⋯ menu: the commands marked `inMenu`, grouped. */
export function Menu() {
  const controller = useController();
  const store = useAppStore();
  const state = useAppState((s) => s);
  const commands = useMemo(
    () => buildCommands(state, controller).filter((command) => command.inMenu),
    [state, controller]
  );
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointer = (event: PointerEvent) => {
      const anchor = ref.current?.parentElement;
      if (anchor && !anchor.contains(event.target as Node)) controller.close();
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [controller]);

  const run = (command: Command) => {
    if (store.getState().overlay?.kind === 'menu') controller.close();
    command.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next =
        items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      next?.focus();
    } else if (event.key === 'Escape') {
      event.stopPropagation();
      controller.close();
      document.querySelector<HTMLElement>('[aria-label="More actions"]')?.focus();
    }
  };

  return (
    <div
      className="p-pop p-menu"
      role="menu"
      aria-label="More actions"
      ref={ref}
      onKeyDown={onKeyDown}
    >
      {commands.map((command, index) => {
        const separator = index > 0 && commands[index - 1]!.section !== command.section;
        return (
          <div key={command.id}>
            {separator ? <div className="p-sep" role="separator" /> : null}
            <button
              type="button"
              role="menuitem"
              className={`p-menu-item${command.danger ? ' is-danger' : ''}`}
              onClick={() => run(command)}
            >
              <span>{command.label}</span>
              {command.hint ? <span className="p-hint">{command.hint}</span> : null}
            </button>
          </div>
        );
      })}
    </div>
  );
}

const SECTION_ORDER: Array<Command['section']> = ['Actions', 'View', 'Go to', 'Export', 'Delete'];

/** ⌘K: search every command. */
export function CommandPalette() {
  const controller = useController();
  const state = useAppState((s) => s);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // Grouped by section; within one, the search ranking (or menu order) holds.
  const commands = useMemo(() => {
    const found = filterCommands(buildCommands(state, controller), query);
    return SECTION_ORDER.flatMap((section) => found.filter((c) => c.section === section));
  }, [state, controller, query]);
  const current = Math.min(active, Math.max(0, commands.length - 1));

  const run = (command: Command | undefined) => {
    if (!command) return;
    controller.close();
    command.run();
  };

  return (
    <div
      className="p-scrim"
      onPointerDown={(event) => event.target === event.currentTarget && controller.close()}
    >
      <div className="p-pop p-palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="p-palette-field">
          <SearchIcon size={15} />
          <input
            autoFocus
            className="p-palette-input"
            placeholder="Type a command"
            aria-label="Command"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={commands[current] ? `cmd-${commands[current].id}` : undefined}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((current + 1) % Math.max(1, commands.length));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((current - 1 + commands.length) % Math.max(1, commands.length));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                run(commands[current]);
              } else if (event.key === 'Escape') {
                event.stopPropagation();
                controller.close();
              }
            }}
          />
        </div>
        <div className="p-palette-list" role="listbox" id="palette-list">
          {commands.length === 0 ? (
            <div className="p-palette-empty">No matching command</div>
          ) : null}
          {commands.map((command, index) => (
            <Fragment key={command.id}>
              {index === 0 || commands[index - 1]!.section !== command.section ? (
                <div className="p-palette-section" role="presentation">
                  {command.section}
                </div>
              ) : null}
              <div
                id={`cmd-${command.id}`}
                role="option"
                aria-selected={index === current}
                className={`p-menu-item${index === current ? ' is-active' : ''}${command.danger ? ' is-danger' : ''}`}
                onPointerMove={() => setActive(index)}
                onClick={() => run(command)}
              >
                <span>{command.label}</span>
                {command.hint ? <kbd className="p-palette-key">{command.hint}</kbd> : null}
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
