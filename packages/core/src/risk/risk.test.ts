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

// ---------------------------------------------------------------------------------------------
// The edges: one unit over, several findings at once, and every sentence a person may be shown.
// ---------------------------------------------------------------------------------------------

/** A payment whose preview is exactly what was asked for. */
const paying = (units: bigint, change: Partial<RiskInput> = {}, to: string = ACCOUNT): RiskInput =>
  input({ intent: { token: XLM, to, units }, summary: decodeSimulation(recordedTransfer(to, units), { wallet: WALLET, tokens: [XLM] }), ...change });
const said = (risks: { level: string; code: string }[]): string[] => risks.map((risk) => `${risk.level}:${risk.code}`);
const short = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;

test('balance rules to the unit: nine tenths is a caution, one unit less is not, one unit too many is a stop', () => {
  const balance = 10_000n;
  assert.deepEqual(said(assessTransfer(paying(8_999n, { balance }))), []);
  const most = assessTransfer(paying(9_000n, { balance }));
  assert.deepEqual(said(most), ['caution:most-of-balance']);
  assert.equal(most[0]?.detail, '0.0001 XLM will be left.');
  assert.deepEqual(said(assessTransfer(paying(9_999n, { balance }))), ['caution:most-of-balance']);
  assert.deepEqual(said(assessTransfer(paying(10_000n, { balance }))), ['caution:whole-balance']);
  const tooMuch = assessTransfer(paying(10_001n, { balance }));
  assert.deepEqual(said(tooMuch), ['block:not-enough']);
  assert.equal(tooMuch[0]?.detail, 'You have 0.001 XLM.');
  // An empty wallet holds too little for anything, and is never said to be sent whole.
  assert.deepEqual(said(assessTransfer(paying(1n, { balance: 0n }))), ['block:not-enough']);
});

test('the spending limit to the unit: what is left may be sent, one unit more may not', () => {
  const limit = { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: false };
  assert.deepEqual(said(assessTransfer(paying(10_000_000n, { limit }))), []);
  assert.deepEqual(said(assessTransfer(paying(10_000_001n, { limit }))), ['block:over-limit']);
  // Nothing left: the smallest payment is over.
  const used = assessTransfer(paying(1n, { limit: { ...limit, spent: 50_000_000n, left: 0n } }));
  assert.deepEqual(said(used), ['block:over-limit']);
  assert.match(used[0]?.detail ?? '', /^0 XLM of the limit of 5 XLM is left\./);
  // No limit read for this payment.
  assert.deepEqual(said(assessTransfer(paying(10_000_001n, { limit: undefined }))), []);
});

test('a payment gets one finding about its limit, never two, and asking for it on purpose opens only the one over the limit', () => {
  const full = { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: true };
  assert.deepEqual(said(assessTransfer(paying(10_000_001n, { limit: full }))), ['block:over-limit']);
  assert.deepEqual(said(assessTransfer(paying(10_000_000n, { limit: full }))), ['block:limit-full']);
  // "Send it anyway" is about the amount. A list that is full still stops a payment that fits.
  assert.deepEqual(said(assessTransfer(paying(10_000_000n, { limit: full, pastLimit: true }))), ['block:limit-full']);
  assert.deepEqual(said(assessTransfer(paying(10_000_001n, { limit: full, pastLimit: true }))), ['caution:over-limit-on-purpose']);
  // On purpose changes nothing else: other stops stay stops.
  const limit = { ...full, full: false };
  assert.deepEqual(said(assessTransfer(paying(10_000_001n, { limit, pastLimit: true, recipient: 'token' }))), ['block:recipient-is-token', 'caution:over-limit-on-purpose']);
  assert.deepEqual(said(assessTransfer(paying(10_000_001n, { limit, pastLimit: true, paidFor: false }))), ['block:not-paid-for', 'caution:over-limit-on-purpose']);
});

test('with many findings every stop comes before every caution and the note comes last, each kind in its own order', () => {
  const limit = { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: false };
  const risks = assessTransfer(paying(UNITS, { balance: UNITS, paidFor: false, limit, recipient: 'memo-account', paidBefore: false }));
  assert.deepEqual(said(risks), ['block:not-paid-for', 'block:over-limit', 'block:recipient-needs-memo', 'caution:whole-balance', 'info:first-time']);
  assert.equal(worstLevel(risks), 'block');
  const calmer = assessTransfer(paying(UNITS, { balance: UNITS, recipient: 'unknown', paidBefore: false }));
  assert.deepEqual(said(calmer), ['caution:whole-balance', 'caution:recipient-not-checked', 'info:first-time']);
  assert.equal(worstLevel(calmer), 'caution');
  assert.equal(worstLevel(calmer.slice(-1)), 'info');
  assert.equal(worstLevel([...calmer].reverse()), 'caution');
});

