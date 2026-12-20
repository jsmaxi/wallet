// Stellar "strkey" text encoding (SEP-23): base32 of [version byte | payload | CRC16], no padding.
// Written without dependencies so it can be tested and audited on its own.

export type StrKeyKind =
  | 'account'           // G…  ed25519 public key
  | 'muxedAccount'      // M…  account + 64-bit id
  | 'secretSeed'        // S…  ed25519 secret seed. Never an address.
  | 'preAuthTx'         // T…
  | 'hashX'             // X…
  | 'signedPayload'     // P…
  | 'contract'          // C…
  | 'muxedContract'     // W…  contract + 64-bit id
  | 'liquidityPool'     // L…
  | 'claimableBalance'; // B…

export type StrKeyProblem = 'empty' | 'characters' | 'length' | 'noncanonical' | 'version' | 'checksum' | 'payload';

export type DecodedStrKey =
  | { ok: true; kind: StrKeyKind; payload: Uint8Array }
  | { ok: false; problem: StrKeyProblem };

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const VERSION: Record<StrKeyKind, number> = {
  account: 6 << 3,
  muxedAccount: 12 << 3,
  secretSeed: 18 << 3,
  preAuthTx: 19 << 3,
  hashX: 23 << 3,
  signedPayload: 15 << 3,
  contract: 2 << 3,
  muxedContract: 22 << 3,
  liquidityPool: 11 << 3,
  claimableBalance: 1 << 3,
};

const KIND_BY_VERSION = new Map<number, StrKeyKind>(
  (Object.keys(VERSION) as StrKeyKind[]).map((kind) => [VERSION[kind], kind]),
);

/** CRC16-XMODEM, as used by strkey. */
export function crc16(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function decodeBase32(text: string): { bytes: Uint8Array } | { problem: StrKeyProblem } {
  const remainder = text.length % 8;
  for (const char of text) {
    if (!ALPHABET.includes(char)) return { problem: 'characters' };
  }
  // These lengths cannot come from whole bytes.
  if (remainder === 1 || remainder === 3 || remainder === 6) return { problem: 'length' };
  const bytes = new Uint8Array(Math.floor((text.length * 5) / 8));
  let held = 0;
  let heldBits = 0;
  let index = 0;
  for (const char of text) {
    held = (held << 5) | ALPHABET.indexOf(char);
    heldBits += 5;
    if (heldBits >= 8) {
      heldBits -= 8;
      bytes[index++] = (held >>> heldBits) & 0xff;
      held &= (1 << heldBits) - 1;
    }
  }
  // Left-over bits must be zero, otherwise two different texts would mean the same key.
  if (held !== 0) return { problem: 'noncanonical' };
  return { bytes };
}

function encodeBase32(bytes: Uint8Array): string {
  let text = '';
  let held = 0;
  let heldBits = 0;
  for (const byte of bytes) {
    held = (held << 8) | byte;
    heldBits += 8;
    while (heldBits >= 5) {
      heldBits -= 5;
      text += ALPHABET[(held >>> heldBits) & 31];
      held &= (1 << heldBits) - 1;
    }
  }
  if (heldBits > 0) text += ALPHABET[(held << (5 - heldBits)) & 31];
  return text;
}

function payloadIsWellFormed(kind: StrKeyKind, payload: Uint8Array): boolean {
  switch (kind) {
    case 'muxedAccount':
    case 'muxedContract':
      return payload.length === 40;                          // 32-byte key or hash, then 8-byte id
    case 'claimableBalance':
      return payload.length === 33 && payload[0] === 0;      // type byte (v0), then 32-byte hash
    case 'signedPayload': {
      if (payload.length < 40 || payload.length > 100) return false;
      const inner = ((payload[32] << 24) | (payload[33] << 16) | (payload[34] << 8) | payload[35]) >>> 0;
      if (inner < 1 || inner > 64) return false;
      const padded = (inner + 3) & ~3;
      if (payload.length !== 36 + padded) return false;
      for (let i = 36 + inner; i < payload.length; i++) if (payload[i] !== 0) return false;
      return true;
    }
    default:
      return payload.length === 32;
  }
}

/** Decodes and fully validates a strkey. The text must already be trimmed and upper case. */
export function decodeStrKey(text: string): DecodedStrKey {
  if (text.length === 0) return { ok: false, problem: 'empty' };
  const decoded = decodeBase32(text);
  if ('problem' in decoded) return { ok: false, problem: decoded.problem };
  const { bytes } = decoded;
  if (bytes.length < 3) return { ok: false, problem: 'length' };
  const kind = KIND_BY_VERSION.get(bytes[0]);
  if (!kind) return { ok: false, problem: 'version' };
  const body = bytes.subarray(0, bytes.length - 2);
  const expected = crc16(body);
  const found = bytes[bytes.length - 2] | (bytes[bytes.length - 1] << 8);   // stored low byte first
  if (expected !== found) return { ok: false, problem: 'checksum' };
  const payload = body.slice(1);
  if (!payloadIsWellFormed(kind, payload)) return { ok: false, problem: 'payload' };
  return { ok: true, kind, payload };
}

/** Encodes a payload as a strkey of the given kind. */
export function encodeStrKey(kind: StrKeyKind, payload: Uint8Array): string {
  if (!payloadIsWellFormed(kind, payload)) throw new RangeError(`payload has the wrong shape for a ${kind} strkey`);
  const body = new Uint8Array(1 + payload.length);
  body[0] = VERSION[kind];
  body.set(payload, 1);
  const checksum = crc16(body);
  const all = new Uint8Array(body.length + 2);
  all.set(body, 0);
  all[body.length] = checksum & 0xff;
  all[body.length + 1] = checksum >>> 8;
  return encodeBase32(all);
}
