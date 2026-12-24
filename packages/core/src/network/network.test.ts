import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT_OPENING_UNITS, LEDGERS_PER_DAY, TESTNET, explorerLink, nativeToken } from './index.ts';
import type { NetworkConfig, TokenInfo } from './index.ts';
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

// ---------------------------------------------------------------------------------------------
// More cases: every address in the settings, the price feeds, the pool, the helpers with a
// network of the test's own making.
// ---------------------------------------------------------------------------------------------

const isContract = (text: string) => { const parsed = parseAddress(text); return parsed.ok && parsed.kind === 'contract' && parsed.text === text; };
const isAccount = (text: string) => { const parsed = parseAddress(text); return parsed.ok && parsed.kind === 'account' && parsed.text === text; };
const sample = (tokens: TokenInfo[], explorerUrl = 'https://explorer.example/net'): NetworkConfig => ({ ...TESTNET, tokens, explorerUrl });

test('network: every contract named anywhere in the settings is a well-formed contract address, in its canonical spelling', () => {
  const named: [string, string][] = [
    ['passkey check', TESTNET.webauthnVerifier],
    ['plain key check', TESTNET.ed25519Verifier],
    ['spending limit', TESTNET.spendingLimitPolicy],
    ...TESTNET.tokens.map((token): [string, string] => [`token ${token.symbol}`, token.contract]),
    ...TESTNET.swapPools.map((pool): [string, string] => [`pool ${pool.name}`, pool.contract]),
  ];
  if (TESTNET.postQuantum) named.push(['post-quantum check', TESTNET.postQuantum.verifier]);
  if (TESTNET.priceFeed) {
    named.push(['price feed', TESTNET.priceFeed.contract]);
    for (const currency of TESTNET.priceFeed.currencies) named.push([`price feed ${currency.code}`, currency.contract]);
  }
  for (const [what, address] of named) assert.equal(isContract(address), true, `${what}: ${address}`);
  // Each stands for one thing: no address is used for two of them.
  assert.equal(new Set(named.map(([, address]) => address)).size, named.length);
});

test('network: a token that is a classic asset names a well-formed issuer account, and says where test amounts come from', () => {
  const assets = TESTNET.tokens.filter((token) => token.issuer !== undefined);
  assert.ok(assets.length >= 1);
  for (const token of assets) {
    assert.equal(isAccount(token.issuer as string), true, token.symbol);
    assert.equal(token.native, false);
    assert.match(token.faucetUrl ?? '', /^https:\/\/[a-z0-9.-]+\/$/, token.symbol);
  }
  assert.equal(new Set(assets.map((token) => token.issuer)).size, assets.length);
  // The network's own token and this project's test token have no issuer and no outside faucet.
  for (const token of TESTNET.tokens.filter((one) => one.issuer === undefined)) assert.equal(token.faucetUrl, undefined, token.symbol);
  assert.equal(nativeToken(TESTNET).issuer, undefined);
});

test('network: no built-in token is marked as added by a person, and each has a symbol and a name', () => {
  for (const token of TESTNET.tokens) {
    assert.equal(token.added, undefined, token.symbol);
    assert.match(token.symbol, /^[A-Z0-9]{1,12}$/);
    assert.ok(token.name.trim().length > 0 && token.name === token.name.trim());
    assert.equal(typeof token.native, 'boolean');
  }
});

test('network: the price feed counts in a named currency, and every price name belongs to one token', () => {
  const feed = TESTNET.priceFeed;
  assert.ok(feed);
  assert.match(feed.unit, /^[A-Z]{3}$/);
  assert.ok(Number.isInteger(feed.decimals) && feed.decimals >= 0 && feed.decimals <= 38);
  assert.ok(feed.source.length > 0);
  const tickers = TESTNET.tokens.map((token) => token.priceTicker).filter((ticker): ticker is string => ticker !== undefined);
  assert.equal(new Set(tickers).size, tickers.length);
  for (const ticker of tickers) assert.match(ticker, /^[A-Z0-9]{1,12}$/);
  assert.equal(nativeToken(TESTNET).priceTicker, 'XLM');
  // This project's test token stands for no real token, so it has no price.
  for (const token of TESTNET.tokens.filter((one) => !one.native && one.issuer === undefined)) assert.equal(token.priceTicker, undefined, token.symbol);
});