test('a payment to the wallet\'s own address is a stop here too, however the address is written', () => {
  assert.deepEqual(said(assessTransfer(paying(UNITS, {}, WALLET))), ['block:own-address']);
  // Written another way, it also no longer equals the preview: two stops, none lost.
  const untidy = assessTransfer(input({
    intent: { token: XLM, to: ` ${WALLET.toLowerCase()} `, units: UNITS },
    summary: decodeSimulation(recordedTransfer(WALLET, UNITS), { wallet: WALLET, tokens: [XLM] }),
  }));
  assert.deepEqual(said(untidy), ['block:does-not-match', 'block:own-address']);
});

test('the preview is compared as it is: another sender, or the recipient written another way, does not pass', () => {
  const taken = recordedTransfer(ACCOUNT, UNITS);
  taken.call = transferCall(OTHER_ACCOUNT, ACCOUNT, UNITS);
  const fromOther = assessTransfer(input({ summary: decodeSimulation(taken, { wallet: WALLET, tokens: [XLM] }) }));
  assert.deepEqual(said(fromOther).slice(0, 2), ['block:does-not-match', 'block:unverified']);
  assert.ok(said(assessTransfer(input({ intent: { token: XLM, to: ACCOUNT.toLowerCase(), units: UNITS } }))).includes('block:does-not-match'));
  // A preview of the right payment by a wallet that is not this one.
  assert.ok(said(assessTransfer(input({ wallet: SOME_CONTRACT }))).includes('block:does-not-match'));
});

test('the first-payment note shows the address shortened and asks for the whole of it to be checked', () => {
  const note = assessTransfer(input({ paidBefore: false }))[0];
  assert.equal(note?.title, 'First payment to this address from this browser.');
  assert.ok(note?.detail.includes(short(ACCOUNT)));
  assert.match(note?.detail ?? '', /the whole address, not only its start and end/);
});

test('a token the fee payer does not pay for is named, and the stop comes before any caution', () => {
  const risks = assessTransfer(paying(UNITS, { paidFor: false, recipient: 'contract', paidBefore: false }));
  assert.deepEqual(said(risks), ['block:not-paid-for', 'caution:recipient-unknown-contract', 'info:first-time']);
  assert.equal(risks[0]?.title, 'The fee sponsor does not pay to send XLM.');
});

