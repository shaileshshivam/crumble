import { useEffect, useState } from 'react';
import { planSize, type ResetPlan, type ResetPreset } from '../../state/reset';
import { useAppState, useController } from '../app-context';
import { Dialog } from './Dialogs';

const SHOWN = 12;

const COPY: Record<ResetPreset, { title: (site: string) => string; text: string }> = {
  fresh: {
    title: (site) => `Fresh visit on ${site}`,
    text: 'Clears this site’s cookies (and those embeds keep partitioned under it) and this page’s local and session storage, as if you had never visited.'
  },
  logout: {
    title: (site) => `Log out of ${site}`,
    text: 'Clears this site’s session cookies, the ones that end when the browser closes. Cookies with an expiry date, like “remember me”, stay.'
  }
};

function Names({ title, names }: { title: string; names: string[] }) {
  if (!names.length) return null;
  return (
    <section className="p-reset-group" aria-label={title}>
      <h3 className="p-rec-section-title">
        {title} <span className="p-group-count">{names.length}</span>
      </h3>
      <p className="p-reset-names">
        {names.slice(0, SHOWN).map((name, i) => (
          <code key={`${name}-${i}`} className="p-reset-name">
            {name}
          </code>
        ))}
        {names.length > SHOWN ? (
          <span className="p-faint"> and {names.length - SHOWN} more</span>
        ) : null}
      </p>
    </section>
  );
}

export function ResetDialog({ preset }: { preset: ResetPreset }) {
  const controller = useController();
  const domain = useAppState((s) => s.tab.domain);
  const [keepPinned, setKeepPinned] = useState(false);
  const [plan, setPlan] = useState<ResetPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void controller.previewReset(preset, keepPinned).then((next) => {
      if (!current) return;
      setPlan(next);
      setLoading(false);
    });
    return () => {
      current = false;
    };
  }, [controller, preset, keepPinned]);

  const total = plan ? planSize(plan) : 0;
  const copy = COPY[preset];
  return (
    <Dialog
      title={copy.title(plan?.site || domain)}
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
            disabled={!plan || !total || busy}
            onClick={async () => {
              if (!plan) return;
              setBusy(true);
              await controller.runReset(plan);
              controller.close();
            }}
          >
            {busy ? 'Clearing…' : `Clear ${total}`}
          </button>
        </>
      }
    >
      <p className="p-dialog-text">{copy.text}</p>
      {loading ? null : !plan ? (
        <p className="p-dialog-text">Open a website to use this.</p>
      ) : total === 0 ? (
        <p className="p-dialog-text p-faint">Nothing to clear.</p>
      ) : (
        <div className="p-reset-plan">
          <Names title="Cookies" names={plan.cookies.map((cookie) => cookie.name)} />
          <Names title="localStorage" names={plan.localStorage.map((entry) => entry.key)} />
          <Names title="sessionStorage" names={plan.sessionStorage.map((entry) => entry.key)} />
        </div>
      )}
      <label className="p-check p-reset-keep">
        <input
          type="checkbox"
          checked={keepPinned}
          onChange={(event) => setKeepPinned(event.target.checked)}
        />
        <span>
          Keep pinned items
          {plan?.kept ? <span className="p-check-sub"> ({plan.kept} kept)</span> : null}
        </span>
      </label>
    </Dialog>
  );
}
