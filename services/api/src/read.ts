// Turns a request into the plain facts that `rules.ts` decides on.
// This is the only file that takes a request's transaction data apart. Anything it does not
// recognise is reported as "unsupported", so that the rules refuse it.
import { Address, StrKey, hash, scValToNative, xdr } from '@stellar/stellar-sdk';
import { MAX_APPROVALS, checkRequestSize } from './rules.ts';
import type { AuthFacts, CallFacts } from './rules.ts';

/** A request that cannot be read at all. */
export class BadRequest extends Error {}

export type ReadCall = {
  func: xdr.HostFunction;
  auth: xdr.SorobanAuthorizationEntry[];
  facts: CallFacts;
};

// The decoded values are read through these loose shapes. Every field is optional on purpose:
// a request can hold anything, and a missing part must lead to a refusal, never to a crash.
type Bytes = { toBytes(): Uint8Array };
type LooseAddress = { type?: string };
type LooseValue = {
  type?: string;
  address?: LooseAddress;
  vec?: LooseValue[] | null;
  map?: { key?: LooseValue; val?: LooseValue }[] | null;
  sym?: { toString(): string };
  bytes?: Bytes;
};
type LooseInvoke = {
  contractAddress?: LooseAddress;
  functionName?: { toString(): string };
  args?: LooseValue[];
  toXdr(): Uint8Array;
};
type LooseCreate = {
  contractIdPreimage?: { type?: string; fromAddress?: { address?: LooseAddress; salt?: Bytes } };
  executable?: { type?: string; wasmHash?: Bytes };
  constructorArgs?: LooseValue[];
  toXdr(): Uint8Array;
};
type LooseFunction = { type?: string; invokeContract?: LooseInvoke; createContractV2?: LooseCreate };
type LooseAuthorized = { type?: string; contractFn?: LooseInvoke; createContractV2HostFn?: LooseCreate };
type LooseAuth = {
  credentials?: { type?: string; address?: { address?: LooseAddress }; addressV2?: { address?: LooseAddress } };
  rootInvocation?: { function?: LooseAuthorized; subInvocations?: unknown[] };
};

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);

/** A plain account (G…) or contract (C…) address as text. Every other address form gives null. */
function plainAddress(address: LooseAddress | undefined, only?: 'contract'): string | null {
  const type = address?.type;
  if (type !== 'scAddressTypeContract' && (only === 'contract' || type !== 'scAddressTypeAccount')) return null;
  return Address.fromScAddress(address as never).toString();
}

function authFacts(entry: LooseAuth, isTheCall: (authorized: LooseAuthorized) => boolean): AuthFacts {
  const credentials = entry.credentials;
  const authorized = entry.rootInvocation?.function;
  const further = entry.rootInvocation?.subInvocations;
  let kind: AuthFacts['credentials'] = 'other';
  let address: string | null = null;
  if (credentials?.type === 'sorobanCredentialsAddress') {
    kind = 'address';
    address = plainAddress(credentials.address?.address);
  } else if (credentials?.type === 'sorobanCredentialsAddressV2') {
    kind = 'address-v2';
    address = plainAddress(credentials.addressV2?.address);
  } else if (credentials?.type === 'sorobanCredentialsSourceAccount') {
    kind = 'source-account';
  }
  return {
    credentials: kind,
    address,
    coversExactlyTheCall: authorized !== undefined && isTheCall(authorized),
    // An entry whose list cannot be read counts as having further calls, so it is refused.
    subInvocations: Array.isArray(further) ? further.length : 1,
  };
}

