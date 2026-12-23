// The sponsor: takes one contract call that a wallet has already authorized, checks it against
// the rules, and if it passes, wraps it in a transaction, pays the network fee and submits it.
//
// Written against the web's own Request and Response, so the same function runs on any host
// that speaks them, and in the local development server.
import { BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, rpc } from '@stellar/stellar-sdk';
import { BadRequest, codeOfInstance, contractRefused, isAssetInstance, readCall } from './read.ts';
import type { ReadCall } from './read.ts';
import { checkCall, checkFee, checkWalletCode, needsTokenLook } from './rules.ts';
import type { Decision, Limiter, SponsorPolicy } from './rules.ts';

export type SponsorConfig = {
  /** Secret key of the account that pays. Comes from the host's secret store, never from a file in the repository. */
  secret: string;
  rpcUrl: string;
  passphrase: string;
  /** Label only, shown by the status route. */
  network: string;
  /** Exact origins of the app (scheme, host and port) that may call from a browser. */
  origins: string[];
  policy: SponsorPolicy;
  limiter: Limiter;
  /** Names the caller for the request limit. Hosts differ in where they put the caller's address. */
  clientOf?: (request: Request) => string;
  /** Receives one line per refused or failed request. No request contents, no secrets. */
  log?: (line: string) => void;
};

const MAX_BODY_CHARS = 48_000;

/** An answer that ends the request: a status, a short code and a sentence. */
class Stop extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const refuse = (decision: Decision): void => {
  if (!decision.ok) throw new Stop(403, decision.code, decision.message);
};

const textOf = (error: unknown): string => String((error as { message?: unknown } | null)?.message ?? error).slice(0, 400);
const BUSY = /queue full|retry later|too many requests|rate limit/i;
/** The spending-limit contract's own error for "this payment is over the limit". */
const SPENDING_LIMIT_EXCEEDED = 3221;

// Which header holds the caller's address, and whether a caller can forge it, differs per host.
// So the host's entry file names the caller. Without one, all callers share a single allowance.
const defaultClientOf = (): string => 'unknown';

