// Tests for how the demo site talks to the wallet. Node's built-in modules only.
// The browser's window is replaced by a stand-in that records what the site does with it.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { CODES, createWalletClient } from '../dapp/wallet-client.js';

const WALLET = 'https://wallet.example';
const CHANNEL = 'jayx-wallet/1';

/** A stand-in for the browser window of the site, and for the wallet windows it opens. */
function browser({ blocked = false } = {}) {
  const listeners = new Set();
  const opened = [];
  const window = {
    open(url, target, features) {
      if (blocked) return null;
      const popup = { url, target, features, closed: false, posted: [], postMessage(data, origin) { this.posted.push({ data, origin }); } };
      opened.push(popup);
      return popup;
    },
    addEventListener(type, listener) { if (type === 'message') listeners.add(listener); },
    removeEventListener(type, listener) { if (type === 'message') listeners.delete(listener); },
  };
  globalThis.window = window;
  return {
    opened,
    listening: () => listeners.size,
    /** A message arrives at the site. */
    deliver(source, data, origin = WALLET) { for (const listener of [...listeners]) listener({ source, origin, data }); },
  };
}
const ready = { channel: CHANNEL, type: 'ready' };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => { delete globalThis.window; });

test('client: the wallet address must be an http or https address', () => {
  browser();
  for (const refused of ['javascript:alert(1)', 'ftp://wallet.example', 'data:text/html,x', 'file:///wallet.html']) {
    assert.throws(() => createWalletClient(refused), /must start with https/, refused);
  }
  for (const notAnAddress of ['', 'wallet.example', 'nonsense']) assert.throws(() => createWalletClient(notAnAddress));
  assert.doesNotThrow(() => createWalletClient(WALLET));
  assert.doesNotThrow(() => createWalletClient('http://localhost:8081'));
});

test('client: a request opens the wallet\'s own address with the mark that says a site is asking', async () => {
  const page = browser();
  const client = createWalletClient('https://wallet.example/app/?x=1#something');
  const asked = client.getNetwork();
  assert.equal(page.opened.length, 1);
  assert.equal(page.opened[0].url, 'https://wallet.example/app/?x=1#ask');
  assert.equal(page.opened[0].target, '_blank');
  assert.match(page.opened[0].features, /popup/);
  // Nothing is sent before the wallet says that it is ready.
  assert.deepEqual(page.opened[0].posted, []);
  page.opened[0].closed = true;
  await assert.rejects(asked);
});

test('client: the request goes out once the wallet is ready, to the wallet\'s own address only', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).getAddress();
  const popup = page.opened[0];
  page.deliver(popup, ready);
  assert.equal(popup.posted.length, 1);
  const { data, origin } = popup.posted[0];
  assert.equal(origin, WALLET, 'never sent to "*"');
  assert.equal(data.channel, CHANNEL);
  assert.equal(data.type, 'request');
  assert.equal(data.method, 'getAddress');
  assert.deepEqual(data.params, {});
  assert.equal(typeof data.id, 'string');
  // The wallet says "ready" again and again until it hears something. The request goes out once.
  page.deliver(popup, ready);
  page.deliver(popup, ready);
  assert.equal(popup.posted.length, 1);
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: data.id, result: { address: 'C-address' } });
  assert.deepEqual(await asked, { address: 'C-address' });
});

test('client: after the answer the site stops listening and stops watching the window', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).getNetwork();
  const popup = page.opened[0];
  assert.equal(page.listening(), 1);
  page.deliver(popup, ready);
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: popup.posted[0].data.id, result: { network: 'TESTNET' } });
  assert.deepEqual(await asked, { network: 'TESTNET' });
  assert.equal(page.listening(), 0);
  // A window that closes afterwards changes nothing: the answer stands.
  popup.closed = true;
  await wait(600);
});

test('client: a message from any other window, or from the wallet window at another address, is ignored', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).getAddress();
  const popup = page.opened[0];
  const stranger = { posted: [], postMessage(data, origin) { this.posted.push({ data, origin }); } };

  page.deliver(stranger, ready);
  page.deliver(popup, ready, 'https://elsewhere.example');
  page.deliver(popup, ready, 'http://wallet.example');
  page.deliver(popup, ready, 'https://wallet.example.evil.example');
  page.deliver(popup, { channel: 'another-channel', type: 'ready' });
  page.deliver(popup, { type: 'ready' });
  page.deliver(popup, null);
  page.deliver(popup, 'ready');
  assert.deepEqual(popup.posted, [], 'no request went out');
  assert.deepEqual(stranger.posted, []);

  page.deliver(popup, ready);
  const id = popup.posted[0].data.id;
  let settled = false;
  asked.then(() => { settled = true; }, () => { settled = true; });
  // Answers that are not the wallet's answer to this request.
  page.deliver(stranger, { channel: CHANNEL, type: 'answer', id, result: { address: 'forged' } });
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id, result: { address: 'forged' } }, 'https://elsewhere.example');
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: 'another-id', result: { address: 'forged' } });
  page.deliver(popup, { channel: 'another-channel', type: 'answer', id, result: { address: 'forged' } });
  await tick();
  assert.equal(settled, false);

  page.deliver(popup, { channel: CHANNEL, type: 'answer', id, result: { address: 'real' } });
  assert.deepEqual(await asked, { address: 'real' });
});

