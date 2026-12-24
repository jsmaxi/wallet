// What came in and went out lately, newest first. Each line is what a token contract itself wrote
// on the network, and opens its transaction on the explorer. The network keeps these records for
// about seven days: for anything older the explorer is the place to look.
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { TESTNET, explorerLink, formatUnits, truncateMiddle } from '@jayx/core';
import type { ActivityItem, ActivityKind, ActivityState } from '@jayx/core';
import { useContacts } from './contacts';
import { Icon } from './icons';
import { TARGET, colors, figures, fonts, radius, sizes, space, weights } from './theme';
import { Card, Heading, Hint, Problem, TextButton } from './ui';

/** How many lines show before "Show all". */
const FIRST_LINES = 5;
/** How long the network keeps the records this list is read from. */
const KEPT = 'the past 7 days';
const KEPT_SHORT = '7 days';

const WORDS: Record<ActivityKind, { title: string; sign: string; mark: string }> = {
  received: { title: 'Received', sign: '+', mark: '\u2193' },
  sent: { title: 'Sent', sign: '\u2212', mark: '\u2191' },
  made: { title: 'Added', sign: '+', mark: '+' },
  destroyed: { title: 'Removed', sign: '\u2212', mark: '\u2212' },
};

const when = (time: number | null): string => (time === null
  ? ''
  : new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));

/** Who the other side is: the name from the person's own contacts where there is one, and always the address. */
function detail(item: ActivityItem, nameOf: (address: string) => string | null): string {
  const other = item.other ?? '';
  const name = nameOf(other);
  const who = name === null ? truncateMiddle(other, 5, 4) : `${name} · ${truncateMiddle(other, 4, 4)}`;
  if (item.kind === 'received') return `From ${who}`;
  if (item.kind === 'sent') return `To ${who}`;
  return item.kind === 'made' ? 'Newly made' : 'Destroyed';
}

/**
 * `hiddenAs` is shown in place of every amount while the balances are hidden.
 * `onExplore` opens the wallet on the explorer, where everything older than the list is.
 * `isTiny` says which lines carry a tiny amount. With `hideTiny` those are left off, and `onHideTiny` changes that.
 */
