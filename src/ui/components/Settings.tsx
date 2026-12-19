import type { ReactNode } from 'react';
import { TIMELINE_SIZES, type Settings } from '../../services/persistence';
import { useAppState, useController } from '../app-context';
import { useTheme, type ThemeChoice } from '../theme';
import { Sheet } from './Detail';
import { Switch } from './Flags';

function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: T;
  options: Array<[T, string]>;
  onChange(value: T): void;
}) {
  return (
    <div className="p-segment is-small p-set-choice" role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <button
          key={String(option)}
          type="button"
          role="radio"
          aria-checked={option === value}
          className={option === value ? 'is-on' : ''}
          onClick={() => onChange(option)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

function Row({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="p-set-row">
      <div className="p-set-text">
        <span className="p-set-title">{title}</span>
        {sub ? <span className="p-set-sub">{sub}</span> : null}
      </div>
      {children}
    </div>
  );
}

export function SettingsSheet() {
  const controller = useController();
  const settings = useAppState((s) => s.settings);
  const theme = useTheme();
  const update = (patch: Partial<Settings>) => controller.updateSettings(patch);
  const toggle = (key: 'mask' | 'groupBySite' | 'reloadPrompt', title: string, sub: string) => (
    <Row title={title} sub={sub}>
      <Switch label={title} on={settings[key]} onToggle={() => update({ [key]: !settings[key] })} />
    </Row>
  );
  return (
    <Sheet
      label="Settings"
      backLabel="Back"
      onBack={() => controller.close()}
      footer={
        <span className="p-foot-hint">Saved on this device and shared by every Crumble panel.</span>
      }
    >
      <h2 className="p-tl-heading">Settings</h2>

      <section className="p-rec-section" aria-label="Appearance">
        <h3 className="p-rec-section-title">Appearance</h3>
        <Row title="Theme">
          <Choice<ThemeChoice>
            label="Theme"
            value={theme.choice}
            options={[
              ['system', 'System'],
              ['light', 'Light'],
              ['dark', 'Dark']
            ]}
            onChange={theme.set}
          />
        </Row>
        <Row title="Density" sub="Compact fits more rows, one line each.">
          <Choice
            label="Density"
            value={settings.density}
            options={[
              ['comfortable', 'Comfortable'],
              ['compact', 'Compact']
            ]}
            onChange={(density) => update({ density })}
          />
        </Row>
        {toggle('mask', 'Mask values', 'Hide values in lists until you open one.')}
      </section>

      <section className="p-rec-section" aria-label="All sites view">
        <h3 className="p-rec-section-title">All sites view</h3>
        {toggle('groupBySite', 'Group by site', 'Cookies under a heading per site.')}
        <Row title="Sort sites">
          <Choice
            label="Sort sites"
            value={settings.siteSort}
            options={[
              ['name', 'A–Z'],
              ['count', 'Most cookies']
            ]}
            onChange={(siteSort) => update({ siteSort })}
          />
        </Row>
      </section>

      <section className="p-rec-section" aria-label="Behaviour">
        <h3 className="p-rec-section-title">Behaviour</h3>
        {toggle(
          'reloadPrompt',
          'Offer to reload the page',
          'After a change the open page would only see on its next load.'
        )}
        <Row title="Activity keeps" sub="Older entries drop off. Cleared when the panel closes.">
          <Choice
            label="Activity keeps"
            value={settings.timelineSize}
            options={TIMELINE_SIZES.map((size) => [size, size.toLocaleString()])}
            onChange={(timelineSize) => update({ timelineSize })}
          />
        </Row>
      </section>
    </Sheet>
  );
}
