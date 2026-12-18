import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CloseIcon } from '../../components/value/icons';
import { decodeValue, primaryValueTag } from '../../lib/value-decoder';
import type { Cookie } from '../../services/cookies';
import {
  draftFromCookie,
  recordFromDraft,
  validateCookieDraft,
  type CookieDraft,
  type SameSite
} from '../cookie-draft';
import { useAppState, useController } from '../app-context';

function EditorShell({
  title,
  onClose,
  onSubmit,
  busy,
  children,
  submitLabel
}: {
  title: string;
  onClose(): void;
  onSubmit(): void;
  busy: boolean;
  children: ReactNode;
  submitLabel: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, []);
  return (
    <form
      ref={ref}
      className="p-sheet p-enter"
      aria-label={title}
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          onSubmit();
        }
      }}
    >
      <div className="p-sheet-top">
        <h2 className="p-sheet-title">{title}</h2>
        <span className="p-spacer" />
        <button type="button" className="p-icon-btn" aria-label="Close" onClick={onClose}>
          <CloseIcon size={16} />
        </button>
      </div>
      <div className="p-sheet-body p-form">{children}</div>
      <div className="p-sheet-foot">
        <span className="p-foot-hint">⌘↵ to save</span>
        <span className="p-spacer" />
        <button type="button" className="p-btn" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="p-btn is-primary" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </form>
  );
}

