// Serves the smart-account spike page on this computer only. No dependencies: Node's built-in modules only.
//
//   node spikes/smart-account/serve.mjs          → http://localhost:4176
//   node spikes/smart-account/serve.mjs 4181     → another port
//
// Why a server at all: browsers refuse passkeys on a page opened straight from disk (file://).
// What it does: answers GET / with index.html from this folder. Nothing else is readable through it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const port = Number(process.argv[2] ?? process.env.PORT ?? 4176);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('Port must be a whole number between 1024 and 65535.');
  process.exit(1);
}
const page = fileURLToPath(new URL('./index.html', import.meta.url));
// Only answer when the browser asked for this computer by name or loopback number.
const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
};
const plain = (res, code, text) => res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text);

const server = createServer(async (req, res) => {
  if (!allowedHosts.has(req.headers.host ?? '')) return plain(res, 403, 'Forbidden');
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed');
  const path = (req.url ?? '/').split('?')[0];
  if (path !== '/' && path !== '/index.html') return plain(res, 404, 'Not found');
  try {
    const body = await readFile(page);
    res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
  } catch {
    plain(res, 500, 'Could not read index.html');
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. If the page is already running, open http://localhost:${port}`);
    console.error(`Otherwise pick another port:  node spikes/smart-account/serve.mjs ${port + 1}`);
    process.exit(1);
  }
  throw err;
});

// 127.0.0.1 = this computer only; other devices on the network cannot reach it.
server.listen(port, '127.0.0.1', () => {
  console.log(`Smart-account spike is running. Open this address in a browser on this computer (Edge, Chrome, Firefox or Brave):\n\n  http://localhost:${port}\n`);
  console.log('Use the name "localhost", not 127.0.0.1: passkeys are tied to a name.');
  console.log('Press Ctrl+C to stop.');
});