/** A call to a contract: a token transfer, a claim of test tokens, a permission, a swap, a wallet rule, or something else. */
function invokeFacts(invoke: LooseInvoke, auth: LooseAuth[]): CallFacts {
  const contract = plainAddress(invoke.contractAddress, 'contract');
  const functionName = invoke.functionName?.toString() ?? '';
  const args = invoke.args ?? [];
  const changesRules = functionName === 'add_context_rule' || functionName === 'remove_context_rule';
  if (contract === null || (functionName !== 'transfer' && functionName !== 'claim' && functionName !== 'approve' && functionName !== 'swap' && !changesRules)) {
    return { kind: 'other-call', contract, functionName };
  }
  const first = args[0];
  const firstAddress = first?.type === 'scvAddress' ? plainAddress(first.address, 'contract') : null;
  const wanted = invoke.toXdr();
  const authList = auth.map((entry) => authFacts(entry, (authorized) =>
    authorized.type === 'sorobanAuthorizedFunctionTypeContractFn'
    && authorized.contractFn !== undefined
    && sameBytes(authorized.contractFn.toXdr(), wanted)));
  if (changesRules) {
    // add_context_rule(context_type, name, valid_until, signers, policies): the policies are a
    // map from policy contract to the values it is set up with. remove_context_rule(id) has none.
    let policies: string[] | null = [];
    if (functionName === 'add_context_rule') {
      const last = args[4];
      const entries = last?.type === 'scvMap' ? last.map ?? [] : null;
      const read = entries === null ? null : entries.map((entry) => (entry.key?.type === 'scvAddress' ? plainAddress(entry.key.address, 'contract') : null));
      policies = read !== null && read.every((address): address is string => address !== null) ? read : null;
    }
    return { kind: 'wallet-rule', wallet: contract, functionName, argCount: args.length, policies, auth: authList };
  }
  if (functionName === 'swap') {
    // swap(user, sell, amount, min_out) on a pool. Whether the pool is one the sponsor pays for is for the rules.
    return { kind: 'swap', pool: contract, user: firstAddress, argCount: args.length, auth: authList };
  }
  if (functionName === 'approve') {
    return { kind: 'approve', token: contract, owner: firstAddress, argCount: args.length, auth: authList };
  }
  if (functionName === 'claim') {
    return { kind: 'claim', token: contract, to: firstAddress, argCount: args.length, auth: authList };
  }
  return { kind: 'transfer', token: contract, from: firstAddress, argCount: args.length, auth: authList };
}

function createWalletFacts(create: LooseCreate, auth: LooseAuth[]): CallFacts {
  const executable = create.executable;
  const preimage = create.contractIdPreimage;
  const from = preimage?.type === 'contractIdPreimageFromAddress' ? preimage.fromAddress : undefined;
  const args = create.constructorArgs ?? [];

  // The wallet code's constructor takes (signers, policies). The app creates a wallet with one
  // signer of the form External(verifier, key data), where key data is a 65-byte public key
  // followed by the passkey's identifier, and no policies.
  const signers = args.length === 2 && args[0]?.type === 'scvVec' ? args[0].vec ?? [] : null;
  const policies = args.length === 2 && args[1]?.type === 'scvMap' ? args[1].map ?? [] : null;
  const signer = signers?.length === 1 && signers[0]?.type === 'scvVec' ? signers[0].vec ?? [] : null;
  const isPasskey = signer !== null
    && signer.length === 3
    && signer[0]?.type === 'scvSymbol' && signer[0].sym?.toString() === 'External'
    && signer[1]?.type === 'scvAddress'
    && signer[2]?.type === 'scvBytes' && signer[2].bytes !== undefined;
  const keyData = isPasskey ? signer![2]!.bytes!.toBytes() : null;
  const keyLooksRight = keyData !== null && keyData.length > 65 && keyData[0] === 0x04;
  const salt = from?.salt?.toBytes();

  const wanted = create.toXdr();
  return {
    kind: 'create-wallet',
    code: executable?.type === 'contractExecutableWasm' && executable.wasmHash ? toHex(executable.wasmHash.toBytes()) : null,
    deployer: plainAddress(from?.address),
    onePasskeySigner: isPasskey && keyLooksRight && policies !== null,
    verifier: isPasskey ? plainAddress(signer![1]!.address, 'contract') : null,
    saltMatchesPasskey: keyLooksRight && salt !== undefined && sameBytes(new Uint8Array(hash(keyData!.subarray(65) as never)), new Uint8Array(salt)),
    // Policies that cannot be read count as present, so the request is refused.
    policies: policies === null ? 1 : policies.length,
    auth: auth.map((entry) => authFacts(entry, (authorized) =>
      authorized.type === 'sorobanAuthorizedFunctionTypeCreateContractV2HostFn'
      && authorized.createContractV2HostFn !== undefined
      && sameBytes(authorized.createContractV2HostFn.toXdr(), wanted))),
  };
}

