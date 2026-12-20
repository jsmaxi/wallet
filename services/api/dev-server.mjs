// Runs the sponsor on this machine, for development. Node built-ins only around the service itself.
//
//   pnpm --filter @jayx/api dev
//
// Without SPONSOR_SECRET it makes a throwaway test-network account, lets the public faucet
// fund it and uses that. The key lives in memory only and is gone when the server stops.
import { createServer } from 'node:http';
import { Keypair } from '@stellar/stellar-sdk';
import { configFromSettings } from './src/settings.ts';
import { createSponsor } from './src/sponsor.ts';

const port = Number(process.env.PORT ?? 8787);
const settings = { ...process.env };

// In a cloud development environment the app is served from a forwarded address. Work it out
// from the environment, so that no address has to be written down anywhere.
const forwarded = (appPort) => process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
  ? `https://${process.env.CODESPACE_NAME}-${appPort}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
  : null;
if (!settings.ALLOWED_ORIGINS) {
  settings.ALLOWED_ORIGINS = ['http://localhost:8081', 'http://localhost:8082', forwarded(8081), forwarded(8082)]
    .filter(Boolean).join(',');
}

if (!settings.SPONSOR_SECRET) {
  const throwaway = Keypair.random();
  console.log(`No SPONSOR_SECRET set. Funding a throwaway test account: ${throwaway.publicKey()}`);
  const funded = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(throwaway.publicKey())}`);
  if (!funded.ok) throw new Error(`The test faucet answered ${funded.status}. Try again in a moment.`);
  settings.SPONSOR_SECRET = throwaway.secret();
}

// The caller's address is taken from the connection and passed on in a header of our own.
// A header of that name sent by the caller is dropped first.
const PEER = 'x-dev-peer';
const handle = createSponsor(configFromSettings(settings, {
  clientOf: (request) => request.headers.get(PEER) ?? 'unknown',
  log: (line) => console.log(`${new Date().toISOString()} ${line}`),
}));

createServer(async (incoming, outgoing) => {
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of incoming) {
      size += chunk.length;
      if (size > 64_000) { outgoing.writeHead(413).end(); return; }
      chunks.push(chunk);
    }
    const hasBody = incoming.method !== 'GET' && incoming.method !== 'HEAD';
    const request = new Request(`http://${incoming.headers.host ?? 'localhost'}${incoming.url}`, {
      method: incoming.method,
      headers: [
        ...Object.entries(incoming.headers).flatMap(([name, value]) => value === undefined || name === PEER ? [] : [[name, String(value)]]),
        [PEER, incoming.socket.remoteAddress ?? 'unknown'],
      ],
      body: hasBody ? Buffer.concat(chunks) : undefined,
    });
    const response = await handle(request);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    if (!outgoing.headersSent) outgoing.writeHead(500);
    outgoing.end();
  }
}).listen(port, () => {
  console.log(`Sponsor listening on port ${port} (test network).`);
  console.log(`Allowed origins: ${settings.ALLOWED_ORIGINS || '(none)'}`);
});
