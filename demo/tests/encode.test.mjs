// Tests for the demo site's hand-made encoder. Node's built-in modules only.
// Run from the repository root: node --test "demo/tests/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LARGEST_AMOUNT, callOperation, previewEnvelope, readAddress, readNumber, value } from '../dapp/encode.js';

// Two addresses anyone can look up: the account whose key is all zeros, which nobody holds,
// and XLM as a token contract on the test network.
const ZERO_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const XLM = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const XLM_HEX = 'd7928b72c2703ccfeaf7eb9ff4ef4d504a55a8b979fc9b450ea2c842b4d1ce61';

const hex = (bytes) => Buffer.from(bytes).toString('hex');
const base64 = (bytes) => Buffer.from(bytes).toString('base64');
const fromBase64 = (text) => new Uint8Array(Buffer.from(text, 'base64'));

// An address written out by a second, independent routine, so that the reader is not checked against itself.
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function crc16(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    for (let bit = 7; bit >= 0; bit--) {
      const top = (crc >> 15) & 1;
      crc = ((crc << 1) | ((byte >> bit) & 1)) & 0xffff;
      if (top) crc ^= 0x1021;
    }
  }
  for (let i = 0; i < 16; i++) {
    const top = (crc >> 15) & 1;
    crc = (crc << 1) & 0xffff;
    if (top) crc ^= 0x1021;
  }
  return crc;
}
function writeAddress(version, body) {
  const head = Uint8Array.from([version, ...body]);
  const check = crc16(head);
  const all = Uint8Array.from([...head, check & 0xff, check >> 8]);
  let bits = '';
  for (const byte of all) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let at = 0; at < bits.length; at += 5) out += BASE32[parseInt(bits.slice(at, at + 5), 2)];
  return out;
}
const ACCOUNT = 6 << 3;
const CONTRACT = 2 << 3;
const filled = (byte) => new Uint8Array(32).fill(byte);

test('address: the two well-known addresses are read as what they are', () => {
  assert.deepEqual(readAddress(ZERO_ACCOUNT), { kind: 'account', bytes: new Uint8Array(32) });
  const xlm = readAddress(XLM);
  assert.equal(xlm.kind, 'contract');
  assert.equal(hex(xlm.bytes), XLM_HEX);
  assert.equal(xlm.bytes.length, 32);
});

test('address: the independent writer agrees with the well-known addresses', () => {
  assert.equal(writeAddress(ACCOUNT, new Uint8Array(32)), ZERO_ACCOUNT);
  assert.equal(writeAddress(CONTRACT, Buffer.from(XLM_HEX, 'hex')), XLM);
});

test('address: any 32 bytes come back as written, as an account and as a contract', () => {
  const bodies = [filled(0), filled(1), filled(0x7f), filled(0x80), filled(0xff), Uint8Array.from({ length: 32 }, (_, i) => i * 8 + 3), Uint8Array.from({ length: 32 }, (_, i) => 255 - i * 7)];
  for (const body of bodies) {
    const account = readAddress(writeAddress(ACCOUNT, body));
    assert.equal(account.kind, 'account');
    assert.equal(hex(account.bytes), hex(body));
    const contract = readAddress(writeAddress(CONTRACT, body));
    assert.equal(contract.kind, 'contract');
    assert.equal(hex(contract.bytes), hex(body));
  }
});

test('address: one changed letter is a typing error', () => {
  for (const good of [ZERO_ACCOUNT, XLM]) {
    for (const at of [1, 7, 20, 40, 54, 55]) {
      const other = good[at] === 'B' ? 'C' : 'B';
      const changed = good.slice(0, at) + other + good.slice(at + 1);
      assert.throws(() => readAddress(changed), /typing error|Not an account or contract address/, `${good} at ${at}`);
    }
  }
  // Two letters swapped.
  const swapped = XLM.slice(0, 10) + XLM[11] + XLM[10] + XLM.slice(12);
  assert.notEqual(swapped, XLM);
  assert.throws(() => readAddress(swapped), /typing error/);
});

