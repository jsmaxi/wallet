// The DeFi Hub's own list: other projects on Stellar, by kind, each with the address of its app.
//
// This is a list of names and links, in no particular order. It is not a recommendation. The wallet
// has not audited any of these projects, is not endorsed or sponsored by them, and cannot connect to
// them: they take other wallets. Each address was opened once when the list was written, to see that
// the app answers there. What the sites do after that is theirs.
//
// Names and links only: no marks or pictures of other projects.
import { checkHubLink } from '@jayx/core';
import type { IconName } from './icons';

export type HubGroupId = 'swap' | 'bridge' | 'perps' | 'stocks' | 'nfts' | 'rwas' | 'loans' | 'vaults' | 'games';

export type HubGroup = { id: HubGroupId; label: string; icon: IconName; about: string; example: string };

/** The groups, in the order of the tiles: five in the first row, four in the second. */
export const HUB_GROUPS: readonly HubGroup[] = [
  { id: 'swap', label: 'Swap', icon: 'swap', about: 'Trade one token for another.', example: 'My exchange' },
  { id: 'bridge', label: 'Bridge', icon: 'bridge', about: 'Move tokens between Stellar and other networks.', example: 'My bridge' },
  { id: 'perps', label: 'Perps', icon: 'chart', about: 'Trade on a price with leverage, with no end date.', example: 'My perps' },
  { id: 'stocks', label: 'Stocks', icon: 'bars', about: 'Shares of companies as tokens.', example: 'My broker' },
  { id: 'nfts', label: 'NFTs', icon: 'image', about: 'Collectibles and the places that trade them.', example: 'My market' },
  { id: 'rwas', label: 'RWAs', icon: 'building', about: 'Real-world assets as tokens, such as funds and bonds.', example: 'My fund' },
  { id: 'loans', label: 'Loans', icon: 'percent', about: 'Lend tokens for interest, or borrow against them.', example: 'My lender' },
  { id: 'vaults', label: 'Vaults', icon: 'vault', about: 'Put tokens into a strategy that someone else runs.', example: 'My vault' },
  { id: 'games', label: 'Games', icon: 'gamepad', about: 'Games that use the network.', example: 'My game' },
];

export const HUB_GROUP_IDS: readonly HubGroupId[] = HUB_GROUPS.map((group) => group.id);

export function hubGroup(id: HubGroupId): HubGroup {
  return HUB_GROUPS.find((group) => group.id === id) ?? HUB_GROUPS[0]!;
}

export type HubEntry = { name: string; url: string; host: string; note?: string };

type Listed = { name: string; url: string; note?: string };

const LISTED: Record<HubGroupId, Listed[]> = {
  swap: [
    { name: 'Soroswap', url: 'https://app.soroswap.finance/' },
    { name: 'Aquarius', url: 'https://aqua.network/swap' },
    { name: 'XOXNO', url: 'https://xoxno.com/defi/swap' },
    { name: 'Curve', url: 'https://stellar.curve.finance/' },
    { name: 'StellarX', url: 'https://www.stellarx.com/swap/native/choose-asset', note: 'The network\'s own order book (SDEX)' },
    { name: 'SushiSwap', url: 'https://www.sushi.com/stellar/swap' },
    { name: 'xBull Swap', url: 'https://swap.xbull.io/' },
  ],
  bridge: [
    { name: 'Rozo Intents', url: 'https://intents.rozo.ai/bridge' },
    { name: 'NEAR Intents', url: 'https://intents.near.org/' },
    { name: 'Stargate', url: 'https://stargate.finance/', note: 'Runs on LayerZero' },
    { name: 'Squid', url: 'https://app.squidrouter.com/', note: 'Runs on Axelar' },
    { name: 'XOXNO', url: 'https://xoxno.com/defi/bridge' },
    { name: 'Allbridge Core', url: 'https://core.allbridge.io/' },
  ],
  perps: [
    { name: 'Zenex', url: 'https://app.zenex.trade/' },
  ],
  stocks: [],
  nfts: [
    { name: 'XOXNO', url: 'https://xoxno.com/explore' },
    { name: 'Litemint', url: 'https://market.litemint.com/' },
  ],
  rwas: [
    { name: 'Spiko', url: 'https://app.spiko.io/' },
    { name: 'Franklin Templeton', url: 'https://digitalassets.franklintempleton.com/benji/', note: 'Benji' },
    { name: 'Ondo', url: 'https://app.ondo.finance/' },
    { name: 'Centrifuge', url: 'https://app.centrifuge.io/' },
    { name: 'Etherfuse', url: 'https://app.etherfuse.com/' },
    { name: 'RWA.xyz', url: 'https://app.rwa.xyz/networks/stellar', note: 'Figures for assets on Stellar' },
  ],
  loans: [
    { name: 'XOXNO', url: 'https://xoxno.com/defi/lending' },
    { name: 'Blend', url: 'https://mainnet.blend.capital/' },
    { name: 'BLNT', url: 'https://blnt.cc/pools' },
    { name: 'K2 Lend', url: 'https://app.k2lend.com/' },
  ],
  vaults: [
    { name: 'Curve', url: 'https://stellar.curve.finance/dex/stellar/pools', note: 'Pools' },
    { name: 'DeFindex', url: 'https://app.defindex.io/' },
    { name: 'Upshift', url: 'https://app.upshift.finance/' },
    { name: 'Spectra', url: 'https://app.spectra.finance/markets' },
    { name: 'Peridot', url: 'https://peridot.finance/app' },
  ],
  games: [
    { name: 'Cyberbrawl', url: 'https://app.litemint.com/', note: 'In the Litemint app' },
    { name: 'KALE Farm', url: 'https://kalefarm.xyz/' },
    { name: 'Dogstar', url: 'https://app.dogstarcoin.com/' },
  ],
};

/**
 * The listed projects of a group. Each address passes the same check as a link a person types, and
 * one that does not is left out, so that a slip in the list above cannot put a strange link on the screen.
 */
export function hubListed(id: HubGroupId): HubEntry[] {
  const entries: HubEntry[] = [];
  for (const item of LISTED[id]) {
    const read = checkHubLink(item.url);
    if (read.ok) entries.push({ name: item.name, url: read.url, host: read.host, ...(item.note ? { note: item.note } : {}) });
  }
  return entries;
}
