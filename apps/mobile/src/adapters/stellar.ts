// The one file in the app that talks to the Stellar SDK directly.
// Test network only. The addresses it talks to and the name it signs for come from the network in
// use (../network): what the engine has built in, or what the person set in its place.
import {
  Account, Address, Asset, BASE_FEE, Contract, FeeBumpTransaction, Keypair, Operation, StrKey, TransactionBuilder,
  buildAuthorizationEntryPreimage, contract, hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { LEDGERS_PER_DAY, TESTNET } from '@jayx/core';
import { NETWORK } from '../network';
import type {
  AuthRequest, HostCall, Invocation, LimitData, PastedFacts, PlainValue, RecipientKind, RuleSigner, SimulationRecord, Submitted, TokenEvent,
  TokenFacts, TokenMove, WalletRule,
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
const rpcServer = (): rpc.Server => (server ??= new rpc.Server(NETWORK.rpcUrl));

export type NetworkFacts = {
  /** The name the network signs with, as it gives it itself. */
  passphrase: string;
  /** The protocol version of the latest ledger. */
  protocol: number;
  /** The number of that ledger. */
  ledger: number;
};

/** What the network says about itself at this moment. Nothing here comes from the build. */
export async function readNetwork(): Promise<NetworkFacts> {
  const [network, latest] = await Promise.all([
    retryWhenBusy(() => rpcServer().getNetwork()),
    retryWhenBusy(() => rpcServer().getLatestLedger()),
  ]);
  return { passphrase: String(network.passphrase), protocol: Number(latest.protocolVersion), ledger: Number(latest.sequence) };
}

/**
 * One request to the network's data service in its own plain form, for the two calls that are
 * needed here in a form the SDK's client does not offer.
 */
async function askNetwork(method: string, params?: unknown): Promise<any> {
  const response = await fetch(NETWORK.rpcUrl, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (response.status === 429) throw new Error('The network answered: too many requests.');
  if (!response.ok) throw new Error(`The network answered with status ${response.status}.`);
  const answer = await response.json();
  if (answer?.error) throw new Error(String(answer.error.message ?? 'The network refused the request.'));
  return answer?.result;
}

/** The most ledgers the data service reads for one request. A longer stretch is cut short without a word. */
export const EVENT_SPAN = 10_000;
const EVENT_PAGE = 200;
const EVENT_PAGES = 10;
/** The oldest ledger moves on while a read is under way. This many are left out so that the last request still fits. */
const OLDEST_MARGIN = 120;

/** The ledgers the network's data service has events for right now: about the past seven days. */
export async function readEventRange(): Promise<{ oldest: number; latest: number }> {
  const health = await retryWhenBusy(() => askNetwork('getHealth'));
  const latest = Number(health?.latestLedger);
  return { oldest: Math.min(latest, Number(health?.oldestLedger) + OLDEST_MARGIN), latest };
}

/** One page of events as the data service answers it. Nothing in it is taken on trust. */
type EventsAnswer = { events?: unknown; cursor?: unknown } | null | undefined;

/** The ledger a place marker of the data service points at. */
function markerLedger(marker: unknown): number {
  try { return Number(BigInt(String(marker).split('-')[0] ?? '') >> 32n); } catch { return -1; }
}

function plainEvent(raw: any): TokenEvent | null {
  try {
    const topics: (string | null)[] = (Array.isArray(raw?.topic) ? raw.topic : []).map((text: unknown) => {
      const value: unknown = scValToNative(xdr.ScVal.fromXDR(String(text), 'base64'));
      return typeof value === 'string' ? value : null;
    });
    // A plain amount, or since protocol 23 a small record that holds the amount next to a payment reference.
    const value: unknown = scValToNative(xdr.ScVal.fromXDR(String(raw.value), 'base64'));
    const inside: unknown = typeof value === 'object' && value !== null ? (value as Record<string, unknown>).amount : value;
    const closed = Date.parse(String(raw.ledgerClosedAt));
    return {
      id: String(raw.id), ledger: Number(raw.ledger), closedAt: Number.isFinite(closed) ? closed : null,
      hash: String(raw.txHash), contract: String(raw.contractId), topics, amount: typeof inside === 'bigint' ? inside : null,
    };
  } catch {
    return null;
  }
}

/**
 * Token events that name the wallet as sender, receiver or holder, in the ledgers from `from` up to
 * but not including `to`. Asked for by what the event says, not by which contract wrote it: that is
 * the form the public service answers quickly. Which contracts count is the engine's decision.
 */
export async function readTokenEvents(wallet: string, from: number, to: number): Promise<TokenEvent[]> {
  if (to - from > EVENT_SPAN) throw named('TooMuchToRead', 'More ledgers than the network reads at once.');
  const word = (text: string) => xdr.ScVal.scvSymbol(text).toXDR('base64');
  const who = new Address(wallet).toScVal().toXDR('base64');
  const filters = [{
    type: 'contract',
    topics: [[word('transfer'), who, '*', '**'], [word('transfer'), '*', who, '**'], [word('mint'), who, '**'], [word('burn'), who, '**']],
  }];
  const events: TokenEvent[] = [];
  let marker: string | null = null;
  for (let page = 0; page < EVENT_PAGES; page++) {
    // Said outright what each of these is: the place marker of one page comes out of the answer to the page before.
    const at: string | null = marker;
    const result: EventsAnswer = await retryWhenBusy((): Promise<EventsAnswer> => askNetwork('getEvents', at === null
      ? { startLedger: from, endLedger: to, filters, pagination: { limit: EVENT_PAGE } }
      : { filters, pagination: { cursor: at, limit: EVENT_PAGE } }));
    const found: unknown = result?.events;
    const list: unknown[] = Array.isArray(found) ? found : [];
    let past = false;
    for (const raw of list) {
      const event = plainEvent(raw);
      if (!event) continue;
      if (event.ledger >= to) past = true;
      else if (event.ledger >= from) events.push(event);
    }
    if (past) return events;
    if (list.length < EVENT_PAGE) {
      // The marker says how far the service read. Short of the end means it stopped early.
      if (markerLedger(result?.cursor) < to - 1) throw named('TooMuchToRead', 'The network stopped reading before the end of the stretch.');
      return events;
    }
    marker = String(result?.cursor);
  }
  throw named('TooMuchToRead', 'More events than can be read in one go.');
}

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
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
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
  const transaction = new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(new Contract(tokenContract).call('balance', Address.fromString(owner).toScVal()))
    .setTimeout(30)
    .build();
  const simulation = await retryWhenBusy(() => rpcServer().simulateTransaction(transaction));
  if (rpc.Api.isSimulationError(simulation)) throw new Error(`The balance could not be read: ${simulation.error}`);
  const value = simulation.result?.retval;
  if (!value) throw new Error('The balance could not be read: the network returned no value.');
  return BigInt(scValToNative(value));
}

/** The contract address the network derives from a classic asset's code and issuer. Null when the two do not name an asset. */
export function assetContract(code: string, issuer: string): string | null {
  try { return new Asset(code, issuer).contractId(NETWORK.passphrase); } catch { return null; }
}

/** What a contract answers to a call without arguments, read like a balance. Null when it does not answer. */
async function askContract(address: string, fn: string): Promise<unknown> {
  try {
    const transaction = new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(new Contract(address).call(fn))
      .setTimeout(30)
      .build();
    const simulation = await retryWhenBusy(() => rpcServer().simulateTransaction(transaction));
    if (rpc.Api.isSimulationError(simulation)) return null;
    const value = simulation.result?.retval;
    return value ? scValToNative(value) : null;
  } catch {
    return null;
  }
}

/**
 * What the network says is at a token's address, for the check before a token joins a person's
 * list: whether it is the built-in contract of a classic asset or someone's own code, and what it
 * answers about itself. Nothing is signed, sent or paid.
 */
export async function readTokenFacts(address: string): Promise<TokenFacts> {
  const nothing = (kind: TokenFacts['kind']): TokenFacts => ({ kind, decimals: null, symbol: null, name: null, assetContract: null });
  let kind: 'asset' | 'contract';
  try {
    const entry = await retryWhenBusy(() => rpcServer().getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance()));
    const executable = (entry.val as unknown as {
      contractData?: { val?: { instance?: { executable?: { type?: string } } } };
    }).contractData?.val?.instance?.executable;
    if (executable?.type === 'contractExecutableStellarAsset') kind = 'asset';
    else if (executable?.type === 'contractExecutableWasm') kind = 'contract';
    else return nothing('unknown');
  } catch (error) {
    const failure = error as { code?: unknown; message?: unknown };
    return nothing(failure?.code === 404 || /not found/i.test(String(failure?.message)) ? 'missing' : 'unknown');
  }
  const [decimals, symbol, name] = await Promise.all([askContract(address, 'decimals'), askContract(address, 'symbol'), askContract(address, 'name')]);
  // Text from a contract is a stranger's text: only its start is passed on, and the engine cuts it down further.
  const text = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, 80) : null);
  const named = /^([A-Za-z0-9]{1,12}):(G[A-Z2-7]{55})$/.exec(text(name) ?? '');
  return {
    kind,
    decimals: typeof decimals === 'number' && Number.isInteger(decimals) ? decimals : null,
    symbol: text(symbol),
    name: text(name),
    assetContract: kind === 'asset' && named ? assetContract(named[1] as string, named[2] as string) : null,
  };
}

