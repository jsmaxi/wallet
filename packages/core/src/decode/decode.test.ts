import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeCall, decodeSimulation, describeCall, describeWalletCall } from './index.ts';
import type { Invocation } from './index.ts';
import {
  ACCOUNT, OTHER_ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, XLM, approveCall, recordedCall, recordedTransfer, transferCall,
} from '../testing/fixtures.ts';

const context = { wallet: WALLET, tokens: [XLM] };

test('the recorded payment preview decodes to one clean transfer', () => {
  const summary = decodeSimulation(recordedTransfer(), context);
  assert.equal(summary.kind, 'transfer');
  assert.deepEqual(summary.transfer, { token: XLM, tokenContract: XLM.contract, from: WALLET, to: ACCOUNT, units: 125_000_000n });
  assert.equal(summary.approvals.length, 1);
  assert.match(summary.approvals[0] ?? '', /^transfer\(/);
  assert.deepEqual(summary.unverified, []);
});

test('a preview without reported token movements is still accepted', () => {
  const simulation = { ...recordedTransfer(), moves: null };
  assert.deepEqual(decodeSimulation(simulation, context).unverified, []);
});

test('a payment to another wallet decodes the same way', () => {
  const summary = decodeSimulation(recordedTransfer(OTHER_WALLET, 1n), context);
  assert.equal(summary.transfer?.to, OTHER_WALLET);
  assert.deepEqual(summary.unverified, []);
});

test('an approval for a different amount than the call is flagged', () => {
  const simulation = recordedTransfer();
  simulation.auth = [{ signer: WALLET, root: transferCall(WALLET, ACCOUNT, 999_000_000n) }];
  const summary = decodeSimulation(simulation, context);
  assert.equal(summary.unverified.length, 1);
  assert.match(summary.unverified[0] ?? '', /something other than the payment/);
});

test('an approval for a different recipient is flagged', () => {
  const simulation = recordedTransfer();
  simulation.auth = [{ signer: WALLET, root: transferCall(WALLET, OTHER_ACCOUNT, 125_000_000n) }];
  assert.equal(decodeSimulation(simulation, context).unverified.length, 1);
});

test('an approval that also covers further calls is flagged', () => {
  const simulation = recordedTransfer();
  const root = transferCall(WALLET, ACCOUNT, 125_000_000n);
  root.sub = [{ contract: SOME_CONTRACT, fn: 'approve', args: [], sub: [] }];
  simulation.auth = [{ signer: WALLET, root }];
  assert.match(decodeSimulation(simulation, context).unverified.join(' '), /further calls/);
});

test('a second approval by the wallet is flagged', () => {
  const simulation = recordedTransfer();
  simulation.auth.push({ signer: WALLET, root: { contract: SOME_CONTRACT, fn: 'approve', args: [], sub: [] } });
  const unverified = decodeSimulation(simulation, context).unverified.join(' ');
  assert.match(unverified, /more than one thing/);
  assert.match(unverified, /something other than the payment/);
});

test('an approval that is not a contract call is flagged', () => {
  const simulation = recordedTransfer();
  simulation.auth = [{ signer: WALLET, root: null }];
  assert.equal(decodeSimulation(simulation, context).unverified.length, 1);
});

test('no approval asked of the wallet is flagged', () => {
  const simulation = recordedTransfer();
  simulation.auth = [];
  assert.match(decodeSimulation(simulation, context).unverified.join(' '), /does not ask this wallet/);
});

test('another party that must approve is flagged', () => {
  const simulation = recordedTransfer();
  simulation.auth.push({ signer: OTHER_ACCOUNT, root: null }, { signer: null, root: null });
  const unverified = decodeSimulation(simulation, context).unverified;
  assert.equal(unverified.length, 2);
  assert.match(unverified.join(' '), /Another address must also approve/);
  assert.match(unverified.join(' '), /account that submits/);
});

test('an extra token movement is flagged', () => {
  const simulation = recordedTransfer();
  simulation.moves?.push({ token: XLM.contract, from: WALLET, to: OTHER_ACCOUNT, units: 5n });
  assert.match(decodeSimulation(simulation, context).unverified.join(' '), /also moves 5 units/);
});

test('a missing or doubled payment movement is flagged', () => {
  const none = recordedTransfer();
  none.moves = [];
  assert.match(decodeSimulation(none, context).unverified.join(' '), /does not show the payment/);
  const twice = recordedTransfer();
  twice.moves = [...(twice.moves ?? []), ...(twice.moves ?? [])];
  assert.match(decodeSimulation(twice, context).unverified.join(' '), /more than once/);
});

test('a movement with a different amount than the call is flagged twice: payment missing, other movement present', () => {
  const simulation = recordedTransfer();
  simulation.moves = [{ token: XLM.contract, from: WALLET, to: ACCOUNT, units: 125_000_001n }];
  assert.equal(decodeSimulation(simulation, context).unverified.length, 2);
});

test('a payment taken from another address is flagged', () => {
  const simulation = recordedTransfer();
  simulation.call = transferCall(OTHER_WALLET, ACCOUNT, 125_000_000n);
  assert.match(decodeSimulation(simulation, context).unverified.join(' '), /not from this wallet/);
});

test('a token that is not on the list is named as such', () => {
  const simulation = recordedTransfer();
  simulation.call = transferCall(WALLET, ACCOUNT, 125_000_000n, SOME_CONTRACT);
  const summary = decodeSimulation(simulation, context);
  assert.equal(summary.transfer?.token, null);
  assert.match(summary.unverified.join(' '), /not on this wallet's token list/);
});

test('anything that is not exactly transfer(from, to, amount) is unknown, never guessed', () => {
  const cases = [
    { ...transferCall(WALLET, ACCOUNT, 1n), fn: 'transfer_from' },
    { ...transferCall(WALLET, ACCOUNT, 1n), fn: 'approve' },
    { ...transferCall(WALLET, ACCOUNT, 1n), args: [{ type: 'address' as const, value: WALLET }, { type: 'address' as const, value: ACCOUNT }] },
    { ...transferCall(WALLET, ACCOUNT, 1n), args: [{ type: 'address' as const, value: WALLET }, { type: 'text' as const, value: ACCOUNT }, { type: 'int' as const, value: 1n }] },
    transferCall(WALLET, ACCOUNT, 0n),
    transferCall(WALLET, ACCOUNT, -5n),
  ];
  for (const call of cases) {
    const summary = decodeSimulation({ ...recordedTransfer(), call }, context);
    assert.equal(summary.kind, 'unknown', describeCall(call));
    assert.equal(summary.transfer, null);
    assert.ok(summary.unverified.length > 0);
  }
  const noCall = decodeSimulation({ ...recordedTransfer(), call: null }, context);
  assert.equal(noCall.kind, 'unknown');
});

test('a call is written out without interpretation', () => {
  const text = describeCall({
    contract: SOME_CONTRACT, fn: 'swap',
    args: [{ type: 'int', value: 7n }, { type: 'text', value: 'x' }, { type: 'bool', value: true }, { type: 'bytes', hex: 'abcd' }, { type: 'other', label: 'map' }],
    sub: [],
  });
  assert.match(text, /^swap\(7, "x", true, 2 bytes, map\) on contract C/);
});

// --- any single call ---

const UNTIL = 6_354_880 + 1000;
const walletCall = (fn: string): Invocation => ({ contract: WALLET, fn, args: [{ type: 'int', value: 3n }], sub: [] });
const swap: Invocation = { contract: SOME_CONTRACT, fn: 'swap', args: [{ type: 'address', value: WALLET }, { type: 'int', value: 5n }], sub: [] };

test('any call: the recorded payment is read as a transfer that the wallet approves exactly', () => {
  const summary = decodeCall(recordedTransfer(), context);
  assert.equal(summary.kind, 'transfer');
  assert.deepEqual(summary.transfer, { token: XLM, tokenContract: XLM.contract, from: WALLET, to: ACCOUNT, units: 125_000_000n });
  assert.equal(summary.approve, null);
  assert.equal(summary.approvesTheCall, true);
  assert.deepEqual(summary.otherApprovals, []);
  assert.deepEqual(summary.furtherCalls, []);
  assert.equal(summary.touchesWallet, false);
  assert.deepEqual(summary.otherSigners, []);
  assert.deepEqual(summary.leaving, [{ token: XLM.contract, from: WALLET, to: ACCOUNT, units: 125_000_000n }]);
  assert.equal(summary.movesKnown, true);
});

test('any call: an allowance is read in full', () => {
  const summary = decodeCall(recordedCall(approveCall(WALLET, SOME_CONTRACT, 50_000_000n, UNTIL)), context);
  assert.equal(summary.kind, 'approve');
  assert.deepEqual(summary.approve, { token: XLM, tokenContract: XLM.contract, owner: WALLET, spender: SOME_CONTRACT, units: 50_000_000n, validUntilLedger: UNTIL });
  assert.equal(summary.transfer, null);
  assert.equal(summary.approvesTheCall, true);
  // On a token that is not listed, the facts are still read and the token is left unnamed.
  const unlisted = decodeCall(recordedCall(approveCall(WALLET, ACCOUNT, 1n, UNTIL, SOME_CONTRACT)), context);
  assert.equal(unlisted.kind, 'approve');
  assert.equal(unlisted.approve?.token, null);
});

test('any call: a payment or an allowance of someone else\'s funds is not read as this wallet\'s', () => {
  assert.equal(decodeCall(recordedCall(transferCall(OTHER_WALLET, ACCOUNT, 5n)), context).kind, 'other');
  assert.equal(decodeCall(recordedCall(approveCall(OTHER_WALLET, ACCOUNT, 5n, UNTIL)), context).kind, 'other');
});

test('any call: an allowance in any other shape is not guessed at', () => {
  const good = approveCall(WALLET, SOME_CONTRACT, 5n, UNTIL);
  const shapes: Invocation[] = [
    { ...good, args: good.args.slice(0, 3) },
    { ...good, args: [...good.args, { type: 'int', value: 1n }] },
    { ...good, args: [good.args[0]!, good.args[1]!, { type: 'int', value: -1n }, good.args[3]!] },
    { ...good, args: [good.args[0]!, good.args[1]!, good.args[2]!, { type: 'int', value: 1n << 32n }] },
    { ...good, args: [good.args[0]!, { type: 'text', value: SOME_CONTRACT }, good.args[2]!, good.args[3]!] },
  ];
  for (const call of shapes) assert.equal(decodeCall(recordedCall(call), context).kind, 'other', describeCall(call));
});

test('any call: a call to the wallet\'s own contract is its own kind', () => {
  const summary = decodeCall(recordedCall(walletCall('add_signer')), context);
  assert.equal(summary.kind, 'wallet');
  assert.equal(summary.touchesWallet, true);
  // Even one that looks like a token call.
  assert.equal(decodeCall(recordedCall(transferCall(WALLET, ACCOUNT, 5n, WALLET)), context).kind, 'wallet');
});

test('any call: a wallet call hidden beneath another approval is found at any depth', () => {
  const deep: Invocation = { ...swap, sub: [{ ...transferCall(WALLET, SOME_CONTRACT, 5n), sub: [walletCall('remove_context_rule')] }] };
  const summary = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: deep }] }, context);
  assert.equal(summary.kind, 'other');
  assert.equal(summary.touchesWallet, true);
  assert.equal(summary.approvesTheCall, true, 'the top of the approval is the call itself');
  assert.equal(summary.furtherCalls.length, 2);
  assert.match(summary.furtherCalls[0] as string, /^transfer\(/);
  assert.match(summary.furtherCalls[1] as string, /^remove_context_rule\(/);
});

