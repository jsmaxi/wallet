// Writes `config.js`, the one file of the page that differs from one host to another.
// No dependencies: Node's built-in modules only.
//
//   WALLET_URL=https://wallet.example node demo/dapp/make-config.mjs
//
// A host runs this as its build step, with WALLET_URL among its settings. The page then opens
// that wallet without being told. Without the setting the file says "no wallet named", and the
// page behaves as before: it asks for the address, or guesses the dev server on this computer.
//
// `config.js` is not kept in the repository, so no host's address ends up there.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

/** The wallet's own address without a path, or null when none is set. Throws on a value that is no such address. */
export function walletFromSetting(setting) {
  const text = typeof setting === 'string' ? setting.trim() : '';
  if (text === '') return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('WALLET_URL is not an address. It should look like https://wallet.example');
  }
  const local = LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('WALLET_URL must start with https:// (http:// only for a wallet on this computer).');
  }
  if (url.username !== '' || url.password !== '') throw new Error('WALLET_URL must not carry a user name or a password.');
  return url.origin;
}

/** The text of `config.js` for one setting. */
export function configText(setting) {
  const config = { wallet: walletFromSetting(setting) };
  return `// Written by make-config.mjs. Do not edit: it is written again at every build.\nglobalThis.demoSiteConfig = ${JSON.stringify(config)};\n`;
}

// Run as a program: write the file next to this one.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const text = configText(process.env.WALLET_URL);
    await writeFile(fileURLToPath(new URL('./config.js', import.meta.url)), text);
    const wallet = walletFromSetting(process.env.WALLET_URL);
    console.log(wallet ? `config.js written. The page opens the wallet at ${wallet}` : 'config.js written. No wallet is named: WALLET_URL is not set.');
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