/**
 * The latest price a public price feed (SEP-40) holds under a name such as "XLM". Read like a
 * balance, by simulating a call: nothing is signed, sent or paid. Null when the feed has no price
 * under that name.
 */
export async function lastPrice(feed: string, ticker: string): Promise<{ price: bigint; timestamp: number } | null> {
  // The feed's own way to name something that is not a token on this network: Other(name).
  const asked = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol(ticker)]);
  const transaction = new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(new Contract(feed).call('lastprice', asked))
    .setTimeout(30)
    .build();
  const simulation = await retryWhenBusy(() => rpcServer().simulateTransaction(transaction));
  if (rpc.Api.isSimulationError(simulation)) throw new Error(`The price could not be read: ${simulation.error}`);
  const value = simulation.result?.retval;
  if (!value) return null;
  const answer: unknown = scValToNative(value);
  if (answer === null || typeof answer !== 'object') return null;
  const { price, timestamp } = answer as { price?: unknown; timestamp?: unknown };
  if (typeof price !== 'bigint' || (typeof timestamp !== 'bigint' && typeof timestamp !== 'number')) return null;
  return { price, timestamp: Number(timestamp) };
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
  const transaction = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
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
      networkPassphrase: NETWORK.passphrase,
      rpcUrl: NETWORK.rpcUrl,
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
  // Asking the value itself is what tells the type checker that the call's fields are there.
  if (func.type === 'hostFunctionTypeInvokeContract') return { operation: 'contract-call', call: plainCall(func.invokeContract) };
  const type: string = String(func.type);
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
  if (!func) {
    // Last, one operation by itself: what a site sends when it asks the wallet to make the transaction.
    const operation = reads(() => xdr.Operation.fromXdr(data, 'base64')) as unknown as (LooseOperation & { sourceAccount?: unknown }) | null;
    if (!operation) return unreadable;
    const body = operation.body;
    const invoke = body?.type === 'invokeHostFunction' ? body.invokeHostFunctionOp : undefined;
    const held = invoke?.hostFunction ?? null;
    const kind = held ? functionFacts(held) : { operation: 'other' as const, call: null };
    const carried = invoke?.auth;
    return {
      facts: {
        readable: true, form: 'operation', operations: 1, operation: kind.operation, operationName: String(body?.type ?? 'unknown'),
        call: kind.call, hasMemo: false, carriedApprovals: Array.isArray(carried) ? carried.length : 0, signatures: 0,
        hasSource: operation.sourceAccount !== null && operation.sourceAccount !== undefined,
      },
      func: kind.operation === 'contract-call' ? held : null,
    };
  }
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
  if (!func || func.type !== 'hostFunctionTypeInvokeContract') throw named('NotATransaction', 'The data holds no single contract call.');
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
  return new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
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