test('network: other currencies are each listed once, none is the feed\'s own, and each has a feed of its own', () => {
  const feed = TESTNET.priceFeed;
  assert.ok(feed);
  const codes = feed.currencies.map((currency) => currency.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const currency of feed.currencies) {
    assert.match(currency.code, /^[A-Z]{3}$/);
    assert.notEqual(currency.code, feed.unit);
    assert.notEqual(currency.contract, feed.contract);
    assert.ok(currency.ticker.length > 0 && currency.source.length > 0);
    assert.ok(Number.isInteger(currency.decimals) && currency.decimals >= 0 && currency.decimals <= 38);
  }
});

test('network: a pool trades two different listed tokens and says that it is a test pool', () => {
  const listed = TESTNET.tokens.map((token) => token.contract);
  for (const pool of TESTNET.swapPools) {
    assert.equal(pool.tokens.length, 2);
    assert.notEqual(pool.tokens[0], pool.tokens[1]);
    for (const token of pool.tokens) assert.ok(listed.includes(token), `${pool.name}: ${token}`);
    assert.equal(listed.includes(pool.contract), false);
    assert.match(pool.name, /test/i);
    assert.ok(pool.source.length > 0);
  }
  assert.equal(new Set(TESTNET.swapPools.map((pool) => pool.contract)).size, TESTNET.swapPools.length);
});

test('network: the post-quantum settings have the sizes of the parameter set they name', () => {
  const pq = TESTNET.postQuantum;
  assert.ok(pq);
  assert.equal(pq.algorithm, 'ML-DSA-65');
  // FIPS 204, table of sizes: public key 1952 bytes, signature 3309 bytes.
  assert.equal(pq.publicKeyBytes, 1952);
  assert.equal(pq.signatureBytes, 3309);
  assert.ok(pq.context.length > 0 && pq.context.length <= 255);
  assert.match(pq.context, /^[\x21-\x7e]+$/);
  assert.ok(pq.source.length > 0);
});

test('network: token lists are fetched over https from the test network, and nothing in the settings points at the public network', () => {
  assert.ok(TESTNET.tokenLists.length >= 1);
  for (const list of TESTNET.tokenLists) {
    assert.match(list.url, /^https:\/\//);
    assert.match(list.url, /testnet/i);
    assert.ok(list.provider.length > 0);
  }
  const everything = JSON.stringify(TESTNET);
  assert.doesNotMatch(everything, /Public Global Stellar Network/);
  assert.doesNotMatch(everything, /mainnet|pubnet|\/explorer\/public/i);
  assert.doesNotMatch(everything, /http:\/\//);
  assert.equal(TESTNET.label, 'Testnet');
});

test('network: the two figures other modules count with', () => {
  assert.equal(LEDGERS_PER_DAY, (24 * 60 * 60) / 5);
  // Two base reserves of half an XLM, in XLM's smallest unit.
  assert.equal(ACCOUNT_OPENING_UNITS, 2n * 5n * 10n ** BigInt(nativeToken(TESTNET).decimals - 1));
});

test('network: the native token is found wherever it stands in the list, and a list without one is an error', () => {
  const xlm = nativeToken(TESTNET);
  const other = TESTNET.tokens.find((token) => !token.native) as TokenInfo;
  assert.equal(nativeToken(sample([other, xlm])), xlm);
  assert.equal(nativeToken(sample([xlm])), xlm);
  assert.throws(() => nativeToken(sample([other])), /no native token/);
  assert.throws(() => nativeToken(sample([])), Error);
  // Of two that claim to be native, the first is taken.
  const second = { ...other, native: true };
  assert.equal(nativeToken(sample([xlm, second])), xlm);
  assert.equal(nativeToken(sample([second, xlm])), second);
});

test('network: explorer links use the given network, and an id can never add a path, a query or a second address', () => {
  const network = sample(TESTNET.tokens);
  assert.equal(explorerLink(network, 'tx', 'ab12'), 'https://explorer.example/net/tx/ab12');
  for (const target of ['tx', 'account', 'contract'] as const) {
    for (const id of ['../../x', 'a b', 'x#y', 'x?y=1&z=2', 'https://other.example/', '%2F', '']) {
      const link = explorerLink(TESTNET, target, id);
      const start = `${TESTNET.explorerUrl}/${target}/`;
      assert.ok(link.startsWith(start), link);
      assert.doesNotMatch(link.slice(start.length), /[/?# ]/, link);
      assert.equal(decodeURIComponent(link.slice(start.length)), id);
    }
  }
  // An address goes through unchanged: it has no character that needs care.
  const xlm = nativeToken(TESTNET);
  assert.ok(explorerLink(TESTNET, 'contract', xlm.contract).endsWith(`/contract/${xlm.contract}`));
  assert.equal(TESTNET.explorerUrl.endsWith('/'), false);
});