test('any call: approvals that are not the call, or come twice, are listed', () => {
  const pay = transferCall(WALLET, SOME_CONTRACT, 5n);
  // The usual shape of a call through another contract: the wallet approves the token transfer directly.
  const viaRouter = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: pay }] }, context);
  assert.equal(viaRouter.approvesTheCall, false);
  assert.deepEqual(viaRouter.otherApprovals, [describeCall(pay)]);
  const twice = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: WALLET, root: swap }] }, context);
  assert.equal(twice.approvesTheCall, false);
  assert.deepEqual(twice.otherApprovals, []);
  assert.equal(twice.approvals.length, 2);
  const notACall = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: null }] }, context);
  assert.deepEqual(notACall.otherApprovals, ['Something that is not a contract call']);
});

test('any call: other parties that must approve are named, and a call that asks nothing of the wallet says so', () => {
  const summary = decodeCall({ ...recordedCall(swap), auth: [{ signer: OTHER_ACCOUNT, root: swap }, { signer: null, root: swap }] }, context);
  assert.deepEqual(summary.otherSigners, [OTHER_ACCOUNT, null]);
  assert.deepEqual(summary.approvals, []);
  assert.equal(summary.approvesTheCall, false);
});

test('any call: token movements are split into what leaves and what arrives', () => {
  const record = { ...recordedCall(swap), moves: [
    { token: XLM.contract, from: WALLET, to: SOME_CONTRACT, units: 5n },
    { token: SOME_CONTRACT, from: SOME_CONTRACT, to: WALLET, units: 7n },
    { token: XLM.contract, from: SOME_CONTRACT, to: OTHER_ACCOUNT, units: 1n },
  ] };
  const summary = decodeCall(record, context);
  assert.deepEqual(summary.leaving.map((move) => move.units), [5n]);
  assert.deepEqual(summary.arriving.map((move) => move.units), [7n]);
  const silent = decodeCall({ ...recordedCall(swap), moves: null }, context);
  assert.equal(silent.movesKnown, false);
  assert.deepEqual(silent.leaving, []);
});

test('any call: something that is not a contract call has no kind', () => {
  const summary = decodeCall({ ...recordedCall(swap), call: null, auth: [] }, context);
  assert.equal(summary.kind, 'none');
  assert.equal(summary.approvesTheCall, false);
});

test('the wallet\'s own functions are named in plain words, unknown ones as they are', () => {
  assert.match(describeWalletCall('add_context_rule'), /adds a rule/);
  assert.match(describeWalletCall('upgrade'), /replaces the wallet's code/);
  assert.equal(describeWalletCall('something_new'), 'calls the wallet\'s own function "something_new"');
  // Names that every object has must not be mistaken for known functions.
  assert.equal(describeWalletCall('constructor'), 'calls the wallet\'s own function "constructor"');
});