function Field({
  label,
  error,
  hint,
  children
}: {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const messageId = `${id}-msg`;
  return (
    <div className={`p-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id} className="p-label">
        {label}
      </label>
      {children(id, error || hint ? messageId : undefined)}
      {error ? (
        <p id={messageId} className="p-field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="p-field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function ValueField({ value, onChange }: { value: string; onChange(value: string): void }) {
  const decoded = decodeValue(value);
  const tag = primaryValueTag(decoded);
  const canFormat = decoded.kind === 'json' && decoded.steps.length === 0;
  const hint = tag ? (
    <>
      Detected <strong>{tag}</strong>
      {canFormat ? (
        <>
          {' · '}
          <button
            type="button"
            className="p-link-btn is-inline"
            onClick={() => onChange(JSON.stringify(JSON.parse(value), null, 2))}
          >
            Format
          </button>
          {' · '}
          <button
            type="button"
            className="p-link-btn is-inline"
            onClick={() => onChange(JSON.stringify(JSON.parse(value)))}
          >
            Minify
          </button>
        </>
      ) : null}
    </>
  ) : null;
  return (
    <Field label="Value" hint={hint}>
      {(id, describedBy) => (
        <textarea
          id={id}
          className="p-input p-textarea"
          spellCheck={false}
          rows={Math.min(10, Math.max(3, value.split('\n').length))}
          value={value}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

export function CookieEditor({ cookie }: { cookie: Cookie | null }) {
  const controller = useController();
  const tab = useAppState((s) => s.tab);
  const [now] = useState(() => Date.now());
  const [draft, setDraft] = useState(() => draftFromCookie(cookie, tab, now));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const errors = validateCookieDraft(draft, now);
  const shownErrors = touched ? errors : {};
  const update = <K extends keyof CookieDraft>(key: K, value: CookieDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const submit = async () => {
    setTouched(true);
    if (Object.keys(errors).length) {
      // Focus the first invalid field.
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(
            '.p-field.has-error input, .p-field.has-error textarea, .p-field.has-error select'
          )
          ?.focus()
      );
      return;
    }
    setBusy(true);
    const ok = await controller.saveCookie(recordFromDraft(draft, cookie), cookie);
    setBusy(false);
    if (ok) controller.close();
  };

  return (
    <EditorShell
      title={cookie ? `Edit ${cookie.name}` : 'Add cookie'}
      onClose={() => controller.close()}
      onSubmit={() => void submit()}
      busy={busy}
      submitLabel={cookie ? 'Save' : 'Add cookie'}
    >
      <Field label="Name" error={shownErrors.name}>
        {(id, describedBy) => (
          <input
            id={id}
            className="p-input is-mono"
            spellCheck={false}
            autoComplete="off"
            value={draft.name}
            aria-invalid={Boolean(shownErrors.name)}
            aria-describedby={describedBy}
            onChange={(e) => update('name', e.target.value)}
          />
        )}
      </Field>
      <ValueField value={draft.value} onChange={(value) => update('value', value)} />
      {shownErrors.value ? (
        <p className="p-field-error" role="alert">
          {shownErrors.value}
        </p>
      ) : null}

      <div className="p-grid-2">
        <Field label="Domain" error={shownErrors.domain}>
          {(id, describedBy) => (
            <input
              id={id}
              className="p-input is-mono"
              spellCheck={false}
              value={draft.domain}
              aria-invalid={Boolean(shownErrors.domain)}
              aria-describedby={describedBy}
              onChange={(e) => update('domain', e.target.value)}
            />
          )}
        </Field>
        <Field label="Path" error={shownErrors.path}>
          {(id, describedBy) => (
            <input
              id={id}
              className="p-input is-mono"
              spellCheck={false}
              value={draft.path}
              aria-invalid={Boolean(shownErrors.path)}
              aria-describedby={describedBy}
              onChange={(e) => update('path', e.target.value)}
            />
          )}
        </Field>
      </div>
      <label className="p-check">
        <input
          type="checkbox"
          checked={!draft.hostOnly}
          onChange={(e) => update('hostOnly', !e.target.checked)}
        />
        <span>
          Also send to subdomains{' '}
          <span className="p-check-sub">
            ({draft.hostOnly ? `only ${draft.domain || 'this host'}` : `*.${draft.domain}`})
          </span>
        </span>
      </label>

      <fieldset className="p-fieldset">
        <legend className="p-label">Expires</legend>
        <div className="p-segment is-small">
          <button
            type="button"
            className={draft.session ? 'is-on' : ''}
            aria-pressed={draft.session}
            onClick={() => update('session', true)}
          >
            When browser closes
          </button>
          <button
            type="button"
            className={!draft.session ? 'is-on' : ''}
            aria-pressed={!draft.session}
            onClick={() => update('session', false)}
          >
            On a date
          </button>
        </div>
        {!draft.session ? (
          <Field label="Expiry date" error={shownErrors.expires}>
            {(id, describedBy) => (
              <input
                id={id}
                type="datetime-local"
                className="p-input"
                value={draft.expires}
                aria-invalid={Boolean(shownErrors.expires)}
                aria-describedby={describedBy}
                onChange={(e) => update('expires', e.target.value)}
              />
            )}
          </Field>
        ) : null}
      </fieldset>

      <Field label="SameSite" error={shownErrors.sameSite}>
        {(id, describedBy) => (
          <select
            id={id}
            className="p-input"
            value={draft.sameSite}
            aria-describedby={describedBy}
            onChange={(e) => update('sameSite', e.target.value as SameSite)}
          >
            <option value="lax">Lax: sent on top-level navigation</option>
            <option value="strict">Strict: same-site requests only</option>
            <option value="no_restriction">None: sent everywhere (needs Secure)</option>
            <option value="unspecified">Not set (browser default, Lax)</option>
          </select>
        )}
      </Field>
      <div className="p-checks">
        <label className="p-check">
          <input
            type="checkbox"
            checked={draft.secure}
            onChange={(e) => update('secure', e.target.checked)}
          />
          <span>
            Secure <span className="p-check-sub">HTTPS only</span>
          </span>
        </label>
        {shownErrors.secure ? (
          <p className="p-field-error" role="alert">
            {shownErrors.secure}
          </p>
        ) : null}
        <label className="p-check">
          <input
            type="checkbox"
            checked={draft.httpOnly}
            onChange={(e) => update('httpOnly', e.target.checked)}
          />
          <span>
            HttpOnly <span className="p-check-sub">hidden from page scripts</span>
          </span>
        </label>
        <label className="p-check">
          <input
            type="checkbox"
            checked={draft.partitioned}
            onChange={(e) => update('partitioned', e.target.checked)}
          />
          <span>
            Partitioned <span className="p-check-sub">CHIPS, scoped to one top-level site</span>
          </span>
        </label>
      </div>
      {draft.partitioned ? (
        <Field label="Top-level site" error={shownErrors.topLevelSite}>
          {(id, describedBy) => (
            <input
              id={id}
              className="p-input is-mono"
              spellCheck={false}
              value={draft.topLevelSite}
              aria-describedby={describedBy}
              onChange={(e) => update('topLevelSite', e.target.value)}
            />
          )}
        </Field>
      ) : null}
    </EditorShell>
  );
}

export function StorageEditor({ entryKey }: { entryKey: string | null }) {
  const controller = useController();
  const entries = useAppState((s) => s.storage.entries);
  const area = useAppState((s) => s.storage.area);
  const original =
    entryKey === null ? null : (entries.find((entry) => entry.key === entryKey) ?? null);
  const [key, setKey] = useState(original?.key ?? '');
  const [value, setValue] = useState(original?.value ?? '');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const clash = key !== entryKey && entries.some((entry) => entry.key === key);
  const error = !key ? 'Enter a key.' : undefined;

  const submit = async () => {
    setTouched(true);
    if (error) return;
    setBusy(true);
    const ok = await controller.saveStorageEntry(key, value, entryKey);
    setBusy(false);
    if (ok) controller.close();
  };

  return (
    <EditorShell
      title={
        entryKey
          ? `Edit ${entryKey}`
          : `Add to ${area === 'sessionStorage' ? 'session' : 'local'} storage`
      }
      onClose={() => controller.close()}
      onSubmit={() => void submit()}
      busy={busy}
      submitLabel={entryKey ? 'Save' : 'Add key'}
    >
      <Field
        label="Key"
        error={touched ? error : undefined}
        hint={clash ? 'A key with this name exists and will be replaced.' : undefined}
      >
        {(id, describedBy) => (
          <input
            id={id}
            className="p-input is-mono"
            spellCheck={false}
            value={key}
            aria-describedby={describedBy}
            onChange={(e) => setKey(e.target.value)}
          />
        )}
      </Field>
      <ValueField value={value} onChange={setValue} />
    </EditorShell>
  );
}