/**
 * Can this classic account (G…) hold the classic asset behind a token contract? It can when it has
 * added the asset (a trustline), and the issuer can always. An account that does not exist cannot.
 */
export async function holdsAsset(address: string, code: string, issuer: string): Promise<boolean> {
  if (address === issuer) return true;
  const key = xdr.LedgerKey.trustline(new xdr.LedgerKeyTrustLine({
    accountId: Keypair.fromPublicKey(address).xdrAccountId(),
    asset: new Asset(code, issuer).toTrustLineXDRObject(),
  }));
  const found = await retryWhenBusy(() => rpcServer().getLedgerEntries(key));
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
  /** Fingerprint of what the wallet was set up with, as the smart-account library computes it. */
  argsHash: string;
  /** The first passkey's public key as written at creation, when it could be read. */
  publicKey?: Uint8Array;
};

/** The address a wallet gets: it follows from who creates it and from a salt, and from nothing else. */
function addressFromPreimage(preimage: xdr.ContractIdPreimage): string {
  return StrKey.encodeContract(hash(xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({ networkId: hash(new TextEncoder().encode(NETWORK.passphrase)), contractIdPreimage: preimage }),
  ).toXdr()));
}

/**
 * Looks through one ledger's transactions for the one that created the contract at this address.
 * The address is computed from each candidate's own data, so a match cannot be claimed by a
 * transaction that created something else.
 */