test('address: anything that is not 56 letters of the right alphabet starting with G or C is refused', () => {
  const refused = [
    '', 'G', ZERO_ACCOUNT.slice(0, 55), ZERO_ACCOUNT + 'A', ZERO_ACCOUNT.toLowerCase(), ' ' + ZERO_ACCOUNT, ZERO_ACCOUNT + '\n',
    ZERO_ACCOUNT.replace('A', '1'), ZERO_ACCOUNT.replace('A', '0'), ZERO_ACCOUNT.replace('A', '8'), ZERO_ACCOUNT.replace('A', '='),
    'M' + ZERO_ACCOUNT.slice(1), 'S' + ZERO_ACCOUNT.slice(1), 'T' + ZERO_ACCOUNT.slice(1), 'X' + ZERO_ACCOUNT.slice(1),
  ];
  for (const text of refused) assert.throws(() => readAddress(text), /Not an account or contract address/, JSON.stringify(text));
  for (const notText of [undefined, null, 7, {}, [], [ZERO_ACCOUNT], new String(ZERO_ACCOUNT)]) {
    assert.throws(() => readAddress(notText), /Not an account or contract address/);
  }
});

test('address: a correct check value on another kind of address does not make it an account or a contract', () => {
  // Kinds whose text also starts with G or C: the letter covers eight kinds, and only one of each is meant.
  for (const version of [ACCOUNT + 1, ACCOUNT + 7, CONTRACT + 1, CONTRACT + 7]) {
    const text = writeAddress(version, filled(5));
    assert.match(text, /^[GC]/);
    assert.throws(() => readAddress(text), /Not an account or contract address/, text);
  }
  // A secret key in its text form starts with S and is refused before anything is read.
  const secretShaped = writeAddress(18 << 3, filled(5));
  assert.match(secretShaped, /^S/);
  assert.throws(() => readAddress(secretShaped), /Not an account or contract address/);
});

test('value: a small whole number is its kind and four bytes', () => {
  assert.equal(hex(value.u32(0)), '0000000300000000');
  assert.equal(hex(value.u32(5)), '0000000300000005');
  assert.equal(hex(value.u32(1234)), '00000003000004d2');
  assert.equal(hex(value.u32(0xffffffff)), '00000003ffffffff');
});

test('value: an amount is its kind and sixteen bytes, high half first', () => {
  assert.equal(hex(value.i128(0n)), '0000000a' + '00'.repeat(16));
  assert.equal(hex(value.i128(1n)), '0000000a' + '00'.repeat(15) + '01');
  assert.equal(hex(value.i128(20_000_000n)), '0000000a' + '00'.repeat(12) + '01312d00');
  assert.equal(hex(value.i128(1n << 64n)), '0000000a' + '00'.repeat(7) + '01' + '00'.repeat(8));
  assert.equal(hex(value.i128((1n << 64n) - 1n)), '0000000a' + '00'.repeat(8) + 'ff'.repeat(8));
  assert.equal(hex(value.i128(LARGEST_AMOUNT)), '0000000a' + '7f' + 'ff'.repeat(15));
  // A plain number is taken as well as a big one.
  assert.equal(hex(value.i128(7)), hex(value.i128(7n)));
});

test('value: amounts below zero are written in two\'s complement', () => {
  assert.equal(hex(value.i128(-1n)), '0000000a' + 'ff'.repeat(16));
  assert.equal(hex(value.i128(-2n)), '0000000a' + 'ff'.repeat(15) + 'fe');
  assert.equal(hex(value.i128(-(1n << 64n))), '0000000a' + 'ff'.repeat(8) + '00'.repeat(8));
  assert.equal(hex(value.i128(-(1n << 127n))), '0000000a' + '80' + '00'.repeat(15));
});

test('value: the largest amount is the largest a signed 128-bit number holds', () => {
  assert.equal(LARGEST_AMOUNT, 170141183460469231731687303715884105727n);
  assert.equal(LARGEST_AMOUNT + 1n, 1n << 127n);
});

