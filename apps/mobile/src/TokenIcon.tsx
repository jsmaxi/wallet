// The coin in front of a token's balance. A flat drawing shaded to look like a coin.
// It is decoration: the token's symbol is always written beside it.
import { Image } from 'react-native';
import type { TokenInfo } from '@jayx/core';
import { TOKEN_ART } from './tokenArt';
import type { TokenArtName } from './tokenArt';

const made = new Map<TokenArtName, string>();

function artUri(name: TokenArtName): string {
  let uri = made.get(name);
  if (uri === undefined) {
    uri = `data:image/svg+xml;base64,${(globalThis as any).btoa(TOKEN_ART[name])}`;
    made.set(name, uri);
  }
  return uri;
}

/**
 * Which drawing a token gets. Tokens come from the app's own list only, so a drawing is chosen
 * from what that list says about the token, never from a name that a contract reports about itself.
 * A token without a drawing of its own gets the plain coin.
 */
export function tokenArtFor(token: Pick<TokenInfo, 'native' | 'symbol' | 'issuer'>): TokenArtName {
  if (token.native) return 'xlm';
  if (token.symbol === 'USDC' && token.issuer !== undefined) return 'usdc';
  return 'token';
}

export function TokenIcon({ art, size = 28 }: { art: TokenArtName; size?: number }) {
  return <Image source={{ uri: artUri(art) }} resizeMode="contain" style={{ width: size, height: size }} />;
}
