import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTransfer, worstLevel } from './index.ts';
import type { RiskInput } from './index.ts';
import { decodeSimulation } from '../decode/index.ts';
import { ACCOUNT, OTHER_ACCOUNT, SOME_CONTRACT, WALLET, XLM, recordedTransfer, transferCall } from '../testing/fixtures.ts';

const UNITS = 125_000_000n; // 12.5 XLM

function input(change: Partial<RiskInput> = {}): RiskInput {
  return {
    wallet: WALLET,
    intent: { token: XLM, to: ACCOUNT, units: UNITS },
    summary: decodeSimulation(recordedTransfer(ACCOUNT, UNITS), { wallet: WALLET, tokens: [XLM] }),
    balance: 20_000_000_000n,
    recipient: 'account',
    paidBefore: true,
    ...change,
  };
}
const codes = (change?: Partial<RiskInput>) => assessTransfer(input(change)).map((risk) => `${risk.level}:${risk.code}`);

test('an ordinary payment to a known address raises nothing', () => {
  assert.deepEqual(codes(), []);
  assert.equal(worstLevel([]), null);
});

test('a first payment to an address is a note, not a warning', () => {
  assert.deepEqual(codes({ paidBefore: false }), ['info:first-time']);
  assert.equal(worstLevel(assessTransfer(input({ paidBefore: false }))), 'info');
});

test('a preview that differs from what was asked blocks', () => {
  assert.ok(codes({ intent: { token: XLM, to: ACCOUNT, units: UNITS + 1n } }).includes('block:does-not-match'));
  assert.ok(codes({ intent: { token: XLM, to: OTHER_ACCOUNT, units: UNITS } }).includes('block:does-not-match'));
  assert.ok(codes({ intent: { token: { ...XLM, contract: WALLET }, to: ACCOUNT, units: UNITS } }).includes('block:does-not-match'));
});

test('anything unverified in the preview blocks', () => {
  const simulation = recordedTransfer(ACCOUNT, UNITS);
  simulation.moves?.push({ token: XLM.contract, from: WALLET, to: OTHER_ACCOUNT, units: 1n });
  const summary = decodeSimulation(simulation, { wallet: WALLET, tokens: [XLM] });
  const risks = assessTransfer(input({ summary }));
  assert.equal(risks[0]?.code, 'unverified');
  assert.equal(risks[0]?.level, 'block');
  assert.match(risks[0]?.detail ?? '', /also moves/);
});

test('an unknown call blocks on both counts', () => {
  const summary = decodeSimulation({ ...recordedTransfer(), call: null }, { wallet: WALLET, tokens: [XLM] });
  assert.deepEqual(codes({ summary }).slice(0, 2), ['block:does-not-match', 'block:unverified']);
});

test('balance rules: too much blocks, all of it and most of it are cautions', () => {
  assert.deepEqual(codes({ balance: UNITS - 1n }), ['block:not-enough']);
  assert.deepEqual(codes({ balance: UNITS }), ['caution:whole-balance']);
  assert.deepEqual(codes({ balance: (UNITS * 10n) / 9n }), ['caution:most-of-balance']); // exactly 90 percent
  assert.deepEqual(codes({ balance: (UNITS * 10n) / 9n + 10n }), []); // just under 90 percent
});

test('the recipient kinds map to the right level', () => {
  assert.deepEqual(codes({ recipient: 'wallet' }), []);
  assert.deepEqual(codes({ recipient: 'token' }), ['block:recipient-is-token']);
  assert.deepEqual(codes({ recipient: 'contract' }), ['caution:recipient-unknown-contract']);
  assert.deepEqual(codes({ recipient: 'missing-contract' }), ['caution:recipient-nothing-there']);
  assert.deepEqual(codes({ recipient: 'missing-account' }), ['caution:recipient-new-account']);
  assert.deepEqual(codes({ recipient: 'memo-account' }), ['block:recipient-needs-memo']);
  assert.deepEqual(codes({ recipient: 'unknown' }), ['caution:recipient-not-checked']);
});

test('a missing account: XLM opens it, any other token does not, and the text says which', () => {
  const xlm = assessTransfer(input({ recipient: 'missing-account' }))[0];
  assert.match(xlm?.title ?? '', /will open it/);

  const TOKEN = { contract: SOME_CONTRACT, symbol: 'JTEST', name: 'Test Token', decimals: 7, native: false };
  const simulation = recordedTransfer(ACCOUNT, UNITS);
  simulation.call = transferCall(WALLET, ACCOUNT, UNITS, TOKEN.contract);
  simulation.auth = [{ signer: WALLET, root: transferCall(WALLET, ACCOUNT, UNITS, TOKEN.contract) }];
  simulation.moves = [{ token: TOKEN.contract, from: WALLET, to: ACCOUNT, units: UNITS }];
  const risks = assessTransfer(input({
    intent: { token: TOKEN, to: ACCOUNT, units: UNITS },
    summary: decodeSimulation(simulation, { wallet: WALLET, tokens: [TOKEN] }),
    recipient: 'missing-account',
  }));
  assert.deepEqual(risks.map((risk) => `${risk.level}:${risk.code}`), ['caution:recipient-new-account']);
  assert.match(risks[0]?.title ?? '', /will not open it/);
  assert.match(risks[0]?.detail ?? '', /JTEST will wait at this address/);
  assert.match(risks[0]?.detail ?? '', /opened with XLM/);
});

test('the most serious finding comes first', () => {
  const risks = assessTransfer(input({ paidBefore: false, recipient: 'contract', balance: UNITS - 1n }));
  assert.deepEqual(risks.map((risk) => risk.level), ['block', 'caution', 'info']);
  assert.equal(worstLevel(risks), 'block');
});

test('every finding has a title and a detail in plain words', () => {
  const risks = assessTransfer(input({ paidBefore: false, recipient: 'missing-contract', balance: UNITS }));
  for (const risk of risks) {
    assert.ok(risk.title.length > 10 && risk.detail.length > 10, risk.code);
    assert.doesNotMatch(risk.title + risk.detail, /undefined|NaN|\[object/);
  }
});
