// The one file in the app that talks to the Stellar SDK directly.
// Test network only: every address and passphrase comes from the engine's network settings.
import {
  Account, Address, BASE_FEE, Contract, FeeBumpTransaction, Keypair, Operation, StrKey, TransactionBuilder,
  contract, hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { LEDGERS_PER_DAY, TESTNET } from '@jayx/core';
import type {
  AuthRequest, HostCall, Invocation, LimitData, PastedFacts, PlainValue, RecipientKind, RuleSigner, SimulationRecord, Submitted, TokenMove,
  WalletRule,
} from '@jayx/core';

/** An error with a name the engine's error explainer recognises. */
const named = (name: string, message: string): Error => Object.assign(new Error(message), { name });

const BUSY = /queue full|retry later|too many requests|rate limit/i;

/**
 * The public test network sometimes answers "busy, retry later" to a read or a preview.
 * Such a call changed nothing, so it is simply made again: two more tries, a little apart.
 */
export async function retryWhenBusy<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const busy = BUSY.test(String((error as { message?: unknown } | null)?.message ?? error));
      if (!busy || attempt >= 2) throw error;
      await new Promise((resolve) => { setTimeout(resolve, 700 * (attempt + 1)); });
    }
  }
}

let server: rpc.Server | undefined;
const rpcServer = (): rpc.Server => (server ??= new rpc.Server(TESTNET.rpcUrl));

/** A new random account key. Used only for throwaway test accounts. */
export function newSecret(): string {
  return Keypair.random().secret();
}

export function addressOf(secret: string): string {
  return Keypair.fromSecret(secret).publicKey();
}

export async function accountExists(address: string): Promise<boolean> {
  try {
    await rpcServer().getAccount(address);
    return true;
  } catch (error) {
    if (/not found/i.test(String((error as { message?: unknown })?.message ?? error))) return false;
    throw error;
  }
}

/** Asks the test network's faucet to create and fund an account, and waits until the network shows it. */
export async function fundFromFaucet(address: string): Promise<void> {
  const response = await fetch(`${TESTNET.friendbotUrl}/?addr=${encodeURIComponent(address)}`);
  if (!response.ok) throw new Error(`The test faucet answered ${response.status}.`);
  // The faucet answers as soon as it has submitted. The account can take a ledger or two to appear.
  for (let attempt = 0; attempt < 10; attempt++) {
    if (await accountExists(address)) return;
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
  throw new Error('The test faucet answered, but the funded account did not appear.');
}

/** Signs a prepared transaction, submits it and waits until it is final. */
async function signAndWait(transaction: Parameters<rpc.Server['sendTransaction']>[0], signer: Keypair): Promise<Submitted> {
  transaction.sign(signer);
  const sent = await rpcServer().sendTransaction(transaction);
  if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') {
    // Refused at the door: it never entered the network.
    throw named('TransactionFailed', `The network did not accept the transaction (${sent.status}).`);
  }
  return waitForTransaction(sent.hash);
}

/**
 * Waits until a submitted transaction is final. From the moment a transaction is out,
 * anything short of a clear answer means the outcome is not known.
 */
export async function waitForTransaction(hash: string): Promise<Submitted> {
  let done: Awaited<ReturnType<rpc.Server['pollTransaction']>>;
  try {
    done = await rpcServer().pollTransaction(hash, { attempts: 40 });
  } catch (error) {
    throw named('OutcomeUnknown', `No answer about transaction ${hash}: ${String((error as { message?: unknown })?.message ?? error)}`);
  }
  if (done.status === 'FAILED') throw named('TransactionFailed', `Transaction ${hash} failed on the network.`);
  if (done.status !== 'SUCCESS') throw named('OutcomeUnknown', `Transaction ${hash} was not confirmed in time.`);
  return { hash, ledger: done.ledger };
}

/**
 * Puts one contract call on the network with `payerSecret` as the paying account,
 * and waits until it is final. The call's own authorizations are kept as they are.
 */