async function creationInLedger(ledger: number, address: string): Promise<WalletCreation | null> {
  const response = await fetch(`${NETWORK.horizonUrl}/ledgers/${ledger}/transactions?limit=200&order=asc`);
  if (!response.ok) return null;
  const records: { hash: string; ledger: number; successful: boolean; envelope_xdr: string }[] =
    (await response.json())?._embedded?.records ?? [];
  for (const record of records) {
    if (!record.successful) continue;
    try {
      const parsed = TransactionBuilder.fromXdr(record.envelope_xdr, NETWORK.passphrase);
      const transaction = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;
      for (const operation of transaction.operations) {
        if (operation.type !== 'invokeHostFunction' || operation.func.type !== 'hostFunctionTypeCreateContractV2') continue;
        const create = operation.func.createContractV2;
        if (create.contractIdPreimage.type !== 'contractIdPreimageFromAddress') continue;
        if (addressFromPreimage(create.contractIdPreimage) !== address) continue;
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
          argsHash: xdr.encodeBytes(hash(xdr.ScVal.scvVec(create.constructorArgs).toXdr()), 'hex'),
          publicKey,
        };
      }
    } catch { /* not a transaction this build can read: skip it */ }
  }
  return null;
}

/**
 * Finds the transaction that created the wallet at an address, if a wallet is there.
 * The network does not say when a contract was made, so ledgers are guessed and each guess is
 * checked against the network's history. `hints` are guesses the caller already has.
 */
export async function findCreationOf(address: string, hints: { ledger?: number; passkeyId?: Uint8Array } = {}): Promise<WalletCreation | null> {
  // The wallet's main record tells whether a wallet is there at all, but not when it was made:
  // that record is rewritten by every change to the wallet's rules.
  let instanceLedger: number | undefined;
  try {
    instanceLedger = (await rpcServer().getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance())).lastModifiedLedgerSeq;
  } catch {
    return null; // nothing at that address
  }
  const tried = new Set<number>();
  const look = async (ledger: unknown): Promise<WalletCreation | null> => {
    const number = Number(ledger);
    if (!Number.isSafeInteger(number) || number < 1 || tried.has(number)) return null;
    tried.add(number);
    return creationInLedger(number, address);
  };
  const guesses: (() => Promise<unknown>)[] = [
    // A ledger the caller knows of: a recovered passkey carries the one its wallet was made in.
    async () => hints.ledger,
    // The ledger in which the wallet's first rule was last written. That rule is written at
    // creation, and it stays as it is for as long as nobody changes or removes that rule itself.
    async () => (await rpcServer().getContractData(
      address, xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('ContextRuleData'), xdr.ScVal.scvU32(0)]), rpc.Durability.Persistent,
    )).lastModifiedLedgerSeq,
    // The main record's own ledger, right for a wallet whose rules were never changed.
    async () => instanceLedger,
    // The ledger in which the public lookup service first saw the wallet, asked by passkey and by address.
    async () => {
      if (!hints.passkeyId) return undefined;
      const lookup = await (await fetch(`${TESTNET.walletIndexUrl}/api/lookup/${toHex(hints.passkeyId)}`)).json();
      const entry = (lookup?.contracts ?? []).find((candidate: { contract_id?: unknown }) => candidate?.contract_id === address);
      return entry?.first_seen_ledger;
    },
    async () => (await (await fetch(`${TESTNET.walletIndexUrl}/api/contract/${address}`)).json())?.summary?.first_seen_ledger,
  ];
  for (const guess of guesses) {
    let ledger: unknown;
    try { ledger = await guess(); } catch { continue; /* this guess is not available: the others remain */ }
    const found = await look(ledger);
    if (found) return found;
  }
  return null;
}

/**
 * Finds the transaction that created the wallet belonging to a first passkey, if that wallet exists.
 * Such a wallet's address follows from the deployer and the passkey's identifier alone.
 */
