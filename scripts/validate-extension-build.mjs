// Checks the built extension in dist/ against Chrome Web Store and MV3
// rules, so a broken or non-compliant package fails the build.
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, normalize, relative } from 'node:path';

const distDir = join(process.cwd(), 'dist');
const errors = [];
const fail = (message) => errors.push(message);

if (!existsSync(join(distDir, 'manifest.json'))) {
  console.error('Build validation failed: dist/manifest.json is missing. Run the build first.');
  process.exit(1);
}

// Build-tool metadata has no place in the package.
rmSync(join(distDir, '.vite'), { recursive: true, force: true });

const manifest = JSON.parse(readFileSync(join(distDir, 'manifest.json'), 'utf8'));
const files = (function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [relative(distDir, path)];
  });
})(distDir);

// ── Manifest ──────────────────────────────────────────────────
if (manifest.manifest_version !== 3)
  fail(`manifest_version must be 3 (got ${manifest.manifest_version}).`);
if (!/^\d+(\.\d+){0,3}$/.test(manifest.version ?? ''))
  fail(`version "${manifest.version}" is not a valid Chrome version.`);
if (!manifest.name || manifest.name.length > 75)
  fail('name is missing or longer than 75 characters.');
if (!manifest.description || manifest.description.length > 132) {
  fail(`description must be 1-132 characters (got ${manifest.description?.length ?? 0}).`);
}
if (manifest.background?.scripts) fail('background.scripts is Manifest V2; use a service worker.');
if (manifest.browser_action || manifest.page_action)
  fail('browser_action/page_action are Manifest V2; use action.');
if (manifest.side_panel && !manifest.permissions?.includes('sidePanel'))
  fail('side_panel needs the sidePanel permission.');
if ((manifest.host_permissions ?? []).includes('<all_urls>')) {
  fail('<all_urls> must stay optional (optional_host_permissions), not install-time.');
}

// ── Referenced files exist; icons have the size they claim ────
const refs = new Set();
if (manifest.background?.service_worker) refs.add(manifest.background.service_worker);
if (manifest.side_panel?.default_path) refs.add(manifest.side_panel.default_path);
const iconSets = [manifest.icons ?? {}, manifest.action?.default_icon ?? {}];
for (const set of iconSets) Object.values(set).forEach((path) => refs.add(path));
for (const script of manifest.content_scripts ?? [])
  [...(script.js ?? []), ...(script.css ?? [])].forEach((path) => refs.add(path));

for (const ref of refs) {
  if (typeof ref !== 'string' || !ref) fail('manifest contains an empty file reference.');
  else if (/^https?:\/\//i.test(ref)) fail(`remote reference in manifest: ${ref}`);
  else if (!existsSync(join(distDir, normalize(ref))))
    fail(`missing file referenced by manifest: ${ref}`);
}

function pngSize(path) {
  const buffer = readFileSync(path);
  if (buffer.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}
for (const set of iconSets) {
  for (const [size, path] of Object.entries(set)) {
    const full = join(distDir, normalize(path));
    if (!existsSync(full)) continue;
    const dims = pngSize(full);
    if (!dims) fail(`icon ${path} is not a PNG.`);
    else if (dims.width !== Number(size) || dims.height !== Number(size)) {
      fail(`icon ${path} is ${dims.width}x${dims.height} but declared as ${size}.`);
    }
  }
}
if (!manifest.icons?.['128']) fail('a 128x128 icon is required for the Chrome Web Store.');

// ── Package contents ─────────────────────────────────────────
for (const file of files) {
  if (file.endsWith('.map')) fail(`source map shipped in package: ${file}`);
  if (/(^|\/)\.(env|git)/.test(file)) fail(`private file in package: ${file}`);
}

// MV3 forbids remotely hosted code; CSP forbids eval in extension pages.
for (const file of files.filter((f) => /\.(js|html|css)$/.test(f))) {
  const text = readFileSync(join(distDir, file), 'utf8');
  if (/<script[^>]+src=["']https?:/i.test(text) || /import\s*\(\s*["']https?:/.test(text))
    fail(`remote code loaded in ${file}`);
  if (/@import\s+url\(["']?https?:|fonts\.googleapis\.com/.test(text))
    fail(`remote stylesheet or font in ${file}`);
  if (/\beval\s*\(|new Function\s*\(/.test(text))
    fail(`eval or new Function in ${file} (blocked by extension CSP)`);
  if (file.endsWith('.html') && /<script(?![^>]*\bsrc=)[^>]*>\s*\S/i.test(text))
    fail(`inline script in ${file} (blocked by extension CSP)`);
}

if (errors.length) {
  console.error(`Build validation failed:\n  - ${errors.join('\n  - ')}`);
  process.exit(1);
}
const bytes = files.reduce((sum, file) => sum + statSync(join(distDir, file)).size, 0);
console.log(
  `Extension build validation passed (${files.length} files, ${(bytes / 1024).toFixed(0)} KB).`
);