export async function submitHostCall(payerSecret: string, call: HostCall): Promise<Submitted> {
  const payer = Keypair.fromSecret(payerSecret);
  const source = await rpcServer().getAccount(payer.publicKey());
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeHostFunction({
      func: xdr.HostFunction.fromXdr(call.func, 'base64'),
      auth: call.auth.map((entry) => xdr.SorobanAuthorizationEntry.fromXdr(entry, 'base64')),
    }))
    .setTimeout(60)
    .build();
  // The preview adds the resource limits and the resource fee. Authorizations already on the call are not replaced.
  // It also runs the wallet's own signature check, so a call the wallet would refuse stops here, unsent.
  const preview = await rpcServer().simulateTransaction(transaction);
  if (rpc.Api.isSimulationError(preview)) {
    const said = String(preview.error).slice(0, 600);
    // The error itself only says that the wallet did not approve. Why is in the events that come with it.
    if (refusedByLimit((preview as { events?: unknown }).events)) {
      throw named('OverLimit', `The wallet's spending-limit contract refused the payment (contract error #${SPENDING_LIMIT_EXCEEDED}): ${said}`);
    }
    throw named('SimulationFailed', said);
  }
  if (rpc.Api.isSimulationRestore(preview)) {
    throw named('SimulationFailed', 'Some of the data this call needs has been archived by the network and has to be restored first.');
  }
  return signAndWait(rpc.assembleTransaction(transaction, preview).build(), payer);
}

/** The spending-limit contract's own error for "this payment is over the limit". */
const SPENDING_LIMIT_EXCEEDED = 3221;

/**
 * Did the wallet's spending-limit contract refuse the call? Read from the diagnostic events of
 * a failed preview: the contract that failed and its error code are named there and nowhere else.
 */
export function refusedByLimit(events: unknown): boolean {
  if (!Array.isArray(events)) return false;
  for (const item of events as LooseEvent[]) {
    try {
      const event = item.event;
      if (!event?.contractId || StrKey.encodeContract(event.contractId.toBytes() as never) !== TESTNET.spendingLimitPolicy) continue;
      for (const topic of event.body?.v0?.topics ?? []) {
        const value = scValToNative(topic) as { type?: unknown; code?: unknown } | null;
        if (value !== null && typeof value === 'object' && value.type === 'contract' && value.code === SPENDING_LIMIT_EXCEEDED) return true;
      }
    } catch { /* an event that cannot be read says nothing */ }
  }
  return false;
}

// Reading from a contract is done by simulating a call. A simulation needs a source account in
// its envelope but never charges or changes it, so the all-zero account is used: it belongs to no one.
const NOBODY = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

/** How much of a token an address holds, in the token's smallest units. Works for any token contract. */
export async function tokenBalance(tokenContract: string, owner: string): Promise<bigint> {
  const transaction = new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(tokenContract).call('balance', Address.fromString(owner).toScVal()))
    .setTimeout(30)
    .build();
  const simulation = await retryWhenBusy(() => rpcServer().simulateTransaction(transaction));
  if (rpc.Api.isSimulationError(simulation)) throw new Error(`The balance could not be read: ${simulation.error}`);
  const value = simulation.result?.retval;
  if (!value) throw new Error('The balance could not be read: the network returned no value.');
  return BigInt(scValToNative(value));
}

/** Whole XLM that one "Get test funds" request adds. */
export const TEST_FUNDS_XLM = 1000;

/**
 * Sends test XLM to an address. The faucet cannot pay a wallet contract directly, so a
 * throwaway account is made, the faucet funds it, and it passes the amount on.
 * Its key is dropped afterwards. The rest of its test funds are simply left behind.
 */
export async function sendTestFunds(to: string): Promise<Submitted> {
  const xlm = TESTNET.tokens.find((token) => token.native);
  if (!xlm) throw new Error('This network has no native token configured.');
  const helper = Keypair.random();
  await fundFromFaucet(helper.publicKey());
  const source = await rpcServer().getAccount(helper.publicKey());
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(xlm.contract).call(
      'transfer',
      Address.fromString(helper.publicKey()).toScVal(),
      Address.fromString(to).toScVal(),
      nativeToScVal(BigInt(TEST_FUNDS_XLM) * 10n ** BigInt(xlm.decimals), { type: 'i128' }),
    ))
    .setTimeout(60)
    .build();
  // The helper is both the sender and the paying account, so its transaction signature covers the transfer.
  return signAndWait(await rpcServer().prepareTransaction(transaction), helper);
}

/** Whole tokens that one claim of the test token adds. The amount is fixed in the token's contract. */
export const TEST_TOKEN_CLAIM = 1000;

/**
 * The call that claims test tokens for an address: `claim(to)` on the test token's contract.
 * Anyone may make it and nobody has to approve it, so it carries no authorization. Whoever
 * pays the network fees submits it.
 */
export function claimCall(tokenContract: string, to: string): HostCall {
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(tokenContract).toScAddress(),
    functionName: 'claim',
    args: [Address.fromString(to).toScVal()],
  }));
  return { func: func.toXdr('base64'), auth: [] };
}

