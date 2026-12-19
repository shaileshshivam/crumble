import { fetchSnippet } from '../../lib/cookie-formats';
import { useId, useState } from 'react';
import { getCookieIdentityKey } from '../../../app/cookie-data.js';
import {
  RULE_TAG,
  checkRequest,
  explainRule,
  type RequestKind,
  type SendVerdict
} from '../../state/send-check';
import { useAppState, useController } from '../app-context';
import { maskValue } from '../format';
import { Sheet } from './Detail';
import { CheckIcon, CloseIcon } from '../../components/value/icons';

const KINDS: Array<{ kind: RequestKind; label: string; hint: string }> = [
  { kind: 'same-site', label: 'Same site', hint: 'A request from a page on the same site' },
  {
    kind: 'cross-site-navigation',
    label: 'From a link',
    hint: 'Following a link to this URL from another site (a top-level GET)'
  },
  {
    kind: 'cross-site-embed',
    label: 'Embedded',
    hint: 'A fetch, image or iframe for this URL on a page of another site'
  }
];

export function SendCheckSheet() {
  const controller = useController();
  const tabUrl = useAppState((s) => s.tab.url);
  const cookies = useAppState((s) => s.cookies);
  const mask = useAppState((s) => s.settings.mask);
  const [url, setUrl] = useState(tabUrl.startsWith('http') ? tabUrl : '');
  const [kind, setKind] = useState<RequestKind>('same-site');
  const [topLevel, setTopLevel] = useState('https://example.com');
  // Captured once: the sheet answers for the moment it was opened.
  const [now] = useState(() => Date.now());
  const [headerOpen, setHeaderOpen] = useState(false);
  const urlId = useId();
  const topId = useId();

  const result = url.trim()
    ? checkRequest(
        cookies,
        { url, kind, ...(kind === 'cross-site-embed' ? { topLevelUrl: topLevel } : {}) },
        now
      )
    : null;
  const thirdParty = result?.sent.some((verdict) => verdict.needsThirdPartyCookies) ?? false;

  return (
    <Sheet
      label="Will it be sent?"
      backLabel="Back"
      onBack={() => controller.close()}
      footer={
        <>
          <span className="p-foot-hint">
            Worked out from the cookie rules. Nothing is requested.
          </span>
          <span className="p-spacer" />
          <button
            type="button"
            className="p-btn"
            disabled={!result?.header}
            title="A fetch() call with these cookies, for Node, Deno or Bun"
            onClick={() =>
              result?.target &&
              void controller.copy(
                fetchSnippet(result.target.url.href, result.header),
                'fetch() call'
              )
            }
          >
            Copy as fetch
          </button>
          <button
            type="button"
            className="p-btn"
            disabled={!result?.header}
            onClick={() =>
              result && void controller.copy(`Cookie: ${result.header}`, 'Cookie header')
            }
          >
            Copy header
          </button>
        </>
      }
    >
      <h2 className="p-tl-heading">Will it be sent?</h2>
      <p className="p-sheet-sub">Which cookies go with a request, and why the others don’t.</p>

      <div className="p-field">
        <label htmlFor={urlId} className="p-label">
          Request URL
        </label>
        <input
          id={urlId}
          className="p-input is-mono"
          value={url}
          spellCheck={false}
          placeholder="https://example.com/path"
          onChange={(event) => setUrl(event.target.value)}
        />
      </div>

      <div className="p-segment is-small p-sc-kinds" role="radiogroup" aria-label="Request type">
        {KINDS.map((option) => (
          <button
            key={option.kind}
            type="button"
            role="radio"
            aria-checked={kind === option.kind}
            className={kind === option.kind ? 'is-on' : undefined}
            title={option.hint}
            onClick={() => setKind(option.kind)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <p className="p-sc-kind-hint">{KINDS.find((option) => option.kind === kind)?.hint}.</p>

      {kind === 'cross-site-embed' ? (
        <div className="p-field">
          <label htmlFor={topId} className="p-label">
            Page that embeds it
          </label>
          <input
            id={topId}
            className="p-input is-mono"
            value={topLevel}
            spellCheck={false}
            onChange={(event) => setTopLevel(event.target.value)}
          />
        </div>
      ) : null}

      {result?.error ? (
        <p className="p-field-error" role="alert">
          {result.error}
        </p>
      ) : null}

      {result?.target ? (
        <>
          <section className="p-rec-section" aria-label="Sent">
            <h3 className="p-rec-section-title">
              Sent <span className="p-group-count">{result.sent.length}</span>
            </h3>
            {result.sent.length ? (
              <>
                <div className={`p-sc-header-wrap${headerOpen ? ' is-open' : ''}`}>
                  <pre className="p-sc-header" aria-label="Cookie header">
                    <span className="p-sc-header-k">Cookie:</span>{' '}
                    {mask
                      ? result.sent
                          .map((v) => `${v.cookie.name}=${maskValue('').slice(0, 6)}`)
                          .join('; ')
                      : result.header}
                  </pre>
                  {result.header.length > 160 ? (
                    <button
                      type="button"
                      className="p-link-btn p-sc-header-more"
                      aria-expanded={headerOpen}
                      onClick={() => setHeaderOpen(!headerOpen)}
                    >
                      {headerOpen
                        ? 'Show less'
                        : `Show all ${result.header.length.toLocaleString('en-US')} characters`}
                    </button>
                  ) : null}
                </div>
                {thirdParty ? (
                  <p className="p-filter-hint">
                    Cookies marked “third-party” go only if this browser allows third-party cookies.
                    Many browsers block them by default.
                  </p>
                ) : null}
                <ul className="p-sc-list">
                  {result.sent.map((verdict) => (
                    <VerdictRow
                      key={getCookieIdentityKey(verdict.cookie)}
                      verdict={verdict}
                      url={result.target!.url}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <p className="p-empty-text">No cookies go with this request.</p>
            )}
          </section>

          {result.notSent.length ? (
            <section className="p-rec-section" aria-label="Not sent">
              <h3 className="p-rec-section-title">
                Not sent <span className="p-group-count">{result.notSent.length}</span>
              </h3>
              <ul className="p-sc-list">
                {result.notSent.map((verdict) => (
                  <VerdictRow
                    key={getCookieIdentityKey(verdict.cookie)}
                    verdict={verdict}
                    url={result.target!.url}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </Sheet>
  );
}

function VerdictRow({ verdict, url }: { verdict: SendVerdict; url: URL }) {
  const controller = useController();
  const { cookie } = verdict;
  return (
    <li className={`p-sc-row${verdict.sent ? '' : ' is-blocked'}`}>
      <span className="p-sc-mark" aria-hidden="true">
        {verdict.sent ? <CheckIcon size={12} /> : <CloseIcon size={11} />}
      </span>
      <div className="p-tl-title">
        <button
          type="button"
          className="p-tl-name"
          onClick={() => {
            controller.close();
            controller.setScope('cookies');
            controller.select(getCookieIdentityKey(cookie));
          }}
        >
          {cookie.name}
        </button>
        <span className="p-tl-host">
          {cookie.domain}
          {cookie.path && cookie.path !== '/' ? cookie.path : ''}
        </span>
        {verdict.needsThirdPartyCookies ? <span className="p-tag is-warn">third-party</span> : null}
        {verdict.blocked.map((rule) => (
          <span key={rule} className="p-tag">
            {RULE_TAG[rule]}
          </span>
        ))}
      </div>
      {verdict.blocked.length ? (
        <ul className="p-sc-reasons p-sc-indent">
          {verdict.blocked.map((rule) => (
            <li key={rule}>{explainRule(rule, cookie, url)}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