export async function findWalletCreation(deployer: string, passkeyId: Uint8Array): Promise<WalletCreation | null> {
  const address = addressFromPreimage(xdr.ContractIdPreimage.contractIdPreimageFromAddress(
    new xdr.ContractIdPreimageFromAddress({ address: Address.fromString(deployer).toScAddress(), salt: hash(passkeyId) }),
  ));
  return findCreationOf(address, { passkeyId });
}

// ---------------------------------------------------------------------------------------------
// What a later passkey carries. A wallet's first passkey leads to the wallet by itself: the
// address follows from the passkey's identifier. A passkey that is added later has no such
// link. So the wallet's address and the ledger it was made in are written into the passkey's
// "user ID", a field the device stores with the passkey and hands back at every sign-in.
// Both are public. They are a hint: whoever reads them checks them against the network.
// ---------------------------------------------------------------------------------------------

/** First byte of such a user ID. The smart-account library's own user IDs are readable text and never start with it. */
const CARRIED_FORMAT = 1;
/** Format (1), contract (32), ledger (4), random (8). A user ID may be at most 64 bytes. */
const CARRIED_LENGTH = 45;

/** The user ID for a passkey that is added to an existing wallet. */
export function walletUserId(wallet: string, createdAtLedger: number): Uint8Array {
  if (!Number.isInteger(createdAtLedger) || createdAtLedger < 1 || createdAtLedger > 0xffffffff) throw new Error('The ledger the wallet was made in is not known.');
  const bytes = new Uint8Array(CARRIED_LENGTH);
  bytes[0] = CARRIED_FORMAT;
  bytes.set(StrKey.decodeContract(wallet), 1);
  new DataView(bytes.buffer).setUint32(33, createdAtLedger);
  // The rest is random, so that two passkeys for one wallet do not replace each other on a device.
  globalThis.crypto.getRandomValues(bytes.subarray(37));
  return bytes;
}

/** Reads such a user ID back. Null for anything else, including the library's own user IDs. */
export function readWalletUserId(bytes: Uint8Array): { wallet: string; createdAtLedger: number } | null {
  if (bytes.length !== CARRIED_LENGTH || bytes[0] !== CARRIED_FORMAT) return null;
  try {
    const createdAtLedger = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(33);
    return createdAtLedger > 0 ? { wallet: StrKey.encodeContract(bytes.slice(1, 33) as Parameters<typeof StrKey.encodeContract>[0]), createdAtLedger } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Recovery codes. A code is a second key of the wallet: an ordinary signing key in the standard
// secret-key text form (S…). It is made here, shown once by the screen, and never stored, sent
// or logged by this app. Functions that take a code use it and let go of it.
// ---------------------------------------------------------------------------------------------

/** The public half of a signing key, as the wallet's rules list it. */
const codeSigner = (pair: Keypair): RuleSigner => ({ type: 'key', verifier: TESTNET.ed25519Verifier, keyHex: toHex(pair.rawPublicKey()) });

/** A new recovery code and its public half. */
export function newRecoveryCode(): { code: string; key: RuleSigner } {
  const pair = Keypair.random();
  return { code: pair.secret(), key: codeSigner(pair) };
}

/** The public half of a code. Throws, without repeating the text, when it is not a code. */
export function keyOfCode(code: string): RuleSigner {
  let pair: Keypair;
  try {
    pair = Keypair.fromSecret(code);
  } catch {
    throw named('CodeDoesNotOpen', 'This is not a recovery code.');
  }
  return codeSigner(pair);
}

/** A key from the engine's plain form, in the form the wallet's contract takes it. */
function signerValue(signer: RuleSigner): xdr.ScVal {
  if (signer.type === 'address') return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Delegated'), Address.fromString(signer.address).toScVal()]);
  if (!/^([0-9a-fA-F]{2})+$/.test(signer.keyHex)) throw new Error('A key for the wallet\'s rules is not readable.');
  const bytes = Uint8Array.from(signer.keyHex.match(/../g) as string[], (pair) => parseInt(pair, 16));
  return xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('External'), Address.fromString(signer.verifier).toScVal(), xdr.ScVal.scvBytes(bytes)]);
}

/**
 * Builds the call that adds a way in to a wallet, without the smart-account library, and lets
 * the network preview it. This is for a recovery, when no wallet is open and the library has
 * nothing to build with. Only a rule for every call, without policy and without end, is built.
 * Nothing is signed.
 */