test('every finding a payment can get has a title and a detail in plain words', () => {
  const limit = { limit: 50_000_000n, periodLedgers: 17_280, spent: 40_000_000n, left: 10_000_000n, full: false };
  const seen = new Set<string>();
  const inputs: RiskInput[] = [
    ...(['token', 'contract', 'missing-contract', 'missing-account', 'memo-account', 'unknown'] as const).map((recipient) => paying(UNITS, { recipient, paidBefore: false })),
    paying(UNITS, { balance: UNITS }), paying(UNITS, { balance: UNITS + 1n }), paying(UNITS, { balance: 1n }),
    paying(UNITS, { limit }), paying(UNITS, { limit, pastLimit: true }), paying(1n, { limit: { ...limit, full: true } }),
    paying(UNITS, { paidFor: false }), paying(UNITS, {}, WALLET),
    input({ intent: { token: XLM, to: OTHER_ACCOUNT, units: UNITS } }),
    input({ summary: decodeSimulation({ ...recordedTransfer(), call: null }, { wallet: WALLET, tokens: [XLM] }) }),
  ];
  for (const one of inputs) {
    for (const risk of assessTransfer(one)) {
      seen.add(risk.code);
      assert.ok(risk.title.length > 10 && risk.detail.length > 10, risk.code);
      assert.doesNotMatch(risk.title + risk.detail, /undefined|NaN|\[object|null/, risk.code);
    }
  }
  assert.deepEqual([...seen].sort(), [
    'does-not-match', 'first-time', 'limit-full', 'most-of-balance', 'not-enough', 'not-paid-for', 'over-limit', 'over-limit-on-purpose', 'own-address',
    'recipient-is-token', 'recipient-needs-memo', 'recipient-new-account', 'recipient-not-checked', 'recipient-nothing-there', 'recipient-unknown-contract',
    'unverified', 'whole-balance',
  ]);
});

// --- any single call, continued ---

const approval = (units: bigint, until: number, token: string = XLM.contract) => recordedCall(approveCall(WALLET, SOME_CONTRACT, units, until, token));

test('call: a site that asks is named in a note, which comes after everything more serious', () => {
  const plain = callRisks(recordedTransfer(), { askedBy: 'https://site.example' });
  assert.deepEqual(said(plain), ['info:asked-by-site']);
  assert.equal(plain[0]?.title, 'Asked by https://site.example.');
  assert.deepEqual(callCodes(approval(50_000_000n, NOW + 720), { askedBy: 'https://site.example' }), ['caution:approval', 'info:asked-by-site']);
  assert.deepEqual(callCodes(recordedCall(walletCall('add_signer')), { askedBy: 'https://site.example' }), ['block:changes-wallet', 'info:asked-by-site']);
  // Nobody asked: no such note.
  assert.deepEqual(callCodes(approval(50_000_000n, NOW + 720)), ['caution:approval']);
});

test('call: a call whoever pays the fee will not pay for stops, before any caution about the call itself', () => {
  assert.deepEqual(callCodes(recordedCall(swap), { paidFor: false }), ['block:not-paid-for', 'caution:cannot-explain']);
  assert.deepEqual(callCodes(approval(50_000_000n, NOW + 720), { paidFor: false }), ['block:not-paid-for', 'caution:approval']);
  assert.deepEqual(callCodes(recordedCall(swap), { paidFor: true }), ['caution:cannot-explain']);
});

test('call: a permission on a token with a spending limit says that the limit does not count it', () => {
  const risks = callRisks(approval(50_000_000n, NOW + 720), { tokenHasLimit: true });
  assert.deepEqual(said(risks), ['caution:approval-outside-limit', 'caution:approval']);
  assert.match(risks[0]?.detail ?? '', /comes on top of the limit: up to 5 XLM\./);
  // Ending a permission moves nothing, limit or not. Other calls are not about permissions.
  assert.deepEqual(callCodes(approval(0n, NOW + 720), { tokenHasLimit: true }), ['info:approval-ends']);
  assert.deepEqual(callCodes(recordedTransfer(), { tokenHasLimit: true }), []);
});

test('call: when a permission ends is said in hours up to two days, in days after that, and "at once" when it is over', () => {
  const ends = (ledgers: number): string => callRisks(approval(5n, NOW + ledgers)).find((risk) => risk.code === 'approval')?.detail ?? '';
  assert.match(ends(0), /Until the permission ends, which is at once \(ledger 6354880\)/);
  assert.match(ends(-500), /which is at once \(ledger 6354380\)/);
  assert.match(ends(1), /less than an hour from now/);
  assert.match(ends(719), /less than an hour from now/);
  assert.match(ends(720), /about 1 hour from now/);
  assert.match(ends(1_440), /about 2 hours from now/);
  assert.match(ends(34_559), /about 48 hours from now/);
  assert.match(ends(34_560), /about 2 days from now/);
  assert.match(ends(LONG_APPROVAL_LEDGERS), /about 30 days from now/);
});

test('call: a permission for more than the wallet holds is a stop, also when it holds nothing or the token is not listed', () => {
  const empty = callRisks(approval(1n, NOW + 720), { balance: 0n });
  assert.deepEqual(said(empty), ['block:approval-unlimited', 'caution:approval']);
  assert.match(empty[0]?.detail ?? '', /take 0\.0000001 XLM, more than the 0 XLM you hold/);
  // A token off the list is counted in its smallest units and named by its contract.
  const unlisted = callRisks(approval(12n, NOW + 720, OTHER_ACCOUNT), { balance: null });
  assert.deepEqual(said(unlisted), ['caution:approval']);
  assert.equal(unlisted[0]?.title, `This lets ${short(SOME_CONTRACT)} take up to 12 units of the unlisted token ${short(OTHER_ACCOUNT)} from your wallet.`);
  const over = callRisks(approval(12n, NOW + 720, OTHER_ACCOUNT), { balance: 5n });
  assert.equal(over[0]?.code, 'approval-unlimited');
  assert.match(over[0]?.detail ?? '', /more than the 5 units of the unlisted token /);
  // Without a balance to compare with, only the size itself can stop it: the detail says nothing about what is held.
  const huge = callRisks(approval(UNLIMITED_APPROVAL_UNITS, NOW + 720), { balance: null });
  assert.match(huge[0]?.detail ?? '', /take practically any amount\. That covers everything/);
});

test('call: a payment of a token that is not on the list is a caution with the amount in its smallest units', () => {
  const call = transferCall(WALLET, ACCOUNT, 7n, SOME_CONTRACT);
  const record: SimulationRecord = { ...recordedCall(call), moves: [{ token: SOME_CONTRACT, from: WALLET, to: ACCOUNT, units: 7n }] };
  const risks = callRisks(record);
  assert.deepEqual(said(risks), ['caution:token-not-listed']);
  assert.ok(risks[0]?.detail.includes(`smallest units: 7 to ${short(ACCOUNT)}`));
  assert.ok(risks[0]?.detail.includes(short(SOME_CONTRACT)));
});

test('call: a token the person added is pointed out, as a classic asset with its issuer or as a custom contract', () => {
  const asset = { contract: SOME_CONTRACT, symbol: 'USDX', name: 'USDX', decimals: 7, native: false, issuer: OTHER_ACCOUNT, added: { kind: 'asset' as const, source: 'a list', at: 1 } };
  const custom = { ...asset, issuer: undefined, added: { kind: 'contract' as const, source: 'an address', at: 1 } };
  const assess = (token: typeof asset | typeof custom, record: SimulationRecord) =>
    assessCall({ wallet: WALLET, summary: decodeCall(record, { wallet: WALLET, tokens: [XLM, token] }), tokens: [XLM, token], balance: 20_000_000_000n, latestLedger: NOW, origin: 'outside' });
  const pay: SimulationRecord = { ...recordedCall(transferCall(WALLET, ACCOUNT, 70_000_000n, SOME_CONTRACT)), moves: [{ token: SOME_CONTRACT, from: WALLET, to: ACCOUNT, units: 70_000_000n }] };
  const asAsset = assess(asset, pay);
  assert.deepEqual(said(asAsset), ['info:token-added']);
  assert.equal(asAsset[0]?.title, 'USDX here is a token you added to your list yourself.');
  assert.ok(asAsset[0]?.detail.includes(`the classic asset USDX of the issuer ${short(OTHER_ACCOUNT)}`));
  const asContract = assess(custom, pay);
  assert.ok(asContract[0]?.detail.includes(`the custom contract ${short(SOME_CONTRACT)}`));
  // A permission on it carries the note after the caution.
  assert.deepEqual(said(assess(asset, approval(70_000_000n, NOW + 720, SOME_CONTRACT))), ['caution:approval', 'info:token-added']);
  // A call the wallet cannot read on that token is not said to be about it.
  const burn: Invocation = { contract: SOME_CONTRACT, fn: 'burn', args: [{ type: 'address', value: WALLET }, { type: 'int', value: 5n }], sub: [] };
  assert.deepEqual(said(assess(asset, recordedCall(burn))), ['caution:cannot-explain']);
});

test('call: made in the wallet\'s own settings, a call to the wallet beneath another call is not a stop but is still shown', () => {
  const hidden = { ...recordedCall(swap), auth: [{ signer: WALLET, root: { ...swap, sub: [walletCall('add_signer')] } }] };
  assert.deepEqual(callCodes(hidden, { origin: 'wallet' }), ['caution:cannot-explain', 'caution:further-calls']);
  assert.deepEqual(callCodes(hidden), ['block:changes-wallet', 'caution:cannot-explain', 'caution:further-calls']);
});

test('call: everyone else who must sign is named, and approvals that are not the call are listed one by one', () => {
  const others = { ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: OTHER_ACCOUNT, root: swap }, { signer: null, root: null }] };
  const signature = callRisks(others).find((risk) => risk.code === 'needs-other-signature');
  assert.equal(signature?.detail, `Someone else must also approve: ${short(OTHER_ACCOUNT)}, the account that submits the transaction. This wallet signs for itself only.`);
  const twice = callRisks({ ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: WALLET, root: swap }] }).find((risk) => risk.code === 'approves-other');
  assert.equal(twice?.detail, 'The same call is to be approved more than once.');
  const pay = transferCall(WALLET, SOME_CONTRACT, 30_000_000n);
  const two = callRisks({ ...recordedCall(swap), auth: [{ signer: WALLET, root: pay }, { signer: WALLET, root: null }] }).find((risk) => risk.code === 'approves-other');
  assert.match(two?.detail ?? '', /^transfer\(.*\) on contract .*; Something that is not a contract call\.$/);
});

