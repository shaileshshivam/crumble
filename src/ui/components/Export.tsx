import { useState } from 'react';
import type { ExportFormat } from '../../lib/cookie-formats';
import type { Cookie } from '../../services/cookies';
import { useAppState, useController } from '../app-context';
import { Dialog } from './Dialogs';

const FORMATS: Array<{ format: ExportFormat; label: string; detail: string }> = [
  {
    format: 'crumble',
    label: 'Crumble JSON',
    detail: 'Everything, including partitions. Import it back into Crumble.'
  },
  {
    format: 'playwright',
    label: 'Playwright storageState',
    detail: 'browser.newContext({ storageState }). Includes this page’s localStorage.'
  },
  {
    format: 'cookies-txt',
    label: 'cookies.txt',
    detail: 'Netscape format for curl -b, wget --load-cookies, yt-dlp and Python.'
  },
  {
    format: 'puppeteer',
    label: 'Puppeteer',
    detail: 'Cookie JSON for page.setCookie(...cookies).'
  }
];

export function ExportDialog({ cookies }: { cookies: Cookie[] }) {
  const controller = useController();
  const siteMode = useAppState((s) => s.siteMode);
  const [format, setFormat] = useState<ExportFormat>('crumble');
  const count = `${cookies.length} cookie${cookies.length === 1 ? '' : 's'}`;
  const send = async (target: 'file' | 'clipboard') => {
    await controller.exportCookiesAs(format, cookies, target);
    controller.close();
  };
  return (
    <Dialog
      title={`Export ${count}`}
      onClose={() => controller.close()}
      footer={
        <>
          <span className="p-spacer" />
          <button type="button" className="p-btn" onClick={() => void send('clipboard')}>
            Copy
          </button>
          <button type="button" className="p-btn is-primary" onClick={() => void send('file')}>
            Save file…
          </button>
        </>
      }
    >
      <div className="p-export-formats" role="radiogroup" aria-label="Format">
        {FORMATS.map((option) => (
          <button
            key={option.format}
            type="button"
            role="radio"
            aria-checked={format === option.format}
            data-autofocus={format === option.format ? true : undefined}
            className={`p-export-format${format === option.format ? ' is-on' : ''}`}
            onClick={() => setFormat(option.format)}
          >
            <span className="p-export-format-label">{option.label}</span>
            <span className="p-export-format-detail">
              {option.format === 'playwright' && siteMode === 'all'
                ? 'browser.newContext({ storageState }). Cookies only in All sites mode.'
                : option.detail}
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
