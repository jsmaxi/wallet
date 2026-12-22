// The demo site's own logic: three requests to a wallet, and a list of what came back.
import { LARGEST_AMOUNT, callOperation, readAddress, value } from './encode.js';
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

const SAVED = 'demo-site/wallet-address';
const FIRST_GUESS = 'http://localhost:8081';

const $ = (id) => document.getElementById(id);
const short = (text) => `${text.slice(0, 6)}…${text.slice(-6)}`;

// --- Which wallet. A `?wallet=` in this page's address sets it once. ---
function walletAddress() {
  const given = new URL(location.href).searchParams.get('wallet');
  if (given) {
    try { localStorage.setItem(SAVED, given); } catch { /* used for this visit only */ }
    return given;
  }
  try { return localStorage.getItem(SAVED) || FIRST_GUESS; } catch { return FIRST_GUESS; }
}
let client = null;
function useWallet(address) {
  try {
    client = createWalletClient(address);
    $('wallet').value = address;
    return true;
  } catch (error) {
    client = null;
    $('saved').textContent = error.message;
    return false;
  }
}
useWallet(walletAddress());
$('save').addEventListener('click', () => {
  const address = $('wallet').value.trim();
  if (!useWallet(address)) return;
  try { localStorage.setItem(SAVED, address); } catch { /* used for this visit only */ }
  $('saved').textContent = 'Saved.';
});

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
function explain(error) {
  if (error && error.code === CODES.refused) return 'The wallet said no. It does not tell a site why.';
  if (error && error.code === CODES.unsupported) return `The wallet does not do this: ${error.message}`;
  if (error && error.code === CODES.invalid) return `The wallet could not take the request: ${error.message}`;
  return error && error.message ? error.message : 'Something went wrong.';
}

// --- The latest ledger, read ahead of time. A press must open the wallet at once, with no
// --- waiting in between, or the browser blocks the window. ---
let latestLedger = null;
async function readLedger() {
  try {
    const answer = await fetch(RPC, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestLedger' }),
    });
    const sequence = (await answer.json()).result?.sequence;
    if (Number.isInteger(sequence)) latestLedger = sequence;
  } catch { /* the next try may work */ }
}
void readLedger();
setInterval(readLedger, 60_000);

// --- 1. Connect. ---
let connected = null;
$('connect').addEventListener('click', async () => {
  if (!client) return note('Set the wallet address first, at the bottom of this page.');
  try {
    const { address } = await client.getAddress();
    readAddress(address); // throws when the wallet answered with something else
    connected = address;
    $('connected').hidden = false;
    $('connected').textContent = `Connected: ${address}`;
    for (const id of ['small', 'everything', 'key']) $(id).disabled = false;
    note(`The wallet shared its address: ${short(address)}.`, { good: true });
  } catch (error) {
    note(`Connect: ${explain(error)}`);
  }
});

// --- 2. Ask for something. ---
async function send(what, operation) {
  try {
    const { requestId } = await client.submitOperations([operation], { networkPassphrase: 'Test SDF Network ; September 2015', address: connected });
    const outcome = await client.getOperationsStatus(requestId);
    if (outcome.status === 'success') {
      note(`${what}: the wallet approved it and it is on the network.`, { good: true, link: { href: `${EXPLORER}/tx/${outcome.txHash}`, text: 'View the transaction' } });
    } else if (outcome.status === 'pending') {
      note(`${what}: the wallet sent it, and the network has not confirmed it yet.`);
    } else {
      note(`${what}: the wallet sent it and the network turned it down.`);
    }
  } catch (error) {
    note(`${what}: ${explain(error)}`);
  }
}

function permission(amount) {
  // approve(from, spender, amount, valid until this ledger)
  return callOperation(TEST_TOKEN, 'approve', [
    value.address(connected), value.address(NOBODY), value.i128(amount), value.u32(latestLedger + LEDGERS_PER_DAY),
  ]);
}
const ready = () => {
  if (connected && client && latestLedger !== null) return true;
  note(latestLedger === null ? 'Still reading the test network. Try again in a moment.' : 'Connect a wallet first.');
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