export async function buildAddWayIn(wallet: string, rule: Omit<WalletRule, 'id'>): Promise<BuiltTransfer> {
  if (rule.scope.type !== 'any' || rule.policies.length !== 0 || rule.validUntil !== null || rule.signers.length !== 1) {
    throw new Error('Only a rule that lets one key open the wallet is built here.');
  }
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(new xdr.InvokeContractArgs({
    contractAddress: Address.fromString(wallet).toScAddress(),
    functionName: 'add_context_rule',
    // (which calls, name, end, keys, policies), in the order the wallet's contract takes them.
    args: [
      xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Default')]),
      xdr.ScVal.scvString(rule.name),
      xdr.ScVal.scvVoid(),
      xdr.ScVal.scvVec(rule.signers.map(signerValue)),
      xdr.ScVal.scvMap([]),
    ],
  }));
  return previewFunction(func, wallet, 'add_context_rule');
}

/**
 * Approves a previewed call with a recovery code, under one rule of the wallet.
 * The call must ask for exactly one approval, by this wallet. What the code signs commits to the
 * wallet, the rule, the network, the call and the ledger after which it is no longer accepted.
 * The code is used here and not kept.
 */
export function signWithCode(transaction: BuiltTransfer['transaction'], wallet: string, code: string, ruleId: number, expiresAtLedger: number): HostCall {
  const operation = transaction.built?.operations[0];
  if (!operation || operation.type !== 'invokeHostFunction') throw new Error('The prepared transaction has no contract call in it.');
  const entries = operation.auth ?? [];
  const entry = entries[0];
  if (entries.length !== 1 || !entry) throw new Error('The prepared call does not ask for exactly one approval.');
  const credentials = entry.credentials;
  if (credentials.type !== 'sorobanCredentialsAddressV2' && credentials.type !== 'sorobanCredentialsAddress') {
    throw new Error('The prepared call asks for an approval of a kind this build does not sign.');
  }
  const asked = credentials.type === 'sorobanCredentialsAddressV2' ? credentials.addressV2 : credentials.address;
  if (Address.fromScAddress(asked.address).toString() !== wallet) throw new Error('The prepared call asks for the approval of another address.');

  let pair: Keypair;
  try {
    pair = Keypair.fromSecret(code);
  } catch {
    throw named('CodeDoesNotOpen', 'This is not a recovery code.');
  }
  const ruleIds = xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]);
  // What the network itself would have an account sign for this call…
  const payload = hash(buildAuthorizationEntryPreimage(entry, expiresAtLedger, NETWORK.passphrase).toXdr());
  // …bound to this wallet and to the rule the signature is made under. Field order is by name, as the contract reads it.
  const digest = hash(xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('account'), val: Address.fromString(wallet).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('context_rule_ids'), val: ruleIds }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('signature_payload'), val: xdr.ScVal.scvBytes(payload) }),
  ]).toXdr());
  const signature = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('context_rule_ids'), val: ruleIds }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol('signers'),
      val: xdr.ScVal.scvMap([new xdr.ScMapEntry({ key: signerValue(codeSigner(pair)), val: xdr.ScVal.scvBytes(pair.sign(digest)) })]),
    }),
  ]);
  const signed = new xdr.SorobanAddressCredentials({
    address: asked.address, nonce: asked.nonce, signatureExpirationLedger: expiresAtLedger, signature,
  });
  const approval = new xdr.SorobanAuthorizationEntry({
    credentials: credentials.type === 'sorobanCredentialsAddressV2'
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed)
      : xdr.SorobanCredentials.sorobanCredentialsAddress(signed),
    rootInvocation: entry.rootInvocation,
  });
  return { func: operation.func.toXdr('base64'), auth: [approval.toXdr('base64')] };
}

/** A contract value read without leaning on the SDK's typings for it: a map is a list of entries. */
type LooseMap = { type: string; map?: xdr.ScMapEntry[] | null };

/**
 * A second key that signs beside the passkey: the key as the wallet's rules list it, and a
 * routine that signs 32 bytes and answers in the form that key's verifier takes.
 */
export type SecondKey = { signer: RuleSigner; sign(digest: Uint8Array): Promise<Uint8Array> };