// ---------------------------------------------------------------------------------------------
// Payments: build, let the network preview, and turn the preview into plain data for the engine.
// ---------------------------------------------------------------------------------------------

const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** One contract value as plain data. Anything unusual is named and left alone. */
function plainValue(value: xdr.ScVal): PlainValue {
  const kind = value.type as string;
  try {
    if (kind === 'scvAddress') return { type: 'address', value: Address.fromScVal(value).toString() };
    if (/^scv[UI](32|64|128|256)$/.test(kind)) return { type: 'int', value: BigInt(scValToNative(value)) };
    if (kind === 'scvSymbol' || kind === 'scvString') return { type: 'text', value: String(scValToNative(value)) };
    if (kind === 'scvBool') return { type: 'bool', value: Boolean(scValToNative(value)) };
    if (kind === 'scvBytes') return { type: 'bytes', hex: toHex(new Uint8Array(scValToNative(value))) };
  } catch { /* fall through: shown by its kind only */ }
  return { type: 'other', label: kind.replace(/^scv/, '').toLowerCase() };
}

function plainCall(args: xdr.InvokeContractArgs): Invocation {
  return {
    contract: Address.fromScAddress(args.contractAddress).toString(),
    fn: String(args.functionName),
    args: args.args.map(plainValue),
    sub: [],
  };
}

/** A call that is approved, with the calls approved beneath it. Null when the root is not a contract call. */
function plainInvocation(invocation: xdr.SorobanAuthorizedInvocation): Invocation | null {
  const fn = invocation.function;
  if (fn.type !== 'sorobanAuthorizedFunctionTypeContractFn') return null;
  const call = plainCall(fn.contractFn);
  call.sub = invocation.subInvocations.map((sub) =>
    plainInvocation(sub) ?? { contract: call.contract, fn: '(something that is not a contract call)', args: [], sub: [] });
  return call;
}

function plainAuth(entry: xdr.SorobanAuthorizationEntry): AuthRequest {
  // Credentials come in several versions. All but "the submitting account" name an address.
  const credentials = entry.credentials as unknown as {
    type: string;
    address?: { address: xdr.ScAddress };
    addressV2?: { address: xdr.ScAddress };
    addressWithDelegates?: { addressCredentials: { address: xdr.ScAddress } };
  };
  const holder = credentials.address ?? credentials.addressV2 ?? credentials.addressWithDelegates?.addressCredentials;
  return {
    signer: holder ? Address.fromScAddress(holder.address).toString() : null,
    root: plainInvocation(entry.rootInvocation),
  };
}

type LooseEvent = {
  inSuccessfulContractCall?: boolean;
  event?: {
    type?: { name?: string };
    contractId?: { toBytes(): Uint8Array } | null;
    body?: { v0?: { topics?: xdr.ScVal[]; data?: xdr.ScVal } };
  };
};

/**
 * Token movements the preview reported: standard "transfer" events from token contracts.
 * A transfer event that cannot be read in full is still returned, with empty fields, so that
 * the engine flags it instead of never seeing it.
 */
function readMoves(events: unknown): TokenMove[] | null {
  if (!Array.isArray(events) || events.length === 0) return null;
  const moves: TokenMove[] = [];
  for (const item of events as LooseEvent[]) {
    const event = item.event;
    const topics = event?.body?.v0?.topics ?? [];
    if (!event?.contractId || event.type?.name !== 'contract' || topics.length === 0) continue;
    const head = plainValue(topics[0] as xdr.ScVal);
    if (head.type !== 'text' || head.value !== 'transfer') continue;
    const move: TokenMove = { token: StrKey.encodeContract(event.contractId.toBytes() as never), from: '', to: '', units: 0n };
    try {
      const from = plainValue(topics[1] as xdr.ScVal);
      const to = plainValue(topics[2] as xdr.ScVal);
      if (from.type === 'address') move.from = from.value;
      if (to.type === 'address') move.to = to.value;
      const data = event.body?.v0?.data;
      if (data) {
        const amount = plainValue(data);
        if (amount.type === 'int') move.units = amount.value;
        else {
          // Newer token events carry a map with the amount in it.
          const fields = scValToNative(data) as { amount?: unknown } | null;
          if (fields && typeof fields === 'object' && typeof fields.amount === 'bigint') move.units = fields.amount;
        }
      }
    } catch { /* left with empty fields: the engine will flag it */ }
    moves.push(move);
  }
  return moves;
}

