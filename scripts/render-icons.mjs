// Renders the Crumble mark (Graphite iris cookie) to the manifest icon
// sizes: `node scripts/render-icons.mjs`. Needs Playwright's Chromium.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

// Same gradient as --g-brand-from / --g-brand-to (light theme).
const FROM = 'oklch(0.62 0.18 262)';
const TO = 'oklch(0.55 0.22 298)';
// Chrome guidance: 128px icons carry ~96px of artwork with transparent padding.
const PADDING = { 16: 0, 32: 1, 48: 2, 128: 16 };

const svg = (size) => {
  const pad = PADDING[size];
  const art = size - pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="brand" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${FROM}"/>
      <stop offset="1" stop-color="${TO}"/>
    </linearGradient>
    <mask id="crumbs">
      <rect width="24" height="24" fill="#fff"/>
      <circle cx="8.5" cy="9" r="1.6" fill="#000"/>
      <circle cx="13" cy="14.5" r="1.6" fill="#000"/>
      <circle cx="7.5" cy="15" r="1.15" fill="#000"/>
    </mask>
  </defs>
  <g transform="translate(${pad} ${pad}) scale(${art / 24})">
    <path d="M12 2a10 10 0 1 0 9.6 12.8A4 4 0 0 1 17 9.5 4 4 0 0 1 14.3 2.3 10 10 0 0 0 12 2Z" fill="url(#brand)" mask="url(#crumbs)"/>
  </g>
</svg>`;
};

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const size of [16, 32, 48, 128]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${svg(size)}</body></html>`
  );
  const png = await page.locator('svg').screenshot({ omitBackground: true });
  writeFileSync(`icons/icon${size}.png`, png);
  console.log(`icons/icon${size}.png`);
}
await browser.close();
