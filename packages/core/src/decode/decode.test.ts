import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeSimulation, describeCall } from './index.ts';
import { ACCOUNT, OTHER_ACCOUNT, OTHER_WALLET, SOME_CONTRACT, WALLET, XLM, recordedTransfer, transferCall } from '../testing/fixtures.ts';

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
