import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeCall, decodeSimulation, describeCall, describeValue, describeWalletCall, readTransfer, sameCall } from './index.ts';
import type { Invocation, PlainValue, SimulationRecord } from './index.ts';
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

// ---------------------------------------------------------------------------------------------
// Shapes that are almost the expected ones, and the smaller helpers by themselves.
// ---------------------------------------------------------------------------------------------

const short = (address: string): string => `${address.slice(0, 4)}…${address.slice(-4)}`;
const PAY = 125_000_000n;

test('two calls are the same only when contract, function and every argument agree in type and in content', () => {
  const call = transferCall(WALLET, ACCOUNT, PAY);
  assert.equal(sameCall(call, transferCall(WALLET, ACCOUNT, PAY)), true);
  // Calls beneath them are not part of the comparison.
  assert.equal(sameCall(call, { ...call, sub: [swap] }), true);
  const different: Invocation[] = [
    { ...call, contract: SOME_CONTRACT },
    { ...call, fn: 'Transfer' },
    { ...call, args: call.args.slice(0, 2) },
    { ...call, args: [...call.args, { type: 'int', value: 0n }] },
    { ...call, args: [call.args[1]!, call.args[0]!, call.args[2]!] },
    { ...call, args: [call.args[0]!, call.args[1]!, { type: 'text', value: '125000000' }] },
    { ...call, args: [call.args[0]!, { type: 'text', value: ACCOUNT }, call.args[2]!] },
    { ...call, args: [call.args[0]!, { type: 'address', value: ACCOUNT.toLowerCase() }, call.args[2]!] },
    { ...call, args: [call.args[0]!, call.args[1]!, { type: 'int', value: -PAY }] },
  ];
  for (const other of different) {
    assert.equal(sameCall(call, other), false, describeCall(other));
    assert.equal(sameCall(other, call), false, describeCall(other));
  }
  const odd = (value: PlainValue): Invocation => ({ contract: SOME_CONTRACT, fn: 'f', args: [value], sub: [] });
  assert.equal(sameCall(odd({ type: 'bool', value: true }), odd({ type: 'bool', value: false })), false);
  assert.equal(sameCall(odd({ type: 'bool', value: true }), odd({ type: 'text', value: 'true' })), false);
  assert.equal(sameCall(odd({ type: 'bytes', hex: 'abcd' }), odd({ type: 'bytes', hex: 'abce' })), false);
  assert.equal(sameCall(odd({ type: 'other', label: 'map' }), odd({ type: 'other', label: 'vec' })), false);
  assert.equal(sameCall(odd({ type: 'other', label: 'map' }), odd({ type: 'other', label: 'map' })), true);
});

test('a value is written as it is: numbers whole, text in quotes, long addresses shortened', () => {
  assert.equal(describeValue({ type: 'int', value: -5n }), '-5');
  assert.equal(describeValue({ type: 'int', value: (1n << 127n) - 1n }), '170141183460469231731687303715884105727');
  assert.equal(describeValue({ type: 'text', value: 'a "b"\n' }), '"a \\"b\\"\\n"');
  assert.equal(describeValue({ type: 'text', value: '' }), '""');
  assert.equal(describeValue({ type: 'bool', value: false }), 'false');
  assert.equal(describeValue({ type: 'bytes', hex: '' }), '0 bytes');
  assert.equal(describeValue({ type: 'bytes', hex: '00'.repeat(32) }), '32 bytes');
  assert.equal(describeValue({ type: 'address', value: ACCOUNT }), short(ACCOUNT));
  assert.equal(describeValue({ type: 'address', value: 'GSHORT' }), 'GSHORT');
  assert.equal(describeCall({ contract: SOME_CONTRACT, fn: 'ping', args: [], sub: [] }), `ping() on contract ${short(SOME_CONTRACT)}`);
});