test('call: a call that asks nothing of the wallet is a stop that comes before the caution about the call', () => {
  assert.deepEqual(callCodes({ ...recordedCall(swap), auth: [] }), ['block:nothing-to-approve', 'caution:cannot-explain']);
  // Only someone else is asked: two stops, in the order they were found.
  assert.deepEqual(callCodes({ ...recordedCall(swap), auth: [{ signer: OTHER_ACCOUNT, root: swap }] }), ['block:needs-other-signature', 'block:nothing-to-approve', 'caution:cannot-explain']);
});

test('call: funds that leave are said differently beside a payment, and funds that arrive raise nothing', () => {
  const leaving = callRisks({ ...recordedCall(swap), moves: [{ token: XLM.contract, from: WALLET, to: SOME_CONTRACT, units: 5n }] });
  assert.deepEqual(said(leaving), ['caution:cannot-explain', 'caution:funds-leave']);
  assert.equal(leaving[1]?.title, 'Funds leave your wallet in the network\'s preview.');
  assert.equal(leaving[1]?.detail, `0.0000005 XLM to ${short(SOME_CONTRACT)}.`);
  const record = recordedTransfer(ACCOUNT, UNITS);
  const beside = callRisks({ ...record, moves: [...(record.moves ?? []), { token: XLM.contract, from: WALLET, to: OTHER_ACCOUNT, units: 1n }] });
  assert.equal(beside[0]?.title, 'More leaves your wallet than the payment itself.');
  assert.deepEqual(callCodes({ ...recordedCall(swap), moves: [{ token: XLM.contract, from: SOME_CONTRACT, to: WALLET, units: 5n }] }), ['caution:cannot-explain']);
  // A preview that reports no movements at all cannot show the payment either, and says nothing.
  assert.deepEqual(callCodes({ ...record, moves: null }), []);
});

