// The demo site's own logic: requests to a wallet, and a list of what came back.
// The swap example has a file of its own, `swap.js`. It asks the wallet through this one.
import { LARGEST_AMOUNT, callOperation, readAddress, value } from './encode.js';
import { setUpSwap } from './swap.js';
import { CODES, createWalletClient } from './wallet-client.js';

// Public values of the Stellar test network.
const RPC = 'https://soroban-testnet.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet';
const TEST_TOKEN = 'CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG'; // JTEST, a token without value
const KEY_CHECKER = 'CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4'; // checks plain keys on the network
// "This site's account": the account whose key is all zeros. Nobody holds it.
const NOBODY = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const LEDGERS_PER_DAY = 17_280;
const ONE_TOKEN = 10_000_000n; // the token counts in ten-millionths

// What this page keeps in the browser. All of it is public, and all of it is this page's own.
const SAVED = 'demo-site/wallet-address'; // where the wallet is
const CONNECTED = 'demo-site/connected'; // the address a wallet shared, and which wallet shared it
const THEME = 'demo-site/theme'; // light or dark, once chosen with the button
// Where the wallet's dev server runs. Only a page that itself runs on this computer may guess it.
const LOCAL_GUESS = 'http://localhost:8081';
const HERE_IS_LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// The wallet this copy of the site was set up with, if any. `config.js` holds it, written when the
// site is built from a setting of its host. A person's own choice on this page comes first.
const SITE_WALLET = (() => {
  const named = globalThis.demoSiteConfig && globalThis.demoSiteConfig.wallet;
  if (typeof named !== 'string') return null;
  try {
    const url = new URL(named);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
})();

const $ = (id) => document.getElementById(id);
const short = (text) => `${text.slice(0, 6)}…${text.slice(-6)}`;
const keep = (name, text) => { try { localStorage.setItem(name, text); } catch { /* for this visit only */ } };
const kept = (name) => { try { return localStorage.getItem(name); } catch { return null; } };
const forget = (name) => { try { localStorage.removeItem(name); } catch { /* nothing was kept */ } };

// --- What the page knows right now. ---
let client = null; // talks to the wallet, once its address is known
let walletOrigin = null; // the wallet's own address, without a path
let connected = null; // the address the wallet shared
let waiting = false; // a wallet window is open and has not answered
let latestLedger = null;

// --- Light or dark. `theme.js` chose one before the page was drawn. ---
const root = document.documentElement;
function showTheme() {
  const label = root.dataset.theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme';
  $('theme').setAttribute('aria-label', label);
  $('theme').title = label;
}
$('theme').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  keep(THEME, root.dataset.theme);
  showTheme();
});
// Until the button is used, the page follows the device.
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (event) => {
  if (kept(THEME)) return;
  root.dataset.theme = event.matches ? 'dark' : 'light';
  showTheme();
});
showTheme();

// --- What happened. ---
function note(text, { good = false, link = null } = {}) {
  $('empty').hidden = true;
  const line = document.createElement('li');
  if (good) line.className = 'good';
  line.textContent = text;
  if (link) {
    const anchor = document.createElement('a');
    anchor.href = link.href;
    anchor.textContent = link.text;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    line.append(' ', anchor);
  }
  $('log').prepend(line);
}
/** A line next to the buttons that were pressed. An empty text takes it away. */
function tell(id, text) {
  $(id).textContent = text;
  $(id).hidden = text === '';
}
function explain(error) {
  if (error && error.code === CODES.refused) return 'The wallet said no. It does not tell a site why.';
  if (error && error.code === CODES.unsupported) return `The wallet does not do this: ${error.message}`;
  if (error && error.code === CODES.invalid) return `The wallet could not take the request: ${error.message}`;
  return error && error.message ? error.message : 'Something went wrong.';
}