test('value: text and bytes are filled up with zeros to a multiple of four', () => {
  assert.equal(hex(value.symbol('')), '0000000f' + '00000000');
  assert.equal(hex(value.symbol('a')), '0000000f' + '00000001' + '61000000');
  assert.equal(hex(value.symbol('ab')), '0000000f' + '00000002' + '61620000');
  assert.equal(hex(value.symbol('abc')), '0000000f' + '00000003' + '61626300');
  assert.equal(hex(value.symbol('abcd')), '0000000f' + '00000004' + '61626364');
  assert.equal(hex(value.symbol('abcde')), '0000000f' + '00000005' + '6162636465000000');
  assert.equal(hex(value.bytes(new Uint8Array(0))), '0000000d' + '00000000');
  assert.equal(hex(value.bytes(Uint8Array.from([1, 2, 3]))), '0000000d' + '00000003' + '01020300');
  assert.equal(hex(value.bytes(filled(9))), '0000000d' + '00000020' + '09'.repeat(32));
  for (let length = 0; length <= 9; length++) {
    assert.equal(value.bytes(new Uint8Array(length)).length % 4, 0, `bytes of length ${length}`);
    assert.equal(value.symbol('x'.repeat(length)).length % 4, 0, `symbol of length ${length}`);
  }
});

test('value: a list says that it is there, how many it holds, and then holds them in order', () => {
  assert.equal(hex(value.list([])), '00000010' + '00000001' + '00000000');
  assert.equal(hex(value.list([value.u32(7)])), '00000010' + '00000001' + '00000001' + '0000000300000007');
  const two = value.list([value.u32(7), value.symbol('ab')]);
  assert.equal(hex(two), '00000010' + '00000001' + '00000002' + '0000000300000007' + '0000000f0000000261620000');
  // A list inside a list.
  assert.equal(hex(value.list([value.list([])])), '00000010' + '00000001' + '00000001' + '000000100000000100000000');
});

test('value: an account and a contract are written differently', () => {
  assert.equal(hex(value.address(ZERO_ACCOUNT)), '00000012' + '00000000' + '00000000' + '00'.repeat(32));
  assert.equal(hex(value.address(XLM)), '00000012' + '00000001' + XLM_HEX);
  assert.equal(value.address(ZERO_ACCOUNT).length, 44);
  assert.equal(value.address(XLM).length, 40);
  assert.throws(() => value.address('nonsense'), /Not an account or contract address/);
  assert.throws(() => value.address(XLM.slice(0, 55) + 'A'), /typing error/);
});

// The three texts below were decoded with the Stellar command line tool
// (stellar xdr decode --type Operation, and --type TransactionEnvelope for the last),
// which read them as the calls the tests name.
test('operation: a permission call matches the bytes the network\'s own tool reads', () => {
  const made = callOperation(XLM, 'approve', [value.address(XLM), value.address(ZERO_ACCOUNT), value.i128(20_000_000n), value.u32(1234)]);
  assert.equal(made, 'AAAAAAAAABgAAAAAAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAB2FwcHJvdmUAAAAABAAAABIAAAAB15KLcsJwPM/q9+uf9O9NUEpVqLl5/JtFDqLIQrTRzmEAAAASAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAoAAAAAAAAAAAAAAAABMS0AAAAAAwAABNIAAAAA');
});

test('operation: every kind of value in one call matches the bytes the network\'s own tool reads', () => {
  const made = callOperation(XLM, 'odd', [value.i128(-1n), value.symbol('abcde'), value.bytes(Uint8Array.from([1, 2, 3])), value.list([value.u32(7), value.symbol('ab')]), value.i128(LARGEST_AMOUNT)]);
  assert.equal(made, 'AAAAAAAAABgAAAAAAAAAAdeSi3LCcDzP6vfrn/TvTVBKVai5efybRQ6iyEK00c5hAAAAA29kZAAAAAAFAAAACv////////////////////8AAAAPAAAABWFiY2RlAAAAAAAADQAAAAMBAgMAAAAAEAAAAAEAAAACAAAAAwAAAAcAAAAPAAAAAmFiAAAAAAAKf////////////////////wAAAAA=');
});

test('preview: a balance question matches the bytes the network\'s own tool reads', () => {
  const made = previewEnvelope(XLM, 'balance', [value.address(ZERO_ACCOUNT)]);
  assert.equal(made, 'AAAAAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGQAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAYAAAAAAAAAAHXkotywnA8z+r365/0701QSlWouXn8m0UOoshCtNHOYQAAAAdiYWxhbmNlAAAAAAEAAAASAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==');
});