export function createSponsor(config: SponsorConfig): (request: Request) => Promise<Response> {
  const payer = Keypair.fromSecret(config.secret);
  const server = new rpc.Server(config.rpcUrl);
  const clientOf = config.clientOf ?? defaultClientOf;
  const log = config.log ?? (() => {});

  // One paying account means one transaction at a time: each needs the next sequence number.
  // Requests in this process wait in line. Several processes would need several paying accounts.
  let line: Promise<unknown> = Promise.resolve();
  function inLine<T>(run: () => Promise<T>): Promise<T> {
    const result = line.then(run, run);
    line = result.catch(() => {});
    return result;
  }

  function headers(origin: string | null): Record<string, string> {
    const base: Record<string, string> = {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'vary': 'origin',
      'x-content-type-options': 'nosniff',
    };
    if (origin !== null && config.origins.includes(origin)) {
      base['access-control-allow-origin'] = origin;
      base['access-control-allow-methods'] = 'GET, POST, OPTIONS';
      base['access-control-allow-headers'] = 'content-type';
      base['access-control-max-age'] = '600';
    }
    return base;
  }

  const answer = (status: number, body: unknown, origin: string | null, extra: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), { status, headers: { ...headers(origin), ...extra } });

  /** What the network holds as the code of a contract. Null when there is none or it is not uploaded code. */
  async function codeOf(contractId: string): Promise<string | null> {
    const found = await server.getLedgerEntries(new Contract(contractId).getFootprint());
    return codeOfInstance(found.entries[0]?.val);
  }

  /** Does the network hold its own built-in asset contract at this address? */
  async function isClassicAsset(contractId: string): Promise<boolean> {
    const found = await server.getLedgerEntries(new Contract(contractId).getFootprint());
    return isAssetInstance(found.entries[0]?.val);
  }

  /** Builds the transaction, lets the network preview it, checks the cost, signs and submits. */
  async function submit(call: ReadCall): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      let source: Awaited<ReturnType<rpc.Server['getAccount']>>;
      try {
        source = await server.getAccount(payer.publicKey());
      } catch (error) {
        if (/not found/i.test(textOf(error))) throw new Stop(503, 'sponsor-unavailable', 'The paying account does not exist on this network.');
        throw error;
      }
      const raw = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.passphrase })
        .addOperation(Operation.invokeHostFunction({ func: call.func, auth: call.auth }))
        .setTimeout(60)
        .build();

      // The preview runs the call with its authorizations, including the wallet's own signature
      // check. A call the wallet would refuse stops here, before anything is paid.
      const preview = await server.simulateTransaction(raw);
      if (rpc.Api.isSimulationError(preview)) {
        if (contractRefused((preview as { events?: unknown }).events, config.policy.limitPolicies, SPENDING_LIMIT_EXCEEDED)) {
          throw new Stop(422, 'over-limit', 'The wallet\'s own spending-limit contract refused this payment: it is over the limit.');
        }
        throw new Stop(422, 'would-fail', `The network reports that this would fail: ${String(preview.error).slice(0, 300)}`);
      }
      if (rpc.Api.isSimulationRestore(preview)) throw new Stop(422, 'would-fail', 'Part of the wallet\'s data has expired on the network and must be restored first.');

      const prepared = rpc.assembleTransaction(raw, preview).build();
      refuse(checkFee(BigInt(prepared.fee), config.policy));

      // The transaction that gets signed must carry the authorizations that were checked, and no others.
      const operation = prepared.operations[0];
      const carried = operation?.type === 'invokeHostFunction' ? operation.auth ?? [] : null;
      const unchanged = prepared.operations.length === 1 && carried !== null && carried.length === call.auth.length
        && carried.every((entry, i) => entry.toXDR('base64') === call.auth[i]!.toXDR('base64'));
      if (!unchanged) throw new Stop(500, 'sponsor-unavailable', 'The prepared transaction did not match the request.');

      prepared.sign(payer);
      const sent = await server.sendTransaction(prepared);
      if (sent.status === 'PENDING' || sent.status === 'DUPLICATE') return sent.hash;
      if (sent.status === 'TRY_AGAIN_LATER') throw new Stop(503, 'busy', 'The network is busy. Retry later.');

      // Refused at the door: it never entered the network. Find out why.
      let reason = '';
      try {
        reason = String((sent as unknown as { errorResult?: { result(): { switch(): { name: string } } } }).errorResult?.result().switch().name ?? '');
      } catch { /* the reason stays unknown */ }
      if (reason === 'txBadSeq' && attempt === 0) continue;
      if (reason === 'txInsufficientBalance') throw new Stop(503, 'sponsor-unavailable', 'The paying account is out of funds.');
      throw new Stop(502, 'not-accepted', `The network did not accept the transaction${reason ? ` (${reason})` : ''}.`);
    }
  }

  async function sponsor(request: Request, origin: string | null): Promise<Response> {
    // A browser always names its origin on this kind of request. Only the app's own origins may call.
    if (origin === null || !config.origins.includes(origin)) throw new Stop(403, 'origin-not-allowed', 'This origin may not use the sponsor.');
    if (!(await config.limiter.take(clientOf(request)))) throw new Stop(429, 'busy', 'Too many requests. Retry later.');

    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > MAX_BODY_CHARS) throw new Stop(413, 'bad-request', 'The request is too large.');
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) throw new Stop(413, 'bad-request', 'The request is too large.');
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Stop(400, 'bad-request', 'The request is not JSON.');
    }

    const call = readCall(body);
    if (needsTokenLook(call.facts, config.policy)) {
      // A token that is not on the list is paid for only when it is a classic asset. Everything
      // else about the request is checked first, so that only a well-formed request costs a read.
      refuse(checkCall(call.facts, config.policy, { classicAsset: true }));
      refuse(checkCall(call.facts, config.policy, { classicAsset: await isClassicAsset(call.facts.token) }));
    } else {
      refuse(checkCall(call.facts, config.policy));
    }
    if (call.facts.kind === 'transfer' && call.facts.from !== null) {
      refuse(checkWalletCode(await codeOf(call.facts.from), config.policy));
    }
    // Test tokens are handed to wallets of this app only, so that the sponsor does not pay
    // for filling arbitrary addresses.
    if (call.facts.kind === 'claim' && call.facts.to !== null) {
      refuse(checkWalletCode(await codeOf(call.facts.to), config.policy));
    }
    if (call.facts.kind === 'approve' && call.facts.owner !== null) {
      refuse(checkWalletCode(await codeOf(call.facts.owner), config.policy));
    }
    if (call.facts.kind === 'wallet-rule') {
      refuse(checkWalletCode(await codeOf(call.facts.wallet), config.policy));
    }
    if (call.facts.kind === 'swap' && call.facts.user !== null) {
      refuse(checkWalletCode(await codeOf(call.facts.user), config.policy));
    }
    const hash = await inLine(() => submit(call));
    // Accepted by the network, not yet final. The caller follows the transaction by its hash.
    return answer(202, { hash }, origin);
  }

  return async function handle(request: Request): Promise<Response> {
    const origin = request.headers.get('origin');
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    try {
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: headers(origin) });
      // The status is answered at the root and at the sponsor's own address, so that a host
      // which serves this function under one address needs no second route.
      if (request.method === 'GET' && (path === '/' || path.endsWith('/sponsor'))) {
        return answer(200, {
          service: 'sponsor',
          network: config.network,
          payer: payer.publicKey(),
          // A swap is paid for only once a pool is listed.
          pays: ['create-wallet', 'transfer', 'claim', 'wallet-rule', 'approve', ...(config.policy.swapPools.length > 0 ? ['swap'] : [])],
          maxFeeStroops: config.policy.maxFeeStroops.toString(),
          // Whether a transfer of a classic asset that is not on the list is paid for.
          classicAssets: config.policy.classicAssets,
        }, origin);
      }
      if (request.method === 'POST' && path.endsWith('/sponsor')) return await sponsor(request, origin);
      throw new Stop(404, 'not-found', 'No such route.');
    } catch (error) {
      let stop: Stop;
      if (error instanceof Stop) stop = error;
      else if (error instanceof BadRequest) stop = new Stop(400, 'bad-request', error.message);
      else if (BUSY.test(textOf(error))) stop = new Stop(503, 'busy', 'The network is busy. Retry later.');
      else stop = new Stop(503, 'sponsor-unavailable', 'The sponsor could not reach the network.');
      // The reason is logged without the request's contents. An unexpected error keeps its own text here only.
      log(`${request.method} ${path} -> ${stop.status} ${stop.code}${error instanceof Stop || error instanceof BadRequest ? '' : `: ${textOf(error)}`}`);
      const extra: Record<string, string> = stop.status === 429 || stop.code === 'busy' ? { 'retry-after': '5' } : {};
      return answer(stop.status, { error: { code: stop.code, message: stop.message } }, origin, extra);
    }
  };
}
