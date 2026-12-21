// Turns the network's own preview of a transaction into plain statements: what is sent, to whom,
// and what the wallet's passkey is asked to approve. Whatever cannot be tied to that is listed
// as unverified. Nothing here guesses: an unknown shape stays unknown.
//
// The input is plain data. The app's network adapter produces it from a simulation.
import { truncateMiddle } from '../address/index.ts';
import type { TokenInfo } from '../network/index.ts';

export type PlainValue =
  | { type: 'address'; value: string }
  | { type: 'int'; value: bigint }
  | { type: 'text'; value: string }
  | { type: 'bool'; value: boolean }
  | { type: 'bytes'; hex: string }
  /** Anything else. Shown as it is and never interpreted. */
  | { type: 'other'; label: string };

/** One contract call, with the calls it is allowed to make in turn. */
export type Invocation = { contract: string; fn: string; args: PlainValue[]; sub: Invocation[] };

export type AuthRequest = {
  /** The address that has to approve. Null: the account that submits the transaction. */
  signer: string | null;
  /** What it approves. Null when that is not a contract call. */
  root: Invocation | null;
};

/** A token movement the simulation reported. */
export type TokenMove = { token: string; from: string; to: string; units: bigint };

export type SimulationRecord = {
  /** The call the transaction makes. Null when it is not a contract call. */
  call: Invocation | null;
  /** Every approval the transaction needs. */
  auth: AuthRequest[];
  /** Token movements seen in the simulation. Null when the network reported none that could be read. */
  moves: TokenMove[] | null;
  /** Network resource fee, in the native token's smallest units. */
  resourceFee: bigint;
  latestLedger: number;
};

export type TransferFacts = {
  /** The token, when it is on the wallet's list. */
  token: TokenInfo | null;
  tokenContract: string;
  from: string;
  to: string;
  units: bigint;
};

export type Summary = {
  kind: 'transfer' | 'unknown';
  transfer: TransferFacts | null;
  /** What this wallet's passkey is asked to approve, one line each. */
  approvals: string[];
  /** Everything that could not be tied to the transfer. Empty: all of it is accounted for. */
  unverified: string[];
};

export type DecodeContext = { wallet: string; tokens: TokenInfo[] };

/** Type and content as one text, so two values can be compared exactly. */
function valueKey(value: PlainValue): string {
  switch (value.type) {
    case 'address': return `address:${value.value}`;
    case 'text': return `text:${value.value}`;
    case 'int': return `int:${value.value}`;
    case 'bool': return `bool:${value.value}`;
    case 'bytes': return `bytes:${value.hex}`;
    case 'other': return `other:${value.label}`;
  }
}

/** The same contract, function and arguments. Calls beneath them are not compared. */
export function sameCall(a: Invocation, b: Invocation): boolean {
  return a.contract === b.contract && a.fn === b.fn && a.args.length === b.args.length
    && a.args.every((value, i) => valueKey(value) === valueKey(b.args[i] as PlainValue));
}

export function describeValue(value: PlainValue): string {
  switch (value.type) {
    case 'address': return truncateMiddle(value.value);
    case 'int': return value.value.toString();
    case 'text': return JSON.stringify(value.value);
    case 'bool': return value.value ? 'true' : 'false';
    case 'bytes': return `${value.hex.length / 2} bytes`;
    case 'other': return value.label;
  }
}

/** A call written out without interpreting it: `transfer(CABC…WXYZ, GDEF…STUV, 100)` on CTOK…ENXX. */
export function describeCall(call: Invocation): string {
  return `${call.fn}(${call.args.map(describeValue).join(', ')}) on contract ${truncateMiddle(call.contract)}`;
}

/** Reads a call as a token transfer, if it has exactly that shape (SEP-41 `transfer(from, to, amount)`). */
export function readTransfer(call: Invocation | null, tokens: TokenInfo[]): TransferFacts | null {
  if (!call || call.fn !== 'transfer' || call.args.length !== 3) return null;
  const [from, to, amount] = call.args as [PlainValue, PlainValue, PlainValue];
  if (from.type !== 'address' || to.type !== 'address' || amount.type !== 'int') return null;
  if (amount.value <= 0n) return null;
  return {
    token: tokens.find((token) => token.contract === call.contract) ?? null,
    tokenContract: call.contract,
    from: from.value,
    to: to.value,
    units: amount.value,
  };
}

