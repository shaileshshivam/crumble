import { useState } from 'react';
import { getCookieIdentityKey } from '../../../app/cookie-data.js';
import { registrableDomain } from '../../services/permissions';
import {
  COOKIE_MAX_BYTES,
  HEADER_COMMON_LIMIT,
  SITE_MAX_COOKIES,
  SITE_PURGE_TO,
  largestCookies,
  pageHeaderSize,
  percentOf,
  siteSizes
} from '../../state/sizes';
import { useAppState, useController } from '../app-context';
import { formatBytes, hostOf } from '../format';
import { Sheet } from './Detail';

const number = new Intl.NumberFormat();

/** Share of a limit for display; tiny shares read "<1%", not "0%". */
const share = (value: number, max: number) => {
  const percent = percentOf(value, max);
  return value > 0 && percent < 1 ? '<1%' : `${percent}%`;
};

/** A thin bar showing a value against a limit. */
export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = percentOf(value, max);
  return (
    <span
      className={`p-meter${percent >= 90 ? ' is-high' : ''}`}
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
    >
      <span className="p-meter-fill" style={{ width: `${Math.max(percent, value ? 2 : 0)}%` }} />
    </span>
  );
}

export function SizeSheet() {
  const controller = useController();
  const cookies = useAppState((s) => s.cookies);
  const tabUrl = useAppState((s) => s.tab.url);
  const domain = useAppState((s) => s.tab.domain);
  const [now] = useState(() => Date.now());
  const header = pageHeaderSize(cookies, tabUrl, now);
  const largest = largestCookies(cookies);
  const sites = siteSizes(cookies);
  const current = registrableDomain(domain.toLowerCase());

  const open = (key: string) => {
    controller.close();
    controller.setScope('cookies');
    controller.select(key);
  };

  return (
    <Sheet
      label="Size and limits"
      backLabel="Back"
      onBack={() => controller.close()}
      footer={
        <span className="p-foot-hint">
          Sizes are name plus value in bytes, the part the browser limits.
        </span>
      }
    >
      <h2 className="p-tl-heading">Size and limits</h2>
      <p className="p-sheet-sub">How much cookie data the browser keeps and sends.</p>

      {header ? (
        <section className="p-rec-section" aria-label="This page">
          <h3 className="p-rec-section-title">This page</h3>
          <div className="p-size-card">
            <div className="p-size-line">
              <span>
                <code>Cookie</code> header
              </span>
              <span className="p-size-num">{formatBytes(header.bytes)}</span>
            </div>
            <Meter value={header.bytes} max={HEADER_COMMON_LIMIT} label="Cookie header size" />
            <p className="p-size-note">
              {header.count} cookie{header.count === 1 ? '' : 's'} on requests to {domain}.{' '}
              {number.format(header.bytes)} of 8,192 bytes, a common server limit for one header
              (nginx, Apache).
            </p>
          </div>
        </section>
      ) : null}

      {largest.length ? (
        <section className="p-rec-section" aria-label="Largest cookies">
          <h3 className="p-rec-section-title">
            Largest cookies <span className="p-size-limit">of 4,096 B each</span>
          </h3>
          <ul className="p-sc-list">
            {largest.map(({ cookie, bytes }) => (
              <li key={getCookieIdentityKey(cookie)} className="p-size-row">
                <div className="p-tl-title">
                  <button
                    type="button"
                    className="p-tl-name"
                    onClick={() => open(getCookieIdentityKey(cookie))}
                  >
                    {cookie.name}
                  </button>
                  <span className="p-tl-host">{hostOf(cookie)}</span>
                  <span className="p-spacer" />
                  <span className="p-size-num">
                    {formatBytes(bytes)}
                    <span className="p-size-share"> · {share(bytes, COOKIE_MAX_BYTES)}</span>
                  </span>
                </div>
                <Meter value={bytes} max={COOKIE_MAX_BYTES} label={`${cookie.name} size`} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sites.length ? (
        <section className="p-rec-section" aria-label="Sites">
          <h3 className="p-rec-section-title">
            Sites <span className="p-group-count">{sites.length}</span>
          </h3>
          <ul className="p-sc-list">
            {sites.map((site) => (
              <li key={site.site} className="p-size-row">
                <div className="p-tl-title">
                  <span className="p-tl-name is-static p-size-site">{site.site}</span>
                  {site.site === current ? (
                    <span className="p-tag is-current">This site</span>
                  ) : null}
                  <span className="p-spacer" />
                  <span className="p-size-num">{formatBytes(site.bytes)}</span>
                </div>
                <Meter
                  value={site.count}
                  max={SITE_MAX_COOKIES}
                  label={`${site.site} cookie count`}
                />
                <p className="p-size-note">
                  {site.count} of {SITE_MAX_COOKIES} cookies
                  {site.largest
                    ? ` · largest ${site.largest.name} (${formatBytes(site.largestBytes)})`
                    : ''}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="p-rec-section" aria-label="Limits">
        <h3 className="p-rec-section-title">Browser limits</h3>
        <ul className="p-size-facts">
          <li>
            A cookie’s name and value together can be at most 4,096 bytes. Larger ones are refused
            when set.
          </li>
          <li>
            A site keeps at most {SITE_MAX_COOKIES} cookies. Past that, the least recently used are
            removed until {SITE_PURGE_TO} remain.
          </li>
        </ul>
      </section>
    </Sheet>
  );
}
