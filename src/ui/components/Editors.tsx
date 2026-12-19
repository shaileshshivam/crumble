import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CloseIcon } from '../../components/value/icons';
import { decodeValue, primaryValueTag } from '../../lib/value-decoder';
import {
  base64Decode,
  base64Encode,
  checkJson,
  encodeJwt,
  presetExpiryMs,
  splitJwt,
  urlDecode,
  urlEncode,
  type ExpiryPreset
} from '../../lib/value-transforms';
import type { Cookie } from '../../services/cookies';
import {
  draftFromCookie,
  recordFromDraft,
  toLocalInput,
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

type Mode = 'keep' | 'unsigned';

/** Payload editor for a raw JWT. Nothing is signed; the label says so. */
function JwtEditor({
  token,
  onApply,
  onCancel
}: {
  token: string;
  onApply(value: string, mode: Mode): void;
  onCancel(): void;
}) {
  const parts = splitJwt(token);
  const [text, setText] = useState(() => JSON.stringify(parts?.payload ?? {}, null, 2));
  const [mode, setMode] = useState<Mode>('keep');
  const id = useId();
  if (!parts) return null;
  const check = checkJson(text);
  const invalid =
    check.kind === 'invalid'
      ? check.message
      : check.kind === 'not-json'
        ? 'Enter a JSON object or array.'
        : null;
  return (
    <div className="p-jwt-edit" role="group" aria-label="JWT payload">
      <label htmlFor={id} className="p-label">
        Payload
      </label>
      <textarea
        id={id}
        className="p-input p-textarea"
        spellCheck={false}
        rows={Math.min(12, Math.max(4, text.split('\n').length))}
        value={text}
        aria-invalid={Boolean(invalid)}
        onChange={(event) => setText(event.target.value)}
      />
      {invalid ? <p className="p-field-warn">{invalid}</p> : null}
      <fieldset className="p-jwt-modes">
        <legend className="p-label">Signature</legend>
        <label className="p-check">
          <input
            type="radio"
            name={`${id}-mode`}
            checked={mode === 'keep'}
            onChange={() => setMode('keep')}
          />
          <span>
            Keep the original
            <span className="p-check-sub"> (it won’t match the new payload)</span>
          </span>
        </label>
        <label className="p-check">
          <input
            type="radio"
            name={`${id}-mode`}
            checked={mode === 'unsigned'}
            onChange={() => setMode('unsigned')}
          />
          <span>
            Unsigned
            <span className="p-check-sub"> (alg: none, no signature)</span>
          </span>
        </label>
      </fieldset>
      <div className="p-jwt-actions">
        <button type="button" className="p-btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="p-btn is-primary"
          disabled={Boolean(invalid)}
          onClick={() =>
            check.kind === 'valid' && onApply(encodeJwt(parts, check.data, mode), mode)
          }
        >
          Apply to value
        </button>
      </div>
    </div>
  );
}

function ValueField({ value, onChange }: { value: string; onChange(value: string): void }) {
  const decoded = decodeValue(value);
  const tag = primaryValueTag(decoded);
  const json = checkJson(value);
  const canFormat = json.kind === 'valid';
  const [history, setHistory] = useState<string[]>([]);
  const [editingJwt, setEditingJwt] = useState(false);
  const [jwtNote, setJwtNote] = useState<{ value: string; mode: Mode } | null>(null);

  const apply = (next: string) => {
    setHistory((h) => [...h.slice(-19), value]);
    onChange(next);
  };
  const isJwt = decoded.kind === 'jwt' && splitJwt(value) !== null;
  const actions: Array<[string, string | null]> = [
    ['URL decode', urlDecode(value)],
    ['URL encode', value && !isJwt ? urlEncode(value) : null],
    ['Base64 decode', isJwt ? null : base64Decode(value)],
    ['Base64 encode', value && !isJwt ? base64Encode(value) : null]
  ];
  const note =
    jwtNote && jwtNote.value === value
      ? jwtNote.mode === 'keep'
        ? 'Edited JWT: keeps the original signature, which no longer matches. For testing.'
        : 'Edited JWT: unsigned (alg: none). For testing.'
      : null;

  const hint =
    json.kind === 'invalid' ? (
      <span className="p-field-warn">{json.message}</span>
    ) : note ? (
      <span className="p-field-warn">{note}</span>
    ) : tag ? (
      <>
        Detected <strong>{tag}</strong>
        {canFormat ? (
          <>
            {' · '}
            <button
              type="button"
              className="p-link-btn is-inline"
              onClick={() => apply(JSON.stringify(json.data, null, 2))}
            >
              Format
            </button>
            {' · '}
            <button
              type="button"
              className="p-link-btn is-inline"
              onClick={() => apply(JSON.stringify(json.data))}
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
        <>
          <textarea
            id={id}
            className="p-input p-textarea"
            spellCheck={false}
            rows={Math.min(10, Math.max(3, value.split('\n').length))}
            value={value}
            aria-describedby={describedBy}
            aria-invalid={json.kind === 'invalid'}
            onChange={(event) => onChange(event.target.value)}
          />
          <div className="p-transforms" role="group" aria-label="Transform value">
            {isJwt && !editingJwt ? (
              <button type="button" className="p-chip-btn" onClick={() => setEditingJwt(true)}>
                Edit JWT payload
              </button>
            ) : null}
            {actions.map(([label, next]) =>
              next !== null ? (
                <button
                  key={label}
                  type="button"
                  className="p-chip-btn"
                  onClick={() => apply(next)}
                >
                  {label}
                </button>
              ) : null
            )}
            {history.length ? (
              <button
                type="button"
                className="p-chip-btn is-quiet"
                onClick={() => {
                  onChange(history[history.length - 1]!);
                  setHistory((h) => h.slice(0, -1));
                }}
              >
                Undo
              </button>
            ) : null}
          </div>
          {editingJwt ? (
            <JwtEditor
              token={value}
              onCancel={() => setEditingJwt(false)}
              onApply={(next, mode) => {
                apply(next);
                setJwtNote({ value: next, mode });
                setEditingJwt(false);
              }}
            />
          ) : null}
        </>
      )}
    </Field>
  );
}

const PRESETS: Array<[ExpiryPreset, string]> = [
  ['1h', 'In 1 hour'],
  ['1d', 'In 1 day'],
  ['30d', 'In 30 days']
];

const SAME_SITE_OPTIONS: Array<{ value: SameSite; label: string; hint: string }> = [
  { value: 'lax', label: 'Lax', hint: 'Sent on same-site requests and top-level navigation.' },
  { value: 'strict', label: 'Strict', hint: 'Sent on same-site requests only.' },
  {
    value: 'no_restriction',
    label: 'None',
    hint: 'Sent everywhere, including embeds. Needs Secure.'
  },
  { value: 'unspecified', label: 'Not set', hint: 'Browser default, which acts as Lax.' }
];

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
        <div className="p-transforms" role="group" aria-label="Expiry presets">
          {PRESETS.map(([preset, label]) => (
            <button
              key={preset}
              type="button"
              className="p-chip-btn"
              onClick={() => {
                update('session', false);
                update('expires', toLocalInput(presetExpiryMs(preset, Date.now())));
              }}
            >
              {label}
            </button>
          ))}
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
          <>
            <div
              id={id}
              className="p-segment is-small"
              role="radiogroup"
              aria-label="SameSite"
              aria-describedby={describedBy}
            >
              {SAME_SITE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={draft.sameSite === option.value}
                  className={draft.sameSite === option.value ? 'is-on' : undefined}
                  onClick={() => update('sameSite', option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <p className="p-hint">
              {SAME_SITE_OPTIONS.find((option) => option.value === draft.sameSite)?.hint}
            </p>
          </>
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