export function decodeSimulation(simulation: SimulationRecord, context: DecodeContext): Summary {
  const { wallet, tokens } = context;
  const mine = simulation.auth.filter((request) => request.signer === wallet);
  const others = simulation.auth.filter((request) => request.signer !== wallet);
  const approvals = mine.map((request) => (request.root ? describeCall(request.root) : 'Something that is not a contract call'));
  const unverified: string[] = [];

  for (const request of others) {
    unverified.push(request.signer
      ? `Another address must also approve: ${truncateMiddle(request.signer)}.`
      : 'The account that submits the transaction must also approve something.');
  }

  const call = simulation.call;
  const transfer = readTransfer(call, tokens);
  if (!call || !transfer) {
    unverified.unshift(call ? `The wallet cannot explain this call: ${describeCall(call)}.` : 'This is not a contract call the wallet can explain.');
    return { kind: 'unknown', transfer: null, approvals, unverified };
  }

  if (transfer.from !== wallet) unverified.push(`The payment is taken from ${truncateMiddle(transfer.from)}, not from this wallet.`);
  if (!transfer.token) unverified.push(`The token contract ${truncateMiddle(transfer.tokenContract)} is not on this wallet's token list.`);

  // The passkey must be asked for exactly the transfer, once, and nothing beneath it.
  if (mine.length === 0) unverified.push('The simulation does not ask this wallet to approve the payment.');
  if (mine.length > 1) unverified.push('The wallet is asked to approve more than one thing.');
  for (const request of mine) {
    if (!request.root || !sameCall(request.root, call)) {
      unverified.push(`The wallet is asked to approve something other than the payment: ${request.root ? describeCall(request.root) : 'not a contract call'}.`);
    } else if (request.root.sub.length > 0) {
      unverified.push(`The approval also covers further calls: ${request.root.sub.map(describeCall).join('; ')}.`);
    }
  }

  // If the simulation reported token movements, they must be the payment and nothing else.
  if (simulation.moves) {
    const isPayment = (move: TokenMove) =>
      move.token === transfer.tokenContract && move.from === transfer.from && move.to === transfer.to && move.units === transfer.units;
    const payments = simulation.moves.filter(isPayment);
    if (payments.length === 0) unverified.push('The simulation does not show the payment itself.');
    if (payments.length > 1) unverified.push('The simulation shows the payment more than once.');
    for (const move of simulation.moves.filter((candidate) => !isPayment(candidate))) {
      unverified.push(`The simulation also moves ${move.units} units of ${truncateMiddle(move.token)} from ${truncateMiddle(move.from)} to ${truncateMiddle(move.to)}.`);
    }
  }

  return { kind: 'transfer', transfer, approvals, unverified };
}

// ---------------------------------------------------------------------------------------------
// Any single call, not just a payment the wallet built itself. Used for transactions that come
// from outside and for the wallet's own rule changes. Same principle: state what can be shown,
// list what cannot, guess nothing.
// ---------------------------------------------------------------------------------------------

/** A token allowance: `approve(from, spender, amount, expiration_ledger)`. */
export type ApproveFacts = {
  token: TokenInfo | null;
  tokenContract: string;
  owner: string;
  spender: string;
  units: bigint;
  /** Ledger after which the allowance ends. */
  validUntilLedger: number;
};

export type CallSummary = {
  /**
   * transfer / approve: the standard token calls, read in full.
   * wallet: a call to this wallet's own contract. Those change who can open it and what it allows.
   * other: a contract call the wallet cannot explain. none: not a contract call at all.
   */
  kind: 'transfer' | 'approve' | 'wallet' | 'other' | 'none';
  call: Invocation | null;
  transfer: TransferFacts | null;
  approve: ApproveFacts | null;
  /** What this wallet is asked to approve, one line per approval. */
  approvals: string[];
  /** True when the wallet is asked exactly once, for exactly the call itself. */
  approvesTheCall: boolean;
  /** Approvals asked of this wallet that are not the call itself. */
  otherApprovals: string[];
  /** Calls that an approval by this wallet also covers, at any depth. */
  furtherCalls: string[];
  /** True when any approval asked of this wallet, at any depth, is a call to the wallet's own contract. */
  touchesWallet: boolean;
  /** Addresses other than this wallet that must approve. Null: the account that submits the transaction. */
  otherSigners: (string | null)[];
  /** Token movements out of this wallet in the preview. */
  leaving: TokenMove[];
  /** Token movements into this wallet in the preview. */
  arriving: TokenMove[];
  /** False when the network reported no token movements that could be read. */
  movesKnown: boolean;
};