/** Reads `{func, auth}` as sent by the app. Throws `BadRequest` when it is not that. */
export function readCall(body: unknown): ReadCall {
  const input = (body !== null && typeof body === 'object' ? body : {}) as { func?: unknown; auth?: unknown };
  const size = checkRequestSize(input.func, input.auth);
  if (size === 'func') throw new BadRequest('"func" must be a base64 string.');
  if (size === 'auth') throw new BadRequest(`"auth" must be a list of at most ${MAX_APPROVALS} base64 strings.`);
  let func: xdr.HostFunction;
  let auth: xdr.SorobanAuthorizationEntry[];
  try {
    func = xdr.HostFunction.fromXdr(input.func as string, 'base64');
    auth = (input.auth as string[]).map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, 'base64'));
  } catch {
    throw new BadRequest('"func" or "auth" is not valid transaction data.');
  }

  const loose = func as unknown as LooseFunction;
  const looseAuth = auth as unknown as LooseAuth[];
  let facts: CallFacts;
  try {
    if (loose.type === 'hostFunctionTypeInvokeContract' && loose.invokeContract) {
      facts = invokeFacts(loose.invokeContract, looseAuth);
    } else if (loose.type === 'hostFunctionTypeCreateContractV2' && loose.createContractV2) {
      facts = createWalletFacts(loose.createContractV2, looseAuth);
    } else {
      facts = { kind: 'unsupported', what: String(loose.type ?? 'unknown') };
    }
  } catch {
    // Something in the data was not shaped as expected. Refuse rather than guess.
    facts = { kind: 'unsupported', what: 'unreadable' };
  }
  return { func, auth, facts };
}

/** Is a contract instance entry the network's built-in asset contract? False for uploaded code and for anything unreadable. */
export function isAssetInstance(entryValue: unknown): boolean {
  const executable = (entryValue as {
    contractData?: { val?: { instance?: { executable?: { type?: string } } } };
  } | null | undefined)?.contractData?.val?.instance?.executable;
  return executable?.type === 'contractExecutableStellarAsset';
}

/** The code hash (hex) held by a contract instance entry, or null when it is not uploaded code. */
export function codeOfInstance(entryValue: unknown): string | null {
  const executable = (entryValue as {
    contractData?: { val?: { type?: string; instance?: { executable?: { type?: string; wasmHash?: Bytes } } } };
  } | null | undefined)?.contractData?.val?.instance?.executable;
  if (executable?.type !== 'contractExecutableWasm' || !executable.wasmHash) return null;
  return toHex(new Uint8Array(executable.wasmHash.toBytes()));
}

/**
 * Does a failed preview show one of `contracts` failing with its own error number `code`?
 * The preview's error text only says that a wallet did not approve. Which contract refused,
 * and with which of its errors, is in the diagnostic events that come with it.
 */
export function contractRefused(events: unknown, contracts: string[], code: number): boolean {
  if (!Array.isArray(events)) return false;
  type LooseEvent = { event?: { contractId?: Bytes | null; body?: { v0?: { topics?: xdr.ScVal[] } } } };
  for (const item of events as LooseEvent[]) {
    try {
      const event = item.event;
      if (!event?.contractId || !contracts.includes(StrKey.encodeContract(event.contractId.toBytes() as never))) continue;
      for (const topic of event.body?.v0?.topics ?? []) {
        const value = scValToNative(topic) as { type?: unknown; code?: unknown } | null;
        if (value !== null && typeof value === 'object' && value.type === 'contract' && value.code === code) return true;
      }
    } catch { /* an event that cannot be read says nothing */ }
  }
  return false;
}