test('reading a transfer by itself: only the exact shape, the smallest amount included, the token named when it is listed', () => {
  assert.equal(readTransfer(null, [XLM]), null);
  assert.deepEqual(readTransfer(transferCall(OTHER_WALLET, ACCOUNT, 1n), [XLM]), { token: XLM, tokenContract: XLM.contract, from: OTHER_WALLET, to: ACCOUNT, units: 1n });
  assert.equal(readTransfer(transferCall(WALLET, ACCOUNT, 1n), [])?.token, null);
  assert.equal(readTransfer(transferCall(WALLET, ACCOUNT, 1n, XLM.contract.toLowerCase()), [XLM])?.token, null);
  // To itself is still a transfer: whether that makes sense is for the risk rules.
  assert.equal(readTransfer(transferCall(WALLET, WALLET, 1n), [XLM])?.to, WALLET);
  const good = transferCall(WALLET, ACCOUNT, 1n);
  const shapes: Invocation[] = [
    { ...good, args: [...good.args, { type: 'int', value: 1n }] },
    { ...good, args: [{ type: 'bytes', hex: 'ab' }, good.args[1]!, good.args[2]!] },
    { ...good, args: [good.args[0]!, good.args[1]!, { type: 'text', value: '1' }] },
    { ...good, args: [good.args[0]!, good.args[1]!, { type: 'other', label: 'i128' }] },
    { ...good, args: [good.args[0]!, good.args[1]!, { type: 'bool', value: true }] },
    { ...good, fn: 'Transfer' },
    { ...good, fn: 'transfer ' },
  ];
  for (const call of shapes) assert.equal(readTransfer(call, [XLM]), null, describeCall(call));
});

test('what cannot be explained is said first, before who else must approve', () => {
  const simulation: SimulationRecord = { ...recordedTransfer(), call: swap, auth: [{ signer: OTHER_ACCOUNT, root: swap }, { signer: WALLET, root: null }] };
  const summary = decodeSimulation(simulation, context);
  assert.equal(summary.kind, 'unknown');
  assert.deepEqual(summary.unverified, [
    `The wallet cannot explain this call: ${describeCall(swap)}.`,
    `Another address must also approve: ${short(OTHER_ACCOUNT)}.`,
  ]);
  assert.deepEqual(summary.approvals, ['Something that is not a contract call']);
  const none = decodeSimulation({ ...simulation, call: null }, context);
  assert.equal(none.unverified[0], 'This is not a contract call the wallet can explain.');
});

test('an approval by someone else does not stand in for the wallet\'s own', () => {
  const simulation = recordedTransfer();
  simulation.auth = [{ signer: OTHER_WALLET, root: transferCall(WALLET, ACCOUNT, PAY) }];
  const summary = decodeSimulation(simulation, context);
  assert.equal(summary.kind, 'transfer');
  assert.deepEqual(summary.approvals, []);
  assert.equal(summary.unverified.length, 2);
  assert.match(summary.unverified[0] ?? '', /Another address must also approve/);
  assert.match(summary.unverified[1] ?? '', /does not ask this wallet to approve the payment/);
});

test('an approval that is the payment in everything but one detail is flagged', () => {
  const almost: Invocation[] = [
    transferCall(WALLET, ACCOUNT, PAY, SOME_CONTRACT),
    transferCall(OTHER_WALLET, ACCOUNT, PAY),
    transferCall(WALLET, ACCOUNT, PAY + 1n),
    { ...transferCall(WALLET, ACCOUNT, PAY), fn: 'transfer_from' },
    { ...transferCall(WALLET, ACCOUNT, PAY), args: [...transferCall(WALLET, ACCOUNT, PAY).args, { type: 'int', value: 0n }] },
    { ...transferCall(WALLET, ACCOUNT, PAY), args: [{ type: 'address', value: WALLET }, { type: 'address', value: ACCOUNT }, { type: 'text', value: '125000000' }] },
  ];
  for (const root of almost) {
    const simulation = recordedTransfer();
    simulation.auth = [{ signer: WALLET, root }];
    const unverified = decodeSimulation(simulation, context).unverified;
    assert.equal(unverified.length, 1, describeCall(root));
    assert.equal(unverified[0], `The wallet is asked to approve something other than the payment: ${describeCall(root)}.`);
  }
});

test('the payment approved twice is flagged once, as more than one thing', () => {
  const simulation = recordedTransfer();
  simulation.auth = [...simulation.auth, ...simulation.auth];
  const summary = decodeSimulation(simulation, context);
  assert.deepEqual(summary.unverified, ['The wallet is asked to approve more than one thing.']);
  assert.equal(summary.approvals.length, 2);
});

