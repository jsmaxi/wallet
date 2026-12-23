// The one place that names the network the wallet talks to. Testnet only:
// there is no mainnet entry in this build, by design.

export type TokenInfo = {
  /** Token contract address (C…). */
  contract: string;
  symbol: string;
  name: string;
  decimals: number;
  /** True for XLM, the network's own token. */
  native: boolean;
  /**
   * Set for a classic Stellar asset that is used through its contract: the account that issues it.
   * A classic account (G…) can hold such an asset only after it has added it (a trustline).
   * A smart wallet (C…) needs no such step.
   */
  issuer?: string;
  /** Where test amounts of this token are handed out, when that is a site outside this app. */
  faucetUrl?: string;
  /**
   * The name the price feed knows the real token by. Set only where the test token stands for a
   * real one, so that a worth can be shown. A token without it never has a price.
   */
  priceTicker?: string;
  /**
   * Set for a token the person added to their own list on this device. Such a token never has a
   * price or a drawing of its own. 'asset': a classic asset, held through the network's built-in
   * asset contract. 'contract': a contract of someone's own making that answers like a token.
   * `source` says where it was found: a list's name, or 'typed'.
   */
  added?: { kind: 'asset' | 'contract'; source: string; at: number };
};

/** A published list of assets in the SEP-42 form, which a person can add tokens from. */
export type TokenListSource = {
  /** Where the list is fetched from. Fetched only when the person asks to see it. */
  url: string;
  /** Who publishes it, for the screen before the list has answered. */
  provider: string;
};

/** A public price feed that follows the SEP-40 standard. It is read and never written to. */
export type PriceFeed = {
  /** The feed's contract. */
  contract: string;
  /** Who runs it, for the screen. */
  source: string;
  /** The money its prices are in, as shown after a worth. */
  unit: string;
  /** Decimals of its prices. */
  decimals: number;
  /** Other currencies worth can be shown in. Each is read from a feed of the same kind, as the price of one in `unit`. */
  currencies: { code: string; contract: string; ticker: string; decimals: number; source: string }[];
};

/**
 * The least XLM a classic account (G…) must hold to exist: two base reserves of 0.5 XLM.
 * A first payment of at least this much opens an account that does not exist yet.
 */
export const ACCOUNT_OPENING_UNITS = 10_000_000n;

/** Ledgers in one day, at about five seconds each. Limits and end dates on the network are counted in ledgers. */
export const LEDGERS_PER_DAY = 17_280;

/**
 * The post-quantum signature a wallet can ask for beside its passkey: ML-DSA (FIPS 204), which the
 * network checks itself since Protocol 30 (CAP-0087). A verifier contract hands the check to the network.
 */
export type PostQuantumConfig = {
  /** Contract that checks ML-DSA signatures for the wallet's rules. */
  verifier: string;
  /** The parameter set this wallet makes keys for. */
  algorithm: 'ML-DSA-65';
  /** Sizes of that parameter set, in bytes. */
  publicKeyBytes: number;
  signatureBytes: number;
  /** The text the verifier binds every signature to. A signature made for anything else is refused. */
  context: string;
  /** Whose verifier this is, for the About screen. */
  source: string;
};

/**
 * A pool the wallet knows of: a contract that trades one listed token for another.
 * Knowing a pool says nothing about its price. It only means its code is known and that the
 * fee sponsor pays for a trade on it.
 */
export type SwapPool = {
  contract: string;
  name: string;
  /** The two tokens it trades, as token contracts. */
  tokens: [string, string];
  /** Whose contract this is, for the About screen. */
  source: string;
};

export type NetworkConfig = {
  id: 'testnet';
  label: string;
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  friendbotUrl: string;
  explorerUrl: string;
  /** Hash of the smart-account contract code the wallet creates accounts from. Any other code is refused. */
  accountWasmHash: string;
  /** Contract that checks passkey signatures on chain. */
  webauthnVerifier: string;
  /** Contract that checks the signatures of a plain key, as used for a recovery code. */
  ed25519Verifier: string;
  /** Where post-quantum signatures are checked. Null: the wallet offers no post-quantum key. */
  postQuantum: PostQuantumConfig | null;
  /** Contract that holds and enforces spending limits for wallet rules. */
  spendingLimitPolicy: string;
  /** Public lookup service that maps a passkey to wallets. Its answers are hints and are always checked against the network. */
  walletIndexUrl: string;
  /** Where prices come from. Null: no worth is shown anywhere. */
  priceFeed: PriceFeed | null;
  tokens: TokenInfo[];
  /** Lists a person can add tokens from, the first one first. A list is someone's claim, never a recommendation. */
  tokenLists: TokenListSource[];
  /** Pools whose `swap` the fee sponsor pays for. Empty: no trade is paid for. */
  swapPools: SwapPool[];
};