test('call: every finding a call can get has a title and a detail in plain words', () => {
  const pay = transferCall(WALLET, SOME_CONTRACT, 30_000_000n);
  const records: [SimulationRecord, Partial<CallRiskInput>][] = [
    [recordedCall(walletCall('upgrade')), { askedBy: 'https://site.example' }],
    [{ ...recordedCall(swap), auth: [{ signer: WALLET, root: { ...swap, sub: [walletCall('execute')] } }, { signer: null, root: swap }] }, {}],
    [{ ...recordedCall(swap), auth: [] }, { paidFor: false }],
    [{ ...recordedCall(swap), call: null, auth: [] }, {}],
    [approval(1n << 100n, NOW + 10 * LONG_APPROVAL_LEDGERS), { tokenHasLimit: true }],
    [approval(0n, NOW), {}],
    [approval(5n, NOW - 1, OTHER_ACCOUNT), { balance: null }],
    [{ ...recordedCall(transferCall(WALLET, ACCOUNT, 7n, SOME_CONTRACT)) }, {}],
    [{ ...recordedCall(swap), auth: [{ signer: WALLET, root: pay }], moves: [{ token: SOME_CONTRACT, from: WALLET, to: OTHER_ACCOUNT, units: 9n }] }, {}],
  ];
  const seen = new Set<string>();
  for (const [record, change] of records) {
    for (const risk of callRisks(record, change)) {
      seen.add(risk.code);
      assert.ok(risk.title.length > 10 && risk.detail.length > 10, risk.code);
      assert.doesNotMatch(risk.title + risk.detail, /undefined|NaN|\[object|null/, risk.code);
    }
  }
  for (const code of ['asked-by-site', 'changes-wallet', 'needs-other-signature', 'nothing-to-approve', 'not-a-call', 'approval-unlimited', 'approval-long',
    'approval-outside-limit', 'approval', 'approval-ends', 'cannot-explain', 'approves-other', 'further-calls', 'funds-leave', 'not-paid-for', 'token-not-listed']) {
    assert.ok(seen.has(code), code);
  }
});