// --- Which example is on the page. The address says so after the #, so a link can open either. ---
const VIEWS = ['permissions', 'swap'];
const view = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : VIEWS[0]);
function showView() {
  const now = view();
  for (const part of document.querySelectorAll('[data-view]')) part.hidden = part.dataset.view !== now;
  for (const link of document.querySelectorAll('[data-go]')) {
    if (link.dataset.go === now) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}
window.addEventListener('hashchange', () => {
  showView();
  window.scrollTo(0, 0);
  for (const told of watchers) told();
});

// --- What is on the page: one of two faces of "Connect", and which buttons can be pressed. ---
const watchers = []; // parts of the page that want to hear when something changed
function show() {
  $('not-connected').hidden = connected !== null;
  $('is-connected').hidden = connected === null;
  $('connected').textContent = connected ?? '';
  $('connect').disabled = waiting;
  $('connect').textContent = waiting ? 'Waiting for the wallet…' : 'Connect a wallet';
  $('disconnect').disabled = waiting;
  for (const id of ['small', 'everything', 'key']) $(id).disabled = connected === null || waiting;
  for (const told of watchers) told();
}
const WINDOW_IS_OPEN = 'The wallet is open in a window of its own. Answer there, or close that window.';

// --- Which wallet. A `?wallet=` in this page's address sets it once. ---
function walletAddress() {
  const given = new URL(location.href).searchParams.get('wallet');
  if (given) {
    keep(SAVED, given);
    return given;
  }
  return kept(SAVED) || SITE_WALLET || (HERE_IS_LOCAL ? LOCAL_GUESS : null);
}
function useWallet(address) {
  if (!address) {
    client = null;
    walletOrigin = null;
    $('where').textContent = 'This page does not know where the wallet is yet. Enter its address under "Which wallet" below.';
    return false;
  }
  try {
    client = createWalletClient(address);
    walletOrigin = new URL(address).origin;
    $('wallet').value = address;
    // Said in the open, so that a link which points this page at another wallet does not go unnoticed.
    $('where').textContent = `The wallet this page opens: ${walletOrigin}`;
    return true;
  } catch {
    client = null;
    walletOrigin = null;
    $('saved').textContent = 'That is not an address this page can open. It starts with https://';
    $('where').textContent = 'This page does not know where the wallet is. Enter its address under "Which wallet" below.';
    return false;
  }
}
function askForWallet() {
  tell('connect-note', 'This page does not know where the wallet is. Enter its address under "Which wallet".');
  $('wallet').focus();
}

// --- The connected wallet, kept over a reload. Only the address, which is public, and the wallet
// --- it came from. The wallet keeps nothing about this page and asks the person every time. ---
function remembered() {
  try {
    const saved = JSON.parse(kept(CONNECTED) ?? 'null');
    if (!saved || typeof saved.address !== 'string' || saved.wallet !== walletOrigin) return null;
    readAddress(saved.address); // throws when it is not an address
    return saved.address;
  } catch {
    return null;
  }
}
function disconnect(why) {
  connected = null;
  forget(CONNECTED);
  tell('ask-note', '');
  show();
  note(why);
}

useWallet(walletAddress());
connected = remembered();
if (connected === null) forget(CONNECTED);
showView();
show();

$('save').addEventListener('click', () => {
  if (waiting) {
    $('saved').textContent = WINDOW_IS_OPEN;
    return;
  }
  const address = $('wallet').value.trim();
  if (!useWallet(address)) {
    if (connected !== null) disconnect('This page no longer knows where the wallet is, so it forgot the connected wallet.');
    return;
  }
  keep(SAVED, address);
  $('saved').textContent = 'Saved.';
  // An address shared by one wallet says nothing about another.
  if (connected !== null && remembered() === null) disconnect('The wallet address changed, so this page forgot the connected wallet. Connect again.');
});

// --- The latest ledger, read ahead of time. A press must open the wallet at once, with no
// --- waiting in between, or the browser blocks the window. ---
async function readLedger() {
  try {
    const answer = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestLedger' }),
    });
    const sequence = (await answer.json()).result?.sequence;
    if (Number.isInteger(sequence)) {
      const first = latestLedger === null;
      latestLedger = sequence;
      if (first) for (const told of watchers) told();
    }
  } catch { /* the next try may work */ }
}
void readLedger();
setInterval(readLedger, 60_000);