test('a movement that is the payment in everything but one detail does not count as the payment', () => {
  const almost = [
    { token: SOME_CONTRACT, from: WALLET, to: ACCOUNT, units: PAY },
    { token: XLM.contract, from: OTHER_WALLET, to: ACCOUNT, units: PAY },
    { token: XLM.contract, from: WALLET, to: OTHER_ACCOUNT, units: PAY },
    { token: XLM.contract, from: ACCOUNT, to: WALLET, units: PAY },
    { token: XLM.contract, from: WALLET, to: ACCOUNT, units: PAY - 1n },
  ];
  for (const move of almost) {
    const unverified = decodeSimulation({ ...recordedTransfer(), moves: [move] }, context).unverified;
    assert.equal(unverified.length, 2);
    assert.equal(unverified[0], 'The simulation does not show the payment itself.');
    assert.equal(unverified[1], `The simulation also moves ${move.units} units of ${short(move.token)} from ${short(move.from)} to ${short(move.to)}.`);
  }
  // Beside the payment, each further movement gets its own line.
  const more = decodeSimulation({ ...recordedTransfer(), moves: [...(recordedTransfer().moves ?? []), almost[0]!, almost[3]!] }, context).unverified;
  assert.equal(more.length, 2);
});

test('several things wrong at once are all listed, none hides another', () => {
  const call = transferCall(OTHER_WALLET, ACCOUNT, PAY, SOME_CONTRACT);
  const simulation: SimulationRecord = { ...recordedTransfer(), call, auth: [{ signer: null, root: call }], moves: [] };
  const summary = decodeSimulation(simulation, context);
  assert.equal(summary.kind, 'transfer');
  assert.deepEqual(summary.transfer, { token: null, tokenContract: SOME_CONTRACT, from: OTHER_WALLET, to: ACCOUNT, units: PAY });
  assert.deepEqual(summary.unverified, [
    'The account that submits the transaction must also approve something.',
    `The payment is taken from ${short(OTHER_WALLET)}, not from this wallet.`,
    `The token contract ${short(SOME_CONTRACT)} is not on this wallet's token list.`,
    'The simulation does not ask this wallet to approve the payment.',
    'The simulation does not show the payment itself.',
  ]);
});

test('any call: an allowance of nothing, and one up to the last ledger number there is, are still read; a transfer of nothing is not', () => {
  const ending = decodeCall(recordedCall(approveCall(WALLET, SOME_CONTRACT, 0n, 0)), context);
  assert.equal(ending.kind, 'approve');
  assert.deepEqual([ending.approve?.units, ending.approve?.validUntilLedger], [0n, 0]);
  const longest = decodeCall(recordedCall(approveCall(WALLET, SOME_CONTRACT, 1n, 0xffff_ffff)), context);
  assert.equal(longest.approve?.validUntilLedger, 4_294_967_295);
  assert.equal(decodeCall(recordedCall(approveCall(WALLET, SOME_CONTRACT, 1n, -1)), context).kind, 'other');
  assert.equal(decodeCall(recordedCall(approveCall(WALLET, SOME_CONTRACT, (1n << 127n) - 1n, UNTIL)), context).approve?.units, (1n << 127n) - 1n);
  const nothing = decodeCall(recordedCall(transferCall(WALLET, ACCOUNT, 0n)), context);
  assert.equal(nothing.kind, 'other');
  assert.equal(nothing.transfer, null);
});

test('any call: a call to the wallet itself carries no payment and no allowance, whatever it looks like', () => {
  const asTransfer = decodeCall(recordedCall(transferCall(WALLET, ACCOUNT, 5n, WALLET)), context);
  assert.deepEqual([asTransfer.kind, asTransfer.transfer, asTransfer.approve], ['wallet', null, null]);
  const asApprove = decodeCall(recordedCall(approveCall(WALLET, SOME_CONTRACT, 5n, UNTIL, WALLET)), context);
  assert.deepEqual([asApprove.kind, asApprove.transfer, asApprove.approve], ['wallet', null, null]);
  // Which wallet that is comes from the context alone.
  assert.equal(decodeCall(recordedCall(walletCall('add_signer')), { wallet: OTHER_WALLET, tokens: [XLM] }).kind, 'other');
});

