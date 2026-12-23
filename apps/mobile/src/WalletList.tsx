// The wallets this browser knows, one line each: its picture, its name and its whole address.
// A picture and a name are the person's own marks on this browser. The address is the wallet.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { truncateMiddle } from '@jayx/core';
import type { KnownWallet } from '@jayx/core';
import { Icon } from './icons';
import { useKnownWallets } from './knownWallets';
import { colors, fonts, radius, sizes, space, weights } from './theme';
import { useWalletName } from './walletName';
import { WalletPicture, usePictureVariation } from './walletPicture';
import { HIDDEN_AMOUNT } from './WalletSheet';
import { Card, Heading, Hint, Row, TextButton } from './ui';

function Line({ known, first, active, busy, hidden, openWords, onOpen, removing, onAskRemove, onRemove, onKeep }: {
  known: KnownWallet; first: boolean; active: boolean; busy: boolean; hidden: boolean; openWords: string;
  onOpen: () => void; removing: boolean; onAskRemove: () => void; onRemove: () => void; onKeep: () => void;
}) {
  const name = useWalletName(known.address);
  const picture = usePictureVariation(known.address);
  const called = name ?? 'No name';
  const spoken = `${name !== null ? name : 'Wallet without a name'}${hidden ? '' : `, address ${known.address}`}`;
  return (
    <View style={[styles.line, !first && styles.lineNext]}>
      <Pressable
        accessibilityRole="button" disabled={active || busy}
        aria-label={active ? `${spoken}. The wallet that is open` : `${openWords} ${spoken}`}
        aria-current={active ? 'true' : undefined}
        onPress={onOpen}
        style={({ pressed }) => [styles.open, active && styles.openActive, pressed && styles.openDown, busy && !active && styles.openOff]}
      >
        <WalletPicture address={known.address} variation={picture} size={32} shape="round" />
        <View style={styles.words}>
          <Text style={styles.nameLine} numberOfLines={1}>
            <Text style={name !== null ? styles.name : styles.noName}>{called}</Text>
            {active ? <Text style={styles.tag}>  ACTIVE</Text> : null}
          </Text>
          <Text style={styles.address}>{hidden ? HIDDEN_AMOUNT : known.address}</Text>
        </View>
        <Icon name={active ? 'check' : 'chevron'} size={active ? 20 : 16} tone={active ? 'link' : 'soft'} />
      </Pressable>
      {active ? null : removing ? (
        <View style={styles.links}>
          <TextButton label="Yes, remove from this list" onPress={onRemove} disabled={busy} />
          <TextButton label="Keep" onPress={onKeep} />
        </View>
      ) : (
        <View style={styles.links}>
          <TextButton label="Remove" icon="close" onPress={onAskRemove} disabled={busy} />
        </View>
      )}
    </View>
  );
}

export function WalletList({ list, active, busy, hidden, openWords, onOpen, onRemove }: {
  list: readonly KnownWallet[];
  /** The address of the wallet that is open, or null when none is. */
  active: string | null;
  busy: boolean;
  /** The person chose to hide amounts and addresses on this browser. */
  hidden: boolean;
  /** How pressing a line is said aloud, such as "Switch to". */
  openWords: string;
  onOpen: (known: KnownWallet) => void;
  onRemove: (known: KnownWallet) => void;
}) {
  // A removal takes a second press, on the line it was asked for.
  const [removing, setRemoving] = useState<string | null>(null);
  return (
    <View>
      {list.map((known, index) => (
        <Line
          key={known.address} known={known} first={index === 0} active={known.address === active} busy={busy} hidden={hidden} openWords={openWords}
          onOpen={() => { setRemoving(null); onOpen(known); }}
          removing={removing === known.address} onAskRemove={() => setRemoving(known.address)} onKeep={() => setRemoving(null)}
          onRemove={() => { setRemoving(null); onRemove(known); }}
        />
      ))}
    </View>
  );
}

/** On a review: which wallet it is about, once this browser knows more than one. */
export function PayingWallet({ wallet }: { wallet: string }) {
  const several = useKnownWallets().length > 1;
  const name = useWalletName(wallet);
  if (!several) return null;
  return <Row label="FROM WALLET">{name !== null ? `${name} · ` : ''}{truncateMiddle(wallet, 6, 6)}</Row>;
}

function OtherLine({ known, onPick }: { known: KnownWallet; onPick: (address: string) => void }) {
  const name = useWalletName(known.address);
  return <TextButton icon="wallet" label={`${name ?? 'No name'} · ${truncateMiddle(known.address, 5, 4)}`} onPress={() => onPick(known.address)} />;
}

/** In Send: the person's other wallets on this browser, to pay one of them. Nothing when there is none. */
export function OtherWallets({ wallet, onPick }: { wallet: string; onPick: (address: string) => void }) {
  const others = useKnownWallets().filter((known) => known.address !== wallet);
  if (others.length === 0) return null;
  return (
    <Card>
      <Heading>Your other wallets</Heading>
      <Hint>Wallets that were opened on this browser. Picking one fills in its address, which you still check.</Hint>
      {others.map((known) => <OtherLine key={known.address} known={known} onPick={onPick} />)}
    </Card>
  );
}

const styles = StyleSheet.create({
  line: { paddingTop: space.s, paddingBottom: space.xs },
  lineNext: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: space.xs },
  // The whole line is the button, tall enough for a finger.
  open: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56, paddingVertical: space.s, paddingHorizontal: space.s, marginHorizontal: -space.s, borderRadius: radius.m },
  openActive: { backgroundColor: colors.ink },
  openDown: { opacity: 0.6 },
  openOff: { opacity: 0.5 },
  words: { flex: 1, minWidth: 0 },
  nameLine: { fontFamily: fonts.text, fontSize: sizes.body },
  name: { color: colors.text, fontWeight: weights.bold },
  noName: { color: colors.soft },
  tag: { fontFamily: fonts.text, color: colors.link, fontSize: 11, fontWeight: weights.strong, letterSpacing: 0.8 },
  address: { fontFamily: fonts.mono, color: colors.soft, fontSize: sizes.small, lineHeight: 18, marginTop: 2 },
  links: { flexDirection: 'row', flexWrap: 'wrap' },
});