/** A payment that was built and previewed by the network, not signed yet. */
export type BuiltTransfer = {
  /** The SDK's own object for the transaction. Passed on to the signer untouched. */
  transaction: contract.AssembledTransaction<unknown>;
  record: SimulationRecord;
};

/**
 * Builds a token payment and lets the network preview it. Nothing is signed or submitted.
 * The payment is a direct call to the token contract that the wallet has to approve.
 */
export async function buildTransfer(tokenContract: string, from: string, to: string, units: bigint): Promise<BuiltTransfer> {
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(tokenContract).toScAddress(),
    functionName: 'transfer',
    args: [Address.fromString(from).toScVal(), Address.fromString(to).toScVal(), nativeToScVal(units, { type: 'i128' })],
  }));
  return previewFunction(func, tokenContract, 'transfer');
}

/** Builds a transaction around one contract call and lets the network preview it. Nothing is signed. */
async function previewFunction(func: xdr.HostFunction, contractId: string, method: string): Promise<BuiltTransfer> {
  const transaction = await retryWhenBusy(() => contract.AssembledTransaction.buildWithOp(
    Operation.invokeHostFunction({ func, auth: [] }),
    {
      contractId,
      networkPassphrase: TESTNET.passphrase,
      rpcUrl: TESTNET.rpcUrl,
      timeoutInSeconds: 60,
      method,
      parseResultXdr: (value: xdr.ScVal) => value as unknown,
    },
  ));
  return { transaction, record: recordOf(transaction) };
}

// ---------------------------------------------------------------------------------------------
// Transactions from outside. Pasted data is read here, and only here, with the SDK's own reader.
// That reader is strict: data must be exactly one value of the kind asked for, with nothing
// after it. So a transaction, a bare contract call and anything else cannot be mistaken for
// one another.
// ---------------------------------------------------------------------------------------------

type LooseOperation = { body?: { type?: string; invokeHostFunctionOp?: { hostFunction?: xdr.HostFunction; auth?: unknown[] } } };
type LooseTransaction = { memo?: { type?: string }; operations?: LooseOperation[] };
type LooseEnvelope = {
  type?: string;
  v0?: { tx?: LooseTransaction; signatures?: unknown[] };
  v1?: { tx?: LooseTransaction; signatures?: unknown[] };
};

const reads = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

/** What kind of function this is, in the engine's words. */
function functionFacts(func: xdr.HostFunction): { operation: 'contract-call' | 'create-contract' | 'upload-code' | 'other'; call: Invocation | null } {
  const type: string = String(func.type);
  if (type === 'hostFunctionTypeInvokeContract') return { operation: 'contract-call', call: plainCall(func.invokeContract) };
  if (type === 'hostFunctionTypeUploadContractWasm') return { operation: 'upload-code', call: null };
  if (type === 'hostFunctionTypeCreateContract' || type === 'hostFunctionTypeCreateContractV2') return { operation: 'create-contract', call: null };
  return { operation: 'other', call: null };
}

/** Pasted data taken apart: the plain facts for the engine, and the contract call when there is exactly that. */
function takeApart(data: string): { facts: PastedFacts; func: xdr.HostFunction | null } {
  const unreadable: { facts: PastedFacts; func: null } = { facts: { readable: false }, func: null };
  const envelope = reads(() => xdr.TransactionEnvelope.fromXdr(data, 'base64')) as unknown as LooseEnvelope | null;
  if (envelope) {
    if (envelope.type === 'envelopeTypeTxFeeBump') {
      return {
        facts: { readable: true, form: 'fee-bump', operations: 1, operation: 'other', operationName: 'fee bump', call: null, hasMemo: false, carriedApprovals: 0, signatures: 0 },
        func: null,
      };
    }
    const inner = envelope.v1 ?? envelope.v0;
    const operations = inner?.tx?.operations;
    if (!inner || !Array.isArray(operations)) return unreadable;
    const body = operations[0]?.body;
    const invoke = body?.type === 'invokeHostFunction' ? body.invokeHostFunctionOp : undefined;
    const func = invoke?.hostFunction ?? null;
    const what = func ? functionFacts(func) : { operation: 'other' as const, call: null };
    const carried = invoke?.auth;
    const signatures = inner.signatures;
    const memo = inner.tx?.memo?.type;
    return {
      facts: {
        readable: true, form: 'envelope', operations: operations.length, operation: what.operation,
        operationName: String(body?.type ?? 'unknown'), call: what.call,
        hasMemo: memo !== undefined && memo !== 'memoNone',
        carriedApprovals: Array.isArray(carried) ? carried.length : 0,
        signatures: Array.isArray(signatures) ? signatures.length : 0,
      },
      func: operations.length === 1 && what.operation === 'contract-call' ? func : null,
    };
  }
  // A bare call comes as a whole host function, or as just the contract, the function name and the arguments.
  let func = reads(() => xdr.HostFunction.fromXdr(data, 'base64'));
  if (!func) {
    const args = reads(() => xdr.InvokeContractArgs.fromXdr(data, 'base64'));
    if (args) func = xdr.HostFunction.hostFunctionTypeInvokeContract(args);
  }
  if (!func) return unreadable;
  const what = functionFacts(func);
  return {
    facts: {
      readable: true, form: 'call', operations: 1, operation: what.operation, operationName: 'invokeHostFunction',
      call: what.call, hasMemo: false, carriedApprovals: 0, signatures: 0,
    },
    func: what.operation === 'contract-call' ? func : null,
  };
}

