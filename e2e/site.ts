// A tiny test site on *.crumble.test (mapped to 127.0.0.1 by the browser)
// that sets realistic cookies and web storage.
import { createServer, type Server } from 'node:http';

const b64url = (text: string) => Buffer.from(text).toString('base64url');
export const JWT = `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(
  JSON.stringify({ sub: 'user-42', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 })
)}.c2ln`;
export const PREFS = encodeURIComponent(JSON.stringify({ theme: 'dark', dense: true }));

const page = `<!doctype html><title>Test site</title>
<script>
  localStorage.setItem('cart', JSON.stringify({ items: [{ sku: 'A1', qty: 2 }] }));
  localStorage.setItem('flag', 'on');
  sessionStorage.setItem('visit', '1');
</script><h1>Test site</h1>`;

export function startSite(): Promise<{ server: Server; port: number }> {
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.setHeader('Set-Cookie', [
        `session=${JWT}; Path=/; HttpOnly; SameSite=Lax`,
        `prefs=${PREFS}; Domain=crumble.test; Path=/; Max-Age=86400; SameSite=Lax`,
        'plain=hello; Path=/'
      ]);
    }
    res.setHeader('Content-Type', 'text/html');
    // A page that keeps nothing: for empty states.
    if (req.url === '/empty') return res.end('<!doctype html><title>Empty</title><h1>Empty</h1>');
    res.end(page);
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0 });
    })
  );
}
