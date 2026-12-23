// Serves the demo site on this computer. No dependencies: Node's built-in modules only.
//
//   node demo/dapp/serve.mjs          → http://localhost:4180
//   node demo/dapp/serve.mjs 4190     → another port
//
// It answers GET for the seven files of the page, by name, and for `config.js`, which it makes up
// from the setting WALLET_URL (see make-config.mjs). Nothing else is readable through it.
// The page holds no secret and signs nothing: everything that matters happens in the wallet.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { configText } from './make-config.mjs';

const port = Number(process.argv[2] ?? process.env.PORT ?? 4180);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  console.error('Port must be a whole number between 1024 and 65535.');
  process.exit(1);
}

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/page.css': ['page.css', 'text/css; charset=utf-8'],
  '/page.js': ['page.js', 'text/javascript; charset=utf-8'],
  '/theme.js': ['theme.js', 'text/javascript; charset=utf-8'],
  '/encode.js': ['encode.js', 'text/javascript; charset=utf-8'],
  '/swap.js': ['swap.js', 'text/javascript; charset=utf-8'],
  '/wallet-client.js': ['wallet-client.js', 'text/javascript; charset=utf-8'],
};
// The one file that differs from host to host. Here it comes from this run's own setting.
let config;
try {
  config = configText(process.env.WALLET_URL);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const plain = (res, code, text) => res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text);

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed');
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/config.js') {
    return res.writeHead(200, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }).end(req.method === 'HEAD' ? undefined : config);
  }
  const entry = FILES[path];
  if (!entry) return plain(res, 404, 'Not found');
  try {
    const body = await readFile(fileURLToPath(new URL(`./${entry[0]}`, import.meta.url)));
    res.writeHead(200, {
      'Content-Type': entry[1],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
    }).end(req.method === 'HEAD' ? undefined : body);
  } catch {
    plain(res, 500, `Could not read ${entry[0]}`);
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Pick another:  node demo/dapp/serve.mjs ${port + 1}`);
    process.exit(1);
  }
  throw err;
});

// 127.0.0.1 = this computer only. A cloud development environment forwards the port from there.
server.listen(port, '127.0.0.1', () => {
  console.log(`The demo site is running:\n\n  http://localhost:${port}\n`);
  console.log('Tell it where the wallet is by adding  ?wallet=<the wallet\'s address>  once.');
  console.log('Press Ctrl+C to stop.');
});
