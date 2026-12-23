import test from 'node:test';
import assert from 'node:assert/strict';
import { LONG_APPROVAL_LEDGERS, UNLIMITED_APPROVAL_UNITS, assessCall, assessTransfer, worstLevel } from './index.ts';
import type { CallRiskInput, RiskInput } from './index.ts';
import { decodeCall, decodeSimulation } from '../decode/index.ts';
import type { Invocation, SimulationRecord } from '../decode/index.ts';
import {
  ACCOUNT, OTHER_ACCOUNT, SOME_CONTRACT, WALLET, XLM, approveCall, recordedCall, recordedTransfer, transferCall,
} from '../testing/fixtures.ts';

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

test('a payment over what is left of the spending limit blocks, with the numbers', () => {
  const limit = { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: false };
  const risks = assessTransfer(input({ limit }));
  assert.deepEqual(risks.map((risk) => `${risk.level}:${risk.code}`), ['block:over-limit']);
  assert.match(risks[0]?.detail ?? '', /1 XLM of the limit of 5 XLM is left/);
  // Exactly what is left is allowed, and so is anything when no limit applies.
  assert.deepEqual(codes({ intent: { token: XLM, to: ACCOUNT, units: 10_000_000n }, summary: decodeSimulation(recordedTransfer(ACCOUNT, 10_000_000n), { wallet: WALLET, tokens: [XLM] }), limit }), []);
  assert.deepEqual(codes({ limit: null }), []);
});

test('a limit whose list of payments is full blocks even a small payment', () => {
  const limit = { limit: 10_000_000_000n, periodLedgers: 17_280, spent: 815n, left: 9_999_999_185n, full: true };
  assert.deepEqual(codes({ limit }), ['block:limit-full']);
});

// --- any single call ---

const NOW = 6_354_880;
const swap: Invocation = { contract: SOME_CONTRACT, fn: 'swap', args: [{ type: 'address', value: WALLET }, { type: 'int', value: 5n }], sub: [] };
const walletCall = (fn: string): Invocation => ({ contract: WALLET, fn, args: [], sub: [] });

function callCodes(record: SimulationRecord, change: Partial<CallRiskInput> = {}): string[] {
  const summary = decodeCall(record, { wallet: WALLET, tokens: [XLM] });
  return assessCall({ wallet: WALLET, summary, tokens: [XLM], balance: 20_000_000_000n, latestLedger: NOW, origin: 'outside', ...change })
    .map((risk) => `${risk.level}:${risk.code}`);
}
const callRisks = (record: SimulationRecord, change: Partial<CallRiskInput> = {}) =>
  assessCall({ wallet: WALLET, summary: decodeCall(record, { wallet: WALLET, tokens: [XLM] }), tokens: [XLM], balance: 20_000_000_000n, latestLedger: NOW, origin: 'outside', ...change });

test('call: a plain payment from outside raises nothing here (the payment rules are applied separately)', () => {
  assert.deepEqual(callCodes(recordedTransfer()), []);
});

test('call: anything from outside that changes the wallet itself is a stop', () => {
  for (const fn of ['add_context_rule', 'remove_context_rule', 'add_signer', 'remove_signer', 'add_policy', 'remove_policy', 'upgrade', 'execute', 'anything_else']) {
    assert.ok(callCodes(recordedCall(walletCall(fn))).includes('block:changes-wallet'), fn);
  }
  const risk = callRisks(recordedCall(walletCall('add_signer')))[0];
  assert.match(risk?.detail ?? '', /It adds a key to a rule\./);
  // Hidden beneath a harmless-looking call.
  const hidden = { ...recordedCall(swap), auth: [{ signer: WALLET, root: { ...swap, sub: [walletCall('add_signer')] } }] };
  assert.ok(callCodes(hidden).includes('block:changes-wallet'));
  assert.match(callRisks(hidden)[0]?.detail ?? '', /One of the calls it asks you to approve is a call to your own wallet/);
});