// --- 1. Connect. ---
$('connect').addEventListener('click', async () => {
  if (waiting) return;
  if (!client) return askForWallet();
  const asked = walletOrigin;
  waiting = true;
  tell('connect-note', WINDOW_IS_OPEN);
  show();
  try {
    const { address } = await client.getAddress(); // opens the wallet, straight from this press
    readAddress(address); // throws when the wallet answered with something else
    connected = address;
    keep(CONNECTED, JSON.stringify({ address, wallet: asked }));
    tell('connect-note', '');
    note(`The wallet shared its address: ${short(address)}.`, { good: true });
  } catch (error) {
    if (error && error.code === CODES.refused) {
      tell('connect-note', 'Not connected. The wallet did not share its address: you refused there, or the window was closed. This page learned nothing. You can connect again at any time.');
      note('Connect: the wallet did not share its address.');
    } else if (error && typeof error.code === 'number') {
      tell('connect-note', `Not connected. ${explain(error)}`);
      note(`Connect: ${explain(error)}`);
    } else {
      tell('connect-note', 'Not connected. The wallet answered with something that is not an address.');
      note('Connect: the wallet answered with something that is not an address.');
    }
  } finally {
    waiting = false;
    show();
    // The button that was pressed may be gone now. Keep the keyboard on something that is there.
    (connected !== null ? $('disconnect') : $('connect')).focus();
  }
});
$('disconnect').addEventListener('click', () => {
  if (waiting) return;
  disconnect('Disconnected. This page forgot the wallet\'s address. Permissions that were already given stay on the network until they run out.');
  tell('connect-note', '');
  $('connect').focus();
});

// --- 2. Ask for something. Answers how it went: 'success', 'pending', 'failed' or 'refused'. ---
async function send(what, operation, noteId = 'ask-note') {
  waiting = true;
  tell(noteId, WINDOW_IS_OPEN);
  show();
  let said = '';
  let went = 'refused';
  try {
    const { requestId } = await client.submitOperations([operation], { networkPassphrase: 'Test SDF Network ; September 2015', address: connected });
    const outcome = await client.getOperationsStatus(requestId);
    went = outcome.status === 'success' || outcome.status === 'pending' ? outcome.status : 'failed';
    if (outcome.status === 'success') {
      said = `${what}: the wallet approved it and it is on the network.`;
      note(said, { good: true, link: { href: `${EXPLORER}/tx/${outcome.txHash}`, text: 'View the transaction' } });
    } else if (outcome.status === 'pending') {
      // A wallet also says this when the network turned the transaction down but the signed
      // approval could still be used. Asking again at once could make the call happen twice.
      said = `${what}: the wallet sent it, and the outcome is not known yet. Wait a few minutes and look at the wallet's activity before asking again.`;
      note(said);
    } else {
      said = `${what}: the wallet sent it and the network turned it down.`;
      note(said);
    }
  } catch (error) {
    said = `${what}: ${explain(error)}`;
    note(said);
    // A wallet says no to a request that names another account, and does not say that this is why.
    if (error && error.code === CODES.refused) said += ' If you use another wallet now, disconnect and connect again.';
  } finally {
    waiting = false;
    tell(noteId, said);
    show();
  }
  return went;
}

function permission(amount) {
  // approve(from, spender, amount, valid until this ledger)
  return callOperation(TEST_TOKEN, 'approve', [
    value.address(connected), value.address(NOBODY), value.i128(amount), value.u32(latestLedger + LEDGERS_PER_DAY),
  ]);
}
const ready = (noteId = 'ask-note') => {
  if (waiting) return false;
  if (connected !== null && client && latestLedger !== null) return true;
  if (!client) { askForWallet(); return false; }
  tell(noteId, latestLedger === null ? 'Still reading the test network. Try again in a moment.' : 'Connect a wallet first.');
  return false;
};

$('small').addEventListener('click', () => { if (ready()) void send('1 JTEST for a day', permission(ONE_TOKEN)); });
$('everything').addEventListener('click', () => { if (ready()) void send('Everything for a day', permission(LARGEST_AMOUNT)); });
$('key').addEventListener('click', () => {
  if (!ready()) return;
  // add_signer(rule 0, key): one more key on the rule that opens the wallet. The key is 32 sevens.
  const key = value.list([value.symbol('External'), value.address(KEY_CHECKER), value.bytes(new Uint8Array(32).fill(7))]);
  void send('A new key for the wallet', callOperation(connected, 'add_signer', [value.u32(0), key]));
});

// --- The swap example. It reads the network itself and asks the wallet through `send`. ---
setUpSwap({
  rpc: RPC,
  testToken: TEST_TOKEN,
  now: () => ({ connected, waiting, latestLedger, onSwap: view() === 'swap' }),
  ready: () => ready('swap-note'),
  ask: (what, operation) => send(what, operation, 'swap-note'),
  watch: (told) => { watchers.push(told); },
  tell,
});