/** Reads pasted transaction data (base64) into plain facts for the engine. Never throws. */
export function readPasted(data: string): PastedFacts {
  return reads(() => takeApart(data).facts) ?? { readable: false };
}

/**
 * Builds the one contract call found in pasted data into a transaction of the wallet's own
 * making and lets the network preview it. Of the pasted data only the call itself is used:
 * the contract, the function and the arguments.
 */
export async function buildCall(data: string): Promise<BuiltTransfer> {
  const func = takeApart(data).func;
  if (!func) throw named('NotATransaction', 'The data holds no single contract call.');
  const call = func.invokeContract;
  const clean = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
    contractAddress: call.contractAddress, functionName: call.functionName, args: call.args,
  }));
  return previewFunction(clean, Address.fromScAddress(call.contractAddress).toString(), String(call.functionName));
}

export type ExampleKind = 'small-permission' | 'unlimited-permission' | 'adds-a-key';

/**
 * An example transaction "from somewhere else" for the open wallet, as base64. For trying the
 * review and for the demo. Building one sends nothing. The spender and the key in them are
 * fixed values that belong to no one.
 */
export async function exampleTransaction(kind: ExampleKind, wallet: string): Promise<string> {
  const latest = (await retryWhenBusy(() => rpcServer().getLatestLedger())).sequence;
  const token = TESTNET.tokens.find((item) => !item.native) ?? TESTNET.tokens[0];
  if (!token) throw new Error('The wallet has no token to build an example with.');
  const approve = (units: bigint): xdr.HostFunction => xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(token.contract).toScAddress(),
    functionName: 'approve',
    args: [
      Address.fromString(wallet).toScVal(), Address.fromString(NOBODY).toScVal(),
      nativeToScVal(units, { type: 'i128' }), nativeToScVal(latest + LEDGERS_PER_DAY, { type: 'u32' }),
    ],
  }));
  let func: xdr.HostFunction;
  if (kind === 'small-permission') func = approve(10n ** BigInt(token.decimals));
  else if (kind === 'unlimited-permission') func = approve((1n << 127n) - 1n);
  else {
    // add_signer(rule, key): a new key on the rule that opens the wallet.
    const key = xdr.ScVal.scvVec([
      nativeToScVal('External', { type: 'symbol' }), Address.fromString(TESTNET.ed25519Verifier).toScVal(), nativeToScVal(new Uint8Array(32).fill(7)),
    ]);
    func = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(wallet).toScAddress(), functionName: 'add_signer', args: [nativeToScVal(0, { type: 'u32' }), key],
    }));
  }
  // Wrapped the way a site would hand it over: a whole transaction with a sender of its own.
  return new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(Operation.invokeHostFunction({ func, auth: [] }))
    .setTimeout(0)
    .build()
    .toEnvelope()
    .toXdr('base64');
}

/**
 * What the network's preview of a built transaction says, as plain data for the engine:
 * the call, every approval it needs, the token movements and the fee.
 * Throws when the preview failed.
 */
export function recordOf(transaction: BuiltTransfer['transaction']): SimulationRecord {
  const simulation = transaction.simulation;
  if (!simulation) throw named('SimulationFailed', 'The network returned no preview.');
  if (rpc.Api.isSimulationError(simulation)) throw named('SimulationFailed', simulation.error);
  if (rpc.Api.isSimulationRestore(simulation)) {
    throw named('SimulationFailed', 'Some of the data this call needs has been archived by the network and has to be restored first.');
  }
  const operation = transaction.built?.operations[0];
  const call = operation?.type === 'invokeHostFunction' && operation.func.type === 'hostFunctionTypeInvokeContract'
    ? plainCall(operation.func.invokeContract)
    : null;
  return {
    call,
    auth: (simulation.result?.auth ?? []).map(plainAuth),
    moves: readMoves((simulation as { events?: unknown }).events),
    resourceFee: BigInt(simulation.minResourceFee),
    latestLedger: simulation.latestLedger,
  };
}