test('any call: the wallet approves the call exactly once or not at all, whoever else signs', () => {
  const also = decodeCall({ ...recordedCall(swap), auth: [{ signer: OTHER_ACCOUNT, root: swap }, { signer: WALLET, root: swap }] }, context);
  assert.equal(also.approvesTheCall, true);
  assert.deepEqual(also.otherSigners, [OTHER_ACCOUNT]);
  assert.deepEqual(also.approvals, [describeCall(swap)]);
  const withMore = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: WALLET, root: null }] }, context);
  assert.equal(withMore.approvesTheCall, false);
  assert.deepEqual(withMore.otherApprovals, ['Something that is not a contract call']);
  const typed = { ...swap, args: [swap.args[0]!, { type: 'text' as const, value: '5' }] };
  const nearly = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: typed }] }, context);
  assert.equal(nearly.approvesTheCall, false);
  assert.deepEqual(nearly.otherApprovals, [describeCall(typed)]);
});

test('any call: calls beneath an approval are listed in reading order, those beneath someone else\'s approval are not the wallet\'s', () => {
  const leaf = (fn: string): Invocation => ({ contract: SOME_CONTRACT, fn, args: [], sub: [] });
  const tree: Invocation = { ...swap, sub: [{ ...leaf('a'), sub: [leaf('a1'), { ...leaf('a2'), sub: [leaf('a2x')] }] }, leaf('b')] };
  const summary = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: tree }, { signer: WALLET, root: { ...leaf('second'), sub: [leaf('c')] } }] }, context);
  assert.deepEqual(summary.furtherCalls.map((line) => line.slice(0, line.indexOf('('))), ['a', 'a1', 'a2', 'a2x', 'b', 'c']);
  assert.equal(summary.approvesTheCall, false);
  assert.equal(summary.touchesWallet, false);
  const theirs = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: OTHER_ACCOUNT, root: { ...swap, sub: [walletCall('add_signer')] } }] }, context);
  assert.deepEqual(theirs.furtherCalls, []);
  assert.equal(theirs.touchesWallet, false);
  assert.deepEqual(theirs.otherSigners, [OTHER_ACCOUNT]);
});

test('any call: an approval that is itself a call to the wallet is found, also when the transaction calls something else', () => {
  const direct = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: walletCall('upgrade') }] }, context);
  assert.equal(direct.kind, 'other');
  assert.equal(direct.touchesWallet, true);
  assert.deepEqual(direct.otherApprovals, [describeCall(walletCall('upgrade'))]);
  const second = decodeCall({ ...recordedCall(swap), auth: [{ signer: WALLET, root: swap }, { signer: WALLET, root: { ...swap, sub: [{ ...swap, sub: [walletCall('execute')] }] } }] }, context);
  assert.equal(second.touchesWallet, true);
  assert.equal(second.furtherCalls.length, 2);
});

test('any call: a movement from the wallet to itself leaves and does not arrive, and movements between others are neither', () => {
  const record = { ...recordedCall(swap), moves: [
    { token: XLM.contract, from: WALLET, to: WALLET, units: 3n },
    { token: XLM.contract, from: OTHER_WALLET, to: OTHER_ACCOUNT, units: 4n },
  ] };
  const summary = decodeCall(record, context);
  assert.deepEqual(summary.leaving.map((move) => move.units), [3n]);
  assert.deepEqual(summary.arriving, []);
  const empty = decodeCall({ ...recordedCall(swap), moves: [] }, context);
  assert.deepEqual([empty.movesKnown, empty.leaving.length, empty.arriving.length], [true, 0, 0]);
});

test('every function of the wallet the app knows has its own words, and names that only look known do not', () => {
  const known = ['add_context_rule', 'remove_context_rule', 'update_context_rule_name', 'update_context_rule_valid_until', 'add_signer', 'remove_signer', 'add_policy', 'remove_policy', 'upgrade', 'execute'];
  const words = known.map(describeWalletCall);
  assert.equal(new Set(words).size, known.length);
  for (const text of words) assert.doesNotMatch(text, /own function/);
  for (const fn of ['__proto__', 'toString', 'hasOwnProperty', 'Add_Signer', 'add_signer ', '']) {
    assert.equal(describeWalletCall(fn), `calls the wallet's own function "${fn}"`);
  }
});