test('call: the wallet\'s own settings may change the wallet', () => {
  assert.deepEqual(callCodes(recordedCall(walletCall('add_context_rule')), { origin: 'wallet' }), []);
});

test('call: a signature the wallet cannot give is a stop', () => {
  const record = { ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: OTHER_ACCOUNT, root: swap }] };
  assert.ok(callCodes(record).includes('block:needs-other-signature'));
  const bySource = { ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: null, root: swap }] };
  assert.match(callRisks(bySource)[0]?.detail ?? '', /the account that submits the transaction/);
});

test('call: a call that asks nothing of the wallet cannot be confirmed', () => {
  assert.ok(callCodes({ ...recordedCall(swap), auth: [] }).includes('block:nothing-to-approve'));
  assert.deepEqual(callCodes({ ...recordedCall(swap), call: null, auth: [] }), ['block:not-a-call']);
});

test('call: an allowance is always a caution, with the amount and the end in plain words', () => {
  const risks = callRisks(recordedCall(approveCall(WALLET, SOME_CONTRACT, 50_000_000n, NOW + 720)));
  assert.deepEqual(risks.map((risk) => `${risk.level}:${risk.code}`), ['caution:approval']);
  assert.match(risks[0]?.title ?? '', /take up to 5 XLM from your wallet/);
  assert.match(risks[0]?.detail ?? '', /about 1 hour from now \(ledger 6355600\)/);
});

test('call: an allowance above the balance, or of a huge amount, is a stop', () => {
  assert.deepEqual(callCodes(recordedCall(approveCall(WALLET, SOME_CONTRACT, 20_000_000_001n, NOW + 720))), ['block:approval-unlimited', 'caution:approval']);
  assert.deepEqual(callCodes(recordedCall(approveCall(WALLET, SOME_CONTRACT, 20_000_000_000n, NOW + 720))), ['caution:approval']);
  // The balance is not known: only the size itself can tell.
  assert.deepEqual(callCodes(recordedCall(approveCall(WALLET, SOME_CONTRACT, UNLIMITED_APPROVAL_UNITS - 1n, NOW + 720)), { balance: null }), ['caution:approval']);
  assert.deepEqual(callCodes(recordedCall(approveCall(WALLET, SOME_CONTRACT, UNLIMITED_APPROVAL_UNITS, NOW + 720)), { balance: null }), ['block:approval-unlimited', 'caution:approval']);
  assert.match(callRisks(recordedCall(approveCall(WALLET, SOME_CONTRACT, (1n << 127n) - 1n, NOW + 720)))[0]?.detail ?? '', /practically any amount, more than the 2,?000 XLM you hold/);
});

test('call: an allowance that stays valid for more than about thirty days gets a second caution', () => {
  assert.deepEqual(callCodes(recordedCall(approveCall(WALLET, SOME_CONTRACT, 5n, NOW + LONG_APPROVAL_LEDGERS))), ['caution:approval']);
  const long = callRisks(recordedCall(approveCall(WALLET, SOME_CONTRACT, 5n, NOW + LONG_APPROVAL_LEDGERS + 1)));
  assert.deepEqual(long.map((risk) => risk.code), ['approval-long', 'approval']);
  assert.match(long[0]?.detail ?? '', /about 30 days from now/);
});

test('call: an allowance of zero ends a permission and is only a note', () => {
  assert.deepEqual(callCodes(recordedCall(approveCall(WALLET, SOME_CONTRACT, 0n, NOW))), ['info:approval-ends']);
});

