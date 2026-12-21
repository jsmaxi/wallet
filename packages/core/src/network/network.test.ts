import test from 'node:test';
import assert from 'node:assert/strict';
import { TESTNET, explorerLink, nativeToken } from './index.ts';
import { parseAddress } from '../address/index.ts';

test('this build knows the test network only', () => {
  assert.equal(TESTNET.id, 'testnet');
  assert.equal(TESTNET.passphrase, 'Test SDF Network ; September 2015');
  for (const url of [TESTNET.rpcUrl, TESTNET.horizonUrl, TESTNET.friendbotUrl, TESTNET.explorerUrl, TESTNET.walletIndexUrl]) {
    assert.match(url, /^https:\/\//);
  }
  // The faucet exists on test networks only, so its address carries no "test" marker.
  for (const url of [TESTNET.rpcUrl, TESTNET.horizonUrl, TESTNET.explorerUrl, TESTNET.walletIndexUrl]) {
    assert.match(url, /test/i, `${url} should be a testnet address`);
  }
});

test('configured contract addresses are well-formed', () => {
  for (const contract of [TESTNET.webauthnVerifier, TESTNET.ed25519Verifier, TESTNET.spendingLimitPolicy]) {
    assert.deepEqual(parseAddress(contract), { ok: true, kind: 'contract', text: contract });
  }
  assert.equal(new Set([TESTNET.webauthnVerifier, TESTNET.ed25519Verifier, TESTNET.spendingLimitPolicy]).size, 3);
  for (const token of TESTNET.tokens) {
    assert.deepEqual(parseAddress(token.contract), { ok: true, kind: 'contract', text: token.contract });
    assert.ok(Number.isInteger(token.decimals) && token.decimals >= 0);
  }
  assert.match(TESTNET.accountWasmHash, /^[0-9a-f]{64}$/);
});

test('exactly one native token, and it is XLM with 7 decimals', () => {
  assert.equal(TESTNET.tokens.filter((t) => t.native).length, 1);
  const xlm = nativeToken(TESTNET);
  assert.equal(xlm.symbol, 'XLM');
  assert.equal(xlm.decimals, 7);
});

test('every token is listed once, and any token besides XLM says that it is a test token', () => {
  const contracts = TESTNET.tokens.map((t) => t.contract);
  const symbols = TESTNET.tokens.map((t) => t.symbol);
  assert.equal(new Set(contracts).size, contracts.length);
  assert.equal(new Set(symbols).size, symbols.length);
  for (const token of TESTNET.tokens.filter((t) => !t.native)) {
    assert.match(`${token.name} ${token.symbol}`, /test/i, `${token.symbol} must be recognisable as a test token`);
    assert.equal(token.decimals, 7);
  }
});

test('explorer links', () => {
  assert.equal(explorerLink(TESTNET, 'tx', 'abc123'), 'https://stellar.expert/explorer/testnet/tx/abc123');
  assert.equal(explorerLink(TESTNET, 'contract', TESTNET.webauthnVerifier), `https://stellar.expert/explorer/testnet/contract/${TESTNET.webauthnVerifier}`);
  assert.equal(explorerLink(TESTNET, 'account', 'a/b?c'), 'https://stellar.expert/explorer/testnet/account/a%2Fb%3Fc');
});