/** The call and its signed approvals, taken from a transaction after signing. */
export function signedCall(transaction: BuiltTransfer['transaction']): HostCall {
  const operation = transaction.built?.operations[0];
  if (!operation || operation.type !== 'invokeHostFunction') throw new Error('The signed transaction has no contract call in it.');
  return {
    func: operation.func.toXdr('base64'),
    auth: (operation.auth ?? []).map((entry) => entry.toXdr('base64')),
  };
}

/** What is at an address. Never throws: an address that cannot be checked is 'unknown'. */
/**
 * Does this account ask for a memo with every payment? Exchanges mark their accounts this way
 * with a data entry named "config.memo_required" (SEP-29). Any such entry counts, whatever its value.
 */
async function asksForMemo(address: string): Promise<boolean> {
  const key = xdr.LedgerKey.data(new xdr.LedgerKeyData({
    accountId: Keypair.fromPublicKey(address).xdrAccountId(),
    dataName: 'config.memo_required',
  }));
  const found = await rpcServer().getLedgerEntries(key);
  return found.entries.length > 0;
}

export async function describeRecipient(address: string): Promise<RecipientKind> {
  try {
    if (address.startsWith('G')) {
      const [exists, memo] = await Promise.all([accountExists(address), asksForMemo(address)]);
      return !exists ? 'missing-account' : memo ? 'memo-account' : 'account';
    }
    if (TESTNET.tokens.some((token) => token.contract === address)) return 'token';
    let entry: Awaited<ReturnType<rpc.Server['getContractData']>>;
    try {
      entry = await rpcServer().getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance());
    } catch (error) {
      const failure = error as { code?: unknown; message?: unknown };
      if (failure?.code === 404 || /not found/i.test(String(failure?.message))) return 'missing-contract';
      return 'unknown';
    }
    const executable = (entry.val as unknown as {
      contractData?: { val?: { instance?: { executable?: { type?: string; wasmHash?: { toBytes(): Uint8Array } } } } };
    }).contractData?.val?.instance?.executable;
    if (executable?.type === 'contractExecutableStellarAsset') return 'token';
    if (executable?.type === 'contractExecutableWasm' && executable.wasmHash) {
      return toHex(new Uint8Array(executable.wasmHash.toBytes())) === TESTNET.accountWasmHash ? 'wallet' : 'contract';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Where and how a wallet was created. A hint only: whoever uses it must verify it. */
export type WalletCreation = {
  address: string;
  hash: string;
  ledger: number;
  wasmHash: string;
  /** The passkey's public key as written at creation, when it could be read. */
  publicKey?: Uint8Array;
};

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, i) => value === b[i]);

/** Looks through one ledger's transactions for the one that created a wallet from this deployer and salt. */
async function creationInLedger(ledger: number, deployer: string, salt: Uint8Array, address: string): Promise<WalletCreation | null> {
  const response = await fetch(`${TESTNET.horizonUrl}/ledgers/${ledger}/transactions?limit=200&order=asc`);
  if (!response.ok) return null;
  const records: { hash: string; ledger: number; successful: boolean; envelope_xdr: string }[] =
    (await response.json())?._embedded?.records ?? [];
  for (const record of records) {
    if (!record.successful) continue;
    try {
      const parsed = TransactionBuilder.fromXdr(record.envelope_xdr, TESTNET.passphrase);
      const transaction = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;
      for (const operation of transaction.operations) {
        if (operation.type !== 'invokeHostFunction' || operation.func.type !== 'hostFunctionTypeCreateContractV2') continue;
        const create = operation.func.createContractV2;
        const preimage = create.contractIdPreimage;
        if (preimage.type !== 'contractIdPreimageFromAddress') continue;
        if (Address.fromScAddress(preimage.fromAddress.address).toString() !== deployer) continue;
        if (!sameBytes(preimage.fromAddress.salt.toBytes(), salt)) continue;
        if (create.executable.type !== 'contractExecutableWasm') continue;
        let publicKey: Uint8Array | undefined;
        try {
          // Constructor arguments: [signers, policies]. The first signer is [kind, verifier, key data],
          // and the key data starts with the 65-byte public key.
          const firstSigner = scValToNative(create.constructorArgs[0])[0];
          const keyData = new Uint8Array(firstSigner[2]);
          if (keyData.length > 65 && keyData[0] === 4) publicKey = keyData.slice(0, 65);
        } catch { /* left out: the reader of this hint can get it from the network */ }
        return {
          address,
          hash: record.hash,
          ledger: record.ledger,
          wasmHash: xdr.encodeBytes(create.executable.wasmHash.toBytes(), 'hex'),
          publicKey,
        };
      }
    } catch { /* not a transaction this build can read: skip it */ }
  }
  return null;
}

