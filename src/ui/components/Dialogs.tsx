import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CloseIcon } from '../../components/value/icons';
import type { Cookie } from '../../services/cookies';
import { useAppState, useController } from '../app-context';
import { siteOfCookie } from '../../state/selectors';
import { hostOf } from '../format';
import { detectImportKind, type ImportKind } from '../import-kind';

export function Dialog({
  title,
  children,
  footer,
  onClose,
  wide
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose(): void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current
      ?.querySelector<HTMLElement>(
        '[data-autofocus], input, textarea, button.is-primary, button.is-danger-solid'
      )
      ?.focus();
    return () => previous?.focus?.();
  }, []);
  return (
    <div
      className="p-scrim"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={ref}
        className={`p-pop p-dialog${wide ? ' is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            onClose();
          }
          if (event.key === 'Tab') trapFocus(event, ref.current);
        }}
      >
        <div className="p-dialog-top">
          <h2 className="p-dialog-title">{title}</h2>
          <button type="button" className="p-icon-btn" aria-label="Close" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>
        <div className="p-dialog-body">{children}</div>
        {footer ? <div className="p-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

function trapFocus(event: React.KeyboardEvent, root: HTMLElement | null) {
  if (!root) return;
  const items = [
    ...root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input, textarea, select, [tabindex="0"]'
    )
  ];
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

const PREVIEW = 8;

export function ConfirmDelete({ title, cookies }: { title: string; cookies: Cookie[] }) {
  const controller = useController();
  const [busy, setBusy] = useState(false);
  const bySite = new Map<string, number>();
  for (const cookie of cookies) {
    const site = siteOfCookie(cookie);
    bySite.set(site, (bySite.get(site) ?? 0) + 1);
  }
  const sites = [...bySite].sort((a, b) => b[1] - a[1]);
  return (
    <Dialog
      title={title}
      onClose={() => controller.close()}
      footer={
        <>
          <span className="p-foot-hint">You can undo this.</span>
          <span className="p-spacer" />
          <button type="button" className="p-btn" onClick={() => controller.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="p-btn is-danger-solid"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await controller.deleteCookies(
                cookies,
                cookies.length === 1 ? undefined : `Deleted ${cookies.length} cookies`
              );
              controller.close();
            }}
          >
            {busy ? 'Deleting…' : `Delete ${cookies.length}`}
          </button>
        </>
      }
    >
      <p className="p-dialog-text">
        {cookies.length} cookie{cookies.length === 1 ? '' : 's'} from {sites.length} site
        {sites.length === 1 ? '' : 's'}. Sites may sign you out.
      </p>
      {sites.length > 1 ? (
        <p className="p-site-breakdown">
          {sites
            .slice(0, 4)
            .map(([site, count]) => `${site} ${count}`)
            .join(' · ')}
          {sites.length > 4 ? ` · ${sites.length - 4} more` : ''}
        </p>
      ) : null}
      <ul className="p-preview-list">
        {cookies.slice(0, PREVIEW).map((cookie) => (
          <li
            key={`${cookie.domain}${cookie.path}${cookie.name}${cookie.partitionKey?.topLevelSite ?? ''}`}
          >
            <span className="p-mono">{cookie.name}</span>
            <span className="p-faint">{hostOf(cookie)}</span>
          </li>
        ))}
        {cookies.length > PREVIEW ? (
          <li className="p-faint">and {cookies.length - PREVIEW} more</li>
        ) : null}
      </ul>
    </Dialog>
  );
}

export function ConfirmDeleteStorage({ keys }: { keys: string[] }) {
  const controller = useController();
  const area = useAppState((s) => s.storage.area);
  return (
    <Dialog
      title={`Delete ${keys.length} key${keys.length === 1 ? '' : 's'}?`}
      onClose={() => controller.close()}
      footer={
        <>
          <span className="p-foot-hint">You can undo this.</span>
          <span className="p-spacer" />
          <button type="button" className="p-btn" onClick={() => controller.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="p-btn is-danger-solid"
            onClick={async () => {
              controller.close();
              await controller.removeStorageEntries(keys);
            }}
          >
            Delete {keys.length}
          </button>
        </>
      }
    >
      <p className="p-dialog-text">
        From this page’s {area === 'sessionStorage' ? 'session' : 'local'} storage.
      </p>
      <ul className="p-preview-list">
        {keys.slice(0, PREVIEW).map((key) => (
          <li key={key}>
            <span className="p-mono">{key}</span>
          </li>
        ))}
        {keys.length > PREVIEW ? (
          <li className="p-faint">and {keys.length - PREVIEW} more</li>
        ) : null}
      </ul>
    </Dialog>
  );
}

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export function ImportDialog() {
  const controller = useController();
  const scope = useAppState((s) => s.scope);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  let parsed: unknown = undefined;
  let parseError: string | null = null;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      parseError = e instanceof Error ? `Not valid JSON: ${e.message}` : 'Not valid JSON.';
    }
  }
  const kind = parsed === undefined ? null : detectImportKind(parsed);
  const storageBlocked = kind === 'storage' && scope === 'cookies';

  const describe: Record<ImportKind, string> = {
    cookies: `${Array.isArray(parsed) ? parsed.length : 0} cookies`,
    storage: 'Web storage entries',
    profile: 'A Crumble profile',
    unknown: 'Unrecognised format'
  };

  const run = async () => {
    if (!kind || kind === 'unknown' || storageBlocked) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === 'cookies') await controller.importCookies(parsed);
      else if (kind === 'storage') await controller.importStorage(parsed);
      else await controller.importProfile(parsed);
      controller.close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Import"
      wide
      onClose={() => controller.close()}
      footer={
        <>
          <span className="p-foot-hint">
            {kind ? describe[kind] : 'Cookies, storage or a profile'}
          </span>
          <span className="p-spacer" />
          <button type="button" className="p-btn" onClick={() => controller.close()}>
            Cancel
          </button>
          <button
            type="button"
            className="p-btn is-primary"
            disabled={!kind || kind === 'unknown' || storageBlocked || busy}
            onClick={() => void run()}
          >
            {busy ? 'Importing…' : 'Import'}
          </button>
        </>
      }
    >
      <div className="p-import-row">
        <button
          type="button"
          className="p-btn"
          data-autofocus
          onClick={() => fileRef.current?.click()}
        >
          Choose file…
        </button>
        <span className="p-faint">or paste JSON below</span>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Import file"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            if (file.size > MAX_IMPORT_BYTES) {
              setError('That file is larger than 10 MB.');
              return;
            }
            setText(await file.text());
          }}
        />
      </div>
      <textarea
        className="p-input p-textarea is-tall"
        aria-label="JSON to import"
        spellCheck={false}
        placeholder='[{"name": "sid", "value": "…", "domain": "example.com"}]'
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {parseError || error || storageBlocked || kind === 'unknown' ? (
        <p className="p-field-error" role="alert">
          {parseError ??
            error ??
            (storageBlocked
              ? 'This is web storage. Switch to Local or Session first, so it goes to the right place.'
              : 'This doesn’t look like cookies, storage or a profile exported by Crumble.')}
        </p>
      ) : null}
    </Dialog>
  );
}