export function ActivityCard({ state, hiddenAs, onRead, onExplore, isTiny, hideTiny, onHideTiny }: {
  state: ActivityState; hiddenAs: string | null; onRead: () => void; onExplore: () => void;
  isTiny: (item: ActivityItem) => boolean; hideTiny: boolean; onHideTiny: (hide: boolean) => void;
}) {
  const [all, setAll] = useState(false);
  const saved = useContacts();
  const nameOf = (address: string): string | null => saved.find((contact) => contact.address === address)?.name ?? null;
  // Why the list covers the time it does: said on request, behind the small calendar.
  const [why, setWhy] = useState(false);
  const tiny = state.items.filter(isTiny).length;
  const items = hideTiny ? state.items.filter((item) => !isTiny(item)) : state.items;
  const shown = all ? items : items.slice(0, FIRST_LINES);
  const reading = state.status !== 'ready';
  return (
    <Card>
      <View style={styles.head}>
        <View style={styles.headTitle}><Heading>Activity</Heading></View>
        {/* A read that adds to a list already on the page says so here, in the title line, where it takes no room of its own. */}
        {reading && state.items.length > 0 ? (
          <Text style={styles.reading} accessibilityLiveRegion="polite">Reading {Math.round(state.covered * 100)}%</Text>
        ) : null}
        <Pressable
          accessibilityRole="button" accessibilityLabel={`Shows ${KEPT}. Why`} aria-expanded={why}
          onPress={() => setWhy(!why)} style={styles.spanTarget}
        >
          {({ pressed }) => (
            <View style={[styles.span, (why || pressed) && styles.spanOn]}>
              <Icon name="calendar" size={16} tone="soft" />
              <Text style={styles.spanText}>{KEPT_SHORT}</Text>
            </View>
          )}
        </Pressable>
      </View>
      {why ? <Hint>The list is read from the network, which keeps these records for 7 days. Anything older is on the explorer.</Hint> : null}
      {shown.map((item) => {
        const words = WORDS[item.kind];
        const amount = hiddenAs ?? `${words.sign}${formatUnits(item.units, item.token.decimals)}`;
        const time = when(item.at);
        return (
          <Pressable
            key={item.id} accessibilityRole="link" style={styles.line}
            accessibilityLabel={`${words.title} ${hiddenAs ?? formatUnits(item.units, item.token.decimals)} ${item.token.symbol}. ${detail(item, nameOf)}. ${time}. Opens the transaction on the explorer.`}
            onPress={() => void Linking.openURL(explorerLink(TESTNET, 'tx', item.hash))}
          >
            <Text style={styles.mark}>{words.mark}</Text>
            <View style={styles.middle}>
              <Text style={styles.title}>{words.title}</Text>
              <Text style={styles.detail} numberOfLines={1}>{detail(item, nameOf)}</Text>
            </View>
            <View style={styles.side}>
              <Text style={styles.amount}>{amount} <Text style={styles.unit}>{item.token.symbol}</Text></Text>
              <Text style={styles.detail}>{time}</Text>
            </View>
          </Pressable>
        );
      })}
      {items.length > FIRST_LINES ? (
        <TextButton label={all ? 'Show fewer' : `Show all ${items.length}`} onPress={() => setAll(!all)} />
      ) : null}
      {/* Tiny amounts, taken off the list or put back with one press. Only there when there are any. */}
      {tiny > 0 ? (
        <TextButton icon={hideTiny ? 'eye' : 'eye-off'} label={`${hideTiny ? 'Show' : 'Hide'} tiny amounts (${tiny})`} onPress={() => onHideTiny(!hideTiny)} />
      ) : null}
      {reading ? (
        // One line, in the place of the line that says nothing came in: whichever follows, nothing moves.
        state.items.length === 0 ? <Hint>Reading {KEPT}: {Math.round(state.covered * 100)}% read.</Hint> : null
      ) : state.error ? (
        <>
          <Problem>Not all of {KEPT} could be read, so something may be missing here.</Problem>
          <TextButton label="Read the rest" onPress={onRead} />
        </>
      ) : state.items.length === 0 ? (
        <Hint>Nothing came in or went out in {KEPT}.</Hint>
      ) : items.length === 0 ? (
        <Hint>Only tiny amounts came in or went out in {KEPT}.</Hint>
      ) : null}
      <Pressable accessibilityRole="link" accessibilityLabel="Explore full activity. Opens the explorer." onPress={onExplore} style={styles.explore}>
        <Text style={styles.exploreText}>Explore full activity</Text>
        <Icon name="external" size={16} tone="link" />
      </Pressable>
    </Card>
  );
}

const text = { fontFamily: fonts.text };

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', minHeight: TARGET, marginTop: -space.s },
  headTitle: { flex: 1 },
  reading: { ...text, ...figures, color: colors.faint, fontSize: sizes.hint, marginRight: space.m },
  // The time the list covers, as a small press-me sign. Its outline says it can be pressed.
  // What takes the press is taller than the sign, so that a finger finds it.
  spanTarget: { minHeight: TARGET, justifyContent: 'center' },
  span: { flexDirection: 'row', alignItems: 'center', minHeight: 32, paddingHorizontal: space.m, borderRadius: 16, borderWidth: 1, borderColor: colors.edge },
  spanOn: { backgroundColor: colors.raised },
  spanText: { ...text, ...figures, color: colors.soft, fontSize: sizes.hint, fontWeight: weights.strong, marginLeft: 6 },
  explore: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: TARGET, marginTop: space.xs },
  exploreText: { ...text, color: colors.link, fontSize: sizes.label, fontWeight: weights.strong, marginRight: 6 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: space.s, borderBottomWidth: 1, borderBottomColor: colors.line },
  mark: {
    ...text, width: 32, height: 32, lineHeight: 32, textAlign: 'center', borderRadius: radius.m, overflow: 'hidden', marginRight: space.m,
    color: colors.text, backgroundColor: colors.raised, fontSize: sizes.input, fontWeight: weights.bold,
  },
  middle: { flex: 1, flexShrink: 1, marginRight: space.m },
  title: { ...text, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 21 },
  detail: { ...text, color: colors.faint, fontSize: sizes.small, lineHeight: 17 },
  side: { alignItems: 'flex-end' },
  amount: { ...text, ...figures, color: colors.text, fontSize: sizes.body, fontWeight: weights.strong, lineHeight: 21 },
  unit: { ...text, color: colors.faint, fontSize: sizes.small, fontWeight: weights.strong },
});