/**
 * Finds the transaction that created the wallet belonging to a passkey, if that wallet exists.
 * The wallet's address follows from the deployer and the passkey's identifier alone.
 */
export async function findWalletCreation(deployer: string, passkeyId: Uint8Array): Promise<WalletCreation | null> {
  const salt = hash(passkeyId);
  const address = StrKey.encodeContract(hash(xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(new TextEncoder().encode(TESTNET.passphrase)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: Address.fromString(deployer).toScAddress(), salt }),
      ),
    }),
  ).toXdr()));

  // Which ledger to look in. The wallet's main record tells whether a wallet is there at all,
  // but not when it was made: that record is rewritten by every change to the wallet's rules.
  const ledgers: number[] = [];
  let instanceLedger: number | undefined;
  try {
    instanceLedger = (await rpcServer().getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance())).lastModifiedLedgerSeq;
  } catch {
    return null; // no wallet at that address
  }
  // First guess: the ledger in which the wallet's first rule was last written. That rule is
  // written at creation, and it stays as it is for as long as nobody changes that rule itself.
  try {
    const firstRule = await rpcServer().getContractData(
      address, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('ContextRuleData'), xdr.ScVal.scvU32(0)]), rpc.Durability.Persistent,
    );
    if (firstRule.lastModifiedLedgerSeq) ledgers.push(firstRule.lastModifiedLedgerSeq);
  } catch { /* the first rule is gone or cannot be read: the other guesses remain */ }
  // Second guess: the main record's own ledger, right for a wallet whose rules were never changed.
  if (instanceLedger && !ledgers.includes(instanceLedger)) ledgers.push(instanceLedger);
  // Third guess: the ledger in which the public lookup service first saw the wallet.
  try {
    const hex = Array.from(passkeyId, (b) => b.toString(16).padStart(2, '0')).join('');
    const lookup = await (await fetch(`${TESTNET.walletIndexUrl}/api/lookup/${hex}`)).json();
    for (const entry of lookup?.contracts ?? []) {
      const seen = Number(entry?.first_seen_ledger);
      if (entry?.contract_id === address && Number.isSafeInteger(seen) && seen > 0 && !ledgers.includes(seen)) ledgers.push(seen);
    }
  } catch { /* the lookup service is optional here */ }

  for (const ledger of ledgers) {
    const found = await creationInLedger(ledger, deployer, salt, address);
    if (found) return found;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// The wallet's rules and spending limits, read from the network itself.
// ---------------------------------------------------------------------------------------------

type ReadAnswer = { value: xdr.ScVal; latestLedger: number } | { refused: string; latestLedger: number };

/** Asks a contract a question by letting the network preview the call. Nothing is sent or changed. */
async function readContract(contractId: string, fn: string, args: xdr.ScVal[]): Promise<ReadAnswer> {
  const transaction = new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: TESTNET.passphrase })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(30)
    .build();
  const simulation = await retryWhenBusy(() => rpcServer().simulateTransaction(transaction));
  if (rpc.Api.isSimulationError(simulation)) return { refused: simulation.error, latestLedger: simulation.latestLedger };
  const value = simulation.result?.retval;
  if (!value) throw new Error(`The network returned no value for ${fn}.`);
  return { value, latestLedger: simulation.latestLedger };
}

/** One key of a rule as plain data. Null when it has a shape this build does not know. */
function plainSigner(signer: unknown): RuleSigner | null {
  if (!Array.isArray(signer)) return null;
  const [kind, first, second] = signer as [unknown, unknown, unknown];
  if (kind === 'External' && typeof first === 'string' && second instanceof Uint8Array) {
    return { type: 'key', verifier: first, keyHex: toHex(new Uint8Array(second)) };
  }
  if (kind === 'Delegated' && typeof first === 'string') return { type: 'address', address: first };
  return null;
}

