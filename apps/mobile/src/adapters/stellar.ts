// The one file in the app that talks to the Stellar SDK directly.
// Test network only: every address and passphrase comes from the engine's network settings.
import {
  Account, Address, BASE_FEE, Contract, FeeBumpTransaction, Keypair, Operation, StrKey, TransactionBuilder,
  contract, hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { TESTNET } from '@jayx/core';
import type {
  AuthRequest, HostCall, Invocation, PlainValue, RecipientKind, SimulationRecord, Submitted, TokenMove,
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
  // Simulation adds the resource limits and the resource fee. Authorizations already on the call are not replaced.
  // It also runs the wallet's own signature check, so a call the wallet would refuse stops here, unsent.
  let prepared: Awaited<ReturnType<rpc.Server['prepareTransaction']>>;
  try {
    prepared = await rpcServer().prepareTransaction(transaction);
  } catch (error) {
    const message = String((error as { message?: unknown })?.message ?? error);
    if (/failed to fetch|networkerror|load failed/i.test(message)) throw error;
    throw named('SimulationFailed', message);
  }
  return signAndWait(prepared, payer);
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
  const transaction = await retryWhenBusy(() => contract.AssembledTransaction.buildWithOp(
    Operation.invokeHostFunction({ func, auth: [] }),
    {
      contractId: tokenContract,
      networkPassphrase: TESTNET.passphrase,
      rpcUrl: TESTNET.rpcUrl,
      timeoutInSeconds: 60,
      method: 'transfer',
      parseResultXdr: (value: xdr.ScVal) => value as unknown,
    },
  ));
  const simulation = transaction.simulation;
  if (!simulation) throw named('SimulationFailed', 'The network returned no preview.');
  if (rpc.Api.isSimulationError(simulation)) throw named('SimulationFailed', simulation.error);
  if (rpc.Api.isSimulationRestore(simulation)) {
    throw named('SimulationFailed', 'Some of the data this payment needs has been archived by the network and has to be restored first.');
  }
  const operation = transaction.built?.operations[0];
  const call = operation?.type === 'invokeHostFunction' && operation.func.type === 'hostFunctionTypeInvokeContract'
    ? plainCall(operation.func.invokeContract)
    : null;
  return {
    transaction,
    record: {
      call,
      auth: (simulation.result?.auth ?? []).map(plainAuth),
      moves: readMoves((simulation as { events?: unknown }).events),
      resourceFee: BigInt(simulation.minResourceFee),
      latestLedger: simulation.latestLedger,
    },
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

  // Which ledger to look in. First guess: the ledger in which the wallet's own record last changed,
  // which is its creation ledger for as long as that record was not rewritten.
  const ledgers: number[] = [];
  try {
    const instance = await rpcServer().getContractData(address, xdr.ScVal.scvLedgerKeyContractInstance());
    if (instance.lastModifiedLedgerSeq) ledgers.push(instance.lastModifiedLedgerSeq);
  } catch {
    return null; // no wallet at that address
  }
  // Second guess: the ledger in which the public lookup service first saw the wallet.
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
