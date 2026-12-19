import { useState } from 'react';
import type { ProfileRecord } from '../../services/persistence';
import { useAppState, useController } from '../app-context';
import { relativeTime } from '../format';
import { Dialog } from './Dialogs';

type Diff = NonNullable<Awaited<ReturnType<ReturnType<typeof useController>['diffProfile']>>>;

function DiffView({ diff }: { diff: Diff }) {
  const sections = [
    ['Cookies', diff.cookies],
    ['Local storage', diff.localStorage],
    ['Session storage', diff.sessionStorage]
  ] as const;
  const { added, removed, changed } = diff.summary;
  if (added + removed + changed === 0)
    return <p className="p-dialog-text">Matches the current site exactly.</p>;
  return (
    <div className="p-diff">
      <p className="p-dialog-text">
        Compared with now: <span className="p-diff-add">{added} new</span>,{' '}
        <span className="p-diff-del">{removed} missing</span>,{' '}
        <span className="p-diff-chg">{changed} changed</span>.
      </p>
      {sections.map(([label, section]) =>
        section.added.length + section.removed.length + section.changed.length ? (
          <div key={label} className="p-diff-section">
            <h3 className="p-label">{label}</h3>
            <ul className="p-preview-list">
              {section.removed.map((key) => (
                <li key={`r${key}`}>
                  <span className="p-diff-del">missing</span>
                  <span className="p-mono">{key}</span>
                </li>
              ))}
              {section.changed.map((item) => (
                <li key={`c${item.key}`}>
                  <span className="p-diff-chg">changed</span>
                  <span className="p-mono">{item.key}</span>
                </li>
              ))}
              {section.added.map((key) => (
                <li key={`a${key}`}>
                  <span className="p-diff-add">new</span>
                  <span className="p-mono">{key}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null
      )}
    </div>
  );
}

function ProfileRow({ profile, now }: { profile: ProfileRecord; now: number }) {
  const controller = useController();
  const [diff, setDiff] = useState<Diff | null>(null);
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="p-profile">
      <div className="p-profile-head">
        <div className="p-profile-text">
          <span className="p-profile-name">{profile.name}</span>
          <span className="p-faint">
            {profile.cookies.length} cookies ·{' '}
            {profile.localStorageEntries.length + profile.sessionStorageEntries.length} storage ·
            saved {relativeTime(new Date(profile.updatedAt).getTime(), now)}
          </span>
        </div>
        <button
          type="button"
          className="p-btn is-primary is-small"
          onClick={async () => {
            controller.close();
            await controller.applyProfile(profile.id);
          }}
        >
          Apply
        </button>
      </div>
      <div className="p-profile-actions">
        <button
          type="button"
          className="p-link-btn"
          onClick={async () =>
            setDiff(diff ? null : ((await controller.diffProfile(profile.id)) ?? null))
          }
        >
          {diff ? 'Hide comparison' : 'Compare'}
        </button>
        <button
          type="button"
          className="p-link-btn"
          onClick={() => void controller.exportProfile(profile.id, 'file')}
        >
          Export
        </button>
        {confirming ? (
          <>
            <button
              type="button"
              className="p-link-btn is-danger"
              onClick={() => void controller.deleteProfile(profile.id)}
            >
              Confirm delete
            </button>
            <button type="button" className="p-link-btn" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </>
        ) : (
          <button
            type="button"
            className="p-link-btn is-danger"
            onClick={() => setConfirming(true)}
          >
            Delete
          </button>
        )}
      </div>
      {diff ? <DiffView diff={diff} /> : null}
    </li>
  );
}

export function ProfilesDialog() {
  const controller = useController();
  const profiles = useAppState((s) => s.profiles);
  const tab = useAppState((s) => s.tab);
  const siteMode = useAppState((s) => s.siteMode);
  const [name, setName] = useState('');
  const [now] = useState(() => Date.now());
  const existing = name.trim() ? controller.findProfileByName(name) : null;

  const save = async () => {
    if (!name.trim()) return;
    const saved = await controller.saveProfile(name.trim());
    if (saved) setName('');
  };

  return (
    <Dialog title="Profiles" wide onClose={() => controller.close()}>
      <p className="p-dialog-text">
        A profile is a snapshot of{' '}
        {siteMode === 'all' ? 'every site’s cookies' : `${tab.domain}’s cookies`} and this page’s
        storage. Apply it later to switch accounts or restore a test state.
      </p>
      <form
        className="p-import-row"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <input
          className="p-input"
          aria-label="Profile name"
          placeholder="Name, e.g. Admin account"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button type="submit" className="p-btn is-primary" disabled={!name.trim()}>
          {existing ? 'Update' : 'Save'}
        </button>
      </form>
      {existing ? (
        <p className="p-field-hint">“{existing.name}” exists and will be updated.</p>
      ) : null}
      {profiles.length ? (
        <ul className="p-profiles">
          {profiles.map((profile) => (
            <ProfileRow key={profile.id} profile={profile} now={now} />
          ))}
        </ul>
      ) : (
        <div className="p-empty-small">
          <p className="p-empty-title">No profiles yet.</p>
          <p className="p-empty-text">
            Save this site’s cookies and storage under a name, then apply them later to switch
            accounts or get back to a known state.
          </p>
        </div>
      )}
    </Dialog>
  );
}
