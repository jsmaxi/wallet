// Builds the sponsor's configuration from the host's settings.
// Test network only: the network itself is not a setting, so this service cannot be pointed
// at the public network by mistake.
import { Keypair, hash } from '@stellar/stellar-sdk';
import { createWindowLimiter, listSetting, stroopsSetting } from './rules.ts';
import type { Limiter } from './rules.ts';
import type { SponsorConfig } from './sponsor.ts';

export type Settings = Record<string, string | undefined>;

// Published values for the Stellar test network, the same ones the app uses.
const TESTNET = {
  network: 'testnet',
  passphrase: 'Test SDF Network ; September 2015',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  /** Wallet code the app creates wallets from. */
  accountCode: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1',
  /** Contract that checks passkey signatures. */
  verifier: 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
  /** XLM as a token contract. */
  nativeToken: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
  /** This project's own test token (contracts/test-token). Anyone can claim it: it has no value. */
  testToken: 'CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG',
  /** Circle's test USDC, as the asset contract of USDC from the issuer Circle publishes for this network. No value. */
  usdcToken: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
  /** Circle's test EURC, in the same way. No value. */
  eurcToken: 'CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ',
  /** Policy contract that holds a wallet's spending limits. */
  spendingLimitPolicy: 'CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5',
  /**
   * This project's own test pool (contracts/test-pool), which trades XLM for the test token.
   * Null would mean that no swap is paid for.
   */
  swapPool: 'CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP' as string | null,
};

/**
 * The address every wallet of this kind is derived from. The smart-account kit publishes the
 * seed it comes from, so that all installations agree on wallet addresses. It only fixes
 * addresses: it holds nothing and never pays.
 */
export function sharedDeployer(): string {
  const seed = hash(new TextEncoder().encode('openzeppelin-smart-account-kit') as never);
  return Keypair.fromRawEd25519Seed(seed).publicKey();
}

/** Half an XLM: above the cost of creating a wallet or of a first transfer measured so far. */
const DEFAULT_MAX_FEE_STROOPS = 5_000_000n;

const count = (value: string | undefined, fallback: number, name: string): number => {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^\d{1,6}$/.test(value.trim())) throw new Error(`${name} must be a whole number.`);
  return Number(value.trim());
};

/**
 * Settings read:
 * - SPONSOR_SECRET   secret key of the paying account (required, from the host's secret store)
 * - ALLOWED_ORIGINS  comma-separated origins of the app (required, nothing is allowed without it)
 * - EXTRA_TOKENS     comma-separated token contracts to pay transfers for, besides XLM and the
 *                    test token. Their `claim` function, if they have one, is never paid for
 * - CLASSIC_ASSETS   "off" stops paying for transfers of classic assets that are not listed.
 *                    They are paid for by default, through the network's built-in asset contract only
 * - MAX_FEE_STROOPS  the most one request may cost
 * - RATE_PER_CLIENT, RATE_OVERALL, RATE_WINDOW_SECONDS  request limits
 * - RPC_URL          another test-network RPC server
 */
export function configFromSettings(
  settings: Settings,
  parts: { limiter?: Limiter; clientOf?: SponsorConfig['clientOf']; log?: SponsorConfig['log'] } = {},
): SponsorConfig {
  const secret = settings.SPONSOR_SECRET?.trim();
  if (!secret) throw new Error('SPONSOR_SECRET is not set.');
  return {
    secret,
    network: TESTNET.network,
    passphrase: TESTNET.passphrase,
    rpcUrl: settings.RPC_URL?.trim() || TESTNET.rpcUrl,
    origins: listSetting(settings.ALLOWED_ORIGINS),
    policy: {
      accountCodes: [TESTNET.accountCode],
      deployer: sharedDeployer(),
      verifier: TESTNET.verifier,
      tokens: [TESTNET.nativeToken, TESTNET.testToken, TESTNET.usdcToken, TESTNET.eurcToken, ...listSetting(settings.EXTRA_TOKENS)],
      classicAssets: settings.CLASSIC_ASSETS?.trim().toLowerCase() !== 'off',
      claimTokens: [TESTNET.testToken],
      limitPolicies: [TESTNET.spendingLimitPolicy],
      swapPools: TESTNET.swapPool === null ? [] : [TESTNET.swapPool],
      maxFeeStroops: stroopsSetting(settings.MAX_FEE_STROOPS, DEFAULT_MAX_FEE_STROOPS, 'MAX_FEE_STROOPS'),
    },
    limiter: parts.limiter ?? createWindowLimiter({
      perClient: count(settings.RATE_PER_CLIENT, 30, 'RATE_PER_CLIENT'),
      overall: count(settings.RATE_OVERALL, 600, 'RATE_OVERALL'),
      windowMs: count(settings.RATE_WINDOW_SECONDS, 600, 'RATE_WINDOW_SECONDS') * 1000,
    }),
    clientOf: parts.clientOf,
    log: parts.log,
  };
}