test('client: an error answer is an error with the wallet\'s code and words', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).getAddress();
  const popup = page.opened[0];
  page.deliver(popup, ready);
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: popup.posted[0].data.id, error: { code: CODES.refused, message: 'The person said no.' } });
  await assert.rejects(asked, (error) => {
    assert.ok(error instanceof Error);
    assert.equal(error.code, -4);
    assert.equal(error.message, 'The person said no.');
    return true;
  });
  assert.equal(page.listening(), 0);
});

test('client: a code or message of another kind is turned into a number and text', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).getAddress();
  const popup = page.opened[0];
  page.deliver(popup, ready);
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: popup.posted[0].data.id, error: { code: '-3', message: { toString: () => 'odd' } } });
  await assert.rejects(asked, (error) => error.code === -3 && error.message === 'odd');
});

test('client: a window that the browser did not open is an error at once', async () => {
  const page = browser({ blocked: true });
  await assert.rejects(createWalletClient(WALLET).getAddress(), (error) => {
    assert.equal(error.code, CODES.internal);
    assert.match(error.message, /pop-up/);
    return true;
  });
  assert.equal(page.listening(), 0, 'nothing is left listening');
});

test('client: a window closed without an answer counts as a refusal', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).getAddress();
  const popup = page.opened[0];
  page.deliver(popup, ready);
  popup.closed = true;
  await assert.rejects(asked, (error) => {
    assert.equal(error.code, CODES.refused);
    assert.match(error.message, /closed without an answer/);
    return true;
  });
  assert.equal(page.listening(), 0);
});

test('client: each request opens its own window and has its own id', async () => {
  const page = browser();
  const client = createWalletClient(WALLET);
  const first = client.getAddress();
  const second = client.getNetwork();
  assert.equal(page.opened.length, 2);
  const [one, two] = page.opened;
  page.deliver(one, ready);
  page.deliver(two, ready);
  const idOne = one.posted[0].data.id;
  const idTwo = two.posted[0].data.id;
  assert.notEqual(idOne, idTwo);
  // The first window answering with the second request's id settles neither.
  let settled = 0;
  first.then(() => { settled += 1; }, () => { settled += 1; });
  second.then(() => { settled += 1; }, () => { settled += 1; });
  page.deliver(one, { channel: CHANNEL, type: 'answer', id: idTwo, result: 'wrong window' });
  await tick();
  assert.equal(settled, 0);
  page.deliver(two, { channel: CHANNEL, type: 'answer', id: idTwo, result: { network: 'TESTNET' } });
  page.deliver(one, { channel: CHANNEL, type: 'answer', id: idOne, result: { address: 'C-address' } });
  assert.deepEqual(await first, { address: 'C-address' });
  assert.deepEqual(await second, { network: 'TESTNET' });
});

test('client: operations are handed over as given, and what became of them is kept by the request id', async () => {
  const page = browser();
  const client = createWalletClient(WALLET);
  const asked = client.submitOperations(['AAAA'], { address: 'C-address' });
  const popup = page.opened[0];
  page.deliver(popup, ready);
  const { data } = popup.posted[0];
  assert.equal(data.method, 'submitOperations');
  assert.deepEqual(data.params, { operations: ['AAAA'], opts: { address: 'C-address' } });
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: data.id, result: { requestId: 'r-1', status: 'success', txHash: 'ab'.repeat(32) } });
  assert.deepEqual(await asked, { requestId: 'r-1' });
  assert.deepEqual(await client.getOperationsStatus('r-1'), { status: 'success', txHash: 'ab'.repeat(32) });
  // Asking for the status opens no window.
  assert.equal(page.opened.length, 1);
});

test('client: options are an empty object when none are given', async () => {
  const page = browser();
  const asked = createWalletClient(WALLET).submitOperations(['AAAA']);
  const popup = page.opened[0];
  page.deliver(popup, ready);
  assert.deepEqual(popup.posted[0].data.params, { operations: ['AAAA'], opts: {} });
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: popup.posted[0].data.id, result: { requestId: 'r-2', status: 'pending' } });
  assert.deepEqual(await asked, { requestId: 'r-2' });
});

test('client: a request id this page never got is unknown, also to another client on the same page', async () => {
  const page = browser();
  const client = createWalletClient(WALLET);
  await assert.rejects(client.getOperationsStatus('never-sent'), (error) => error.code === CODES.unknownRequest);
  await assert.rejects(client.getOperationsStatus(undefined), (error) => error.code === CODES.unknownRequest);

  const asked = client.submitOperations(['AAAA']);
  const popup = page.opened[0];
  page.deliver(popup, ready);
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id: popup.posted[0].data.id, result: { requestId: 'r-3', status: 'pending' } });
  await asked;
  assert.deepEqual(await client.getOperationsStatus('r-3'), { status: 'pending', txHash: undefined });
  await assert.rejects(createWalletClient(WALLET).getOperationsStatus('r-3'), (error) => error.code === CODES.unknownRequest);
});

test('client: a refused request leaves nothing to ask the status of', async () => {
  const page = browser();
  const client = createWalletClient(WALLET);
  const asked = client.submitOperations(['AAAA']);
  const popup = page.opened[0];
  page.deliver(popup, ready);
  const id = popup.posted[0].data.id;
  page.deliver(popup, { channel: CHANNEL, type: 'answer', id, error: { code: CODES.refused, message: 'No.' } });
  await assert.rejects(asked, (error) => error.code === CODES.refused);
  await assert.rejects(client.getOperationsStatus(id), (error) => error.code === CODES.unknownRequest);
});

test('client: the answer codes are the ones the interface names', () => {
  assert.deepEqual(CODES, { internal: -1, service: -2, invalid: -3, refused: -4, unsupported: -5, unknownRequest: -6 });
});