/**
 * The call and its approval after the passkey has signed, with a second key's signature added,
 * for a rule that needs both keys. Both keys sign the same thing: the wallet, the rule, the
 * network, the call and the ledger after which the approval is no longer accepted.
 * The approval must be exactly what the passkey just signed under rule `ruleId`: one approval by
 * this wallet, naming that rule and no other, with one signature in it. Anything else is refused,
 * so a second signature is never put on something the person did not review.
 */
export async function signedCallWithSecondKey(
  transaction: BuiltTransfer['transaction'], wallet: string, ruleId: number, expiresAtLedger: number, second: SecondKey,
): Promise<HostCall> {
  const operation = transaction.built?.operations[0];
  if (!operation || operation.type !== 'invokeHostFunction') throw new Error('The signed transaction has no contract call in it.');
  const entries = operation.auth ?? [];
  const entry = entries[0];
  if (entries.length !== 1 || !entry) throw new Error('The signed call does not carry exactly one approval.');
  const credentials = entry.credentials;
  if (credentials.type !== 'sorobanCredentialsAddressV2' && credentials.type !== 'sorobanCredentialsAddress') {
    throw new Error('The signed call carries an approval of a kind this build does not add a second signature to.');
  }
  const asked = credentials.type === 'sorobanCredentialsAddressV2' ? credentials.addressV2 : credentials.address;
  if (Address.fromScAddress(asked.address).toString() !== wallet) throw new Error('The signed call carries the approval of another address.');
  if (Number(asked.signatureExpirationLedger) !== expiresAtLedger) throw new Error('The passkey\'s signature ends at another ledger than the review said.');

  // What the passkey signed: the rule it named and its own signature.
  const had = asked.signature as unknown as LooseMap;
  let named: unknown = null;
  let signers: xdr.ScMapEntry[] | null = null;
  for (const part of (had.type === 'scvMap' ? had.map ?? [] : [])) {
    const name = String(scValToNative(part.key));
    if (name === 'context_rule_ids') named = scValToNative(part.val);
    if (name === 'signers') signers = [...((part.val as unknown as LooseMap).map ?? [])];
  }
  if (!Array.isArray(named) || named.length !== 1 || Number(named[0]) !== ruleId) throw new Error('The passkey signed under another rule than the review said.');
  if (!signers || signers.length !== 1) throw new Error('The signed call does not carry exactly the passkey\'s signature.');

  const ruleIds = xdr.ScVal.scvVec([xdr.ScVal.scvU32(ruleId)]);
  const payload = hash(buildAuthorizationEntryPreimage(entry, expiresAtLedger, NETWORK.passphrase).toXdr());
  const digest = hash(xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('account'), val: Address.fromString(wallet).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('context_rule_ids'), val: ruleIds }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('signature_payload'), val: xdr.ScVal.scvBytes(payload) }),
  ]).toXdr());
  const answer = await second.sign(new Uint8Array(digest));
  signers.push(new xdr.ScMapEntry({ key: signerValue(second.signer), val: xdr.ScVal.scvBytes(answer) }));
  // The contract reads a map in the order of its keys.
  const order = (item: xdr.ScMapEntry): string => toHex(new Uint8Array(item.key.toXdr()));
  signers.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));

  const signature = xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('context_rule_ids'), val: ruleIds }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('signers'), val: xdr.ScVal.scvMap(signers) }),
  ]);
  const signed = new xdr.SorobanAddressCredentials({
    address: asked.address, nonce: asked.nonce, signatureExpirationLedger: expiresAtLedger, signature,
  });
  const approval = new xdr.SorobanAuthorizationEntry({
    credentials: credentials.type === 'sorobanCredentialsAddressV2'
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(signed)
      : xdr.SorobanCredentials.sorobanCredentialsAddress(signed),
    rootInvocation: entry.rootInvocation,
  });
  return { func: operation.func.toXdr('base64'), auth: [approval.toXdr('base64')] };
}

// ---------------------------------------------------------------------------------------------
// The wallet's rules and spending limits, read from the network itself.
// ---------------------------------------------------------------------------------------------

type ReadAnswer = { value: xdr.ScVal; latestLedger: number } | { refused: string; latestLedger: number };

/** Asks a contract a question by letting the network preview the call. Nothing is sent or changed. */
async function readContract(contractId: string, fn: string, args: xdr.ScVal[]): Promise<ReadAnswer> {
  const transaction = new TransactionBuilder(new Account(NOBODY, '0'), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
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