test('call: a contract or a function the wallet does not know is a caution, shown as it is', () => {
  const unknown = callRisks(recordedCall(swap));
  assert.deepEqual(unknown.map((risk) => `${risk.level}:${risk.code}`), ['caution:cannot-explain']);
  assert.match(unknown[0]?.detail ?? '', /is not a token on this wallet's list: swap\(/);
  const burn: Invocation = { contract: XLM.contract, fn: 'burn', args: [{ type: 'address', value: WALLET }, { type: 'int', value: 5n }], sub: [] };
  assert.match(callRisks(recordedCall(burn))[0]?.detail ?? '', /a function of a listed token that the wallet does not read: burn\(/);
});

test('call: further calls, other approvals and funds that leave are each pointed out', () => {
  const pay = transferCall(WALLET, SOME_CONTRACT, 30_000_000n);
  const record: SimulationRecord = {
    ...recordedCall(swap),
    auth: [{ signer: WALLET, root: { ...swap, sub: [pay] } }],
    moves: [{ token: XLM.contract, from: WALLET, to: SOME_CONTRACT, units: 30_000_000n }, { token: SOME_CONTRACT, from: WALLET, to: OTHER_ACCOUNT, units: 9n }],
  };
  const risks = callRisks(record);
  assert.deepEqual(risks.map((risk) => risk.code), ['cannot-explain', 'further-calls', 'funds-leave']);
  assert.match(risks[2]?.detail ?? '', /^3 XLM to .*; 9 units of the unlisted token /);
  assert.ok(callCodes({ ...recordedCall(swap), auth: [{ signer: WALLET, root: pay }] }).includes('caution:approves-other'));
});

test('call: a payment that moves more than itself is pointed out, its own amount is not', () => {
  const record = recordedTransfer(ACCOUNT, 125_000_000n);
  assert.deepEqual(callCodes({ ...record, moves: [...(record.moves ?? []), { token: XLM.contract, from: WALLET, to: OTHER_ACCOUNT, units: 1n }] }), ['caution:funds-leave']);
  // The payment's own movement shown twice: the second one is extra.
  assert.deepEqual(callCodes({ ...record, moves: [...(record.moves ?? []), ...(record.moves ?? [])] }), ['caution:funds-leave']);
});

test('call: the most serious finding comes first', () => {
  const record = { ...recordedCall(approveCall(WALLET, SOME_CONTRACT, 1n << 100n, NOW + 10 * LONG_APPROVAL_LEDGERS)), auth: [{ signer: WALLET, root: approveCall(WALLET, SOME_CONTRACT, 1n << 100n, NOW + 10 * LONG_APPROVAL_LEDGERS) }, { signer: OTHER_ACCOUNT, root: swap }] };
  const levels = callRisks(record).map((risk) => risk.level);
  assert.deepEqual(levels, [...levels].sort((a, b) => ['block', 'caution', 'info'].indexOf(a) - ['block', 'caution', 'info'].indexOf(b)));
  assert.equal(worstLevel(callRisks(record)), 'block');
});

test('a payment over the limit that was asked for on purpose is a caution that can be confirmed', () => {
  const limit = { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: false };
  const risks = assessTransfer(input({ limit, pastLimit: true }));
  assert.deepEqual(risks.map((risk) => `${risk.level}:${risk.code}`), ['caution:over-limit-on-purpose']);
  assert.match(risks[0]?.detail ?? '', /1 XLM is left/);
  assert.match(risks[0]?.detail ?? '', /Nothing will be sent/);
  // Asking for it changes nothing about a payment that fits.
  assert.deepEqual(codes({ intent: { token: XLM, to: ACCOUNT, units: 10_000_000n }, summary: decodeSimulation(recordedTransfer(ACCOUNT, 10_000_000n), { wallet: WALLET, tokens: [XLM] }), limit, pastLimit: true }), []);
});

test('a payment that whoever pays the fee will not pay for stops at the review', () => {
  assert.ok(codes({ paidFor: false }).includes('block:not-paid-for'));
  // Paid for, or with a fee payer that asks no questions, nothing stops it.
  assert.ok(!codes({ paidFor: true }).some((code) => code.startsWith('block:')));
  assert.ok(!codes().some((code) => code.startsWith('block:')));
});