/** Reads a call as a token allowance, if it has exactly that shape (SEP-41 `approve`). */
function readApprove(call: Invocation | null, tokens: TokenInfo[]): ApproveFacts | null {
  if (!call || call.fn !== 'approve' || call.args.length !== 4) return null;
  const [owner, spender, amount, until] = call.args as [PlainValue, PlainValue, PlainValue, PlainValue];
  if (owner.type !== 'address' || spender.type !== 'address' || amount.type !== 'int' || until.type !== 'int') return null;
  if (amount.value < 0n || until.value < 0n || until.value > 0xffff_ffffn) return null;
  return {
    token: tokens.find((token) => token.contract === call.contract) ?? null,
    tokenContract: call.contract,
    owner: owner.value,
    spender: spender.value,
    units: amount.value,
    validUntilLedger: Number(until.value),
  };
}

/** Every call beneath a call, at any depth, in reading order. */
function below(call: Invocation): Invocation[] {
  return call.sub.flatMap((sub) => [sub, ...below(sub)]);
}

export function decodeCall(simulation: SimulationRecord, context: DecodeContext): CallSummary {
  const { wallet, tokens } = context;
  const call = simulation.call;
  const mine = simulation.auth.filter((request) => request.signer === wallet);
  const roots = mine.map((request) => request.root);

  // A payment or an allowance counts as such only when it is this wallet's own funds.
  let transfer = readTransfer(call, tokens);
  if (transfer && transfer.from !== wallet) transfer = null;
  let approve = readApprove(call, tokens);
  if (approve && approve.owner !== wallet) approve = null;

  const kind: CallSummary['kind'] = !call ? 'none' : call.contract === wallet ? 'wallet' : transfer ? 'transfer' : approve ? 'approve' : 'other';
  const approvesTheCall = call !== null && roots.length === 1 && roots[0] !== null && sameCall(roots[0] as Invocation, call);
  const nested = roots.flatMap((root) => (root ? below(root) : []));
  const moves = simulation.moves ?? [];

  return {
    kind,
    call,
    transfer: kind === 'transfer' ? transfer : null,
    approve: kind === 'approve' ? approve : null,
    approvals: roots.map((root) => (root ? describeCall(root) : 'Something that is not a contract call')),
    approvesTheCall,
    otherApprovals: roots
      .filter((root) => !(root && call && sameCall(root, call)))
      .map((root) => (root ? describeCall(root) : 'Something that is not a contract call')),
    furtherCalls: nested.map(describeCall),
    touchesWallet: [...roots, ...nested].some((item) => item !== null && item.contract === wallet),
    otherSigners: simulation.auth.filter((request) => request.signer !== wallet).map((request) => request.signer),
    leaving: moves.filter((move) => move.from === wallet),
    arriving: moves.filter((move) => move.to === wallet && move.from !== wallet),
    movesKnown: simulation.moves !== null,
  };
}

/** What the wallet's own functions do, in a few words. Anything else is named as it is. */
const WALLET_FUNCTIONS: Record<string, string> = {
  add_context_rule: 'adds a rule: a new key or a new permission',
  remove_context_rule: 'removes a rule',
  update_context_rule_name: 'renames a rule',
  update_context_rule_valid_until: 'changes the end date of a rule',
  add_signer: 'adds a key to a rule',
  remove_signer: 'removes a key from a rule',
  add_policy: 'adds a policy to a rule',
  remove_policy: 'removes a policy from a rule',
  upgrade: 'replaces the wallet\'s code',
  execute: 'makes the wallet call another contract in its own name',
};

/** A call to the wallet's own contract in plain words. */
export function describeWalletCall(fn: string): string {
  return Object.hasOwn(WALLET_FUNCTIONS, fn) ? (WALLET_FUNCTIONS[fn] as string) : `calls the wallet's own function "${fn}"`;
}