test('operation: it names no sender, calls one function of one contract and carries no approval', () => {
  const bytes = fromBase64(callOperation(XLM, 'claim', [value.address(XLM)]));
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0), 0, 'no sender of its own');
  assert.equal(view.getUint32(4), 24, 'the kind of operation');
  assert.equal(view.getUint32(8), 0, 'a call of an existing contract');
  assert.equal(view.getUint32(12), 1, 'the contract is named by its id');
  assert.equal(hex(bytes.subarray(16, 48)), XLM_HEX);
  assert.equal(view.getUint32(48), 5, 'the length of the function name');
  assert.equal(Buffer.from(bytes.subarray(52, 57)).toString(), 'claim');
  assert.equal(view.getUint32(60), 1, 'one value');
  assert.equal(view.getUint32(bytes.length - 4), 0, 'no approvals');
  assert.equal(bytes.length % 4, 0);
  assert.equal(bytes.length, 60 + 4 + 40 + 4);
});

test('operation: a call without values is still a whole operation', () => {
  const bytes = fromBase64(callOperation(XLM, 'decimals', []));
  // Three numbers on top, the contract, the name with its length, the count of values, the count of approvals.
  assert.equal(bytes.length, 12 + 36 + 12 + 4 + 4);
  assert.equal(new DataView(bytes.buffer).getUint32(bytes.length - 8), 0, 'no values');
});

test('operation: the contract must be a contract address that reads', () => {
  assert.throws(() => callOperation('nonsense', 'claim', []), /Not an account or contract address/);
  assert.throws(() => callOperation(XLM.slice(0, 55) + 'A', 'claim', []), /typing error/);
  assert.throws(() => previewEnvelope('', 'balance', []), /Not an account or contract address/);
});

test('preview: the envelope wraps exactly the operation, sent by nobody and signed by nobody', () => {
  const args = [value.address(ZERO_ACCOUNT), value.i128(5n)];
  const envelope = fromBase64(previewEnvelope(XLM, 'quote', args));
  const operation = fromBase64(callOperation(XLM, 'quote', args));
  const view = new DataView(envelope.buffer);
  assert.equal(view.getUint32(0), 2, 'a transaction of the current kind');
  assert.equal(hex(envelope.subarray(8, 40)), '00'.repeat(32), 'the all-zero account');
  assert.equal(view.getUint32(40), 100, 'the fee offered');
  assert.equal(view.getUint32(60), 1, 'one operation');
  assert.equal(hex(envelope.subarray(64, 64 + operation.length)), hex(operation));
  assert.equal(envelope.length, 64 + operation.length + 8);
  assert.equal(view.getUint32(envelope.length - 4), 0, 'no signatures');
});

test('number: an amount written by the encoder is read back, at every size and sign', () => {
  const amounts = [0n, 1n, 9n, 20_000_000n, (1n << 63n) - 1n, 1n << 63n, (1n << 64n) - 1n, 1n << 64n, (1n << 64n) + 1n, LARGEST_AMOUNT, -1n, -2n, -(1n << 63n), -(1n << 64n), -(1n << 127n)];
  for (const amount of amounts) assert.equal(readNumber(base64(value.i128(amount))), amount, String(amount));
});

test('number: anything that is not one amount is refused', () => {
  assert.throws(() => readNumber(base64(value.u32(5))), /Not a number of the expected kind/);
  assert.throws(() => readNumber(base64(value.symbol('abcdefghijkl'))), /Not a number of the expected kind/, 'twenty bytes of another kind');
  assert.throws(() => readNumber(base64(value.address(XLM))), /Not a number of the expected kind/);
  assert.throws(() => readNumber(base64(value.i128(5n).subarray(0, 19))), /Not a number of the expected kind/);
  assert.throws(() => readNumber(base64(Uint8Array.from([...value.i128(5n), 0, 0, 0, 0]))), /Not a number of the expected kind/);
  assert.throws(() => readNumber(''), /Not a number of the expected kind/);
  // The answer for "nothing": a kind and no more.
  assert.throws(() => readNumber('AAAAAQ=='), /Not a number of the expected kind/);
  assert.throws(() => readNumber('not base64!'));
});
