import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import {
  CheckIcon,
  ChevronIcon,
  LockIcon,
  RefreshIcon,
  WarnIcon
} from '../../components/value/icons';
import { selectSiteCount } from '../../state/selectors';
import { useAppState, useController } from '../app-context';

const NOTICE_MS = { success: 2200, info: 3000, error: 6000, undo: 6000 };

/** One toast at a time: confirmations, errors, and Undo. */
export function Toast() {
  const controller = useController();
  const notice = useAppState((s) => s.notice);
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    if (!notice || hovered) return;
    const ms = notice.undoId || notice.reload ? NOTICE_MS.undo : NOTICE_MS[notice.tone];
    const timer = setTimeout(() => controller.dismissNotice(notice.id), ms);
    return () => clearTimeout(timer);
  }, [notice, hovered, controller]);

  return (
    <div className="p-toast-region" aria-live="polite" aria-atomic="true">
      {notice ? (
        <div
          key={notice.id}
          className={`p-toast p-enter is-${notice.tone}${notice.undoId || notice.reload ? ' has-action' : ''}`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
          onPointerEnter={() => setHovered(true)}
          onPointerLeave={() => setHovered(false)}
        >
          {notice.tone === 'success' && !notice.undoId && !notice.reload ? (
            <CheckIcon size={13} className="p-toast-check" />
          ) : null}
          {notice.tone === 'error' ? <WarnIcon size={14} /> : null}
          <span className="p-toast-text">{notice.text}</span>
          {notice.reload ? (
            <button
              type="button"
              className="p-toast-btn"
              title="Pages usually read cookies and storage when they load"
              onClick={() => void controller.reloadPage()}
            >
              <RefreshIcon size={12} /> Reload page
            </button>
          ) : null}
          {notice.undoId ? (
            <button
              type="button"
              className="p-toast-btn"
              onClick={() => void controller.undo(notice.undoId)}
            >
              Undo <span className="p-toast-kbd">⌘Z</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  text,
  icon,
  action,
  compact
}: {
  title: string;
  text: string;
  icon?: ReactNode;
  action?: { label: string; run(): void } | undefined;
  /** Inside a sheet: less space above. */
  compact?: boolean;
}) {
  return (
    <div className={`p-empty${compact ? ' is-compact' : ''}`}>
      {icon ? (
        <span className="p-empty-art" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p className="p-empty-title">{title}</p>
      <p className="p-empty-text">{text}</p>
      {action ? (
        <button type="button" className="p-btn" onClick={action.run}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className="p-skeleton" aria-busy="true" aria-label="Loading">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="p-skel-row">
          <span className="p-skel-icon" />
          <span className="p-skel-lines">
            <span style={{ width: `${40 + ((i * 17) % 35)}%` }} />
            <span style={{ width: `${60 + ((i * 11) % 30)}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

export function ErrorState({
  title = 'Couldn’t read this',
  text,
  onRetry,
  onGrant,
  compact
}: {
  title?: string;
  text: string;
  onRetry?: () => void;
  onGrant?: (() => void) | undefined;
  compact?: boolean;
}) {
  return (
    <div className={`p-empty${compact ? ' is-compact' : ''}`} role="alert">
      <span className="p-empty-art is-warn" aria-hidden="true">
        {onGrant ? <LockIcon size={20} /> : <WarnIcon size={20} />}
      </span>
      <p className="p-empty-title">{title}</p>
      <p className="p-empty-text">{text}</p>
      <div className="p-empty-actions">
        {onGrant ? (
          <button type="button" className="p-btn is-primary" onClick={onGrant}>
            Grant access
          </button>
        ) : null}
        {onRetry ? (
          <button type="button" className="p-btn" onClick={onRetry}>
            Try again
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function FrameNote() {
  const frames = useAppState((s) => s.storage.frames);
  const controller = useController();
  if (!frames.length) return null;
  return (
    <details className="p-frames">
      <summary>
        <ChevronIcon size={10} className="p-frames-chev" />
        {frames.length} embedded frame{frames.length === 1 ? '' : 's'} with storage
      </summary>
      <ul>
        {frames.map((frame) => (
          <li key={frame.frameId}>
            <span className="p-mono">
              {frame.origin === 'null' ? 'sandboxed frame' : frame.origin}
            </span>
            <span className="p-faint">
              {frame.error
                ? 'not accessible'
                : `${frame.entries.length} ${frame.entries.length === 1 ? 'key' : 'keys'}`}
            </span>
            {!frame.error ? (
              <button
                type="button"
                className="p-link-btn"
                onClick={() =>
                  controller.copy(
                    JSON.stringify(frame.entries, null, 2),
                    `${frame.entries.length} keys from ${frame.origin}`
                  )
                }
              >
                Copy
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * Shown when Crumble may not read the current site (optional host
 * permissions), or when "All sites" can only list allowed sites.
 */
export function AccessBanner() {
  const controller = useController();
  const access = useAppState((s) => s.access);
  const tab = useAppState((s) => s.tab);
  const siteMode = useAppState((s) => s.siteMode);
  const scope = useAppState((s) => s.scope);
  const siteCount = useAppState(selectSiteCount);
  if (!access || !tab.isWebPage) return null;

  if (!access.site) {
    return (
      <div className="p-access" role="region" aria-label="Site access">
        <LockIcon size={15} />
        <div className="p-access-text">
          <strong>Allow Crumble to read {tab.domain}?</strong>
          <span>
            Needed to see its{' '}
            {scope === 'cookies' ? 'cookies' : scope === 'siteData' ? 'data' : 'storage'}. You can
            change this any time in Chrome.
          </span>
          <div className="p-access-actions">
            <button
              type="button"
              className="p-btn is-primary is-small"
              onClick={() => void controller.requestAccess('site')}
            >
              Allow on this site
            </button>
            <button
              type="button"
              className="p-btn is-small"
              onClick={() => void controller.requestAccess('all')}
            >
              All sites
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!access.all && siteMode === 'all' && scope === 'cookies') {
    return (
      <div className="p-access is-compact">
        <span>
          Showing {siteCount} {siteCount === 1 ? 'site' : 'sites'} you’ve allowed.
        </span>
        <button
          type="button"
          className="p-link-btn"
          onClick={() => void controller.requestAccess('all')}
        >
          Allow all sites
        </button>
      </div>
    );
  }
  return null;
}
