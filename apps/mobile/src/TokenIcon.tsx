// The coin in front of a token's balance. A flat drawing shaded to look like a coin.
// It is decoration: the token's symbol is always written beside it. A press spins it once, for the
// fun of it. That is not a control: the keyboard skips it and a screen reader does not read it.
import { Animated, Image, Pressable } from 'react-native';
import { useTurn } from './icons';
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
 * A token without a drawing of its own gets the plain coin, and so does every token a person
 * added: a token of another issuer can carry the same code as a known one, and must not look like it.
 */
export function tokenArtFor(token: Pick<TokenInfo, 'native' | 'symbol' | 'issuer' | 'added'>): TokenArtName {
  if (token.added) return 'token';
  if (token.native) return 'xlm';
  if (token.symbol === 'USDC' && token.issuer !== undefined) return 'usdc';
  if (token.symbol === 'EURC' && token.issuer !== undefined) return 'eurc';
  return 'token';
}

export function TokenIcon({ art, size = 28 }: { art: TokenArtName; size?: number }) {
  const spin = useTurn('flip');
  return (
    <Pressable accessible={false} focusable={false} tabIndex={-1} aria-hidden onPress={spin.turn}>
      <Animated.View style={spin.style}>
        <Image source={{ uri: artUri(art) }} resizeMode="contain" style={{ width: size, height: size }} />
      </Animated.View>
    </Pressable>
  );
}
