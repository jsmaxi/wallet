// Builds the data of one contract call by hand, the way a site hands it to a wallet: one
// "operation" in the network's binary format (XDR), as base64. No library is loaded for it.
// Only what this demo needs is here: addresses, whole numbers, a symbol, bytes and a list.

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
// The first byte of an address says what it is.
const ACCOUNT = 6 << 3; // G…
const CONTRACT = 2 << 3; // C…

/** The check value at the end of every address (CRC-16, XModem). */
function checksum(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** An address as text (G… or C…) into its kind and its 32 bytes. Throws when it is not one. */
export function readAddress(text) {
  if (typeof text !== 'string' || !/^[GC][A-Z2-7]{55}$/.test(text)) throw new Error('Not an account or contract address.');
  const bytes = new Uint8Array(35);
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const letter of text) {
    value = (value << 5) | BASE32.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (value >> bits) & 0xff;
      value &= (1 << bits) - 1; // keep only what has not been used yet
    }
  }
  const expected = checksum(bytes.subarray(0, 33));
  if (bytes[33] !== (expected & 0xff) || bytes[34] !== expected >> 8) throw new Error('The address has a typing error in it.');
  if (bytes[0] !== ACCOUNT && bytes[0] !== CONTRACT) throw new Error('Not an account or contract address.');
  return { kind: bytes[0] === ACCOUNT ? 'account' : 'contract', bytes: bytes.slice(1, 33) };
}

// --- The binary format: everything is a multiple of four bytes, numbers are big-endian. ---

const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const u32 = (number) => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, number);
  return out;
};
const u64 = (number) => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt.asUintN(64, number));
  return out;
};
/** Bytes of any length: the length, the bytes, then zeros up to a multiple of four. */
const sized = (bytes) => join(u32(bytes.length), bytes, new Uint8Array((4 - (bytes.length % 4)) % 4));
const text = (value) => sized(new TextEncoder().encode(value));

/** An address inside a call. */
function address(value) {
  const read = readAddress(value);
  // 0: an account, named by its key (key kind 0). 1: a contract, named by its id.
  return read.kind === 'account' ? join(u32(0), u32(0), read.bytes) : join(u32(1), read.bytes);
}

// The kinds of value a contract call can carry, by their number in the format.
export const value = {
  u32: (number) => join(u32(3), u32(number)),
  /** A whole number of up to 128 bits, as the token contracts count amounts. */
  i128: (number) => join(u32(10), u64(BigInt(number) >> 64n), u64(BigInt(number))),
  bytes: (bytes) => join(u32(13), sized(bytes)),
  symbol: (name) => join(u32(15), text(name)),
  /** A list of values. The 1 says the list is there. */
  list: (items) => join(u32(16), u32(1), u32(items.length), ...items),
  address: (text) => join(u32(18), address(text)),
};

/**
 * One operation that calls `fn` of `contract` with `args`: no sender of its own and no approvals
 * attached. The wallet adds those. Returns base64.
 */
export function callOperation(contract, fn, args) {
  const bytes = join(
    u32(0), // no sender of its own
    u32(24), // the kind of operation: call a contract
    u32(0), // the kind of call: a function of an existing contract
    address(contract), text(fn), u32(args.length), ...args,
    u32(0), // no approvals attached
  );
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** The largest amount a token contract can count. */
export const LARGEST_AMOUNT = (1n << 127n) - 1n;
