import { getCookieIdentityKey } from '../../../app/cookie-data.js';
import { parseFlag } from '../../state/flags';
import { selectCookieFlags, selectStorageFlags } from '../../state/selectors';
import { useAppState, useController } from '../app-context';

/** A small on/off switch. */
export function Switch({
  on,
  label,
  title,
  onToggle
}: {
  on: boolean;
  label: string;
  title?: string;
  onToggle(): void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      title={title}
      className={`p-switch${on ? ' is-on' : ''}`}
      onClick={onToggle}
    >
      <span className="p-switch-knob" aria-hidden="true" />
    </button>
  );
}

function FlagChip({
  name,
  value,
  sub,
  onToggle
}: {
  name: string;
  value: string;
  sub?: string;
  onToggle(): void;
}) {
  const flag = parseFlag(value);
  if (!flag) return null;
  return (
    <li className="p-flag">
      <Switch on={flag.on} label={name} title={`${value} → ${flag.opposite}`} onToggle={onToggle} />
      <span className="p-flag-name" title={sub ? `${name} · ${sub}` : name}>
        {name}
      </span>
      <span className="p-flag-value">{value}</span>
    </li>
  );
}

/** Pinned on/off values as switches above the list. */
export function FlagStrip() {
  const controller = useController();
  const scope = useAppState((s) => s.scope);
  const cookieFlags = useAppState(selectCookieFlags);
  const storageFlags = useAppState(selectStorageFlags);
  const siteMode = useAppState((s) => s.siteMode);

  if (scope === 'siteData') return null;
  const items =
    scope === 'cookies'
      ? cookieFlags.map((cookie) => (
          <FlagChip
            key={getCookieIdentityKey(cookie)}
            name={cookie.name}
            value={cookie.value}
            {...(siteMode === 'all' ? { sub: cookie.domain } : {})}
            onToggle={() => void controller.toggleCookieFlag(cookie)}
          />
        ))
      : storageFlags.map((entry) => (
          <FlagChip
            key={entry.key}
            name={entry.key}
            value={entry.value}
            onToggle={() => void controller.toggleStorageFlag(entry)}
          />
        ));
  if (!items.length) return null;
  return (
    <section className="p-flags" aria-label="Toggles">
      <ul className="p-flags-list">{items}</ul>
    </section>
  );
}
