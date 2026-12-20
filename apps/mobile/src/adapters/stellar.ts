// The one file in the app that talks to the Stellar SDK directly.
// Test network only: every address and passphrase comes from the engine's network settings.
import {
  Account, Address, BASE_FEE, Contract, FeeBumpTransaction, Keypair, Operation, StrKey, TransactionBuilder,
  hash, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';
import { TESTNET } from '@jayx/core';
import type { HostCall, Submitted } from '@jayx/core';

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
    throw new Error(`The network did not accept the transaction (${sent.status}).`);
  }
  const done = await rpcServer().pollTransaction(sent.hash, { attempts: 40 });
  if (done.status !== 'SUCCESS') {
    throw new Error(
      done.status === 'FAILED'
        ? 'The transaction failed on the network.'
        : 'The network request timed out before the transaction was confirmed.',
    );
  }
  return { hash: sent.hash, ledger: done.ledger };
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
  return signAndWait(await rpcServer().prepareTransaction(transaction), payer);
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
  const simulation = await rpcServer().simulateTransaction(transaction);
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