/** One rule as the wallet's contract returns it, as plain data. Throws on anything it cannot read in full. */
function plainRule(value: xdr.ScVal): WalletRule {
  const raw = (scValToNative(value) ?? {}) as Record<string, unknown>;
  const id = raw.id;
  const name = raw.name;
  const until = raw.valid_until ?? null;
  // The kind of rule comes as a short list: its name, then what it is tied to.
  const [tag, target] = Array.isArray(raw.context_type) ? (raw.context_type as unknown[]) : [];
  const signers = Array.isArray(raw.signers) ? (raw.signers as unknown[]).map(plainSigner) : null;
  const policies = Array.isArray(raw.policies) ? (raw.policies as unknown[]) : null;
  if (typeof id !== 'number' || typeof name !== 'string' || typeof tag !== 'string'
    || !signers || signers.some((signer) => signer === null)
    || !policies || policies.some((policy) => typeof policy !== 'string')
    || (until !== null && typeof until !== 'number')) {
    throw new Error('A rule of the wallet has a shape this build cannot read.');
  }
  const scope: WalletRule['scope'] = tag === 'Default' ? { type: 'any' }
    : tag === 'CallContract' && typeof target === 'string' ? { type: 'contract', contract: target }
      : { type: 'other', label: tag };
  return { id, scope, name, signers: signers as RuleSigner[], policies: policies as string[], validUntil: until as number | null };
}

/** The wallet's own answer for "no rule has this number". */
const NO_SUCH_RULE = /Error\(Contract, #3000\)/;

async function readRule(wallet: string, id: number): Promise<WalletRule | null> {
  const answer = await readContract(wallet, 'get_context_rule', [xdr.ScVal.scvU32(id)]);
  if ('refused' in answer) {
    if (NO_SUCH_RULE.test(answer.refused)) return null;
    throw new Error(`Rule ${id} of the wallet could not be read: ${answer.refused}`);
  }
  return plainRule(answer.value);
}

/** Rule numbers are handed out in order and never reused. Numbers above this are not looked at. */
const HIGHEST_RULE_ID = 63;
const RULES_AT_ONCE = 4;

/**
 * Every rule of a wallet. The wallet says how many rules it has, and the numbers are tried in
 * order until that many were found. Fewer than that is an error, never a shorter list: a rule
 * that was missed could be a spending limit.
 */
export async function readRules(wallet: string): Promise<{ rules: WalletRule[]; latestLedger: number }> {
  const [counted, first] = await Promise.all([readContract(wallet, 'get_context_rules_count', []), readRule(wallet, 0)]);
  if ('refused' in counted) throw new Error(`The wallet's rules could not be read: ${counted.refused}`);
  const count = Number(scValToNative(counted.value));
  const rules: WalletRule[] = first ? [first] : [];
  for (let from = 1; rules.length < count && from <= HIGHEST_RULE_ID; from += RULES_AT_ONCE) {
    const ids = Array.from({ length: RULES_AT_ONCE }, (_, i) => from + i).filter((id) => id <= HIGHEST_RULE_ID);
    for (const rule of await Promise.all(ids.map((id) => readRule(wallet, id)))) {
      if (rule) rules.push(rule);
    }
  }
  if (rules.length !== count) throw new Error(`The wallet's rules could not be read completely: found ${rules.length} of ${count}.`);
  return { rules, latestLedger: counted.latestLedger };
}

/** What the spending-limit policy holds for one rule of a wallet. */
export async function readLimit(wallet: string, ruleId: number): Promise<{ data: LimitData; latestLedger: number }> {
  const answer = await readContract(TESTNET.spendingLimitPolicy, 'get_spending_limit_data', [
    xdr.ScVal.scvU32(ruleId), Address.fromString(wallet).toScVal(),
  ]);
  if ('refused' in answer) throw new Error(`The spending limit of rule ${ruleId} could not be read: ${answer.refused}`);
  const held = scValToNative(answer.value) as { spending_limit?: unknown; period_ledgers?: unknown; spending_history?: unknown } | null;
  const history = Array.isArray(held?.spending_history) ? (held.spending_history as { amount?: unknown; ledger_sequence?: unknown }[]) : null;
  if (!held || typeof held.spending_limit !== 'bigint' || typeof held.period_ledgers !== 'number' || !history
    || history.some((entry) => typeof entry?.amount !== 'bigint' || typeof entry?.ledger_sequence !== 'number')) {
    throw new Error('The spending limit has a shape this build cannot read.');
  }
  return {
    data: {
      limit: held.spending_limit,
      periodLedgers: held.period_ledgers,
      spent: history.map((entry) => ({ units: entry.amount as bigint, ledger: entry.ledger_sequence as number })),
    },
    latestLedger: answer.latestLedger,
  };
}