// Values published in the smart-account kit's demo configuration for the Stellar testnet.
export const TESTNET: NetworkConfig = {
  id: 'testnet',
  label: 'Testnet',
  passphrase: 'Test SDF Network ; September 2015',
  rpcUrl: 'https://soroban-testnet.stellar.org',
  horizonUrl: 'https://horizon-testnet.stellar.org',
  friendbotUrl: 'https://friendbot.stellar.org',
  explorerUrl: 'https://stellar.expert/explorer/testnet',
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1',
  webauthnVerifier: 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
  ed25519Verifier: 'CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4',
  // An ML-DSA verifier that is already on the test network: stateless, cannot be upgraded, not audited.
  // A signer's key is the hash of the public key. The public key itself travels with each signature.
  postQuantum: {
    verifier: 'CANJ3PIMAOBUEIJRQN7FZ2MHUISKQH7PDXHU4L5HLRMK6HSUSFTB6J43',
    algorithm: 'ML-DSA-65',
    publicKeyBytes: 1952,
    signatureBytes: 3309,
    context: 'manatee-wallet/v1',
    source: 'Manatee Wallet',
  },
  spendingLimitPolicy: 'CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5',
  walletIndexUrl: 'https://testnet.mercurydata.app/rest/smart-account-indexer',
  // Reflector's free feed of exchange prices on the test network, as listed in Reflector's own public
  // configuration for it. It holds the prices of the real tokens, in US dollars, renewed every five minutes.
  priceFeed: {
    contract: 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63',
    source: 'Reflector',
    unit: 'USD',
    decimals: 14,
    // Reflector's free feed of currency prices on the test network, from the same public configuration.
    // It holds what one euro costs in US dollars. Both feeds answer 14 for their decimals.
    currencies: [
      { code: 'EUR', contract: 'CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W', ticker: 'EUR', decimals: 14, source: 'Reflector' },
    ],
  },
  tokens: [
    {
      contract: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      symbol: 'XLM',
      name: 'Stellar Lumens',
      decimals: 7,
      native: true,
      priceTicker: 'XLM',
    },
    // Our own test token (contracts/test-token in this repository). Anyone can mint it: it has no value.
    {
      contract: 'CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG',
      symbol: 'JTEST',
      name: 'JAYX Test Token',
      decimals: 7,
      native: false,
    },
    // Circle's test USDC: the classic asset USDC of the issuer below, used through its asset contract.
    // The issuer is the one Circle publishes for the Stellar testnet, and the contract address is the
    // one the network derives from that asset. It has no value and is not backed by dollars.
    {
      contract: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
      symbol: 'USDC',
      name: 'Circle test USDC',
      decimals: 7,
      native: false,
      issuer: 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
      faucetUrl: 'https://faucet.circle.com/',
      priceTicker: 'USDC',
    },
    // Circle's test EURC, in the same way: the classic asset EURC of the issuer Circle publishes for
    // the Stellar testnet, used through its asset contract. It has no value and is not backed by euros.
    {
      contract: 'CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ',
      symbol: 'EURC',
      name: 'Circle test EURC',
      decimals: 7,
      native: false,
      issuer: 'GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO',
      faucetUrl: 'https://faucet.circle.com/',
      priceTicker: 'EURC',
    },
  ],
  // The one published list that is kept current for the test network. It is ordered by use, and
  // being on it says nothing about a token: the same code appears there from several issuers.
  tokenLists: [
    { url: 'https://api.stellar.expert/explorer/testnet/asset-list/top50', provider: 'StellarExpert' },
  ],
  // This project's own test pool (contracts/test-pool): XLM for the test token.
  swapPools: [
    {
      contract: 'CB5VI2G4QF75HGNC4YT6KOJUJGNUEB4FWLEX3DZHERYZMS3NRY7DTWTP',
      name: 'JAYX test pool',
      tokens: ['CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC', 'CAFZNEC62HLXDA24TMCOXR22ET7KH6HCMLDZ6F27IJNAHKUJTOUE23PG'],
      source: 'This project',
    },
  ],
};

export type ExplorerTarget = 'tx' | 'account' | 'contract';

/** Link to the block explorer page for a transaction, an account (G…) or a contract (C…). */
export function explorerLink(network: NetworkConfig, target: ExplorerTarget, id: string): string {
  return `${network.explorerUrl}/${target}/${encodeURIComponent(id)}`;
}

/** The network's own token (XLM). */
export function nativeToken(network: NetworkConfig): TokenInfo {
  const token = network.tokens.find((t) => t.native);
  if (!token) throw new Error('network has no native token configured');
  return token;
}
